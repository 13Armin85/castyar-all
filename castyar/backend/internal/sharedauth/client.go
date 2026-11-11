// Package sharedauth implements the backend-only Actyar phone identity contract.
// It does not expose provider tokens or application credentials to browsers.
package sharedauth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"castyar/backend/internal/config"
	"github.com/google/uuid"
)

type Config struct {
	BaseURL string
	AppID   string
	AppKey  config.Secret
	Timeout time.Duration
}
type Client struct {
	base  string
	appID string
	key   config.Secret
	http  *http.Client
}
type Error struct{ Status int }

func (e *Error) Error() string {
	return fmt.Sprintf("shared identity request failed (status %d)", e.Status)
}
func Status(err error) int {
	var e *Error
	if errors.As(err, &e) {
		return e.Status
	}
	return http.StatusServiceUnavailable
}

type User struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Phone     string    `json:"phone"`
	Status    string    `json:"status"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"created_at"`
}
type Challenge struct {
	ID                 string    `json:"challenge_id"`
	ExpiresAt          time.Time `json:"expires_at"`
	ResendAfterSeconds int       `json:"resend_after_seconds"`
}

// TokenPair remains server-side. Secret implements redacted fmt/slog rendering.
type TokenPair struct {
	User         User          `json:"user"`
	AccessToken  config.Secret `json:"access_token"`
	RefreshToken config.Secret `json:"refresh_token"`
	ExpiresAt    time.Time     `json:"access_token_expires_at"`
	AppID        string        `json:"application_id"`
	SessionID    string        `json:"session_id"`
}
type Session struct {
	ID           string    `json:"id"`
	UserID       string    `json:"user_id"`
	AppID        string    `json:"application_id"`
	AppName      string    `json:"application_name"`
	DeviceLabel  string    `json:"device_label"`
	UserAgent    string    `json:"user_agent"`
	CreatedAt    time.Time `json:"created_at"`
	ExpiresAt    time.Time `json:"expires_at"`
	LastActiveAt time.Time `json:"last_active_at"`
	Current      bool      `json:"current"`
}
type Validation struct {
	User    User    `json:"user"`
	Session Session `json:"session"`
}
type SessionPage struct {
	Sessions      []Session `json:"sessions"`
	NextPageToken string    `json:"next_page_token"`
}

func New(cfg Config) (*Client, error) {
	u, err := url.Parse(cfg.BaseURL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.RawPath != "" || strings.Contains(u.Path, "..") {
		return nil, errors.New("identity base URL must be a trusted HTTPS origin with an optional path")
	}
	if !regexp.MustCompile(`^[a-z][a-z0-9_-]{1,63}$`).MatchString(cfg.AppID) || cfg.AppID == "account" || cfg.AppID == "production-test" {
		return nil, errors.New("dedicated identity application ID is required")
	}
	if !cfg.AppKey.IsSet() || strings.ContainsAny(cfg.AppKey.Reveal(), "\r\n") {
		return nil, errors.New("private identity application key is required")
	}
	if cfg.Timeout == 0 {
		cfg.Timeout = 8 * time.Second
	}
	if cfg.Timeout < time.Second || cfg.Timeout > 30*time.Second {
		return nil, errors.New("identity timeout must be between 1 and 30 seconds")
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.DialContext = (&net.Dialer{Timeout: 3 * time.Second, KeepAlive: 30 * time.Second}).DialContext
	transport.TLSHandshakeTimeout = 3 * time.Second
	transport.ResponseHeaderTimeout = cfg.Timeout
	transport.MaxIdleConnsPerHost = 16
	return &Client{base: strings.TrimRight(u.String(), "/"), appID: cfg.AppID, key: cfg.AppKey, http: &http.Client{Timeout: cfg.Timeout, Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("identity redirects are forbidden") }}}, nil
}
func (c *Client) Close() { c.http.CloseIdleConnections() }
func (c *Client) call(ctx context.Context, path string, body any, bearer config.Secret, output any) error {
	method := http.MethodPost
	var input []byte
	var err error
	if body != nil {
		input, err = json.Marshal(body)
		if err != nil || len(input) > 4096 {
			return &Error{400}
		}
	} else {
		method = http.MethodGet
	}
	request, err := http.NewRequestWithContext(ctx, method, c.base+path, bytes.NewReader(input))
	if err != nil {
		return &Error{503}
	}
	request.Header.Set("X-App-ID", c.appID)
	request.Header.Set("X-App-Key", c.key.Reveal())
	request.Header.Set("Accept", "application/json")
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if bearer.IsSet() {
		request.Header.Set("Authorization", "Bearer "+bearer.Reveal())
	}
	// No retries: OTP verification and refresh may consume one-use state.
	response, err := c.http.Do(request)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return &Error{504}
		}
		return &Error{503}
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		if response.StatusCode >= 300 && response.StatusCode < 400 {
			return &Error{503}
		}
		return &Error{response.StatusCode}
	}
	raw, err := io.ReadAll(io.LimitReader(response.Body, 256*1024+1))
	if err != nil || len(raw) > 256*1024 {
		return &Error{503}
	}
	if output == nil {
		return nil
	}
	if json.Unmarshal(raw, output) != nil {
		return &Error{503}
	}
	return nil
}
func NormalizePhone(value string) (string, error) {
	value = ASCIIDigits(strings.TrimSpace(value))
	if strings.HasPrefix(value, "09") {
		value = "+98" + value[1:]
	}
	if !regexp.MustCompile(`^\+[1-9][0-9]{7,14}$`).MatchString(value) {
		return "", errors.New("شماره تلفن معتبر وارد کنید")
	}
	return value, nil
}
func ASCIIDigits(value string) string {
	return strings.Map(func(r rune) rune {
		if r >= '۰' && r <= '۹' {
			return '0' + r - '۰'
		}
		if r >= '٠' && r <= '٩' {
			return '0' + r - '٠'
		}
		return r
	}, value)
}
func validUUID(value string) bool {
	id, err := uuid.Parse(value)
	return err == nil && id != uuid.Nil && id.String() == strings.ToLower(value)
}
func validUser(u User) bool {
	phone, err := NormalizePhone(u.Phone)
	return validUUID(u.ID) && u.Status == "USER_STATUS_ACTIVE" && err == nil && phone == u.Phone
}
func (c *Client) Health(ctx context.Context) error { return c.call(ctx, "/health", nil, "", nil) }
func (c *Client) Start(ctx context.Context, purpose, phone, name, device string) (Challenge, error) {
	var result Challenge
	if purpose != "registration" && purpose != "login" {
		return result, &Error{400}
	}
	normalized, err := NormalizePhone(phone)
	if err != nil || len(name) > 200 || len(device) > 200 {
		return result, &Error{400}
	}
	body := map[string]string{"phone": normalized, "device_label": device}
	if purpose == "registration" {
		// The provider requires a display name; personal details are edited later.
		name = strings.TrimSpace(name)
		if name == "" {
			name = "کاربر کست‌یار"
		}
		body["name"] = name
	}
	if err = c.call(ctx, "/"+purpose+"/start", body, "", &result); err != nil {
		return Challenge{}, err
	}
	if !validUUID(result.ID) || !result.ExpiresAt.After(time.Now()) || result.ExpiresAt.After(time.Now().Add(30*time.Minute)) || result.ResendAfterSeconds < 0 || result.ResendAfterSeconds > 1800 {
		return Challenge{}, &Error{503}
	}
	return result, nil
}
func (c *Client) Verify(ctx context.Context, purpose, challenge, code string) (TokenPair, error) {
	code = ASCIIDigits(code)
	if (purpose != "login" && purpose != "registration") || !validUUID(challenge) || !regexp.MustCompile(`^[0-9]{5}$`).MatchString(code) {
		return TokenPair{}, &Error{400}
	}
	var result TokenPair
	err := c.call(ctx, "/"+purpose+"/verify", map[string]string{"challenge_id": challenge, "code": code}, "", &result)
	if err != nil {
		return TokenPair{}, err
	}
	if !c.validPair(result) {
		return TokenPair{}, &Error{503}
	}
	return result, nil
}
func (c *Client) validPair(p TokenPair) bool {
	return p.AppID == c.appID && validUUID(p.SessionID) && validUser(p.User) && p.AccessToken.IsSet() && p.RefreshToken.IsSet() && p.ExpiresAt.After(time.Now())
}
func (c *Client) Validate(ctx context.Context, access config.Secret, expectedUser, expectedSession string) (Validation, error) {
	var result Validation
	if !access.IsSet() || !validUUID(expectedUser) || !validUUID(expectedSession) {
		return result, &Error{401}
	}
	if err := c.call(ctx, "/session/validate", struct{}{}, access, &result); err != nil {
		return Validation{}, err
	}
	if !validUser(result.User) || result.User.ID != expectedUser || result.Session.ID != expectedSession || result.Session.AppID != c.appID || result.Session.UserID != "" && result.Session.UserID != expectedUser || !result.Session.ExpiresAt.After(time.Now()) {
		return Validation{}, &Error{401}
	}
	return result, nil
}

