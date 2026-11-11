package service

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"strings"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

var phonePattern = regexp.MustCompile(`^\+989[0-9]{9}$`)
var bindingPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)
var codePattern = regexp.MustCompile(`^[0-9]{5}$`)

func (s *Service) cleanPhoneChallenges(ctx context.Context) {
	timer := time.NewTicker(10 * time.Minute)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			cleanup, cancel := context.WithTimeout(ctx, 5*time.Second)
			_, err := s.DB.Exec(cleanup, `DELETE FROM phone_challenges WHERE id IN (SELECT id FROM phone_challenges WHERE expires_at < now()-interval '1 day' ORDER BY expires_at LIMIT 1000)`)
			cancel()
			if err != nil && ctx.Err() == nil {
				s.logger.Warn("expired phone challenge cleanup failed")
			}
		}
	}
}

func asciiDigits(value string) string {
	return strings.Map(func(r rune) rune {
		if r >= '۰' && r <= '۹' {
			return '0' + r - '۰'
		}
		if r >= '٠' && r <= '٩' {
			return '0' + r - '٠'
		}
		return r
	}, value)
}
func normalizePhone(value string) (string, error) {
	value = asciiDigits(strings.TrimSpace(value))
	if strings.HasPrefix(value, "09") {
		value = "+98" + value[1:]
	}
	if !phonePattern.MatchString(value) {
		return "", status.Error(codes.InvalidArgument, "a valid Iranian mobile number is required")
	}
	return value, nil
}
func otpHash(secret privateSecret, app, id, binding, code string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "%s\x00%s\x00%s\x00%s", app, id, binding, code)
	return hex.EncodeToString(mac.Sum(nil))
}
func (s *Service) phoneLimit(ctx context.Context, phone, ip string) error {
	// Global phone limits span applications. All budgets are reserved atomically;
	// cooldowns are not extended by rejected requests. Redis failure fails closed.
	dimensions := []string{"phone-minute:" + phone, "phone-quarter:" + phone, "phone-day:" + phone, "ip-quarter:" + clientID(ctx) + ":" + ip, "app-hour:" + clientID(ctx)}
	keys := make([]string, len(dimensions))
	for i, d := range dimensions {
		h := sha256.Sum256([]byte(d))
		keys[i] = "identity:otp:" + hex.EncodeToString(h[:])
	}
	denied, err := s.Redis.Eval(ctx, `for i,k in ipairs(KEYS) do if tonumber(redis.call('GET',k) or '0')>=tonumber(ARGV[2*i-1]) then return 1 end end; for i,k in ipairs(KEYS) do local n=redis.call('INCR',k);if n==1 then redis.call('EXPIRE',k,ARGV[2*i]) end end;return 0`, keys, 1, 60, 3, 900, 10, 86400, 20, 900, 300, 3600).Int()
	if err != nil {
		return s.internal(err)
	}
	if denied != 0 {
		return status.Error(codes.ResourceExhausted, "too many SMS requests; try later")
	}
	return nil
}

