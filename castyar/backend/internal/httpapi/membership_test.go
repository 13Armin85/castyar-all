package httpapi

import (
	"castyar/backend/internal/platform/database"
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"testing"
)

func TestMembershipDatabaseAuthority(t *testing.T) {
	dsn := os.Getenv("MEMBERSHIP_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable membership_test database")
	}
	ctx := context.Background()
	db, e := pgxpool.New(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	var name string
	if e = db.QueryRow(ctx, "SELECT current_database()").Scan(&name); e != nil || name != "membership_test" {
		t.Fatal("refusing customer database", e)
	}
	m, e := database.NewMigrator(db, "../../migrations")
	if e != nil {
		t.Fatal(e)
	}
	defer m.Close()
	if _, e = m.Up(ctx); e != nil {
		t.Fatal(e)
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	read := func(want int) map[string]any {
		t.Helper()
		w := httptest.NewRecorder()
		app.publicMembership(w, httptest.NewRequest("GET", "/public/membership", nil))
		if w.Code != want {
			t.Fatal(w.Code, w.Body.String())
		}
		var out map[string]any
		if e := json.Unmarshal(w.Body.Bytes(), &out); e != nil {
			t.Fatal(e)
		}
		return out
	}
	out := read(200)
	if out["paymentAvailable"] != false || len(profileMaps(out["plans"])) != 3 {
		t.Fatal("invalid membership contract", out)
	}
	if _, e = db.Exec(ctx, `UPDATE site_settings SET data=jsonb_set(jsonb_set(data,'{PLAN_DATA,1,price}','750000'),'{PLAN_DATA,1,entitlements}','{"canManageProjects":true}') WHERE key='public_design'`); e != nil {
		t.Fatal(e)
	}
	out = read(200)
	silver := profileMaps(out["plans"])[1]
	if silver["price"] != float64(750000) || silver["discountPercent"] != float64(50) || silver["entitlements"].(map[string]any)["canManageProjects"] != false {
		t.Fatal("browser/CMS overrode server policy or DB not read", silver)
	}
	w := httptest.NewRecorder()
	app.publicSiteConfig(w, httptest.NewRequest("GET", "/public/config", nil))
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var cfg map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &cfg)
	if profileMaps(cfg["plans"])[1]["discountPercent"] != float64(50) {
		t.Fatal("public and dashboard prices diverged")
	}
	for _, invalidPrice := range []string{"0.5", "9007199254740990.5", "1000000.00000000000001"} {
		if _, e = db.Exec(ctx, `UPDATE site_settings SET data=jsonb_set(data,'{PLAN_DATA,1,price}',$1::jsonb) WHERE key='public_design'`, invalidPrice); e != nil {
			t.Fatal(e)
		}
		read(503)
		w = httptest.NewRecorder()
		app.publicSiteConfig(w, httptest.NewRequest("GET", "/public/config", nil))
		if w.Code != 503 {
			t.Fatal("fractional price rounded into a valid quote", invalidPrice, w.Code)
		}
	}
	if _, e = db.Exec(ctx, `UPDATE site_settings SET data=jsonb_set(data,'{PLAN_DATA}','{"invalid":"private-operational-value"}') WHERE key='public_design'`); e != nil {
		t.Fatal(e)
	}
	read(503)
	w = httptest.NewRecorder()
	app.publicSiteConfig(w, httptest.NewRequest("GET", "/public/config", nil))
	if w.Code != 503 {
		t.Fatal("malformed config did not fail closed", w.Code)
	}
}
