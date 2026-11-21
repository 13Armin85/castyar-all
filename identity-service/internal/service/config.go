package service

import (
	"errors"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Environment, DatabaseURL, RedisAddr, RedisPassword string
	GRPCAddr, HTTPAddr, Certificate, PrivateKey        string
	ClientTokens                                       map[string]string
	SessionTTL                                         time.Duration
	AvatarImportClients                                map[string]bool
	PhoneOnly                                          bool
	SkipMigrations                                     bool
	SMSKey, OTPSecret                                  privateSecret
	SMSTemplate                                        int
	SMSParameter                                       string
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func LoadConfig() (Config, error) {
	c := Config{Environment: env("IDENTITY_ENV", "development"), RedisAddr: env("IDENTITY_REDIS_ADDR", "localhost:6379"), RedisPassword: os.Getenv("IDENTITY_REDIS_PASSWORD"), GRPCAddr: env("IDENTITY_GRPC_ADDR", "127.0.0.1:50051"), HTTPAddr: env("IDENTITY_HTTP_ADDR", "127.0.0.1:8081"), Certificate: os.Getenv("IDENTITY_TLS_CERT_FILE"), PrivateKey: os.Getenv("IDENTITY_TLS_KEY_FILE"), ClientTokens: map[string]string{}}
	if c.Environment != "development" && c.Environment != "test" && c.Environment != "production" {
		return c, errors.New("invalid IDENTITY_ENV")
	}
	u := url.URL{Scheme: "postgres", Host: net.JoinHostPort(env("IDENTITY_DB_HOST", "localhost"), env("IDENTITY_DB_PORT", "5432")), Path: "/" + env("IDENTITY_DB_NAME", "identity"), User: url.UserPassword(env("IDENTITY_DB_USER", "identity"), os.Getenv("IDENTITY_DB_PASSWORD"))}
	q := u.Query()
	q.Set("sslmode", env("IDENTITY_DB_SSLMODE", "disable"))
	q.Set("connect_timeout", "5")
	u.RawQuery = q.Encode()
	c.DatabaseURL = u.String()
	var err error
	c.SkipMigrations, err = strconv.ParseBool(env("IDENTITY_SKIP_MIGRATIONS", "false"))
	if err != nil {
		return c, errors.New("invalid IDENTITY_SKIP_MIGRATIONS")
	}
	c.SessionTTL, err = time.ParseDuration(env("IDENTITY_SESSION_TTL", "168h"))
	if err != nil || c.SessionTTL < time.Minute || c.SessionTTL > 30*24*time.Hour {
		return c, errors.New("invalid IDENTITY_SESSION_TTL")
	}
	for _, entry := range strings.Split(os.Getenv("IDENTITY_CLIENT_TOKENS"), ",") {
		id, token, ok := strings.Cut(entry, "=")
		id = strings.TrimSpace(id)
		if !ok || len(id) == 0 || len(id) > 100 || len(token) < 20 || c.ClientTokens[id] != "" {
			return c, errors.New("IDENTITY_CLIENT_TOKENS must contain unique service-id=token pairs")
		}
		c.ClientTokens[id] = token
	}
	c.AvatarImportClients = map[string]bool{}
	for _, id := range strings.Split(os.Getenv("IDENTITY_AVATAR_IMPORT_CLIENTS"), ",") {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if c.ClientTokens[id] == "" {
			return c, errors.New("avatar import client must have service credentials")
		}
		c.AvatarImportClients[id] = true
	}
	if c.RedisPassword == "" || os.Getenv("IDENTITY_DB_PASSWORD") == "" {
		return c, errors.New("identity database and Redis passwords are required")
	}
	if (c.Certificate == "") != (c.PrivateKey == "") {
		return c, errors.New("identity TLS certificate and key must be set together")
	}
	if c.Environment == "production" {
		if c.Certificate == "" || env("IDENTITY_DB_SSLMODE", "disable") == "disable" {
			return c, errors.New("production identity requires gRPC TLS and database TLS")
		}
		for _, secret := range append([]string{os.Getenv("IDENTITY_DB_PASSWORD"), c.RedisPassword}, tokenValues(c.ClientTokens)...) {
			if len(secret) < 32 || strings.Contains(strings.ToLower(secret), "dev-only") || strings.Contains(strings.ToLower(secret), "change-me") {
				return c, errors.New("production identity requires strong non-placeholder secrets")
			}
		}
	}
	if _, _, err := net.SplitHostPort(c.GRPCAddr); err != nil {
		return c, errors.New("invalid IDENTITY_GRPC_ADDR")
	}
	if _, _, err := net.SplitHostPort(c.HTTPAddr); err != nil {
		return c, errors.New("invalid IDENTITY_HTTP_ADDR")
	}
	c.PhoneOnly, err = strconv.ParseBool(env("IDENTITY_PHONE_ONLY", "false"))
	if err != nil {
		return c, errors.New("invalid IDENTITY_PHONE_ONLY")
	}
	c.SMSTemplate, err = strconv.Atoi(env("SMSIR_TEMPLATE_ID", "284160"))
	if err != nil || c.SMSTemplate < 1 {
		return c, errors.New("invalid SMSIR_TEMPLATE_ID")
	}
	c.SMSParameter = env("SMSIR_PARAMETER", "CODE")
	if c.SMSParameter != "CODE" {
		return c, errors.New("SMSIR_PARAMETER must be CODE")
	}
	c.SMSKey, err = readPrivateSecret(os.Getenv("SMSIR_API_KEY_FILE"))
	if err != nil {
		return c, err
	}
	c.OTPSecret, err = readPrivateSecret(os.Getenv("IDENTITY_OTP_SECRET_FILE"))
	if err != nil {
		return c, err
	}
	if c.SMSKey != "" && c.OTPSecret == "" {
		return c, errors.New("IDENTITY_OTP_SECRET_FILE is required for SMS")
	}
	if c.PhoneOnly && (c.SMSKey == "" || c.OTPSecret == "") {
		return c, errors.New("phone-only activation requires configured SMS and OTP secrets")
	}
	return c, nil
}

func tokenValues(tokens map[string]string) []string {
	out := make([]string, 0, len(tokens))
	for _, token := range tokens {
		out = append(out, token)
	}
	return out
}

// SourceDatabaseURL is used only by the one-off, explicitly connected importer.
func SourceDatabaseURL() string {
	u := url.URL{Scheme: "postgres", Host: net.JoinHostPort(env("SOURCE_DB_HOST", "postgres"), env("SOURCE_DB_PORT", "5432")), Path: "/" + os.Getenv("SOURCE_DB_NAME"), User: url.UserPassword(os.Getenv("SOURCE_DB_USER"), os.Getenv("SOURCE_DB_PASSWORD"))}
	q := u.Query()
	q.Set("sslmode", env("SOURCE_DB_SSLMODE", "disable"))
	q.Set("connect_timeout", strconv.Itoa(5))
	u.RawQuery = q.Encode()
	return u.String()
}
