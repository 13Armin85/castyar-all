package httpapi

import (
	"net/http"
	"testing"
)

func TestSessionCookieSecurity(t *testing.T) {
	for _, secure := range []bool{false, true} {
		app := &Application{secure: secure}
		for _, maxAge := range []int{3600, -1} {
			cookie := app.sessionCookie("opaque-token", maxAge)
			if cookie.Secure != secure || !cookie.HttpOnly || cookie.SameSite != http.SameSiteLaxMode || cookie.Path != "/" || cookie.MaxAge != maxAge {
				t.Fatalf("incorrect cookie security: %+v", cookie)
			}
		}
	}
}
