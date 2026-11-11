//go:build integration

// Package integration exercises the real infrastructure clients against
// throwaway containers started by Testcontainers. Nothing here ever connects
// to endpoints from the developer's .env: every test builds its own
// configuration pointing at its own isolated container.
//
// Run with: go test -tags=integration -v ./tests/integration/...
// Docker is required; without it the tests FAIL (they are never silently
// reported as passed).
package integration

import (
	"context"
	"errors"
	"io"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/redis/go-redis/v9"
	"github.com/testcontainers/testcontainers-go"
	tcminio "github.com/testcontainers/testcontainers-go/modules/minio"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"

	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/config"
	"castyar/backend/internal/platform/cache"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/storage"
)

// Images match compose.yaml so tests exercise the same server versions.
const (
	postgresImage = "castyar-postgres:18.6-secure"
	redisImage    = "castyar-redis:8.8.4-secure"
	minioImage    = "castyar-storage:20261109-go1.27.4"

	minioUser     = "integration-user"
	minioPassword = "integration-password"
	bucket        = "integration-bucket"
)

func baseEnv() map[string]string {
	return map[string]string{
		"APP_ENV":                  "test",
		"APP_NAME":                 "integration",
		"STARTUP_CONNECT_ATTEMPTS": "3",
		"DB_NAME":                  "unused",
		"DB_USER":                  "unused",
		"DB_PASSWORD":              "unused",
		"S3_ACCESS_KEY":            "unused",
		"S3_SECRET_KEY":            "unused",
		"S3_BUCKET":                bucket,
	}
}

func loadConfig(t *testing.T, env map[string]string) config.Config {
	t.Helper()
	cfg, err := config.Load(config.MapLookup(env))
	if err != nil {
		t.Fatalf("config: %v", err)
	}
	return cfg
}

func startPostgres(t *testing.T, ctx context.Context, customizers ...testcontainers.ContainerCustomizer) map[string]string {
	t.Helper()
	options := []testcontainers.ContainerCustomizer{
		tcpostgres.WithDatabase("itest"),
		tcpostgres.WithUsername("itest"),
		tcpostgres.WithPassword("itest-password"),
		tcpostgres.BasicWaitStrategies(),
	}
	options = append(options, customizers...)
	c, err := tcpostgres.Run(ctx, postgresImage, options...)
	testcontainers.CleanupContainer(t, c)
	if err != nil {
		t.Fatalf("start postgres container (is Docker running?): %v", err)
	}
	dsn, err := c.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	host, port, _ := net.SplitHostPort(u.Host)
	pw, _ := u.User.Password()
	return map[string]string{
		"DB_HOST": host, "DB_PORT": port, "DB_NAME": "itest",
		"DB_USER": u.User.Username(), "DB_PASSWORD": pw, "DB_SSL_MODE": "disable",
	}
}

func startRedis(t *testing.T, ctx context.Context) map[string]string {
	t.Helper()
	c, err := tcredis.Run(ctx, redisImage)
	testcontainers.CleanupContainer(t, c)
	if err != nil {
		t.Fatalf("start redis container (is Docker running?): %v", err)
	}
	uri, err := c.ConnectionString(ctx)
	if err != nil {
		t.Fatal(err)
	}
	return map[string]string{"REDIS_ADDR": strings.TrimPrefix(uri, "redis://")}
}

func startMinio(t *testing.T, ctx context.Context) map[string]string {
	t.Helper()
	c, err := tcminio.Run(ctx, minioImage, tcminio.WithUsername(minioUser), tcminio.WithPassword(minioPassword))
	testcontainers.CleanupContainer(t, c)
	if err != nil {
		t.Fatalf("start minio container (is Docker running?): %v", err)
	}
	endpoint, err := c.ConnectionString(ctx)
	if err != nil {
		t.Fatal(err)
	}
	return map[string]string{
		"S3_ENDPOINT": endpoint, "S3_ACCESS_KEY": minioUser, "S3_SECRET_KEY": minioPassword,
		"S3_USE_TLS": "false", "S3_USE_PATH_STYLE": "true",
	}
}

func merge(maps ...map[string]string) map[string]string {
	out := map[string]string{}
	for _, m := range maps {
		for k, v := range m {
			out[k] = v
		}
	}
	return out
}

