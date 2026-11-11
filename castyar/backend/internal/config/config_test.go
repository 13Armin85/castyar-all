package config

import (
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"testing"
	"time"
)

// validEnv returns a minimal valid development environment.
func validEnv() map[string]string {
	return map[string]string{
		"APP_ENV":       "development",
		"DB_NAME":       "app",
		"DB_USER":       "app",
		"DB_PASSWORD":   "p@ss/word?#",
		"S3_ACCESS_KEY": "access",
		"S3_SECRET_KEY": "secret-value",
		"S3_BUCKET":     "dev-bucket",
	}
}

func TestPhoneUIAndPasswordPolicyAreIndependent(t *testing.T) {
	cfg, err := Load(MapLookup(with(validEnv(), "AUTH_PHONE_UI", "true")))
	if err != nil || !cfg.PhoneUI || cfg.PhoneAuth {
		t.Fatal("showing phone UI disabled passwords", err)
	}
	cfg, err = Load(MapLookup(with(validEnv(), "AUTH_PHONE_ONLY", "true")))
	if err != nil || !cfg.PhoneUI || !cfg.PhoneAuth {
		t.Fatal("verified phone-only activation did not enable phone UI", err)
	}
}

func with(base map[string]string, kv ...string) map[string]string {
	out := make(map[string]string, len(base)+len(kv)/2)
	for k, v := range base {
		out[k] = v
	}
	for i := 0; i+1 < len(kv); i += 2 {
		if kv[i+1] == "<unset>" {
			delete(out, kv[i])
			continue
		}
		out[kv[i]] = kv[i+1]
	}
	return out
}

func TestLoadDefaults(t *testing.T) {
	cfg, err := Load(MapLookup(validEnv()))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}

	checks := []struct {
		name      string
		got, want any
	}{
		{"app name", cfg.App.Name, "castyar-backend"},
		{"mode", cfg.App.Mode, ModeCLI},
		{"log level", cfg.App.LogLevel, slog.LevelInfo},
		{"log format", cfg.App.LogFormat, LogFormatText},
		{"shutdown", cfg.App.ShutdownTimeout, 10 * time.Second},
		{"attempts", cfg.App.ConnectAttempts, 5},
		{"HTTP address", cfg.HTTP.Addr, "0.0.0.0:8080"},
		{"db host", cfg.Database.Host, "localhost"},
		{"db port", cfg.Database.Port, 5432},
		{"db sslmode", cfg.Database.SSLMode, "require"},
		{"db max", cfg.Database.MaxConns, int32(10)},
		{"db timeout", cfg.Database.ConnectTimeout, 5 * time.Second},
		{"migrations", cfg.Database.MigrationsDir, "migrations"},
		{"redis addr", cfg.Redis.Addr, "localhost:6379"},
		{"redis pool", cfg.Redis.PoolSize, 10},
		{"s3 region", cfg.Storage.Region, "us-east-1"},
		{"s3 tls", cfg.Storage.UseTLS, true},
		{"s3 path style", cfg.Storage.UsePathStyle, false},
	}
	for _, c := range checks {
		if c.got != c.want {
			t.Errorf("%s = %v, want %v", c.name, c.got, c.want)
		}
	}
}

func TestHTTPSProxyConfiguration(t *testing.T) {
	cfg, err := Load(MapLookup(with(validEnv(), "COOKIE_SECURE", "true", "INTERNAL_PROXY_TOKEN", strings.Repeat("x", 32))))
	if err != nil || !cfg.HTTP.CookieSecure || !cfg.HTTP.ProxyToken.IsSet() {
		t.Fatal("HTTPS proxy settings", err)
	}
	if _, err = Load(MapLookup(with(validEnv(), "INTERNAL_PROXY_TOKEN", "short"))); err == nil {
		t.Fatal("short proxy credential accepted")
	}
}

func TestLoadParsesValues(t *testing.T) {
	env := with(validEnv(),
		"APP_NAME", "svc",
		"LOG_LEVEL", "DEBUG",
		"LOG_FORMAT", "json",
		"SHUTDOWN_TIMEOUT", "30s",
		"DB_HOST", "db.internal",
		"DB_PORT", "6543",
		"DB_MAX_CONNS", "25",
		"DB_MIN_CONNS", "2",
		"DB_CONNECT_TIMEOUT", "1500ms",
		"REDIS_ADDR", "cache:6380",
		"REDIS_DB", "3",
		"S3_ENDPOINT", "minio:9000",
		"S3_USE_TLS", "false",
		"S3_USE_PATH_STYLE", "true",
	)
	cfg, err := Load(MapLookup(env))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.App.LogLevel != slog.LevelDebug || cfg.App.LogFormat != LogFormatJSON {
		t.Errorf("logging = %v/%s", cfg.App.LogLevel, cfg.App.LogFormat)
	}
	if cfg.Database.Port != 6543 || cfg.Database.MinConns != 2 || cfg.Database.ConnectTimeout != 1500*time.Millisecond {
		t.Errorf("database = %+v", cfg.Database)
	}
	if cfg.Redis.DB != 3 || cfg.Redis.Addr != "cache:6380" {
		t.Errorf("redis = %+v", cfg.Redis)
	}
	if got := cfg.Storage.EndpointURL(); got != "http://minio:9000" {
		t.Errorf("EndpointURL = %q", got)
	}
}

