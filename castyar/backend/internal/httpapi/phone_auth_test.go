package httpapi

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"castyar/backend/internal/identity"
	pb "castyar/backend/internal/identitypb"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestPhoneConfigBindsOpaqueCookieAndDisablesPasswords(t *testing.T) {
	app := &Application{phoneAuth: true, secure: true}
	handler := app.Routes()
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequestWithContext(context.Background(), "GET", "https://example.test/auth/config", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"mode":"phone"`) {
		t.Fatal("phone mode not advertised")
	}
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != "castyar_otp" || !cookies[0].Secure || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteLaxMode || cookies[0].Domain != "" || !opaquePattern.MatchString(cookies[0].Value) {
		t.Fatal("unsafe OTP cookie")
	}
	if strings.Contains(w.Body.String(), cookies[0].Value) {
		t.Fatal("browser secret exposed to script")
	}
	for _, path := range []string{"/auth/login", "/auth/register"} {
		r := httptest.NewRequestWithContext(context.Background(), "POST", "https://example.test"+path, strings.NewReader(`{}`))
		r.Header.Set("X-Requested-With", "Castyar")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatal("password route accepted", path, w.Code)
		}
	}
	for _, path := range []string{"/auth/phone/start", "/auth/phone/verify"} {
		r := httptest.NewRequestWithContext(context.Background(), "POST", "https://example.test"+path, strings.NewReader(`{}`))
		r.Header.Set("X-Requested-With", "Castyar")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 409 {
			t.Fatal("unbound OTP request accepted", w.Code)
		}
		r = httptest.NewRequestWithContext(context.Background(), "POST", "https://example.test"+path, strings.NewReader(`{}`))
		r.Header.Set("Origin", "https://attacker.test")
		r.Header.Set("X-Requested-With", "Castyar")
		w = httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatal("cross-origin OTP request accepted", w.Code)
		}
	}
}

type passwordFallbackAPI struct {
	pb.IdentityServiceClient
	calls int
}

func (f *passwordFallbackAPI) Authenticate(context.Context, *pb.AuthenticateRequest, ...grpc.CallOption) (*pb.Session, error) {
	f.calls++
	return nil, status.Error(codes.Unavailable, "test provider")
}
func (f *passwordFallbackAPI) Register(context.Context, *pb.RegisterRequest, ...grpc.CallOption) (*pb.Session, error) {
	f.calls++
	return nil, status.Error(codes.Unavailable, "test provider")
}

func TestPhoneUIPreservesPasswordAccess(t *testing.T) {
	fake := &passwordFallbackAPI{}
	app := NewApplication(nil, nil, nil, true, slog.New(slog.NewTextHandler(io.Discard, nil)), &identity.Client{API: fake})
	app.EnablePhoneUI()
	handler := app.Routes()
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "https://example.test/auth/config", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"mode":"phone"`) || !strings.Contains(w.Body.String(), `"allowPassword":true`) {
		t.Fatal("safe phone UI mode not advertised")
	}
	if len(w.Result().Cookies()) != 1 {
		t.Fatal("phone browser binding was not created")
	}
	for _, path := range []string{"/auth/login", "/auth/register"} {
		r := httptest.NewRequest("POST", "https://example.test"+path, strings.NewReader(`{}`))
		r.Header.Set("X-Requested-With", "Castyar")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 503 {
			t.Fatal("password provider path was disabled in phone UI mode", path, w.Code)
		}
	}
	if fake.calls != 2 {
		t.Fatal("password fallback did not reach identity provider")
	}
}
