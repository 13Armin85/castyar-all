// Package httpapi serves backend information and live infrastructure readiness.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"castyar/backend/internal/doctor"
)

// NewHandler exposes liveness separately from dependency readiness. Public
// responses contain statuses only; dependency errors remain in server logs.
func NewHandler(name, version string, checks []doctor.Check, timeout time.Duration, logger *slog.Logger, applications ...*Application) http.Handler {
	mux := chi.NewRouter()
	mux.Use(middleware.RequestID, middleware.Recoverer, securityHeaders)
	mux.Get("/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{
			"service": name, "version": version, "health": "/healthz", "readiness": "/readyz",
		})
	})
	mux.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.Get("/readyz", func(w http.ResponseWriter, r *http.Request) {
		results := doctor.Run(r.Context(), timeout, checks)
		code, status := http.StatusOK, "ready"
		if !doctor.Healthy(results) {
			code, status = http.StatusServiceUnavailable, "unavailable"
		}
		dependencies := make(map[string]string, len(results))
		for _, result := range results {
			dependencies[result.Name] = string(result.Status)
			if result.Err != nil {
				logger.Warn("readiness check failed", "dependency", result.Name, "error", result.Err)
			}
		}
		writeJSON(w, code, struct {
			Status string            `json:"status"`
			Checks map[string]string `json:"checks"`
		}{status, dependencies})
	})
	for _, app := range applications {
		mux.Mount("/api/v1", app.Routes())
	}
	return mux
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// Serve stops accepting connections on cancellation and drains active requests
// before the caller closes database/cache clients.
func Serve(ctx context.Context, listener net.Listener, handler http.Handler, shutdownTimeout time.Duration, logger *slog.Logger) error {
	server := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       120 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
		ErrorLog:          slog.NewLogLogger(logger.Handler(), slog.LevelError),
	}
	stopped := make(chan error, 1)
	go func() { stopped <- server.Serve(listener) }()
	select {
	case err := <-stopped:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return fmt.Errorf("serve HTTP: %w", err)
	case <-ctx.Done():
		logger.Info("stopping HTTP server")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			_ = server.Close()
			return fmt.Errorf("shutdown HTTP: %w", err)
		}
		return nil
	}
}
