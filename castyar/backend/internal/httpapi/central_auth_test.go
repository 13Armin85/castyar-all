package httpapi

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"castyar/backend/internal/config"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/sharedauth"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func TestCentralVaultAndCSRF(t *testing.T) {
	a := &Application{secure: true}
	if err := a.EnableCentralAuth(nil, "castyar", config.Secret(strings.Repeat("01", 32))); err != nil {
		t.Fatal(err)
	}
	pair := sharedauth.TokenPair{AccessToken: "test-private-access", RefreshToken: "test-private-refresh"}
	raw, err := a.sealPair(pair, "binding-one")
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("test-private")) {
		t.Fatal("tokens were not encrypted")
	}
	if _, err = a.openPair(raw, "binding-two"); err == nil {
		t.Fatal("vault allowed a different browser binding")
	}
	raw[15] ^= 1
	if _, err = a.openPair(raw, "binding-one"); err == nil {
		t.Fatal("modified ciphertext was accepted")
	}
	token := strings.Repeat("a", 64)
	for _, tc := range []struct {
		origin, csrf string
		want         int
	}{{"https://app.test", browserBinding(token), 204}, {"https://evil.test", browserBinding(token), 403}, {"https://app.test", "", 403}, {"http://app.test", browserBinding(token), 403}} {
		r := httptest.NewRequest("POST", "https://app.test/auth/logout", nil)
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-Castyar-CSRF", tc.csrf)
		r.AddCookie(&http.Cookie{Name: "castyar_otp", Value: token})
		w := httptest.NewRecorder()
		a.centralCSRF(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })).ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Fatalf("CSRF status %d wanted %d", w.Code, tc.want)
		}
	}
}