func TestLoadValidationErrors(t *testing.T) {
	tests := []struct {
		name    string
		env     map[string]string
		wantKey string
	}{
		{"missing APP_ENV", with(validEnv(), "APP_ENV", "<unset>"), "APP_ENV"},
		{"unknown APP_ENV", with(validEnv(), "APP_ENV", "staging"), "APP_ENV"},
		{"unimplemented mode", with(validEnv(), "APP_MODE", "worker"), "APP_MODE"},
		{"HTTP missing port", with(validEnv(), "HTTP_ADDR", "localhost"), "HTTP_ADDR"},
		{"HTTP invalid port", with(validEnv(), "HTTP_ADDR", ":abc"), "HTTP_ADDR"},
		{"HTTP port out of range", with(validEnv(), "HTTP_ADDR", ":65536"), "HTTP_ADDR"},
		{"bad log level", with(validEnv(), "LOG_LEVEL", "verbose"), "LOG_LEVEL"},
		{"bad duration", with(validEnv(), "SHUTDOWN_TIMEOUT", "ten"), "SHUTDOWN_TIMEOUT"},
		{"duration out of range", with(validEnv(), "SHUTDOWN_TIMEOUT", "1h"), "SHUTDOWN_TIMEOUT"},
		{"missing DB_NAME", with(validEnv(), "DB_NAME", "<unset>"), "DB_NAME"},
		{"empty DB_PASSWORD", with(validEnv(), "DB_PASSWORD", "  "), "DB_PASSWORD"},
		{"bad DB_PORT", with(validEnv(), "DB_PORT", "abc"), "DB_PORT"},
		{"DB_PORT out of range", with(validEnv(), "DB_PORT", "70000"), "DB_PORT"},
		{"bad sslmode", with(validEnv(), "DB_SSL_MODE", "maybe"), "DB_SSL_MODE"},
		{"min above max", with(validEnv(), "DB_MAX_CONNS", "2", "DB_MIN_CONNS", "5"), "DB_MIN_CONNS"},
		{"url and discrete", with(validEnv(), "DATABASE_URL", "postgres://u:p@h:5432/d"), "DB_NAME"},
		{"bad url scheme", with(validEnv(), "DB_NAME", "<unset>", "DB_USER", "<unset>", "DB_PASSWORD", "<unset>", "DATABASE_URL", "mysql://u:p@h/d"), "DATABASE_URL"},
		{"redis addr without port", with(validEnv(), "REDIS_ADDR", "redis"), "REDIS_ADDR"},
		{"redis db range", with(validEnv(), "REDIS_DB", "16"), "REDIS_DB"},
		{"s3 endpoint with scheme", with(validEnv(), "S3_ENDPOINT", "http://minio:9000"), "S3_ENDPOINT"},
		{"bad bucket", with(validEnv(), "S3_BUCKET", "Bad_Bucket"), "S3_BUCKET"},
		{"bad bool", with(validEnv(), "S3_USE_TLS", "yes please"), "S3_USE_TLS"},
		{"missing secret key", with(validEnv(), "S3_SECRET_KEY", "<unset>"), "S3_SECRET_KEY"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := Load(MapLookup(tt.env))
			if err == nil {
				t.Fatal("expected an error")
			}
			if !hasFieldError(err, tt.wantKey) {
				t.Fatalf("error does not mention %s: %v", tt.wantKey, err)
			}
		})
	}
}

func TestLoadReportsAllErrorsAtOnce(t *testing.T) {
	_, err := Load(MapLookup(map[string]string{}))
	if err == nil {
		t.Fatal("expected an error")
	}
	for _, key := range []string{"APP_ENV", "DB_NAME", "DB_USER", "DB_PASSWORD", "S3_ACCESS_KEY", "S3_SECRET_KEY", "S3_BUCKET"} {
		if !hasFieldError(err, key) {
			t.Errorf("missing error for %s", key)
		}
	}
}

