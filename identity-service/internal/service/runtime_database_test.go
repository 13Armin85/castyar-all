package service

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"github.com/google/uuid"
)

func TestRestrictedDatabaseLifecycle(t *testing.T) {
	dsn, addr := os.Getenv("PHONE_TEST_DATABASE_URL"), os.Getenv("PHONE_TEST_REDIS_ADDR")
	if dsn == "" || addr == "" {
		t.Skip("set isolated PHONE_TEST_DATABASE_URL and PHONE_TEST_REDIS_ADDR")
	}
	if !strings.Contains(dsn, "/phone_auth_test") {
		t.Fatal("refusing non-test database")
	}
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	cfg := Config{DatabaseURL: dsn, RedisAddr: addr, ClientTokens: map[string]string{"runtime-test": strings.Repeat("a", 40)}, SessionTTL: time.Hour, PhoneOnly: true, SMSKey: privateSecret(strings.Repeat("k", 32)), OTPSecret: privateSecret(strings.Repeat("h", 32))}
	admin, err := Open(ctx, cfg, logger)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	role, password := "runtime_"+strings.ReplaceAll(uuid.NewString(), "-", ""), uuid.NewString()
	if _, err = admin.DB.Exec(ctx, fmt.Sprintf("CREATE ROLE %s LOGIN PASSWORD '%s' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS", role, password)); err != nil {
		t.Fatal(err)
	}
	var dbName, owner string
	if err = admin.DB.QueryRow(ctx, "SELECT current_database(),current_user").Scan(&dbName, &owner); err != nil {
		t.Fatal(err)
	}
	policy, err := os.ReadFile(filepath.Join("..", "..", "..", "castyar", "deploy", "runtime-db-grants.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = admin.DB.Exec(ctx, strings.NewReplacer("__DATABASE__", dbName, "__OWNER__", owner, "__RUNTIME__", role).Replace(string(policy))); err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	u.User = url.UserPassword(role, password)
	cfg.DatabaseURL, cfg.SkipMigrations = u.String(), true
	runtime, err := Open(ctx, cfg, logger)
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()
	for _, sql := range []string{"CREATE TABLE public.forbidden_table(id integer)", "CREATE TEMP TABLE forbidden_temp(id integer)", "DELETE FROM goose_db_version", "SELECT rolpassword FROM pg_authid", "CREATE ROLE forbidden_role"} {
		if _, err := runtime.DB.Exec(ctx, sql); err == nil {
			t.Fatalf("privileged SQL accepted: %s", sql)
		}
	}
	runtime.sms = &capturedSMS{codes: map[string]string{}}
	ctx = context.WithValue(ctx, clientKey{}, "runtime-test")
	phone := fmtPhone(time.Now().UnixNano() % 1000000000)
	challenge, err := runtime.StartPhoneAuth(ctx, &pb.StartPhoneAuthRequest{Phone: phone, Purpose: "registration", FirstName: "Runtime", LastName: "Test", BrowserBinding: strings.Repeat("a", 64), ClientIp: "192.0.2.11"})
	if err != nil {
		t.Fatal(err)
	}
	code := runtime.sms.(*capturedSMS).code(phone)
	session, err := runtime.VerifyPhoneAuth(ctx, &pb.VerifyPhoneAuthRequest{ChallengeId: challenge.ChallengeId, Code: code, BrowserBinding: strings.Repeat("a", 64), ClientIp: "192.0.2.11"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = runtime.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token}); err != nil {
		t.Fatal(err)
	}
	if err := checkSchema(ctx, runtime.DB); err != nil {
		t.Fatal(err)
	}
	if _, err = admin.DB.Exec(ctx, "INSERT INTO goose_db_version(version_id,is_applied) VALUES(4,false)"); err != nil {
		t.Fatal(err)
	}
	defer admin.DB.Exec(context.Background(), "DELETE FROM goose_db_version WHERE version_id=4 AND NOT is_applied")
	if err := checkSchema(ctx, runtime.DB); err == nil {
		t.Fatal("pending schema accepted by runtime")
	}
}
