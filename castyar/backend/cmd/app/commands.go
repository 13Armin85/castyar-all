package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"text/tabwriter"
	"time"

	"castyar/backend/internal/config"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/storage"
)

func migrate(ctx context.Context, rt deps, args []string, stdout io.Writer) error {
	if len(args) == 0 {
		return fmt.Errorf("%w: migrate requires a subcommand (up, down, status, create)", errUsage)
	}

	fs := flag.NewFlagSet("migrate "+args[0], flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	confirm := fs.Bool("yes", false, "confirm a rollback in production")
	if err := fs.Parse(args[1:]); err != nil || fs.NArg() > 0 {
		return fmt.Errorf("%w: invalid arguments for migrate %s", errUsage, args[0])
	}

	migrator, err := database.NewMigrator(rt.infra.DB, rt.cfg.Database.MigrationsDir)
	if err != nil {
		return err
	}
	defer func() {
		if cerr := migrator.Close(); cerr != nil {
			rt.logger.Warn("closing migrator", "error", cerr)
		}
	}()

	dir := rt.cfg.Database.MigrationsDir
	if !migrator.HasMigrations() {
		rt.logger.Info("no migration files found; schema is unchanged", "dir", dir)
	}

	switch args[0] {
	case "up":
		applied, err := migrator.Up(ctx)
		if err != nil {
			return err
		}
		rt.logger.Info("migrations applied", "count", len(applied), "versions", applied)
		return nil

	case "down":
		if rt.cfg.App.IsProduction() && !*confirm {
			return fmt.Errorf("%w: refusing to roll back in production without -yes", errUsage)
		}
		version, err := migrator.Down(ctx)
		if err != nil {
			return err
		}
		if version == 0 {
			rt.logger.Info("nothing to roll back")
		} else {
			rt.logger.Info("migration rolled back", "version", version)
		}
		return nil

	case "status":
		states, err := migrator.Status(ctx)
		if err != nil {
			return err
		}
		tw := tabwriter.NewWriter(stdout, 0, 0, 2, ' ', 0)
		fmt.Fprintln(tw, "VERSION\tSTATE\tAPPLIED AT\tSOURCE")
		for _, s := range states {
			state, at := "pending", "-"
			if s.Applied {
				state, at = "applied", s.AppliedAt.UTC().Format(time.RFC3339)
			}
			fmt.Fprintf(tw, "%d\t%s\t%s\t%s\n", s.Version, state, at, s.Source)
		}
		if len(states) == 0 {
			fmt.Fprintln(tw, "(none)\t\t\t")
		}
		return tw.Flush()

	default:
		return fmt.Errorf("%w: unknown migrate subcommand %q", errUsage, args[0])
	}
}

func storageCmd(ctx context.Context, rt deps, args []string, stdout io.Writer) error {
	if len(args) != 1 || args[0] != "init-dev-bucket" {
		return fmt.Errorf("%w: storage supports only: init-dev-bucket", errUsage)
	}
	if rt.cfg.App.Env != config.EnvDevelopment && rt.cfg.App.Env != config.EnvTest {
		return fmt.Errorf("%w: init-dev-bucket is only allowed when APP_ENV is development or test", errUsage)
	}

	client := storage.New(rt.cfg.Storage)
	ctx, cancel := context.WithTimeout(ctx, 2*rt.cfg.Storage.ConnectTimeout)
	defer cancel()
	created, err := client.EnsureBucket(ctx)
	if err != nil {
		return err
	}
	if created {
		_, err = fmt.Fprintf(stdout, "created bucket %q\n", client.Bucket())
	} else {
		_, err = fmt.Fprintf(stdout, "bucket %q already exists\n", client.Bucket())
	}
	return err
}
