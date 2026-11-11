package service

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"strings"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type phoneAcceptance struct {
	App       string `json:"app"`
	Challenge string `json:"challenge"`
	Binding   string `json:"binding"`
	Expires   int64  `json:"expires"`
}

// PhoneAcceptance is an operator-only real SMS test. Codes and session tokens
// never appear in output. Verification reads the received code from stdin.
func PhoneAcceptance(ctx context.Context, cfg Config, logger *slog.Logger, command, app, phone, purpose, path string, input io.Reader, output io.Writer) error {
	if cfg.ClientTokens[app] == "" || path == "" {
		return errors.New("known application and private state path required")
	}
	s, err := Open(ctx, cfg, logger)
	if err != nil {
		return err
	}
	defer s.Close()
	ctx = context.WithValue(ctx, clientKey{}, app)
	if command == "phone-start" {
		f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return errors.New("private state file must not already exist")
		}
		defer f.Close()
		success := false
		defer func() {
			if !success {
				_ = os.Remove(path)
			}
		}()
		var b [32]byte
		if _, err = rand.Read(b[:]); err != nil {
			return errors.New("cannot generate browser binding")
		}
		binding := hex.EncodeToString(b[:])
		challenge, err := s.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: phone, Purpose: purpose, FirstName: "SMS", LastName: "Acceptance", BrowserBinding: binding, ClientIp: "operator-acceptance"})
		if err != nil {
			return err
		}
		if err = json.NewEncoder(f).Encode(phoneAcceptance{App: app, Challenge: challenge.ChallengeId, Binding: binding, Expires: challenge.ExpiresAtUnix}); err != nil {
			return errors.New("cannot save private challenge state")
		}
		success = true
		_, _ = io.WriteString(output, "SMS challenge requested; verify the code received on the intended phone within five minutes. No code is logged.\n")
		return nil
	}
	raw, err := os.ReadFile(path)
	if err != nil || len(raw) > 4096 {
		return errors.New("cannot read private challenge state")
	}
	var pending phoneAcceptance
	if json.Unmarshal(raw, &pending) != nil || pending.App != app || pending.Expires <= time.Now().Unix() {
		return errors.New("challenge state is invalid or expired")
	}
	code, err := bufio.NewReader(io.LimitReader(input, 128)).ReadString('\n')
	if err != nil && err != io.EOF {
		return errors.New("cannot read verification code")
	}
	code = asciiDigits(strings.TrimSpace(code))
	if !codePattern.MatchString(code) {
		return errors.New("a five-digit code is required on stdin")
	}
	request := &pb.VerifyPhoneAuthRequest{ChallengeId: pending.Challenge, Code: code, BrowserBinding: pending.Binding, ClientIp: "operator-acceptance"}
	session, err := s.VerifyPhoneAuth(ctx, request)
	if err != nil {
		return err
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_, _ = s.RevokeSession(context.WithValue(cleanup, clientKey{}, app), &pb.RevokeSessionRequest{Token: session.Token})
	}()
	if _, err = s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token}); err != nil {
		return errors.New("live session validation failed")
	}
	if _, err = s.VerifyPhoneAuth(ctx, request); status.Code(err) != codes.Unauthenticated {
		return errors.New("OTP replay was not rejected")
	}
	if _, err = s.RevokeSession(ctx, &pb.RevokeSessionRequest{Token: session.Token}); err != nil {
		return errors.New("session revocation failed")
	}
	if _, err = s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token}); status.Code(err) != codes.Unauthenticated {
		return errors.New("revoked session was accepted")
	}
	receipt, err := os.OpenFile(path+".verified.json", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return errors.New("cannot create unique acceptance receipt")
	}
	defer receipt.Close()
	if err = json.NewEncoder(receipt).Encode(map[string]any{"application": app, "verified_at": time.Now().UTC(), "live_sms_verified": true, "otp_replay_rejected": true, "session_revoked": true}); err != nil {
		return errors.New("cannot save acceptance receipt")
	}
	_ = os.Remove(path)
	_, _ = io.WriteString(output, "PASS: real SMS code verified, live session validated, OTP replay rejected, session revoked. No session token is printed.\n")
	return nil
}
