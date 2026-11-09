package main

import (
	"context"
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
	if len(os.Args) != 2 {
		return fmt.Errorf("usage: identity serve | import-legacy")
	}
	cfg, err := service.LoadConfig()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	switch os.Args[1] {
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
