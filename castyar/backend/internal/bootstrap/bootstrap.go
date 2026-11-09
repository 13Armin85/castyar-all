// Package bootstrap wires configuration, logging and infrastructure clients
// into a running process and tears them down again.
//
// Lifecycle of every command:
//
//  1. Load and validate configuration (config.Load).
//  2. Build the logger (NewLogger).
//  3. Connect the infrastructure the command needs (Connect), with bounded
//     retries so container start-up races do not fail the process.
//  4. Run the command under a context cancelled by SIGINT/SIGTERM
//     (SignalContext).
//  5. Close every opened resource in reverse order within
//     SHUTDOWN_TIMEOUT (Infrastructure.Close).
package bootstrap

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"castyar/backend/internal/config"
	"castyar/backend/internal/platform/cache"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/retry"
	"castyar/backend/internal/platform/storage"
)

// NewLogger builds the process logger from App settings and tags every
// record with the application name and environment.
func NewLogger(w io.Writer, app config.App) *slog.Logger {
	return logging.New(w, logging.Options{
		Level:  app.LogLevel,
		Format: logging.Format(app.LogFormat),
	}).With("app", app.Name, "env", string(app.Env))
}

// SignalContext returns a context cancelled on SIGINT or SIGTERM.
func SignalContext(parent context.Context) (context.Context, context.CancelFunc) {
	return signal.NotifyContext(parent, os.Interrupt, syscall.SIGTERM)
}

// Requirements selects which infrastructure a command needs. Commands
// connect only to what they use.
type Requirements struct {
	Database bool
	Cache    bool
	Storage  bool
}

// Infrastructure holds the connected clients. Fields for services that were
// not required are nil.
type Infrastructure struct {
	DB      *pgxpool.Pool
	Redis   *redis.Client
	Storage *storage.Client

	closers []closer
	logger  *slog.Logger
}

type closer struct {
	name string
	fn   func() error
}

// connectors are the real client constructors; tests substitute fakes to
// exercise wiring and cleanup without Docker.
type connectors struct {
	database func(context.Context, config.Database, string) (*pgxpool.Pool, error)
	cache    func(context.Context, config.Redis, string) (*redis.Client, error)
	storage  func(context.Context, config.Storage) (*storage.Client, error)
}

var defaultConnectors = connectors{
	database: database.Open,
	cache:    cache.Open,
	storage: func(ctx context.Context, cfg config.Storage) (*storage.Client, error) {
		c := storage.New(cfg)
		checkCtx, cancel := context.WithTimeout(ctx, cfg.ConnectTimeout)
		defer cancel()
		if err := c.CheckBucket(checkCtx); err != nil {
			return nil, err
		}
		return c, nil
	},
}

// Connect opens the required infrastructure. If any dependency fails, the
// ones already opened are closed before the error is returned.
func Connect(ctx context.Context, cfg config.Config, logger *slog.Logger, req Requirements) (*Infrastructure, error) {
	return connect(ctx, cfg, logger, req, defaultConnectors)
}

func connect(ctx context.Context, cfg config.Config, logger *slog.Logger, req Requirements, c connectors) (_ *Infrastructure, err error) {
	infra := &Infrastructure{logger: logger}
	defer func() {
		if err != nil {
			closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cfg.App.ShutdownTimeout)
			defer cancel()
			if cerr := infra.Close(closeCtx); cerr != nil {
				err = errors.Join(err, cerr)
			}
		}
	}()

	policy := retry.DefaultPolicy(cfg.App.ConnectAttempts)
	attempt := func(name string, fn func(context.Context) error) error {
		start := time.Now()
		err := retry.Do(ctx, policy, func(n int, wait time.Duration, err error) {
			logger.Warn("dependency not ready, retrying", "dependency", name, "attempt", n, "retry_in", wait, "error", err)
		}, fn)
		if err != nil {
			return fmt.Errorf("connect %s: %w", name, err)
		}
		logger.Info("dependency connected", "dependency", name, "elapsed", time.Since(start).Round(time.Millisecond))
		return nil
	}

	if req.Database {
		if err := attempt("postgres", func(ctx context.Context) error {
			pool, err := c.database(ctx, cfg.Database, cfg.App.Name)
			infra.DB = pool
			return err
		}); err != nil {
			return nil, err
		}
		infra.add("postgres", func() error { infra.DB.Close(); return nil })
	}

	if req.Cache {
		cache.RouteInternalLogs(logger)
		if err := attempt("redis", func(ctx context.Context) error {
			client, err := c.cache(ctx, cfg.Redis, cfg.App.Name)
			infra.Redis = client
			return err
		}); err != nil {
			return nil, err
		}
		infra.add("redis", infra.Redis.Close)
	}

	if req.Storage {
		if err := attempt("object-storage", func(ctx context.Context) error {
			client, err := c.storage(ctx, cfg.Storage)
			infra.Storage = client
			return err
		}); err != nil {
			return nil, err
		}
		// The S3 client holds no long-lived resources beyond idle HTTP
		// connections, which the transport reclaims; nothing to close.
	}

	return infra, nil
}

func (i *Infrastructure) add(name string, fn func() error) {
	i.closers = append(i.closers, closer{name: name, fn: fn})
}

// Close releases resources in reverse order of acquisition. It returns all
// close errors joined, or a timeout error if ctx expires first. It is safe
// to call more than once.
func (i *Infrastructure) Close(ctx context.Context) error {
	if i == nil || len(i.closers) == 0 {
		return nil
	}
	closers := i.closers
	i.closers = nil

	done := make(chan error, 1)
	go func() {
		var errs []error
		for idx := len(closers) - 1; idx >= 0; idx-- {
			c := closers[idx]
			if err := c.fn(); err != nil {
				errs = append(errs, fmt.Errorf("close %s: %w", c.name, err))
				continue
			}
			if i.logger != nil {
				i.logger.Debug("dependency closed", "dependency", c.name)
			}
		}
		done <- errors.Join(errs...)
	}()

	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return fmt.Errorf("shutdown did not finish in time: %w", ctx.Err())
	}
}