func TestPostgres(t *testing.T) {
	ctx := context.Background()
	cfg := loadConfig(t, merge(baseEnv(), startPostgres(t, ctx)))

	pool, err := database.Open(ctx, cfg.Database, "integration")
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(pool.Close)

	var appName string
	if err := pool.QueryRow(ctx, "SELECT current_setting('application_name')").Scan(&appName); err != nil {
		t.Fatal(err)
	}
	if appName != "integration" {
		t.Errorf("application_name = %q", appName)
	}
	if got := pool.Config().MaxConns; got != cfg.Database.MaxConns {
		t.Errorf("MaxConns = %d, want %d", got, cfg.Database.MaxConns)
	}

	t.Run("committed data survives reconnect", func(t *testing.T) {
		if _, err := pool.Exec(ctx, "CREATE TABLE integration_records (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, value text NOT NULL)"); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if _, err := pool.Exec(ctx, "DROP TABLE integration_records"); err != nil {
				t.Error(err)
			}
		})
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(ctx) }() // Already closed after a successful commit.
		var id int64
		if err := tx.QueryRow(ctx, "INSERT INTO integration_records (value) VALUES ($1) RETURNING id", "stored-value").Scan(&id); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		reconnected, err := database.Open(ctx, cfg.Database, "integration-reconnect")
		if err != nil {
			t.Fatal(err)
		}
		defer reconnected.Close()
		var value string
		if err := reconnected.QueryRow(ctx, "SELECT value FROM integration_records WHERE id = $1", id).Scan(&value); err != nil {
			t.Fatal(err)
		}
		if value != "stored-value" {
			t.Fatalf("value after reconnect = %q", value)
		}
	})

	t.Run("wrong password fails without leaking it", func(t *testing.T) {
		bad := cfg.Database
		bad.Password = "definitely-wrong-password"
		bad.ConnectTimeout = 3 * time.Second
		_, err := database.Open(ctx, bad, "integration")
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != "28P01" { // invalid_password
			t.Fatalf("err = %v, want SQLSTATE 28P01", err)
		}
		if strings.Contains(err.Error(), "definitely-wrong-password") {
			t.Fatalf("error leaks password: %v", err)
		}
	})

	t.Run("migrations with empty directory", func(t *testing.T) {
		m, err := database.NewMigrator(pool, emptyMigrationsDir(t))
		if err != nil {
			t.Fatalf("NewMigrator: %v", err)
		}
		defer m.Close()
		if m.HasMigrations() {
			t.Fatal("HasMigrations = true for empty dir")
		}
		if applied, err := m.Up(ctx); err != nil || len(applied) != 0 {
			t.Fatalf("Up = %v, %v", applied, err)
		}
		if v, err := m.Down(ctx); err != nil || v != 0 {
			t.Fatalf("Down = %d, %v", v, err)
		}
		if s, err := m.Status(ctx); err != nil || len(s) != 0 {
			t.Fatalf("Status = %v, %v", s, err)
		}
	})

	t.Run("migrations up and down", func(t *testing.T) {
		// A test-only migration in a temp dir, applied to this throwaway
		// container only. It is not part of the project schema.
		dir := emptyMigrationsDir(t)
		probe := "-- +goose Up\nCREATE TABLE integration_probe (id int);\n\n-- +goose Down\nDROP TABLE integration_probe;\n"
		if err := os.WriteFile(filepath.Join(dir, "00001_probe.sql"), []byte(probe), 0o600); err != nil {
			t.Fatal(err)
		}

		m, err := database.NewMigrator(pool, dir)
		if err != nil {
			t.Fatalf("NewMigrator: %v", err)
		}
		defer m.Close()

		applied, err := m.Up(ctx)
		if err != nil || len(applied) != 1 || applied[0] != 1 {
			t.Fatalf("Up = %v, %v", applied, err)
		}
		states, err := m.Status(ctx)
		if err != nil || len(states) != 1 || !states[0].Applied {
			t.Fatalf("Status = %+v, %v", states, err)
		}
		if again, err := m.Up(ctx); err != nil || len(again) != 0 {
			t.Fatalf("second Up = %v, %v (must be idempotent)", again, err)
		}
		if v, err := m.Down(ctx); err != nil || v != 1 {
			t.Fatalf("Down = %d, %v", v, err)
		}
		var exists bool
		if err := pool.QueryRow(ctx, "SELECT to_regclass('integration_probe') IS NOT NULL").Scan(&exists); err != nil {
			t.Fatal(err)
		}
		if exists {
			t.Error("table still exists after Down")
		}
		// The pool must remain usable: closing the migrator must not close it.
		if err := m.Close(); err != nil {
			t.Fatal(err)
		}
		if err := pool.Ping(ctx); err != nil {
			t.Fatalf("pool unusable after migrator close: %v", err)
		}
	})
}

