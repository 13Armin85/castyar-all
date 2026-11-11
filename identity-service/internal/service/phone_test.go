package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"github.com/google/uuid"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type capturedSMS struct {
	mu    sync.Mutex
	codes map[string]string
	fail  bool
}

func (s *capturedSMS) Send(_ context.Context, phone, code string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail {
		return io.ErrUnexpectedEOF
	}
	s.codes[phone] = code
	return nil
}
func (s *capturedSMS) code(phone string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.codes[phone]
}
func TestPhoneNormalizationAndHashBinding(t *testing.T) {
	for _, in := range []string{"۰۹۱۲۳۴۵۶۷۸۹", "٠٩١٢٣٤٥٦٧٨٩", "09123456789", "+989123456789"} {
		out, err := normalizePhone(in)
		if err != nil || out != "+989123456789" {
			t.Fatal("phone normalization failed")
		}
	}
	for _, in := range []string{"+12025550100", "+98912invalid", "+9891234567891", "09 123456789"} {
		if _, err := normalizePhone(in); err == nil {
			t.Fatal("invalid phone accepted")
		}
	}
	secret := privateSecret(strings.Repeat("s", 32))
	hash := otpHash(secret, "castyar", "challenge", "browser", "00123")
	for _, other := range []string{otpHash(secret, "other", "challenge", "browser", "00123"), otpHash(secret, "castyar", "other", "browser", "00123"), otpHash(secret, "castyar", "challenge", "other", "00123"), otpHash(secret, "castyar", "challenge", "browser", "123")} {
		if hash == other {
			t.Fatal("OTP hash lost binding or leading zeros")
		}
	}
}

