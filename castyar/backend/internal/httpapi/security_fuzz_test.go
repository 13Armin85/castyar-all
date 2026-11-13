package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"castyar/backend/internal/config"
)

// Bounded fuzz targets for attacker-controlled parsers and authenticated vault
// records. They use no network, database, SMS or production credentials.
func FuzzMediaRange(f *testing.F) {
	for _, seed := range []string{"bytes=0-9", "bytes=-1", "bytes=0-9223372036854775808", "bytes=1-2,4-5", "bytes=-0", "bytes=+1-2"} {
		f.Add(seed, int64(10))
	}
	f.Fuzz(func(t *testing.T, value string, size int64) {
		if len(value) > 1024 {
			return
		}
		if validMediaRange(value, size) && (size <= 0 || !strings.HasPrefix(value, "bytes=") || strings.ContainsAny(value, ",+ \t\r\n")) {
			t.Fatal("unsafe byte range accepted")
		}
	})
}

func FuzzCentralVaultRejectsUntrustedRecords(f *testing.F) {
	app := &Application{}
	if err := app.EnableCentralAuth(nil, "castyar", config.Secret(strings.Repeat("03", 32))); err != nil {
		f.Fatal(err)
	}
	f.Add([]byte{})
	f.Add([]byte("invalid encrypted session"))
	f.Add(make([]byte, 64))
	f.Fuzz(func(t *testing.T, data []byte) {
		if len(data) > 8192 {
			return
		}
		if _, err := app.openPair(data, "untrusted-record-binding"); err == nil {
			t.Fatal("unauthenticated vault record accepted")
		}
	})
}

func FuzzCentralCSRF(f *testing.F) {
	app := &Application{secure: true}
	if err := app.EnableCentralAuth(nil, "castyar", config.Secret(strings.Repeat("04", 32))); err != nil {
		f.Fatal(err)
	}
	token := strings.Repeat("a", 64)
	for _, seed := range []string{"", "null", "https://evil.test", "http://app.test", "https://app.test", "https://app.test.evil.test"} {
		f.Add(seed, "wrong-csrf")
	}
	f.Fuzz(func(t *testing.T, origin, csrf string) {
		if len(origin)+len(csrf) > 4096 {
			return
		}
		r := httptest.NewRequest("POST", "https://app.test/auth/logout", nil)
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Castyar-CSRF", csrf)
		r.AddCookie(&http.Cookie{Name: "castyar_otp", Value: token})
		w := httptest.NewRecorder()
		app.centralCSRF(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })).ServeHTTP(w, r)
		if csrf != browserBinding(token) && w.Code != http.StatusForbidden {
			t.Fatal("incorrect CSRF token accepted")
		}
	})
}
