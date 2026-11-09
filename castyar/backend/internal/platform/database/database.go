// Package database provides the PostgreSQL connection pool and schema
// migration runner. It deliberately contains no tables, queries or
// repositories: those belong to feature modules that will be designed once
// real requirements exist.
package database

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"

	"castyar/backend/internal/config"
)

// Open creates a pgx connection pool and verifies it with a ping bounded by
// cfg.ConnectTimeout. On any failure no pool is leaked.
//
// applicationName is reported to PostgreSQL (visible in pg_stat_activity).
func Open(ctx context.Context, cfg config.Database, applicationName string) (*pgxpool.Pool, error) {
	poolCfg, err := pgxpool.ParseConfig(cfg.ConnString())
	if err != nil {
		// pgconn redacts passwords in parse errors; we still avoid echoing
		// the connection string ourselves.
		return nil, fmt.Errorf("parse postgres config for %s: %w", cfg.Target(), err)
	}
	poolCfg.MaxConns = cfg.MaxConns
	poolCfg.MinConns = cfg.MinConns
	poolCfg.ConnConfig.ConnectTimeout = cfg.ConnectTimeout
	if applicationName != "" {
		poolCfg.ConnConfig.RuntimeParams["application_name"] = applicationName
	}

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, fmt.Errorf("create postgres pool for %s: %w", cfg.Target(), err)
	}

	pingCtx, cancel := context.WithTimeout(ctx, cfg.ConnectTimeout)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping postgres at %s: %w", cfg.Target(), err)
	}
	return pool, nil
}
