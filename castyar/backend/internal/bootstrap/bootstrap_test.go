package bootstrap

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"castyar/backend/internal/config"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/storage"
)

func testConfig() config.Config {
	return config.Config{App: config.App{Name: "test", ConnectAttempts: 2, ShutdownTimeout: time.Second}}
}

func TestConnectNothingRequired(t *testing.T) {
	infra, err := Connect(context.Background(), testConfig(), logging.Discard(), Requirements{})
	if err != nil {
		t.Fatalf("Connect: %v", err)
	}
	if infra.DB != nil || infra.Redis != nil || infra.Storage != nil {
		t.Error("clients created although none were required")
	}
	if err := infra.Close(context.Background()); err != nil {
		t.Errorf("Close: %v", err)
	}
}

func TestConnectCleansUpOnPartialFailure(t *testing.T) {
	storageErr := errors.New("bucket unreachable")
	// redis.NewClient connects lazily, so this is a real client without a server.
	redisClient := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1"})
	storageCalls := 0

	fakes := connectors{
		database: func(context.Context, config.Database, string) (*pgxpool.Pool, error) {
			t.Fatal("database must not be connected when not required")
			return nil, nil
		},
		cache: func(context.Context, config.Redis, string) (*redis.Client, error) { return redisClient, nil },
		storage: func(context.Context, config.Storage) (*storage.Client, error) {
			storageCalls++
			return nil, storageErr
		},
	}

	_, err := connect(context.Background(), testConfig(), logging.Discard(), Requirements{Cache: true, Storage: true}, fakes)
	if !errors.Is(err, storageErr) {
		t.Fatalf("err = %v, want storage error", err)
	}
	if storageCalls != 2 {
		t.Errorf("storage attempts = %d, want 2 (STARTUP_CONNECT_ATTEMPTS)", storageCalls)
	}
	if pingErr := redisClient.Ping(context.Background()).Err(); !errors.Is(pingErr, redis.ErrClosed) {
		t.Errorf("redis client not closed after failure: %v", pingErr)
	}
}

func TestConnectRetriesThenSucceeds(t *testing.T) {
	calls := 0
	redisClient := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1"})
	fakes := connectors{
		cache: func(context.Context, config.Redis, string) (*redis.Client, error) {
			calls++
			if calls == 1 {
				return nil, errors.New("not ready")
			}
			return redisClient, nil
		},
	}
	var logs bytes.Buffer
	logger := logging.New(&logs, logging.Options{})

	infra, err := connect(context.Background(), testConfig(), logger, Requirements{Cache: true}, fakes)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	if infra.Redis != redisClient {
		t.Error("redis client not wired")
	}
	if !strings.Contains(logs.String(), "retrying") {
		t.Errorf("retry not logged:\n%s", logs.String())
	}
	if err := infra.Close(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func TestCloseOrderAndErrors(t *testing.T) {
	var order []string
	errB := errors.New("b failed")
	infra := &Infrastructure{}
	infra.add("a", func() error { order = append(order, "a"); return nil })
	infra.add("b", func() error { order = append(order, "b"); return errB })
	infra.add("c", func() error { order = append(order, "c"); return nil })

	err := infra.Close(context.Background())
	if !errors.Is(err, errB) {
		t.Fatalf("err = %v, want errB", err)
	}
	if strings.Join(order, ",") != "c,b,a" {
		t.Errorf("close order = %v, want reverse acquisition order", order)
	}
	if err := infra.Close(context.Background()); err != nil {
		t.Errorf("second Close = %v, want nil", err)
	}
}

func TestCloseTimeout(t *testing.T) {
	release := make(chan struct{})
	defer close(release)
	infra := &Infrastructure{}
	infra.add("stuck", func() error { <-release; return nil })

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if err := infra.Close(ctx); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want deadline exceeded", err)
	}
}

func TestNewLoggerTagsRecords(t *testing.T) {
	var buf bytes.Buffer
	logger := NewLogger(&buf, config.App{Name: "svc", Env: config.EnvTest, LogFormat: config.LogFormatJSON})
	logger.Info("hello")
	out := buf.String()
	if !strings.Contains(out, `"app":"svc"`) || !strings.Contains(out, `"env":"test"`) {
		t.Errorf("missing tags: %s", out)
	}
}