// emptyMigrationsDir mimics the repository's migrations/ (README only).
func emptyMigrationsDir(t *testing.T) string {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "README.md"), []byte("# not a migration\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestRedis(t *testing.T) {
	ctx := context.Background()
	cfg := loadConfig(t, merge(baseEnv(), startRedis(t, ctx)))

	client, err := cache.Open(ctx, cfg.Redis, "integration")
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if err := cache.Ping(ctx, client, time.Second); err != nil {
		t.Fatalf("Ping: %v", err)
	}
	if got := client.Options().PoolSize; got != cfg.Redis.PoolSize {
		t.Errorf("PoolSize = %d", got)
	}
	if err := client.Set(ctx, "integration:key", "stored-value", time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	if value, err := client.Get(ctx, "integration:key").Result(); err != nil || value != "stored-value" {
		t.Fatalf("GET = %q, %v", value, err)
	}
	if err := client.Close(); err != nil {
		t.Fatal(err)
	}
	if err := client.Ping(ctx).Err(); !errors.Is(err, redis.ErrClosed) {
		t.Errorf("Ping after Close = %v, want ErrClosed", err)
	}

	t.Run("unreachable address fails within timeout", func(t *testing.T) {
		bad := cfg.Redis
		bad.Addr = "127.0.0.1:1"
		bad.ConnectTimeout = 500 * time.Millisecond
		start := time.Now()
		if _, err := cache.Open(ctx, bad, "integration"); err == nil {
			t.Fatal("expected error")
		}
		if elapsed := time.Since(start); elapsed > 5*time.Second {
			t.Errorf("took %s, timeout not honoured", elapsed)
		}
	})
}

func TestStorage(t *testing.T) {
	ctx := context.Background()
	cfg := loadConfig(t, merge(baseEnv(), startMinio(t, ctx)))
	client := storage.New(cfg.Storage)

	if err := client.CheckBucket(ctx); !errors.Is(err, storage.ErrBucketNotFound) {
		t.Fatalf("CheckBucket before create = %v, want ErrBucketNotFound", err)
	}
	created, err := client.EnsureBucket(ctx)
	if err != nil || !created {
		t.Fatalf("EnsureBucket = %v, %v", created, err)
	}
	if err := client.CheckBucket(ctx); err != nil {
		t.Fatalf("CheckBucket after create: %v", err)
	}
	if created, err := client.EnsureBucket(ctx); err != nil || created {
		t.Fatalf("second EnsureBucket = %v, %v (must be idempotent)", created, err)
	}

	t.Run("object upload download and delete", func(t *testing.T) {
		key := aws.String("integration/object.txt")
		_, err := client.S3().PutObject(ctx, &s3.PutObjectInput{
			Bucket: aws.String(bucket), Key: key, Body: strings.NewReader("stored-object"),
		})
		if err != nil {
			t.Fatal(err)
		}
		object, err := client.S3().GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(bucket), Key: key})
		if err != nil {
			t.Fatal(err)
		}
		defer object.Body.Close()
		data, err := io.ReadAll(object.Body)
		if err != nil || string(data) != "stored-object" {
			t.Fatalf("download = %q, %v", data, err)
		}
		if _, err := client.S3().DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(bucket), Key: key}); err != nil {
			t.Fatal(err)
		}
	})

	t.Run("wrong credentials are classified", func(t *testing.T) {
		bad := cfg.Storage
		bad.SecretKey = "wrong-secret-key"
		err := storage.New(bad).CheckBucket(ctx)
		if !errors.Is(err, storage.ErrAccessDenied) {
			t.Fatalf("err = %v, want ErrAccessDenied", err)
		}
		if strings.Contains(err.Error(), "wrong-secret-key") {
			t.Fatalf("error leaks secret: %v", err)
		}
	})
}

func TestBootstrapConnectAll(t *testing.T) {
	ctx := context.Background()
	env := merge(baseEnv(), startPostgres(t, ctx), startRedis(t, ctx), startMinio(t, ctx))
	cfg := loadConfig(t, env)

	if _, err := storage.New(cfg.Storage).EnsureBucket(ctx); err != nil {
		t.Fatal(err)
	}

	infra, err := bootstrap.Connect(ctx, cfg, logging.Discard(), bootstrap.Requirements{Database: true, Cache: true, Storage: true})
	if err != nil {
		t.Fatalf("Connect: %v", err)
	}
	if infra.DB == nil || infra.Redis == nil || infra.Storage == nil {
		t.Fatal("missing client")
	}

	closeCtx, cancel := context.WithTimeout(ctx, cfg.App.ShutdownTimeout)
	defer cancel()
	if err := infra.Close(closeCtx); err != nil {
		t.Fatalf("Close: %v", err)
	}
	if err := infra.Redis.Ping(ctx).Err(); !errors.Is(err, redis.ErrClosed) {
		t.Errorf("redis still open after Close: %v", err)
	}
	if err := infra.DB.Ping(ctx); err == nil {
		t.Error("postgres pool still usable after Close")
	}
}
