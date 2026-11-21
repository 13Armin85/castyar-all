package service

import (
	"context"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

func setTestConfig(t *testing.T) {
	t.Helper()
	for key, value := range map[string]string{"IDENTITY_ENV": "test", "IDENTITY_DB_PASSWORD": "test-db-password", "IDENTITY_REDIS_PASSWORD": "test-redis-password", "IDENTITY_CLIENT_TOKENS": "consumer=test-consumer-token-long-enough", "IDENTITY_TLS_CERT_FILE": "", "IDENTITY_TLS_KEY_FILE": ""} {
		t.Setenv(key, value)
	}
}

func TestProductionRequiresTLSAndStrongIndependentSecrets(t *testing.T) {
	setTestConfig(t)
	if _, err := LoadConfig(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("IDENTITY_ENV", "production")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("production accepted missing TLS")
	}
	t.Setenv("IDENTITY_TLS_CERT_FILE", "certificate.pem")
	t.Setenv("IDENTITY_TLS_KEY_FILE", "key.pem")
	t.Setenv("IDENTITY_DB_SSLMODE", "verify-full")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("production accepted short secrets")
	}
	for _, key := range []string{"IDENTITY_DB_PASSWORD", "IDENTITY_REDIS_PASSWORD"} {
		t.Setenv(key, "a-long-unique-production-test-secret-value")
	}
	t.Setenv("IDENTITY_CLIENT_TOKENS", "consumer=a-long-unique-client-test-secret-value")
	if _, err := LoadConfig(); err != nil {
		t.Fatal(err)
	}
}

func TestSkipMigrationsConfiguration(t *testing.T) {
	setTestConfig(t)
	t.Setenv("IDENTITY_SKIP_MIGRATIONS", "true")
	cfg, err := LoadConfig()
	if err != nil || !cfg.SkipMigrations {
		t.Fatalf("runtime mode not loaded: %v", err)
	}
	t.Setenv("IDENTITY_SKIP_MIGRATIONS", "invalid")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("invalid runtime mode accepted")
	}
}

func TestInterceptorRequiresServiceCredential(t *testing.T) {
	s := &Service{cfg: Config{ClientTokens: map[string]string{"consumer": "a-unique-client-token-long-enough"}}}
	info := &grpc.UnaryServerInfo{FullMethod: "/identity.v1.IdentityService/GetUser"}
	called := false
	handler := func(ctx context.Context, _ any) (any, error) {
		called = true
		if clientID(ctx) != "consumer" {
			t.Fatal("wrong consumer context")
		}
		if _, ok := ctx.Deadline(); !ok {
			t.Fatal("missing RPC deadline")
		}
		return nil, nil
	}
	for _, pairs := range [][]string{nil, {"x-service-id", "consumer", "authorization", "Bearer wrong"}, {"x-service-id", "unknown", "authorization", "Bearer a-unique-client-token-long-enough"}} {
		ctx := metadata.NewIncomingContext(context.Background(), metadata.Pairs(pairs...))
		if _, err := s.Interceptor(ctx, nil, info, handler); status.Code(err) != codes.Unauthenticated {
			t.Fatalf("unauthorized call accepted: %v", err)
		}
	}
	if called {
		t.Fatal("unauthorized call reached handler")
	}
	ctx := metadata.NewIncomingContext(context.Background(), metadata.Pairs("x-service-id", "consumer", "authorization", "Bearer a-unique-client-token-long-enough"))
	if _, err := s.Interceptor(ctx, nil, info, handler); err != nil {
		t.Fatal(err)
	}
	if !called {
		t.Fatal("authorized call did not reach handler")
	}
}

func TestPhoneOnlyRequiresProviderSecrets(t *testing.T) {
	setTestConfig(t)
	t.Setenv("SMSIR_API_KEY_FILE", "")
	t.Setenv("IDENTITY_OTP_SECRET_FILE", "")
	t.Setenv("IDENTITY_PHONE_ONLY", "true")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("phone-only startup accepted an unconfigured provider")
	}
}
