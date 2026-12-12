// Command app runs the HTTP backend and operational commands.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"runtime/debug"
	"strings"
	"time"

	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/config"
	"castyar/backend/internal/platform/database"
)

// version is set at build time with -ldflags "-X main.version=...".
var version = "dev"

const usage = `Usage: app <command> [arguments]

Commands:
  serve                      run the HTTP backend
  init                       apply migrations and provision the local storage bucket
  identity-finalize          verify imported users via gRPC and remove legacy credentials
  avatar-migrate             copy and verify legacy avatars via privileged gRPC
  plan set <profile-id> <id>  assign free, silver or gold (operator only)
  admin bootstrap <handle>   grant the first owner role (operator only)
  migrate up                 apply all pending migrations
  migrate down [-yes]        roll back the most recent migration (-yes required in production)
  migrate status             list migrations and whether they are applied
  migrate create <name>      create a new empty SQL migration in MIGRATIONS_DIR
  storage init-dev-bucket    create S3_BUCKET if missing (development/test only)
  version                    print build information
  help                       show this help

Related binaries: doctor (infrastructure diagnostics), demo (in-memory mock).
Configuration is read from the environment and an optional .env file.
`

// errUsage marks command-line mistakes; they exit with status 2.
var errUsage = errors.New("usage error")

func main() {
	err := run(os.Args[1:], os.Stdout, os.Stderr)
	switch {
	case err == nil:
	case errors.Is(err, errUsage):
		fmt.Fprintln(os.Stderr, err)
		fmt.Fprint(os.Stderr, "\n"+usage)
		os.Exit(2)
	default:
		os.Exit(1) // already logged
	}
}

func run(args []string, stdout, stderr io.Writer) error {
	if len(args) == 0 {
		return fmt.Errorf("%w: no command given", errUsage)
	}
	switch args[0] {
	case "help", "-h", "--help":
		_, err := fmt.Fprint(stdout, usage)
		return err
	case "version":
		_, err := fmt.Fprintln(stdout, buildVersion())
		return err
	case "serve":
		if len(args) != 1 {
			return fmt.Errorf("%w: serve does not accept arguments", errUsage)
		}
		return withRuntime(stderr, bootstrap.Requirements{Database: true, Cache: true, Storage: true}, serve)
	case "init":
		if len(args) != 1 {
			return fmt.Errorf("%w: init does not accept arguments", errUsage)
		}
		return withRuntime(stderr, bootstrap.Requirements{Database: true}, func(ctx context.Context, rt deps) error {
			return initialize(ctx, rt, stdout)
		})
	case "migrate":
		if len(args) > 1 && args[1] == "create" {
			return migrateCreate(args[2:], stderr)
		}
		return withRuntime(stderr, bootstrap.Requirements{Database: true}, func(ctx context.Context, rt deps) error {
			return migrate(ctx, rt, args[1:], stdout)
		})
	case "identity-finalize":
		if len(args) != 1 {
			return fmt.Errorf("%w: identity-finalize does not accept arguments", errUsage)
		}
		return withRuntime(stderr, bootstrap.Requirements{Database: true, Cache: true}, finalizeIdentity)
	case "avatar-migrate":
		if len(args) != 1 {
			return fmt.Errorf("%w: avatar-migrate does not accept arguments", errUsage)
		}
		return withRuntime(stderr, bootstrap.Requirements{Database: true, Storage: true}, migrateAvatars)
	case "storage":
		return withRuntime(stderr, bootstrap.Requirements{}, func(ctx context.Context, rt deps) error {
			return storageCmd(ctx, rt, args[1:], stdout)
		})
	case "site":
		return withRuntime(stderr, bootstrap.Requirements{Database: true}, func(ctx context.Context, rt deps) error { return siteCommand(ctx, rt, args[1:], stdout) })
	case "admin":
		if len(args) != 3 || args[1] != "bootstrap" {
			return errUsage
		}
		return withRuntime(stderr, bootstrap.Requirements{Database: true}, func(ctx context.Context, rt deps) error {
			return bootstrapAdmin(ctx, rt, args[2], stdout)
		})
	case "plan":
		profileID, plan, err := parsePlanArgs(args[1:])
		if err != nil {
			return err
		}
		return withRuntime(stderr, bootstrap.Requirements{Database: true}, func(ctx context.Context, rt deps) error {
			if len(args) == 6 {
				until, _ := time.Parse(time.RFC3339, args[5])
				return setPlan(ctx, rt, profileID, plan, stdout, &until)
			}
			return setPlan(ctx, rt, profileID, plan, stdout)
		})
	default:
		return fmt.Errorf("%w: unknown command %q", errUsage, args[0])
	}
}

// deps bundles what a command receives from bootstrap.
type deps struct {
	cfg    config.Config
	logger *slog.Logger
	infra  *bootstrap.Infrastructure
}

// withRuntime performs the standard lifecycle: load config, build logger,
// connect required infrastructure, run fn under a signal-aware context, and
// close everything within SHUTDOWN_TIMEOUT. Errors are logged here once.
func withRuntime(stderr io.Writer, req bootstrap.Requirements, fn func(context.Context, deps) error) (err error) {
	lookup, err := config.ProcessLookup()
	if err != nil {
		fmt.Fprintln(stderr, "configuration:", err)
		return err
	}
	cfg, err := config.Load(lookup)
	if err != nil {
		fmt.Fprintln(stderr, err)
		return err
	}
	logger := bootstrap.NewLogger(stderr, cfg.App)
	defer func() {
		if err != nil && !errors.Is(err, errUsage) {
			logger.Error("command failed", "error", err)
		}
	}()

	ctx, stop := bootstrap.SignalContext(context.Background())
	defer stop()

	logger.Debug("starting", "mode", cfg.App.Mode, "version", version)
	infra, err := bootstrap.Connect(ctx, cfg, logger, req)
	if err != nil {
		return err
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), cfg.App.ShutdownTimeout)
		defer cancel()
		if cerr := infra.Close(closeCtx); cerr != nil {
			err = errors.Join(err, cerr)
		}
	}()

	if err := fn(ctx, deps{cfg: cfg, logger: logger, infra: infra}); err != nil {
		if ctx.Err() != nil {
			return fmt.Errorf("interrupted: %w", err)
		}
		return err
	}
	return nil
}

func buildVersion() string {
	v := version
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, s := range info.Settings {
			if s.Key == "vcs.revision" && len(s.Value) >= 12 {
				v += " (" + s.Value[:12] + ")"
			}
		}
		v += " " + info.GoVersion
	}
	return v
}

func migrateCreate(args []string, stderr io.Writer) error {
	if len(args) != 1 || strings.TrimSpace(args[0]) == "" {
		return fmt.Errorf("%w: migrate create requires exactly one name", errUsage)
	}
	// Only MIGRATIONS_DIR is needed; no database connection is opened.
	lookup, err := config.ProcessLookup()
	if err != nil {
		fmt.Fprintln(stderr, "configuration:", err)
		return err
	}
	dir := "migrations"
	if v, ok := lookup("MIGRATIONS_DIR"); ok && strings.TrimSpace(v) != "" {
		dir = strings.TrimSpace(v)
	}
	if err := database.CreateMigration(dir, args[0]); err != nil {
		fmt.Fprintln(stderr, err)
		return err
	}
	return nil
}
