package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"castyar/backend/internal/identity"
	pb "castyar/backend/internal/identitypb"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type phoneAPI struct {
	pb.IdentityServiceClient
	mu               sync.Mutex
	starts           []*pb.StartPhoneAuthRequest
	verifies         []*pb.VerifyPhoneAuthRequest
	entered, unblock chan struct{}
}

func (f *phoneAPI) StartPhoneAuth(ctx context.Context, r *pb.StartPhoneAuthRequest, _ ...grpc.CallOption) (*pb.PhoneChallenge, error) {
	f.mu.Lock()
	f.starts = append(f.starts, r)
	entered, unblock := f.entered, f.unblock
	f.mu.Unlock()
	if entered != nil {
		close(entered)
		select {
		case <-unblock:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	return &pb.PhoneChallenge{ChallengeId: uuid.NewString(), ExpiresAtUnix: time.Now().Add(5 * time.Minute).Unix(), ResendAfterSeconds: 60}, nil
}
func (f *phoneAPI) VerifyPhoneAuth(ctx context.Context, r *pb.VerifyPhoneAuthRequest, _ ...grpc.CallOption) (*pb.Session, error) {
	f.mu.Lock()
	f.verifies = append(f.verifies, r)
	f.mu.Unlock()
	return nil, status.Error(codes.Unauthenticated, "rejected")
}

func (f *phoneAPI) RevokeSession(context.Context, *pb.RevokeSessionRequest, ...grpc.CallOption) (*pb.Empty, error) {
	return nil, status.Error(codes.Unavailable, "identity unavailable")
}

func TestLogoutClearsBrowserDuringIdentityOutage(t *testing.T) {
	app := NewApplication(nil, nil, nil, true, slog.New(slog.NewTextHandler(io.Discard, nil)), &identity.Client{API: &phoneAPI{}})
	r := httptest.NewRequest("POST", "https://example.test/auth/logout", nil)
	r.Header.Set("X-Requested-With", "Castyar")
	r.AddCookie(&http.Cookie{Name: "castyar_session", Value: strings.Repeat("a", 64)})
	w := httptest.NewRecorder()
	app.Routes().ServeHTTP(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"remoteRevoked":false`) {
		t.Fatal("local logout was blocked by provider outage")
	}
	if len(w.Result().Cookies()) != 2 {
		t.Fatal("logout cookies not cleared")
	}
	for _, cookie := range w.Result().Cookies() {
		if cookie.MaxAge != -1 || cookie.Value != "" || !cookie.HttpOnly || !cookie.Secure {
			t.Fatal("unsafe logout cookie")
		}
	}
}

func TestPhoneBrowserFlowPersistence(t *testing.T) {
	addr := os.Getenv("PHONE_TEST_REDIS_ADDR")
	if addr == "" {
		t.Skip("set disposable PHONE_TEST_REDIS_ADDR")
	}
	cache := redis.NewClient(&redis.Options{Addr: addr})
	defer cache.Close()
	fake := &phoneAPI{}
	app := NewApplication(nil, cache, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), &identity.Client{API: fake})
	app.EnablePhoneAuth()
	server := httptest.NewServer(app.Routes())
	defer server.Close()
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar, Timeout: 5 * time.Second}
	call := func(c *http.Client, method, path, body string, want int) string {
		t.Helper()
		r, _ := http.NewRequest(method, server.URL+path, bytes.NewBufferString(body))
		r.Header.Set("X-Requested-With", "Castyar")
		r.Header.Set("Content-Type", "application/json")
		res, err := c.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("%s: got %d want %d: %s", path, res.StatusCode, want, raw)
		}
		return string(raw)
	}
	call(client, "GET", "/auth/config", "", 200)
	startBody := `{"phone":"۰۹۱۲۳۴۵۶۷۸۹","purpose":"login","first":"","last":""}`
	reply := call(client, "POST", "/auth/phone/start", startBody, 200)
	if strings.Contains(reply, "challenge") || strings.Contains(reply, "binding") {
		t.Fatal("provider flow leaked to browser")
	}
	if len(fake.starts) != 1 || !opaquePattern.MatchString(fake.starts[0].BrowserBinding) {
		t.Fatal("missing server binding")
	}
	call(client, "POST", "/auth/phone/verify", `{"code":"00123"}`, 401)
	if len(fake.verifies) != 1 || fake.verifies[0].Code != "00123" || fake.verifies[0].BrowserBinding != fake.starts[0].BrowserBinding {
		t.Fatal("flow binding or leading zeroes changed")
	}
	originalID := fake.verifies[0].ChallengeId
	call(client, "POST", "/auth/phone/start", startBody, 200)
	if fake.starts[1].PreviousChallengeId != originalID {
		t.Fatal("resend did not replace previous browser challenge")
	}
	call(client, "POST", "/auth/phone/verify", `{"code":"00123","challenge":"attacker-chosen"}`, 400)
	otherJar, _ := cookiejar.New(nil)
	other := &http.Client{Jar: otherJar}
	call(other, "GET", "/auth/config", "", 200)
	call(other, "POST", "/auth/phone/verify", `{"code":"00123"}`, 401)
	if len(fake.verifies) != 1 {
		t.Fatal("other browser reached provider verification")
	}
	// Verify the pending flow is authoritative in shared Redis, not process RAM.
	raw, err := cache.Get(context.Background(), "castyar:otp:flow:"+fake.starts[0].BrowserBinding).Bytes()
	var flow phoneFlow
	if err != nil || json.Unmarshal(raw, &flow) != nil || flow.Challenge == originalID {
		t.Fatal("resend state did not persist", err)
	}
	fake.entered = make(chan struct{})
	fake.unblock = make(chan struct{})
	done := make(chan struct{})
	go func() { defer close(done); call(client, "POST", "/auth/phone/start", startBody, 200) }()
	<-fake.entered
	call(client, "POST", "/auth/phone/start", startBody, 429)
	close(fake.unblock)
	<-done
	// Remove only this test's browser state, never FLUSH the shared cache.
	_ = cache.Del(context.Background(), "castyar:otp:flow:"+fake.starts[0].BrowserBinding).Err()
}
