package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestMissingRateLimiterFailsClosed(t *testing.T) {
	app := &Application{}
	reached := false
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true; w.WriteHeader(204) })
	for _, method := range []string{"POST", "PUT", "PATCH", "DELETE"} {
		reached = false
		w := httptest.NewRecorder()
		app.limitMutations(next).ServeHTTP(w, httptest.NewRequest(method, "/specialties", nil))
		if w.Code != 503 || reached {
			t.Fatal("missing limiter bypassed", method, w.Code)
		}
	}
	for _, path := range []string{"/catalog/categories", "/catalog/categories/tree", "/catalog/categories/10001/path", "/public/membership"} {
		w := httptest.NewRecorder()
		app.Routes().ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 503 {
			t.Fatal("unmetered database route", path, w.Code)
		}
	}
}

func TestSensitiveRoutesRejectForgedIdentity(t *testing.T) {
	app := &Application{}
	for _, path := range []string{"/me", "/specialties", "/projects", "/calls", "/media/1", "/avatar/1", "/site/publication"} {
		r := httptest.NewRequest("GET", path, nil)
		r.Header.Set("X-User-ID", "1")
		r.Header.Set("X-Forwarded-User", "admin")
		r.AddCookie(&http.Cookie{Name: "castyar_active_profile", Value: "1"})
		w := httptest.NewRecorder()
		app.Routes().ServeHTTP(w, r)
		if w.Code != 401 {
			t.Fatal("forged identity accepted", path, w.Code)
		}
	}
}

func TestAPIDeadlinePropagation(t *testing.T) {
	for _, tc := range []struct {
		method, path string
		budget       time.Duration
	}{{"GET", "/projects", 30 * time.Second}, {"POST", "/specialties", 45 * time.Second}, {"POST", "/media", 90 * time.Second}, {"GET", "/public/media/1", 90 * time.Second}} {
		r := httptest.NewRequest(tc.method, tc.path, nil)
		var deadline time.Time
		var bounded context.Context
		requestDeadline(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			bounded = r.Context()
			var ok bool
			deadline, ok = bounded.Deadline()
			if !ok {
				t.Fatal("missing request deadline")
			}
		})).ServeHTTP(httptest.NewRecorder(), r)
		if remaining := time.Until(deadline); remaining > tc.budget || remaining < tc.budget-time.Second {
			t.Fatal("unexpected request budget", tc, remaining)
		}
		if bounded.Err() != context.Canceled {
			t.Fatal("request context leaked after handler")
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	r := httptest.NewRequest("GET", "/projects", nil).WithContext(ctx)
	requestDeadline(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		d, _ := r.Context().Deadline()
		if time.Until(d) > time.Second {
			t.Fatal("caller deadline was extended")
		}
	})).ServeHTTP(httptest.NewRecorder(), r)
}

func TestTrustedProxyCannotBeSpoofed(t *testing.T) {
	app := &Application{proxyToken: strings.Repeat("s", 32)}
	r := httptest.NewRequestWithContext(context.Background(), "POST", "http://example.test/auth/login", nil)
	r.RemoteAddr = "192.0.2.5:1234"
	r.Header.Set("X-Real-IP", "203.0.113.7")
	r.Header.Set("X-Castyar-Client-IP", "203.0.113.7")
	for _, token := range []string{"", "wrong", strings.Repeat("s", 32)} {
		r.Header.Set("X-Castyar-Proxy-Token", token)
		want := "192.0.2.5"
		if token == app.proxyToken {
			want = "203.0.113.7"
		}
		if got := app.clientIP(r); got != want {
			t.Fatalf("proxy trust: got %s want %s", got, want)
		}
	}
	r.Header.Set("X-Castyar-Client-IP", "invalid, attacker")
	if app.clientIP(r) != "192.0.2.5" {
		t.Fatal("invalid client IP trusted")
	}
}

func TestUploadsRejectedBeforeReadingWhenSaturated(t *testing.T) {
	app := &Application{uploadSlots: make(chan struct{}, 2)}
	app.uploadSlots <- struct{}{}
	app.uploadSlots <- struct{}{}
	reached := false
	h := app.limitUploads(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true; w.WriteHeader(204) }))
	for _, path := range []string{"/media", "/avatar", "/api/v1/media", "/api/v1/avatar"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequestWithContext(context.Background(), "POST", "http://example.test"+path, nil))
		if w.Code != 429 || reached || w.Header().Get("Retry-After") == "" {
			t.Fatal("upload limit bypassed", path, w.Code)
		}
	}
	<-app.uploadSlots
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequestWithContext(context.Background(), "POST", "http://example.test/media", nil))
	if w.Code != 204 || len(app.uploadSlots) != 1 {
		t.Fatal("upload slot leaked")
	}
}

func TestMediaRangeBounds(t *testing.T) {
	for _, value := range []string{"bytes=0-0", "bytes=9-", "bytes=-2", "bytes=0-100", "bytes=-100"} {
		if !validMediaRange(value, 10) {
			t.Fatal("valid range rejected", value)
		}
	}
	for _, value := range []string{"bytes=10-", "bytes=-0", "bytes=-", "bytes=2-1", "bytes=1-2,4-5", "bytes=abc-", "bytes=0-9223372036854775808", "invalid=0-1", "bytes=+1-2", "bytes=0-+5"} {
		if validMediaRange(value, 10) {
			t.Fatal("invalid range accepted", value)
		}
	}
}