// Refresh is intentionally one-shot. The durable session store must mark the
// attempt before invoking it and require reauthentication on ambiguous failure.
func (c *Client) Refresh(ctx context.Context, refresh config.Secret, expectedUser, expectedSession string) (TokenPair, error) {
	var result TokenPair
	if !refresh.IsSet() {
		return result, &Error{401}
	}
	if err := c.call(ctx, "/session/refresh", map[string]string{"refresh_token": refresh.Reveal()}, "", &result); err != nil {
		return TokenPair{}, err
	}
	if !c.validPair(result) || result.User.ID != expectedUser || result.SessionID != expectedSession {
		return TokenPair{}, &Error{401}
	}
	return result, nil
}
func (c *Client) Logout(ctx context.Context, refresh config.Secret) error {
	if !refresh.IsSet() {
		return &Error{401}
	}
	return c.call(ctx, "/logout", map[string]string{"refresh_token": refresh.Reveal()}, "", nil)
}
func (c *Client) Sessions(ctx context.Context, access config.Secret, pageToken string) (SessionPage, error) {
	var result SessionPage
	if !access.IsSet() || len(pageToken) > 2048 {
		return result, &Error{400}
	}
	if err := c.call(ctx, "/sessions/list", map[string]any{"page_size": 20, "page_token": pageToken}, access, &result); err != nil {
		return result, err
	}
	if len(result.Sessions) > 100 || len(result.NextPageToken) > 2048 {
		return SessionPage{}, &Error{503}
	}
	for _, s := range result.Sessions {
		if s.AppID != c.appID || !validUUID(s.ID) {
			return SessionPage{}, &Error{403}
		}
	}
	if result.Sessions == nil {
		result.Sessions = []Session{}
	}
	return result, nil
}
func (c *Client) Revoke(ctx context.Context, access config.Secret, sessionID string) error {
	if !access.IsSet() || !validUUID(sessionID) {
		return &Error{400}
	}
	return c.call(ctx, "/sessions/revoke", map[string]string{"session_id": sessionID}, access, nil)
}
func (c *Client) RevokeOthers(ctx context.Context, access config.Secret) error {
	if !access.IsSet() {
		return &Error{401}
	}
	return c.call(ctx, "/sessions/revoke-many", map[string]any{"scope": "SESSION_SCOPE_APPLICATION", "application_id": c.appID, "exclude_current": true}, access, nil)
}
