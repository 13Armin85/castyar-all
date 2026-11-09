// Package cache provides the Redis client. It defines no key layout and no
// caching policy: feature modules that need Redis receive the *redis.Client
// (or a narrow interface they declare themselves) through explicit wiring.
package cache

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/redis/go-redis/v9"

	"castyar/backend/internal/config"
)

// Open creates a Redis client and verifies it with PING, bounded by
// cfg.ConnectTimeout. On failure the client is closed before returning.
func Open(ctx context.Context, cfg config.Redis, clientName string) (*redis.Client, error) {
	client := redis.NewClient(&redis.Options{
		Addr:         cfg.Addr,
		Password:     cfg.Password.Reveal(),
		DB:           cfg.DB,
		PoolSize:     cfg.PoolSize,
		DialTimeout:  cfg.ConnectTimeout,
		ClientName:   clientName,
		ReadTimeout:  3 * cfg.ConnectTimeout / 5,
		WriteTimeout: 3 * cfg.ConnectTimeout / 5,
		// Readiness and callers may impose a shorter deadline than the
		// connection's normal socket timeouts.
		ContextTimeoutEnabled: true,
	})

	if err := Ping(ctx, client, cfg.ConnectTimeout); err != nil {
		_ = client.Close() // the ping error is the one worth reporting
		return nil, fmt.Errorf("redis at %s: %w", cfg.Addr, err)
	}
	return client, nil
}

// RouteInternalLogs sends go-redis's own diagnostic output (dial retries,
// pool warnings) to logger at debug level instead of raw stderr.
//
// go-redis only offers a package-global logger, so this is process-wide;
// call it once during start-up, before opening clients.
func RouteInternalLogs(logger *slog.Logger) {
	redis.SetLogger(slogAdapter{logger: logger})
}

type slogAdapter struct{ logger *slog.Logger }

func (a slogAdapter) Printf(ctx context.Context, format string, v ...any) {
	a.logger.DebugContext(ctx, fmt.Sprintf(format, v...), "component", "go-redis")
}

// Ping sends PING with the given timeout.
func Ping(ctx context.Context, client *redis.Client, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	if err := client.Ping(ctx).Err(); err != nil {
		return fmt.Errorf("ping: %w", err)
	}
	return nil
}
