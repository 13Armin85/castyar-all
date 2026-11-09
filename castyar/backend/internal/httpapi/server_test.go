package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"castyar/backend/internal/doctor"
	"castyar/backend/internal/platform/logging"
)

func TestReadinessFailureDoesNotAffectLiveness(t *testing.T) {
	checks := []doctor.Check{
		{Name: "postgres", Run: func(context.Context) error { return errors.New("private connection details") }},
		{Name: "redis", Run: func(context.Context) error { return nil }},
		{Name: "storage", Run: func(context.Context) error { return nil }},
	}
	h := NewHandler("castyar", "test", checks, time.Second, logging.Discard())
	r := httptest.NewRecorder()
	h.ServeHTTP(r, httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/readyz", nil))
	if r.Code != http.StatusServiceUnavailable {
		t.Fatalf("readiness status = %d, want 503", r.Code)
	}
	if strings.Contains(r.Body.String(), "private connection details") {
		t.Fatal("readiness leaked a dependency error")
	}
	var body struct {
		Status string            `json:"status"`
		Checks map[string]string `json:"checks"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Status != "unavailable" || body.Checks["postgres"] != "FAIL" || body.Checks["redis"] != "PASS" {
		t.Fatalf("unexpected readiness response: %s", r.Body.String())
	}
	r = httptest.NewRecorder()
	h.ServeHTTP(r, httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/healthz", nil))
	if r.Code != http.StatusOK {
		t.Fatalf("liveness status = %d, want 200", r.Code)
	}
}

func TestReadinessTimeout(t *testing.T) {
	h := NewHandler("castyar", "test", []doctor.Check{{Name: "postgres", Run: func(ctx context.Context) error {
		<-ctx.Done()
		return ctx.Err()
	}}}, 20*time.Millisecond, logging.Discard())
	r := httptest.NewRecorder()
	finished := make(chan struct{})
	go func() {
		h.ServeHTTP(r, httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/readyz", nil))
		close(finished)
	}()
	select {
	case <-finished:
		if r.Code != http.StatusServiceUnavailable {
			t.Fatalf("status = %d, want 503", r.Code)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("readiness did not honor its timeout")
	}
}

func TestRoutes(t *testing.T) {
	h := NewHandler("castyar", "test", []doctor.Check{{Name: "postgres", Run: func(context.Context) error { return nil }}}, time.Second, logging.Discard())
	for _, tt := range []struct {
		method, path string
		code         int
	}{
		{http.MethodGet, "/", http.StatusOK},
		{http.MethodGet, "/readyz", http.StatusOK},
		{http.MethodGet, "/missing", http.StatusNotFound},
		{http.MethodPost, "/healthz", http.StatusMethodNotAllowed},
	} {
		r := httptest.NewRecorder()
		h.ServeHTTP(r, httptest.NewRequestWithContext(context.Background(), tt.method, tt.path, nil))
		if r.Code != tt.code {
			t.Errorf("%s %s = %d, want %d", tt.method, tt.path, r.Code, tt.code)
		}
		if tt.code == http.StatusOK && r.Header().Get("Cache-Control") != "no-store" {
			t.Error("health responses must not be cached")
		}
	}
}

func TestServeDrainsActiveRequests(t *testing.T) {
	var listenConfig net.ListenConfig
	listener, err := listenConfig.Listen(context.Background(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	entered, release := make(chan struct{}), make(chan struct{})
	defer close(release)
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(entered)
		select {
		case <-release:
		case <-r.Context().Done():
		}
		_, _ = io.WriteString(w, "finished")
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- Serve(ctx, listener, h, 2*time.Second, logging.Discard()) }()
	response := make(chan error, 1)
	client := &http.Client{Timeout: 3 * time.Second}
	go func() {
		req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://"+listener.Addr().String(), nil)
		if err != nil {
			response <- err
			return
		}
		res, err := client.Do(req)
		if err == nil {
			defer res.Body.Close()
			var body []byte
			body, err = io.ReadAll(res.Body)
			if err == nil && string(body) != "finished" {
				err = errors.New("active request did not finish")
			}
		}
		response <- err
	}()
	select {
	case <-entered:
	case <-time.After(2 * time.Second):
		t.Fatal("request never reached server")
	}
	cancel()
	select {
	case err := <-done:
		t.Fatalf("server returned before active request finished: %v", err)
	case <-time.After(30 * time.Millisecond):
	}
	release <- struct{}{}
	if err := <-response; err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("server did not shut down")
	}
}
