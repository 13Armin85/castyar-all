package sharedauth

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"castyar/backend/internal/config"
)

const testUser = "59855ee8-a5c9-4284-a312-430c04112ab3"
const testSession = "56c39da3-dc15-4382-b3e6-c3b8303cba59"

func TestNormalizePhoneAndCode(t *testing.T) {
	for _, value := range []string{"۰۹۱۲۳۴۵۶۷۸۹", "٠٩١٢٣٤٥٦٧٨٩", "09123456789", "+989123456789"} {
		if normalized, err := NormalizePhone(value); err != nil || normalized != "+989123456789" {
			t.Fatal(value, normalized, err)
		}
	}
	for _, value := range []string{"", "0912abc6789", "++989123456789", "+98 9123456789", "//attacker.invalid", strings.Repeat("9", 80)} {
		if _, err := NormalizePhone(value); err == nil {
			t.Fatal("invalid phone accepted")
		}
	}
	if ASCIIDigits("۰۰۱۲۳") != "00123" {
		t.Fatal("leading zero was discarded")
	}
}

func TestRegistrationNeedsOnlyPhone(t *testing.T) {
	c := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/auth/registration/start" {
			t.Error("wrong registration route")
		}
		var input map[string]string
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Fatal(err)
		}
		if input["phone"] != "+989123456789" || input["name"] != "کاربر کست‌یار" {
			t.Error("missing phone or default display name")
		}
		json.NewEncoder(w).Encode(Challenge{ID: testSession, ExpiresAt: time.Now().Add(2 * time.Minute), ResendAfterSeconds: 60})
	})
	if _, err := c.Start(context.Background(), "registration", "09123456789", "", "Castyar web"); err != nil {
		t.Fatal(err)
	}
}
func testClient(t *testing.T, handler http.HandlerFunc) *Client {
	t.Helper()
	server := httptest.NewTLSServer(handler)
	t.Cleanup(server.Close)
	client, err := New(Config{BaseURL: server.URL + "/auth", AppID: "castyar", AppKey: config.Secret("private-application-key")})
	if err != nil {
		t.Fatal(err)
	}
	client.http.Transport = server.Client().Transport
	t.Cleanup(client.Close)
	return client
}
func pair(app string) TokenPair {
	return TokenPair{User: User{ID: testUser, Phone: "+989123456789", Status: "USER_STATUS_ACTIVE"}, AppID: app, SessionID: testSession, AccessToken: config.Secret("private-access-token"), RefreshToken: config.Secret("private-refresh-token"), ExpiresAt: time.Now().Add(time.Minute)}
}
func TestVerifyPreservesCodeAndScopesIdentity(t *testing.T) {
	app := "castyar"
	calls := 0
	c := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("X-App-ID") != "castyar" || r.Header.Get("X-App-Key") != "private-application-key" || r.URL.Path != "/auth/login/verify" {
			t.Error("wrong application request")
		}
		var input map[string]string
		json.NewDecoder(r.Body).Decode(&input)
		if input["code"] != "00123" {
			t.Error("leading zeros lost")
		}
		json.NewEncoder(w).Encode(pair(app))
	})
	if _, err := c.Verify(context.Background(), "login", testSession, "۰۰۱۲۳"); err != nil {
		t.Fatal(err)
	}
	app = "other-app"
	if _, err := c.Verify(context.Background(), "login", testSession, "00123"); Status(err) != 503 {
		t.Fatal("wrong application tokens accepted", err)
	}
	if calls != 2 {
		t.Fatal("unexpected mutation retry")
	}
}
func TestErrorsAreRedactedAndNeverRetried(t *testing.T) {
	calls := 0
	c := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.WriteHeader(401)
		w.Write([]byte(`{"error":"private-access-token private-application-key code=00123"}`))
	})
	_, err := c.Verify(context.Background(), "login", testSession, "00123")
	if Status(err) != 401 || calls != 1 {
		t.Fatal(err, calls)
	}
	if strings.Contains(fmt.Sprint(err), "private-") || strings.Contains(fmt.Sprint(err), "00123") {
		t.Fatal("upstream error leaked secrets")
	}
	if strings.Contains(fmt.Sprintf("%+v", pair("castyar")), "private-access-token") {
		t.Fatal("token rendering leaked secret")
	}
}
func TestRedirectNeverCarriesApplicationSecrets(t *testing.T) {
	hits := 0
	target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits++ }))
	defer target.Close()
	c := testClient(t, func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, target.URL, 307) })
	if err := c.Health(context.Background()); Status(err) != 503 || hits != 0 {
		t.Fatal("identity redirect followed", err, hits)
	}
}
func TestLiveValidationRejectsInactiveAndMismatchedSessions(t *testing.T) {
	data := Validation{User: pair("castyar").User, Session: Session{ID: testSession, AppID: "castyar", UserID: testUser, ExpiresAt: time.Now().Add(time.Hour)}}
	c := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer private-access-token" {
			t.Error("missing bearer")
		}
		json.NewEncoder(w).Encode(data)
	})
	check := func() error {
		_, err := c.Validate(context.Background(), "private-access-token", testUser, testSession)
		return err
	}
	if err := check(); err != nil {
		t.Fatal(err)
	}
	data.User.Status = "USER_STATUS_DISABLED"
	if Status(check()) != 401 {
		t.Fatal("inactive user accepted")
	}
	data.User.Status = "USER_STATUS_ACTIVE"
	data.Session.AppID = "other-app"
	if Status(check()) != 401 {
		t.Fatal("wrong app session accepted")
	}
	data.Session.AppID = "castyar"
	data.Session.UserID = testSession
	if Status(check()) != 401 {
		t.Fatal("mismatched user accepted")
	}
	data.Session.UserID = testUser
	data.Session.ExpiresAt = time.Now().Add(-time.Second)
	if Status(check()) != 401 {
		t.Fatal("expired session accepted")
	}
}
func TestResponseBoundsAndConfiguration(t *testing.T) {
	for _, url := range []string{"http://api.actyar.ir/auth", "https://user:secret@api.actyar.ir/auth", "https://api.actyar.ir/auth?key=secret", "https://api.actyar.ir/auth#fragment"} {
		if _, err := New(Config{BaseURL: url, AppID: "castyar", AppKey: "private-key"}); err == nil {
			t.Fatal("unsafe URL accepted", url)
		}
	}
	c := testClient(t, func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(strings.Repeat("x", 256*1024+1))) })
	if _, err := c.Verify(context.Background(), "login", testSession, "00123"); Status(err) != 503 {
		t.Fatal("oversized response accepted", err)
	}
}
func TestEmptyDeviceInventoryAndAmbiguousRefresh(t *testing.T) {
	calls := 0
	c := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		if strings.HasSuffix(r.URL.Path, "/list") {
			w.Write([]byte(`{}`))
			return
		}
		w.WriteHeader(504)
	})
	page, err := c.Sessions(context.Background(), "private-access-token", "")
	if err != nil || page.Sessions == nil || len(page.Sessions) != 0 {
		t.Fatal(page, err)
	}
	_, err = c.Refresh(context.Background(), "private-refresh-token", testUser, testSession)
	if Status(err) != 504 || calls != 2 {
		t.Fatal("ambiguous refresh retried", err, calls)
	}
}