func (s *Service) StartPhoneAuth(ctx context.Context, r *pb.StartPhoneAuthRequest) (*pb.PhoneChallenge, error) {
	phone, err := normalizePhone(r.Phone)
	first, last := strings.TrimSpace(r.FirstName), strings.TrimSpace(r.LastName)
	if err != nil {
		return nil, err
	}
	if !bindingPattern.MatchString(r.BrowserBinding) || len(r.ClientIp) > 200 || (r.Purpose != "login" && r.Purpose != "registration" && r.Purpose != "link") || len(first) > 200 || len(last) > 200 || r.Purpose == "registration" && (first == "" || last == "") {
		return nil, status.Error(codes.InvalidArgument, "invalid phone authentication input")
	}
	if r.PreviousChallengeId != "" {
		if _, err := uuid.Parse(r.PreviousChallengeId); err != nil {
			return nil, status.Error(codes.InvalidArgument, "invalid previous challenge")
		}
	}
	if s.cfg.SMSKey == "" || s.cfg.OTPSecret == "" || s.sms == nil {
		return nil, status.Error(codes.Unavailable, "SMS provider is not configured")
	}
	var target *string
	if r.Purpose == "link" {
		user, err := s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: r.SessionToken})
		if err != nil {
			return nil, err
		}
		if user.Phone != "" {
			return nil, status.Error(codes.FailedPrecondition, "this user already has a verified phone")
		}
		target = &user.Id
		first, last = user.FirstName, user.LastName
	}
	if err = s.phoneLimit(ctx, phone, r.ClientIp); err != nil {
		return nil, err
	}
	var exists, active bool
	if err = s.DB.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE phone=$1),EXISTS(SELECT 1 FROM users WHERE phone=$1 AND active)", phone).Scan(&exists, &active); err != nil {
		return nil, s.internal(err)
	}
	eligible := (r.Purpose == "registration" || r.Purpose == "link") && !exists || r.Purpose == "login" && active
	n, err := rand.Int(rand.Reader, big.NewInt(100000))
	if err != nil {
		return nil, s.internal(err)
	}
	code := fmt.Sprintf("%05d", n.Int64())
	id := uuid.NewString()
	expiry := time.Now().UTC().Add(5 * time.Minute)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, s.internal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if r.PreviousChallengeId != "" {
		if _, err = tx.Exec(ctx, "UPDATE phone_challenges SET consumed_at=now() WHERE id=$1 AND client_id=$2 AND binding_hash=$3 AND consumed_at IS NULL", r.PreviousChallengeId, clientID(ctx), r.BrowserBinding); err != nil {
			return nil, s.internal(err)
		}
	}
	_, err = tx.Exec(ctx, `INSERT INTO phone_challenges(id,client_id,phone,purpose,first_name,last_name,binding_hash,code_hash,eligible,expires_at,target_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, id, clientID(ctx), phone, r.Purpose, first, last, r.BrowserBinding, otpHash(s.cfg.OTPSecret, clientID(ctx), id, r.BrowserBinding, code), eligible, expiry, target)
	if err != nil {
		return nil, s.internal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, s.internal(err)
	}
	// Nonexistent/ineligible accounts receive the same public challenge shape.
	// No account is created until successful verification inside a transaction.
	if eligible {
		if err = s.sms.Send(ctx, phone, code); err != nil {
			return nil, status.Error(codes.Unavailable, "SMS delivery is unavailable; request a new code later")
		}
		tag, err := s.DB.Exec(ctx, "UPDATE phone_challenges SET delivered=true WHERE id=$1 AND consumed_at IS NULL", id)
		if err != nil {
			return nil, s.internal(err)
		}
		if tag.RowsAffected() != 1 {
			return nil, status.Error(codes.Unavailable, "challenge was replaced")
		}
	}
	return &pb.PhoneChallenge{ChallengeId: id, ExpiresAtUnix: expiry.Unix(), ResendAfterSeconds: 60}, nil
}

func (s *Service) VerifyPhoneAuth(ctx context.Context, r *pb.VerifyPhoneAuthRequest) (*pb.Session, error) {
	rejected := func() (*pb.Session, error) {
		return nil, status.Error(codes.Unauthenticated, "code was rejected or expired")
	}
	code := asciiDigits(r.Code)
	if _, err := uuid.Parse(r.ChallengeId); err != nil {
		return rejected()
	}
	if !codePattern.MatchString(code) || !bindingPattern.MatchString(r.BrowserBinding) || len(r.ClientIp) > 200 {
		return rejected()
	}
	if s.cfg.OTPSecret == "" {
		return nil, status.Error(codes.Unavailable, "phone authentication is not configured")
	}
	// Reuse independent IP/account verification budgets; guessing does not send SMS.
	if err := s.limit(ctx, "otp:"+r.ChallengeId, r.ClientIp); err != nil {
		return nil, err
	}
	// Validate linking proof before acquiring a transaction connection. This
	// avoids pool starvation from nested lookups under challenge row locks.
	proofID := ""
	if r.SessionToken != "" {
		user, err := s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: r.SessionToken})
		if err != nil {
			return rejected()
		}
		proofID = user.Id
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, s.internal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var phone, purpose, first, last, hash, target string
	var attempts int
	var expires time.Time
	var eligible, delivered bool
	err = tx.QueryRow(ctx, `SELECT phone,purpose,first_name,last_name,code_hash,attempts,expires_at,eligible,delivered,COALESCE(target_user_id::text,'') FROM phone_challenges WHERE id=$1 AND client_id=$2 AND binding_hash=$3 AND consumed_at IS NULL FOR UPDATE`, r.ChallengeId, clientID(ctx), r.BrowserBinding).Scan(&phone, &purpose, &first, &last, &hash, &attempts, &expires, &eligible, &delivered, &target)
	if errors.Is(err, pgx.ErrNoRows) {
		return rejected()
	}
	if err != nil {
		return nil, s.internal(err)
	}
	if attempts >= 5 || !expires.After(time.Now()) {
		return rejected()
	}
	if purpose == "link" && (proofID == "" || proofID != target) {
		return rejected()
	}
	if subtle.ConstantTimeCompare([]byte(hash), []byte(otpHash(s.cfg.OTPSecret, clientID(ctx), r.ChallengeId, r.BrowserBinding, code))) != 1 || !eligible || !delivered {
		if _, err = tx.Exec(ctx, "UPDATE phone_challenges SET attempts=attempts+1 WHERE id=$1", r.ChallengeId); err != nil {
			return nil, s.internal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			return nil, s.internal(err)
		}
		return rejected()
	}
	if purpose == "registration" {
		_, err = tx.Exec(ctx, "INSERT INTO users(id,phone,first_name,last_name) VALUES($1,$2,$3,$4)", uuid.NewString(), phone, first, last)
		var pe *pgconn.PgError
		if errors.As(err, &pe) && pe.Code == "23505" {
			return rejected()
		}
		if err != nil {
			return nil, s.internal(err)
		}
	}
	if purpose == "link" {
		tag, err := tx.Exec(ctx, "UPDATE users SET phone=$1,updated_at=now() WHERE id=$2 AND phone IS NULL AND active", phone, target)
		var pe *pgconn.PgError
		if errors.As(err, &pe) && pe.Code == "23505" {
			return rejected()
		}
		if err != nil {
			return nil, s.internal(err)
		}
		if tag.RowsAffected() != 1 {
			return rejected()
		}
	}
	user, err := scanUser(tx.QueryRow(ctx, "SELECT id::text,COALESCE(email,''),first_name,last_name,created_at,COALESCE(phone,'') FROM users WHERE phone=$1 AND active", phone))
	if errors.Is(err, pgx.ErrNoRows) {
		return rejected()
	}
	if err != nil {
		return nil, s.internal(err)
	}
	result, err := s.session(ctx, tx, user)
	if err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, "UPDATE phone_challenges SET consumed_at=now() WHERE id=$1", r.ChallengeId); err != nil {
		return nil, s.internal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, s.internal(err)
	}
	if err = s.attachAvatar(ctx, user); err != nil {
		return nil, err
	}
	return result, nil
}
