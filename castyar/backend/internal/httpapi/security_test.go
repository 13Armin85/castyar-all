package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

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