// This test uses ONLY disposable infrastructure and a private in-process fake
// identity server. It never sends SMS or contacts the production provider.
func TestCentralBrowserDatabaseLifecycle(t *testing.T) {
	dsn, addr := os.Getenv("CENTRAL_TEST_DATABASE_URL"), os.Getenv("CENTRAL_TEST_REDIS_ADDR")
	if dsn == "" || addr == "" {
		t.Skip("set disposable CENTRAL_TEST_DATABASE_URL and CENTRAL_TEST_REDIS_ADDR")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "central_auth_test" {
		t.Fatal("requires disposable central_auth_test database")
	}
	migrator, err := database.NewMigrator(db, "../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	_ = migrator.Close()
	cache := redis.NewClient(&redis.Options{Addr: addr})
	defer cache.Close()
	userID, sessionID, challengeID := uuid.NewString(), uuid.NewString(), uuid.NewString()
	var unavailable, revoked atomic.Bool
	var refreshes atomic.Int32
	user := sharedauth.User{ID: userID, Name: "Central Test", Phone: "+989123456789", Status: "USER_STATUS_ACTIVE"}
	pair := sharedauth.TokenPair{User: user, AppID: "castyar", SessionID: sessionID, AccessToken: "fake-private-access", RefreshToken: "fake-private-refresh", ExpiresAt: time.Now().Add(time.Minute)}
	provider := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-App-ID") != "castyar" || r.Header.Get("X-App-Key") != "fake-app-secret" {
			w.WriteHeader(403)
			return
		}
		if unavailable.Load() {
			w.WriteHeader(503)
			return
		}
		switch r.URL.Path {
		case "/auth/login/start":
			json.NewEncoder(w).Encode(sharedauth.Challenge{ID: challengeID, ExpiresAt: time.Now().Add(time.Minute), ResendAfterSeconds: 30})
		case "/auth/login/verify":
			var in map[string]string
			json.NewDecoder(r.Body).Decode(&in)
			if in["code"] != "00123" || in["challenge_id"] != challengeID {
				w.WriteHeader(401)
				return
			}
			json.NewEncoder(w).Encode(pair)
		case "/auth/session/validate":
			if revoked.Load() {
				w.WriteHeader(401)
				return
			}
			json.NewEncoder(w).Encode(sharedauth.Validation{User: user, Session: sharedauth.Session{ID: sessionID, AppID: "castyar", ExpiresAt: time.Now().Add(time.Hour)}})
		case "/auth/session/refresh":
			refreshes.Add(1)
			json.NewEncoder(w).Encode(pair)
		case "/auth/sessions/list":
			json.NewEncoder(w).Encode(sharedauth.SessionPage{Sessions: []sharedauth.Session{{ID: sessionID, AppID: "castyar", Current: true}}})
		case "/auth/sessions/revoke":
			revoked.Store(true)
			w.Write([]byte(`{}`))
		case "/auth/logout":
			revoked.Store(true)
			w.Write([]byte(`{}`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer provider.Close()
	roots := x509.NewCertPool()
	roots.AddCert(provider.Certificate())
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.TLSClientConfig = provider.Client().Transport.(*http.Transport).TLSClientConfig.Clone()
	transport.TLSClientConfig.RootCAs = roots
	old := http.DefaultTransport
	http.DefaultTransport = transport
	client, err := sharedauth.New(sharedauth.Config{BaseURL: provider.URL + "/auth", AppID: "castyar", AppKey: "fake-app-secret"})
	http.DefaultTransport = old
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	app := NewApplication(db, cache, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	if err = app.EnableCentralAuth(client, "castyar", config.Secret(strings.Repeat("02", 32))); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(app.Routes())
	defer server.Close()
	jar, _ := cookiejar.New(nil)
	browser := &http.Client{Jar: jar, Timeout: 10 * time.Second}
	csrf := ""
	call := func(method, path, body string, want int) map[string]any {
		t.Helper()
		r, _ := http.NewRequest(method, server.URL+path, strings.NewReader(body))
		r.Header.Set("Origin", server.URL)
		r.Header.Set("X-Requested-With", "Castyar")
		r.Header.Set("X-Castyar-CSRF", csrf)
		r.Header.Set("Content-Type", "application/json")
		res, e := browser.Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		var out map[string]any
		json.NewDecoder(res.Body).Decode(&out)
		if res.StatusCode != want {
			t.Fatalf("%s %s: status %d want %d body %v", method, path, res.StatusCode, want, out)
		}
		return out
	}
	cfg := call("GET", "/auth/config", "", 200)
	csrf = cfg["csrfToken"].(string)
	if cfg["allowPassword"] != false {
		t.Fatal("password access enabled")
	}
	call("POST", "/auth/login", `{}`, 403)
	call("POST", "/auth/phone/start", `{"phone":"09123456789","purpose":"login","first":"","last":""}`, 200)
	call("POST", "/auth/phone/start", `{"phone":"09123456789","purpose":"login","first":"","last":""}`, 429)
	call("POST", "/auth/phone/verify", `{"code":"99999"}`, 401)
	call("POST", "/auth/phone/verify", `{"code":"۰۰۱۲۳"}`, 200)
	call("GET", "/auth/session", "", 200)
	unavailable.Store(true)
	call("GET", "/auth/session", "", 503)
	unavailable.Store(false)
	call("GET", "/auth/session", "", 200)
	call("POST", "/auth/refresh", `{}`, 200)
	if refreshes.Load() != 1 {
		t.Fatal("refresh retried")
	}
	call("POST", "/auth/sessions/list", `{"page_token":""}`, 200)
	call("POST", "/auth/sessions/revoke", `{"session_id":"`+sessionID+`"}`, 200)
	call("GET", "/auth/session", "", 401)
	call("POST", "/auth/logout", `{}`, 200)
	var encrypted []byte
	// A separate persisted refresh claim simulates a process crash. It must never
	// replay the refresh token after its result became ambiguous.
	crashedToken := strings.Repeat("b", 64)
	hash := browserBinding(crashedToken)
	encrypted, err = app.sealPair(pair, hash)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, "INSERT INTO central_browser_sessions(token_hash,central_user_id,session_id,application_id,encrypted_tokens,expires_at,refresh_state,refresh_started_at) VALUES($1,$2,$3,'castyar',$4,now()+interval '1 hour','running',now()-interval '1 minute')", hash, userID, sessionID, encrypted)
	if err != nil {
		t.Fatal(err)
	}
	crashedRequest := httptest.NewRequest("GET", "https://app.test/auth/session", nil)
	crashedRequest.AddCookie(&http.Cookie{Name: "castyar_session", Value: crashedToken})
	if _, err = app.loadCentralSession(ctx, crashedRequest); sharedauth.Status(err) != 401 {
		t.Fatal("crashed refresh did not require reauthentication")
	}
	if refreshes.Load() != 1 {
		t.Fatal("crashed refresh was replayed")
	}
	// Switching an owned profile must not reset the authenticated account budget.
	budgetOwner := time.Now().UnixMicro()
	for _, tc := range []struct {
		key        string
		limit      int
		middleware func(http.Handler) http.Handler
		method     string
	}{
		{fmt.Sprintf("castyar:member-lookups:%d", budgetOwner), 30, app.limitMemberLookups, "GET"},
		{fmt.Sprintf("castyar:writes:%d", budgetOwner), 120, app.limitMutations, "POST"},
	} {
		if err := cache.Set(ctx, tc.key, tc.limit, time.Minute).Err(); err != nil {
			t.Fatal(err)
		}
		reached := false
		h := tc.middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true; w.WriteHeader(204) }))
		for _, selected := range []int64{budgetOwner + 1, budgetOwner + 2} {
			r := httptest.NewRequest(tc.method, "/members/test", nil)
			r = r.WithContext(context.WithValue(context.WithValue(r.Context(), userKey{}, selected), ownerProfileKey{}, budgetOwner))
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != 429 || reached {
				t.Fatal("owned profile switch bypassed account budget", tc.key, w.Code)
			}
		}
	}
}