// These tests require disposable PostgreSQL and Redis, never production data.
// See PHONE_AUTH.md for the isolated fixture commands.
func TestPhoneDatabaseLifecycle(t *testing.T) {
	dsn, addr := os.Getenv("PHONE_TEST_DATABASE_URL"), os.Getenv("PHONE_TEST_REDIS_ADDR")
	if dsn == "" || addr == "" {
		t.Skip("set isolated PHONE_TEST_DATABASE_URL and PHONE_TEST_REDIS_ADDR")
	}
	if !strings.Contains(dsn, "/phone_auth_test") {
		t.Fatal("refusing non-test database")
	}
	ctx := context.Background()
	app := "phone-test-" + uuid.NewString()
	cfg := Config{DatabaseURL: dsn, RedisAddr: addr, ClientTokens: map[string]string{app: strings.Repeat("a", 40), app + "-other": strings.Repeat("b", 40)}, SessionTTL: time.Hour, PhoneOnly: true, SMSKey: privateSecret(strings.Repeat("k", 32)), OTPSecret: privateSecret(strings.Repeat("h", 32))}
	s, err := Open(ctx, cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	sms := &capturedSMS{codes: map[string]string{}}
	s.sms = sms
	ctx = context.WithValue(ctx, clientKey{}, app)
	binding := strings.Repeat("a", 64)
	otherCtx := context.WithValue(ctx, clientKey{}, app+"-other")
	// Unique Iranian-shaped test numbers; fake sender never touches the network.
	suffix := time.Now().UnixNano() % 1000000000
	phone := fmtPhone(suffix)
	start := func(p string) *pb.PhoneChallenge {
		t.Helper()
		r, err := s.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: p, Purpose: "registration", FirstName: "Test", LastName: "User", BrowserBinding: binding, ClientIp: "192.0.2.10"})
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	verify := func(c *pb.PhoneChallenge, code, b string, where context.Context) (*pb.Session, error) {
		return s.VerifyPhoneAuth(where, &pb.VerifyPhoneAuthRequest{ChallengeId: c.ChallengeId, Code: code, BrowserBinding: b, ClientIp: "192.0.2.10"})
	}
	challenge := start(phone)
	code := sms.code(phone)
	if len(code) != 5 {
		t.Fatal("no five digit code delivered to fake sender")
	}
	var count int
	if err = s.DB.QueryRow(ctx, "SELECT count(*) FROM users WHERE phone=$1", phone).Scan(&count); err != nil || count != 0 {
		t.Fatal("account created before verification", err)
	}
	var storedHash string
	if err = s.DB.QueryRow(ctx, "SELECT code_hash FROM phone_challenges WHERE id=$1", challenge.ChallengeId).Scan(&storedHash); err != nil {
		t.Fatal(err)
	}
	simple := sha256.Sum256([]byte(code))
	if storedHash == code || storedHash == hex.EncodeToString(simple[:]) {
		t.Fatal("OTP is plaintext or brute-forceable without server secret")
	}
	for _, attempt := range []struct {
		ctx     context.Context
		binding string
	}{{otherCtx, binding}, {ctx, strings.Repeat("b", 64)}} {
		if _, err = verify(challenge, code, attempt.binding, attempt.ctx); status.Code(err) != codes.Unauthenticated {
			t.Fatal("cross-app/browser accepted", err)
		}
	}
	var successes int
	var mu sync.Mutex
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := verify(challenge, code, binding, ctx); err == nil {
				mu.Lock()
				successes++
				mu.Unlock()
			} else if status.Code(err) != codes.Unauthenticated {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if successes != 1 {
		t.Fatal("verification replay was not atomic", successes)
	}
	var userID string
	if err = s.DB.QueryRow(ctx, "SELECT id::text FROM users WHERE phone=$1", phone).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Register(ctx, &pb.RegisterRequest{}); status.Code(err) != codes.PermissionDenied {
		t.Fatal("password registration still enabled")
	}
	if _, err = s.Authenticate(ctx, &pb.AuthenticateRequest{}); status.Code(err) != codes.PermissionDenied {
		t.Fatal("password login still enabled")
	}
	// Cooldown reserves the phone globally, including other applications.
	if _, err = s.StartPhoneAuth(otherCtx, &pb.StartPhoneAuthRequest{Phone: phone, Purpose: "login", BrowserBinding: binding}); status.Code(err) != codes.ResourceExhausted {
		t.Fatal("global phone cooldown bypassed", err)
	}
	// A fresh login preserves the UUID and authorizes avatar/business RPCs using
	// the same random, hashed, consumer-scoped session format as existing users.
	for _, d := range []string{"phone-minute:", "phone-quarter:", "phone-day:"} {
		hash := sha256.Sum256([]byte(d + phone))
		if err = s.Redis.Del(ctx, "identity:otp:"+hex.EncodeToString(hash[:])).Err(); err != nil {
			t.Fatal(err)
		}
	}
	login, err := s.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: phone, Purpose: "login", BrowserBinding: binding, ClientIp: "192.0.2.10"})
	if err != nil {
		t.Fatal(err)
	}
	session, err := verify(login, sms.code(phone), binding, ctx)
	if err != nil {
		t.Fatal(err)
	}
	if session.User.Id != userID || session.User.Phone != phone {
		t.Fatal("identity UUID changed")
	}
	if _, err = s.ValidateSession(otherCtx, &pb.ValidateSessionRequest{Token: session.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatal("session crossed applications")
	}
	if _, err = s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.RevokeSession(ctx, &pb.RevokeSessionRequest{Token: session.Token}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatal("revoked session accepted")
	}
	// Five bad attempts consume the entire guessing budget, even with the right
	// code afterwards. Expired challenges also cannot provision accounts.
	c := start(fmtPhone(suffix + 1))
	right := sms.code(fmtPhone(suffix + 1))
	wrong := "00000"
	if right == wrong {
		wrong = "00001"
	}
	for i := 0; i < 5; i++ {
		if _, err = verify(c, wrong, binding, ctx); status.Code(err) != codes.Unauthenticated {
			t.Fatal(err)
		}
	}
	if _, err = verify(c, right, binding, ctx); status.Code(err) != codes.Unauthenticated {
		t.Fatal("attempt cap bypassed")
	}
	expiredPhone := fmtPhone(suffix + 2)
	expired := start(expiredPhone)
	if _, err = s.DB.Exec(ctx, "UPDATE phone_challenges SET expires_at=now()-interval '1 second' WHERE id=$1", expired.ChallengeId); err != nil {
		t.Fatal(err)
	}
	if _, err = verify(expired, sms.code(expiredPhone), binding, ctx); status.Code(err) != codes.Unauthenticated {
		t.Fatal("expired code accepted")
	}
	// Replacing a challenge invalidates only the same app/browser flow.
	nextPhone := fmtPhone(suffix + 3)
	next, err := s.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: nextPhone, Purpose: "registration", FirstName: "Test", LastName: "User", BrowserBinding: binding, ClientIp: "192.0.2.10", PreviousChallengeId: expired.ChallengeId})
	if err != nil || next == nil {
		t.Fatal(err)
	}
	// Provider failure must not leave a usable code or silently create a user.
	sms.fail = true
	failedPhone := fmtPhone(suffix + 4)
	if _, err = s.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: failedPhone, Purpose: "registration", FirstName: "Test", LastName: "User", BrowserBinding: binding}); status.Code(err) != codes.Unavailable {
		t.Fatal("SMS failure accepted", err)
	}
	if err = s.DB.QueryRow(ctx, "SELECT count(*) FROM phone_challenges WHERE phone=$1 AND delivered", failedPhone).Scan(&count); err != nil || count != 0 {
		t.Fatal("failed SMS left ready challenge")
	}
	// Legacy linking requires both an existing live session and control of the
	// new phone; it keeps the original UUID rather than merging by name/email.
	sms.fail = false
	legacyID := uuid.NewString()
	if _, err = s.DB.Exec(ctx, "INSERT INTO users(id,email,first_name,last_name) VALUES($1,$2,'Legacy','Owner')", legacyID, legacyID+"@example.test"); err != nil {
		t.Fatal(err)
	}
	legacyUser, err := s.GetUser(ctx, &pb.GetUserRequest{Id: legacyID})
	if err != nil {
		t.Fatal(err)
	}
	legacy, err := s.session(ctx, s.DB, legacyUser)
	if err != nil {
		t.Fatal(err)
	}
	linkPhone := fmtPhone(suffix + 5)
	if _, err = s.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: linkPhone, Purpose: "link", BrowserBinding: binding}); status.Code(err) != codes.Unauthenticated {
		t.Fatal("link accepted without existing login")
	}
	link, err := s.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: linkPhone, Purpose: "link", BrowserBinding: binding, SessionToken: legacy.Token, ClientIp: "192.0.2.11"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = verify(link, sms.code(linkPhone), binding, ctx); status.Code(err) != codes.Unauthenticated {
		t.Fatal("link verification accepted without session proof")
	}
	linked, err := s.VerifyPhoneAuth(ctx, &pb.VerifyPhoneAuthRequest{ChallengeId: link.ChallengeId, Code: sms.code(linkPhone), BrowserBinding: binding, SessionToken: legacy.Token, ClientIp: "192.0.2.11"})
	if err != nil {
		t.Fatal(err)
	}
	if linked.User.Id != legacyID || linked.User.Phone != linkPhone || linked.User.Email != legacyID+"@example.test" {
		t.Fatal("link changed existing account identity")
	}
}
func fmtPhone(n int64) string { return "+989" + fmt.Sprintf("%09d", n%1000000000) }

