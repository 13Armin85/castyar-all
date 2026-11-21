package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"castyar/identity-service/internal/service"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	if err := run(logger); err != nil {
		logger.Error("identity command failed", "error", err)
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	if len(os.Args) < 2 {
		return fmt.Errorf("usage: identity serve | migrate | import-legacy")
	}
	if os.Args[1] != "phone-start" && os.Args[1] != "phone-verify" && len(os.Args) != 2 {
		return fmt.Errorf("unexpected identity command arguments")
	}
	cfg, err := service.LoadConfig()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	switch os.Args[1] {
	case "migrate":
		cfg.SkipMigrations = false
		s, err := service.Open(ctx, cfg, logger)
		if err != nil {
			return err
		}
		s.Close()
		return nil
	case "phone-start", "phone-verify":
		flags := flag.NewFlagSet(os.Args[1], flag.ContinueOnError)
		app := flags.String("app", "castyar", "registered consumer ID")
		phone := flags.String("phone", "", "intended test phone in E.164 or local Iranian format")
		purpose := flags.String("purpose", "login", "login or registration")
		state := flags.String("state", "", "unique private state path")
		if err := flags.Parse(os.Args[2:]); err != nil {
			return err
		}
		ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
		return service.PhoneAcceptance(ctx, cfg, logger, os.Args[1], *app, *phone, *purpose, *state, os.Stdin, os.Stdout)
	case "serve":
		return service.Run(ctx, cfg, logger)
	case "import-legacy":
		ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
		defer cancel()
		count, err := service.ImportLegacy(ctx, cfg, service.SourceDatabaseURL(), logger)
		if err == nil {
			logger.Info("legacy user import complete", "count", count)
		}
		return err
	default:
		return fmt.Errorf("unknown identity command")
	}
}
