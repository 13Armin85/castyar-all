// Command demo runs the in-memory mock demonstration (internal/mock). It
// needs no configuration and touches no infrastructure.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"

	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/mock"
	"castyar/backend/internal/platform/logging"
)

func main() { os.Exit(run()) }

func run() int {
	fs := flag.NewFlagSet("demo", flag.ContinueOnError)
	verbose := fs.Bool("v", false, "enable debug logging to stderr")
	if err := fs.Parse(os.Args[1:]); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	level := slog.LevelInfo
	if *verbose {
		level = slog.LevelDebug
	}
	logger := logging.New(os.Stderr, logging.Options{Level: level, Format: logging.FormatText}).With("component", "mock")

	ctx, stop := bootstrap.SignalContext(context.Background())
	defer stop()

	fmt.Println("MOCK MODE - in-memory demonstration only.")
	fmt.Println("No PostgreSQL, Redis or object storage is used; nothing is persisted.")
	fmt.Println()

	// Explicit dependency injection: the store is constructed here and handed
	// to the service, which only knows the mock.Store interface.
	svc := mock.NewService(mock.NewMemoryStore(), logger)

	if err := mock.RunDemo(ctx, svc, os.Stdout); err != nil {
		logger.Error("mock demo failed", "error", err)
		return 1
	}
	fmt.Println()
	fmt.Println("Mock demo completed: all steps behaved as expected.")
	return 0
}