func TestPhoneOperatorAcceptance(t *testing.T) {
	dsn, addr := os.Getenv("PHONE_TEST_DATABASE_URL"), os.Getenv("PHONE_TEST_REDIS_ADDR")
	if dsn == "" || addr == "" {
		t.Skip("set isolated phone test infrastructure")
	}
	if !strings.Contains(dsn, "/phone_auth_test") {
		t.Fatal("refusing non-test database")
	}
	app := "phone-cli-" + uuid.NewString()
	cfg := Config{DatabaseURL: dsn, RedisAddr: addr, ClientTokens: map[string]string{app: strings.Repeat("a", 40)}, SessionTTL: time.Hour, SMSKey: privateSecret(strings.Repeat("k", 32)), OTPSecret: privateSecret(strings.Repeat("h", 32)), SMSTemplate: 284160, SMSParameter: "CODE"}
	code := ""
	original := http.DefaultTransport
	defer func() { http.DefaultTransport = original }()
	http.DefaultTransport = transportFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.String() != "https://api.sms.ir/v1/send/verify" {
			t.Fatal("unexpected external HTTP request")
		}
		var body struct {
			Parameters []struct{ Value string } `json:"parameters"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.Parameters) != 1 {
			t.Fatal("SMS test transport body invalid")
		}
		code = body.Parameters[0].Value
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(`{"status":1}`))}, nil
	})
	state := filepath.Join(t.TempDir(), "challenge.json")
	var out bytes.Buffer
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	if err := PhoneAcceptance(ctx, cfg, logger, "phone-start", app, fmtPhone(time.Now().UnixNano()%1000000000), "registration", state, strings.NewReader(""), &out); err != nil {
		t.Fatal(err)
	}
	if len(code) != 5 {
		t.Fatal("operator test did not request an OTP")
	}
	if err := PhoneAcceptance(ctx, cfg, logger, "phone-verify", app, "", "", state, strings.NewReader(code+"\n"), &out); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(state + ".verified.json")
	if err != nil {
		t.Fatal(err)
	}
	var receipt map[string]any
	if json.Unmarshal(raw, &receipt) != nil || receipt["application"] != app || receipt["live_sms_verified"] != true || receipt["otp_replay_rejected"] != true || receipt["session_revoked"] != true {
		t.Fatal("acceptance receipt invalid")
	}
	if strings.Contains(out.String(), code) || strings.Contains(out.String(), "token=") {
		t.Fatal("operator output exposed authentication material")
	}
	if _, err = os.Stat(state); !os.IsNotExist(err) {
		t.Fatal("consumed operator challenge retained")
	}
}
