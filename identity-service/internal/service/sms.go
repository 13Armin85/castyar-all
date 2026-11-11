package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"runtime"
	"strings"
	"time"
)

// Private secrets render safely in configuration diagnostics.
type privateSecret string

func (s privateSecret) String() string       { return "[REDACTED]" }
func (s privateSecret) GoString() string     { return s.String() }
func (s privateSecret) LogValue() slog.Value { return slog.StringValue(s.String()) }

func readPrivateSecret(path string) (privateSecret, error) {
	if path == "" {
		return "", nil
	}
	f, err := os.Open(path)
	if err != nil {
		return "", errors.New("cannot open private SMS/OTP secret file")
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || runtime.GOOS != "windows" && st.Mode().Perm()&0077 != 0 {
		return "", errors.New("SMS/OTP secret files must be regular files with owner-only permissions")
	}
	data, err := io.ReadAll(io.LimitReader(f, 4097))
	if err != nil || len(data) > 4096 {
		return "", errors.New("invalid private SMS/OTP secret file")
	}
	value := strings.TrimSpace(string(data))
	if len(value) < 32 || strings.ContainsAny(value, "\r\n") {
		return "", errors.New("SMS/OTP secrets must contain at least 32 characters on one line")
	}
	return privateSecret(value), nil
}

type smsSender interface {
	Send(context.Context, string, string) error
}
type smsIR struct {
	key       privateSecret
	template  int
	parameter string
	client    *http.Client
}

func newSMSIR(cfg Config) *smsIR {
	return &smsIR{key: cfg.SMSKey, template: cfg.SMSTemplate, parameter: cfg.SMSParameter, client: &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("SMS redirects forbidden") }}}
}
func (s *smsIR) Send(ctx context.Context, phone, code string) error {
	if s.key == "" {
		return errors.New("SMS provider is not configured")
	}
	body, _ := json.Marshal(map[string]any{"mobile": "0" + strings.TrimPrefix(phone, "+98"), "templateId": s.template, "parameters": []map[string]string{{"name": s.parameter, "value": code}}})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.sms.ir/v1/send/verify", bytes.NewReader(body))
	if err != nil {
		return errors.New("SMS request failed")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-API-KEY", string(s.key))
	// Never retry: a timeout may have happened after a billable send.
	res, err := s.client.Do(req)
	if err != nil {
		return errors.New("SMS provider unavailable")
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 16385))
	var out struct {
		Status int `json:"status"`
	}
	if err != nil || len(data) > 16384 || res.StatusCode != 200 || json.Unmarshal(data, &out) != nil || out.Status != 1 {
		return errors.New("SMS provider rejected request")
	}
	return nil
}