func TestDatabaseURLPrecedence(t *testing.T) {
	env := with(validEnv(), "DB_NAME", "<unset>", "DB_USER", "<unset>", "DB_PASSWORD", "<unset>",
		"DATABASE_URL", "postgres://user:topsecret@db:5432/main?sslmode=verify-full")
	cfg, err := Load(MapLookup(env))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if got := cfg.Database.ConnString(); got != env["DATABASE_URL"] {
		t.Errorf("ConnString = %q", got)
	}
	if got := cfg.Database.Target(); got != "db:5432/main" {
		t.Errorf("Target = %q", got)
	}
	if cfg.Database.SSLMode != "verify-full" {
		t.Errorf("SSLMode = %q", cfg.Database.SSLMode)
	}
}

func TestConnStringEscapesCredentials(t *testing.T) {
	cfg, err := Load(MapLookup(validEnv()))
	if err != nil {
		t.Fatal(err)
	}
	got := cfg.Database.ConnString()
	want := "postgres://app:p%40ss%2Fword%3F%23@localhost:5432/app?sslmode=require"
	if got != want {
		t.Errorf("ConnString = %q, want %q", got, want)
	}
}

func TestProductionRules(t *testing.T) {
	prod := with(validEnv(),
		"APP_ENV", "production",
		"DB_SSL_MODE", "verify-full",
		"REDIS_PASSWORD", "strong-redis-password",
		"S3_USE_TLS", "true",
		"IDENTITY_TLS", "true",
		"IDENTITY_SERVICE_TOKEN", "test-production-identity-service-token-long-enough",
	)
	cfg, err := Load(MapLookup(prod))
	if err != nil {
		t.Fatalf("valid production config rejected: %v", err)
	}
	if cfg.App.LogFormat != LogFormatJSON {
		t.Errorf("production default log format = %s, want json", cfg.App.LogFormat)
	}

	tests := []struct {
		name    string
		env     map[string]string
		wantKey string
	}{
		{"ssl disabled", with(prod, "DB_SSL_MODE", "disable"), "DB_SSL_MODE"},
		{"ssl prefer", with(prod, "DB_SSL_MODE", "prefer"), "DB_SSL_MODE"},
		{"url without sslmode", with(prod, "DB_NAME", "<unset>", "DB_USER", "<unset>", "DB_PASSWORD", "<unset>", "DB_SSL_MODE", "<unset>", "DATABASE_URL", "postgres://u:p@h/d"), "DB_SSL_MODE"},
		{"no redis password", with(prod, "REDIS_PASSWORD", "<unset>"), "REDIS_PASSWORD"},
		{"s3 without tls", with(prod, "S3_USE_TLS", "false"), "S3_USE_TLS"},
		{"dev db password", with(prod, "DB_PASSWORD", "castyar-dev-only-db-password"), "DB_PASSWORD"},
		{"placeholder secret", with(prod, "S3_SECRET_KEY", "CHANGE-ME"), "S3_SECRET_KEY"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := Load(MapLookup(tt.env))
			if !hasFieldError(err, tt.wantKey) {
				t.Fatalf("expected error for %s, got %v", tt.wantKey, err)
			}
		})
	}
}

func TestLoadAppIgnoresInfrastructure(t *testing.T) {
	app, err := LoadApp(MapLookup(map[string]string{"APP_ENV": "test"}))
	if err != nil {
		t.Fatalf("LoadApp: %v", err)
	}
	if app.Env != EnvTest {
		t.Errorf("Env = %s", app.Env)
	}
}

func TestErrorsAndPrintingNeverLeakSecrets(t *testing.T) {
	const secret = "s3cr3t-Value-42"
	env := with(validEnv(), "DB_PASSWORD", secret, "S3_SECRET_KEY", secret, "REDIS_PASSWORD", secret)
	cfg, err := Load(MapLookup(env))
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []string{fmt.Sprint(cfg), fmt.Sprintf("%+v", cfg), fmt.Sprintf("%#v", cfg.Database.Password)} {
		if strings.Contains(s, secret) {
			t.Fatalf("secret leaked in %q", s)
		}
	}

	// Invalid DATABASE_URL must not be echoed in the error.
	bad := with(validEnv(), "DB_NAME", "<unset>", "DB_USER", "<unset>", "DB_PASSWORD", "<unset>",
		"DATABASE_URL", "mysql://u:"+secret+"@h/d")
	_, err = Load(MapLookup(bad))
	if err == nil || strings.Contains(err.Error(), secret) {
		t.Fatalf("error leaks secret or is nil: %v", err)
	}
}

func hasFieldError(err error, key string) bool {
	if err == nil {
		return false
	}
	var joined interface{ Unwrap() []error }
	if !errors.As(err, &joined) {
		var fe *FieldError
		return errors.As(err, &fe) && fe.Key == key
	}
	for _, e := range joined.Unwrap() {
		var fe *FieldError
		if errors.As(e, &fe) && fe.Key == key {
			return true
		}
	}
	return false
}
