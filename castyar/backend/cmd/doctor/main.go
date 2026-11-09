// Command doctor checks configuration and real connectivity to PostgreSQL,
// Redis and S3-compatible object storage, then prints a pass/fail report.
//
// Exit codes: 0 all checks passed, 1 at least one check failed, 2 usage error.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"time"

	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/config"
	"castyar/backend/internal/doctor"
	"castyar/backend/internal/identity"
	"castyar/backend/internal/platform/cache"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/storage"
)

const (
	nameConfig   = "Configuration"
	namePostgres = "PostgreSQL"
	nameRedis    = "Redis"
	nameStorage  = "Object Store"
	nameIdentity = "Identity gRPC"
)

func main() { os.Exit(run()) }

func run() int {
	fs := flag.NewFlagSet("doctor", flag.ContinueOnError)
	timeout := fs.Duration("timeout", 10*time.Second, "timeout for each connectivity check")
	if err := fs.Parse(os.Args[1:]); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	ctx, stop := bootstrap.SignalContext(context.Background())
	defer stop()

	cfg, err := loadConfig()
	if err != nil {
		results := append([]doctor.Result{{Name: nameConfig, Status: doctor.StatusFail, Err: err}},
			doctor.NotRun(namePostgres, nameRedis, nameStorage, nameIdentity)...)
		return report(results)
	}

	// Check failures are reported in the table; client-library chatter goes
	// to stderr only at LOG_LEVEL=debug.
	cache.RouteInternalLogs(bootstrap.NewLogger(os.Stderr, cfg.App))

	appName := cfg.App.Name + "-doctor"
	checks := []doctor.Check{
		{Name: nameIdentity, Target: cfg.Identity.Address, Run: func(ctx context.Context) error {
			client, err := identity.New(cfg.Identity)
			if err != nil {
				return err
			}
			defer func() { _ = client.Close() }()
			return client.Check(ctx)
		}},
		{
			Name:   namePostgres,
			Target: cfg.Database.Target(),
			Run: func(ctx context.Context) error {
				pool, err := database.Open(ctx, cfg.Database, appName)
				if err != nil {
					return err
				}
				pool.Close()
				return nil
			},
		},
		{
			Name:   nameRedis,
			Target: cfg.Redis.Addr,
			Run: func(ctx context.Context) error {
				client, err := cache.Open(ctx, cfg.Redis, appName)
				if err != nil {
					return err
				}
				return client.Close()
			},
		},
		{
			Name:   nameStorage,
			Target: cfg.Storage.Target(),
			Run: func(ctx context.Context) error {
				err := storage.New(cfg.Storage).CheckBucket(ctx)
				if errors.Is(err, storage.ErrBucketNotFound) && !cfg.App.IsProduction() {
					return fmt.Errorf("%w\nhint: create the local bucket with `make dev-bucket` (or `go run ./cmd/app storage init-dev-bucket`)", err)
				}
				return err
			},
		},
	}

	results := append([]doctor.Result{{Name: nameConfig, Target: "APP_ENV=" + string(cfg.App.Env), Status: doctor.StatusPass}},
		doctor.Run(ctx, *timeout, checks)...)
	return report(results)
}

func loadConfig() (config.Config, error) {
	lookup, err := config.ProcessLookup()
	if err != nil {
		return config.Config{}, err
	}
	return config.Load(lookup)
}

func report(results []doctor.Result) int {
	if err := doctor.Write(os.Stdout, results); err != nil {
		fmt.Fprintln(os.Stderr, "doctor: write report:", err)
		return 1
	}
	if !doctor.Healthy(results) {
		return 1
	}
	return 0
}
