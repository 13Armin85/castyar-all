//go:build integration

package integration

import (
	"bytes"
	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/httpapi"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/storage"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// This opt-in harness holds disposable infrastructure for the browser suite.
// It never connects to development or production databases.
func TestV4BrowserHarness(t *testing.T) {
	directory := os.Getenv("V4_BROWSER_HARNESS")
	if directory == "" {
		t.Skip("browser harness is opt-in")
	}
	ctx := context.Background()
	users := startIdentity(t, ctx)
	cfg := loadConfig(t, merge(baseEnv(), startPostgres(t, ctx), startRedis(t, ctx), startMinio(t, ctx)))
	if _, err := storage.New(cfg.Storage).EnsureBucket(ctx); err != nil {
		t.Fatal(err)
	}
	infra, err := bootstrap.Connect(ctx, cfg, logging.Discard(), bootstrap.Requirements{Database: true, Cache: true, Storage: true})
	if err != nil {
		t.Fatal(err)
	}
	defer infra.Close(ctx)
	migrations, err := database.NewMigrator(infra.DB, filepath.Join("..", "..", "migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = migrations.Up(ctx); err != nil {
		t.Fatal(err)
	}
	migrations.Close()
	app := httpapi.NewApplication(infra.DB, infra.Redis, infra.Storage, false, logging.Discard(), users.client)
	server := httptest.NewServer(httpapi.NewHandler("v4-browser", "test", nil, time.Second, logging.Discard(), app))
	defer server.Close()
	for _, email := range []string{"v4-paid@example.test", "v4-free@example.test"} {
		raw, _ := json.Marshal(map[string]string{"email": email, "password": "Browser-validation-2026", "first": "Browser", "last": "Artist"})
		req, _ := http.NewRequestWithContext(ctx, "POST", server.URL+"/api/v1/auth/register", bytes.NewReader(raw))
		req.Header.Set("X-Requested-With", "Castyar")
		req.Header.Set("Content-Type", "application/json")
		response, e := http.DefaultClient.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		var me struct {
			UserID string `json:"userId"`
		}
		json.NewDecoder(response.Body).Decode(&me)
		response.Body.Close()
		if response.StatusCode != 201 {
			t.Fatal("register fixture failed", response.StatusCode)
		}
	}
	// Registration creates profiles linked to the independently owned UUID.
	if _, err = infra.DB.Exec(ctx, `UPDATE profiles SET plan='silver' WHERE identity_user_id=(SELECT identity_user_id FROM profiles ORDER BY id LIMIT 1)`); err != nil {
		t.Fatal(err)
	}
	var firstCall int64
	if err = infra.DB.QueryRow(ctx, "SELECT id FROM job_calls WHERE source_key='castyar-3-end:1'").Scan(&firstCall); err != nil {
		t.Fatal(err)
	}
	if _, err = infra.DB.Exec(ctx, "INSERT INTO job_invitations(call_id,profile_id) SELECT $1,id FROM profiles ORDER BY id LIMIT 1", firstCall); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(directory, "backend-url.txt")
	if err = os.WriteFile(file, []byte(server.URL), 0600); err != nil {
		t.Fatal(err)
	}
	for deadline := time.Now().Add(8 * time.Minute); time.Now().Before(deadline); {
		if _, e := os.Stat(filepath.Join(directory, "browser-done")); e == nil {
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
	t.Fatal("browser harness timed out")
}
