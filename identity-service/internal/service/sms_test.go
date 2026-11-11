package service

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestSMSProviderContractAndNoSecretErrors(t *testing.T) {
	sender := newSMSIR(Config{SMSKey: privateSecret(strings.Repeat("secret", 8)), SMSTemplate: 284160, SMSParameter: "CODE"})
	calls := 0
	reply := `{"status":1,"data":{"messageId":123}}`
	sender.client.Transport = transportFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.String() != "https://api.sms.ir/v1/send/verify" || r.Method != "POST" || r.Header.Get("X-API-KEY") != strings.Repeat("secret", 8) {
			t.Fatal("incorrect SMS request")
		}
		var body struct {
			Mobile     string                         `json:"mobile"`
			Template   int                            `json:"templateId"`
			Parameters []struct{ Name, Value string } `json:"parameters"`
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Mobile != "09123456789" || body.Template != 284160 || len(body.Parameters) != 1 || body.Parameters[0].Name != "CODE" || body.Parameters[0].Value != "00123" {
			t.Fatal("incorrect template or code serialization")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(reply)), Header: make(http.Header)}, nil
	})
	if err := sender.Send(context.Background(), "+989123456789", "00123"); err != nil {
		t.Fatal(err)
	}
	reply = `{"status":102,"message":"secret 00123"}`
	err := sender.Send(context.Background(), "+989123456789", "00123")
	if err == nil || strings.Contains(err.Error(), "secret") || strings.Contains(err.Error(), "00123") || calls != 2 {
		t.Fatal("provider error leaks secrets or retries")
	}
	reply = strings.Repeat("x", 16385)
	if err = sender.Send(context.Background(), "+989123456789", "00123"); err == nil {
		t.Fatal("unbounded SMS response accepted")
	}
	if strings.Contains(fmt.Sprintf("%+v", sender.key), "secret") {
		t.Fatal("secret rendered")
	}
}
func TestSMSRedirectBlocked(t *testing.T) {
	hits := 0
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits++ }))
	defer target.Close()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, target.URL, 307) }))
	defer source.Close()
	sender := newSMSIR(Config{SMSKey: privateSecret(strings.Repeat("s", 32))})
	original := http.DefaultTransport.(*http.Transport).Clone()
	defer original.CloseIdleConnections()
	sender.client.Transport = transportFunc(func(r *http.Request) (*http.Response, error) {
		clone := r.Clone(r.Context())
		u := *r.URL
		clone.URL = &u
		clone.URL.Scheme = "http"
		clone.URL.Host = strings.TrimPrefix(source.URL, "http://")
		return original.RoundTrip(clone)
	})
	if err := sender.Send(context.Background(), "+989123456789", "00123"); err == nil || hits != 0 {
		t.Fatal("SMS redirect leaked credentials")
	}
}
func TestSMSPrivateFileValidation(t *testing.T) {
	p := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(p, []byte(strings.Repeat("s", 32)+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if secret, err := readPrivateSecret(p); err != nil || len(secret) != 32 {
		t.Fatal("valid private file rejected", err)
	}
	if err := os.WriteFile(p, []byte("invalid\nmultiline"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := readPrivateSecret(p); err == nil {
		t.Fatal("invalid private file accepted")
	}
	if _, err := readPrivateSecret(filepath.Join(t.TempDir(), "missing")); err == nil {
		t.Fatal("missing private file accepted")
	}
}
