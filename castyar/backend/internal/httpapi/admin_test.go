package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminDatabase(t *testing.T) {
	dsn := os.Getenv("ADMIN_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable admin_test database")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var dbName string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&dbName); err != nil || dbName != "admin_test" {
		t.Fatal("requires admin_test", err)
	}
	if _, err = db.Exec(ctx, "CREATE ROLE castyar_runtime NOLOGIN"); err != nil {
		t.Fatal(err)
	}
	m, err := database.NewMigrator(db, "../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if _, err = m.Up(ctx); err != nil {
		t.Fatal(err)
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(os.Stderr, nil)), nil)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	type actor struct {
		profile  int64
		identity string
	}
	newAccount := func(name string) actor {
		local, central := uuid.NewString(), uuid.NewString()
		id, e := app.ensureProfile(ctx, &pb.User{Id: local, FirstName: name})
		if e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO central_identity_links(central_user_id,local_identity_id) VALUES($1,$2)", central, local)
		return actor{id, central}
	}
	owner, moderator, ordinary := newAccount("Owner"), newAccount("Moderator"), newAccount("Ordinary")
	exec("INSERT INTO admin_roles(profile_id,role) VALUES($1,'owner')", owner.profile)
	call := func(who actor, selected int64, section string, id int64, method, body string, handler http.HandlerFunc, want int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "/?limit=2", strings.NewReader(body))
		route := chi.NewRouteContext()
		route.URLParams.Add("section", section)
		route.URLParams.Add("id", fmt.Sprint(id))
		c := context.WithValue(ctx, chi.RouteCtxKey, route)
		c = context.WithValue(c, userKey{}, selected)
		c = context.WithValue(c, ownerProfileKey{}, who.profile)
		c = context.WithValue(c, centralSessionKey{}, &centralSessionState{User: who.identity})
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r.WithContext(c))
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, section, w.Code, want, w.Body.String())
		}
		return w
	}
	patch := func(who actor, section string, id int64, action string, version int64, value map[string]any, want int) *httptest.ResponseRecorder {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"action": action, "value": value, "reason": "Administrative test", "version": version})
		return call(who, who.profile, section, id, "PATCH", string(body), app.adminWrite, want)
	}
	call(ordinary, owner.profile, "users", 0, "GET", "", app.adminList, 403)
	call(actor{owner.profile, ordinary.identity}, owner.profile, "users", 0, "GET", "", app.adminList, 403)
	w := httptest.NewRecorder()
	app.Routes().ServeHTTP(w, httptest.NewRequest("GET", "/admin/access", nil))
	if w.Code != 401 {
		t.Fatal("anonymous management access", w.Code)
	}
	for section := range adminResources {
		call(owner, owner.profile, section, 0, "GET", "", app.adminList, 200)
	}
	patch(owner, "users", moderator.profile, "role", 0, map[string]any{"status": "moderator", "previousRole": "none"}, 200)
	patch(moderator, "users", ordinary.profile, "role", 0, map[string]any{"status": "owner", "previousRole": "none"}, 403)
	patch(owner, "users", owner.profile, "role", 0, map[string]any{"status": "none", "previousRole": "owner"}, 422)
	patch(owner, "users", moderator.profile, "role", 0, map[string]any{"status": "owner", "previousRole": "none"}, 409)
	call(moderator, moderator.profile, "support", 0, "GET", "", app.adminList, 403)
	patch(owner, "users", ordinary.profile, "plan", 1, map[string]any{"status": "gold", "days": 365}, 200)
	patch(owner, "users", ordinary.profile, "plan", 1, map[string]any{"status": "free"}, 409)
	patch(owner, "users", ordinary.profile, "suspend", 0, map[string]any{}, 200)
	blocked := httptest.NewRecorder()
	if app.adminAccountAllowed(blocked, httptest.NewRequest("GET", "/me", nil), ordinary.profile) || blocked.Code != 403 {
		t.Fatal("suspended access")
	}
	patch(owner, "users", ordinary.profile, "restore", 0, map[string]any{}, 200)
	patch(owner, "users", moderator.profile, "role", 0, map[string]any{"status": "none", "previousRole": "moderator"}, 200)
	call(moderator, moderator.profile, "specialties", 0, "GET", "", app.adminList, 403)
	patch(owner, "categories", 0, "save", 0, map[string]any{"name": "Test", "slug": "admin-test", "parentId": 10154, "active": true}, 200)
	patch(owner, "content", 0, "save", 0, map[string]any{"kind": "article", "slug": "admin-test", "title": "Test", "published": true, "data": map[string]string{"text": "Example"}}, 200)
	patch(owner, "offers", 2, "pricing", 0, map[string]any{"price": 1250000, "oldPrice": 1500000, "previousPrice": 1000000, "previousOldPrice": 1500000}, 200)
	patch(owner, "settings", 1, "links", 0, map[string]any{"links": map[string]string{"telegram": "https://t.me/example"}}, 200)
	var count int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM admin_audit").Scan(&count); err != nil || count != 9 {
		t.Fatal("unexpected audit count", count, err)
	}
	conn, err := db.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	if _, err = conn.Exec(ctx, "SET ROLE castyar_runtime"); err != nil {
		t.Fatal(err)
	}
	defer conn.Exec(ctx, "RESET ROLE")
	if _, err = conn.Exec(ctx, "INSERT INTO admin_roles(profile_id,role) VALUES($1,'owner')", ordinary.profile); err == nil {
		t.Fatal("runtime can directly grant admin")
	}
	if _, err = conn.Exec(ctx, "SELECT castyar_admin_apply($1,'users',$2,'role',$3,'Forged assignment',0)", ordinary.profile, moderator.profile, `{"status":"owner","previousRole":"none"}`); err == nil {
		t.Fatal("unauthorized actor accepted by SQL")
	}
}
