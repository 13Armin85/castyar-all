package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Runs only against an explicitly named disposable database, never production.
func TestSampleCallsExcludedDatabase(t *testing.T) {
	dsn := os.Getenv("CLEANUP_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set disposable CLEANUP_TEST_DATABASE_URL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "cleanup_test" {
		t.Fatal("requires disposable cleanup_test database")
	}
	migrator, err := database.NewMigrator(db, "../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	defer migrator.Close()
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	owner, err := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: "Test", LastName: "Artist"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "UPDATE profiles SET plan='gold' WHERE id=$1", owner); err != nil {
		t.Fatal(err)
	}
	var sample int64
	var count int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM job_calls WHERE is_sample").Scan(&count); err != nil || count != 0 {
		t.Fatal("fresh migrations must not leave seeded calls")
	}
	// Sample isolation is tested with a fixture in this disposable database only.
	if err = db.QueryRow(ctx, `INSERT INTO job_calls(title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('Sample call','acting','job','Sample city','any','beginner','',CURRENT_DATE+10,true,true) RETURNING id`).Scan(&sample); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO job_invitations(call_id,profile_id) VALUES($1,$2)", sample, owner); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO job_applications(call_id,profile_id) VALUES($1,$2)", sample, owner); err != nil {
		t.Fatal(err)
	}
	call := func(handler http.HandlerFunc, method, path string, id int64) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, nil)
		r = r.WithContext(context.WithValue(r.Context(), userKey{}, owner))
		params := chi.NewRouteContext()
		params.URLParams.Add("id", fmt.Sprint(id))
		r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, params))
		w := httptest.NewRecorder()
		handler(w, r)
		return w
	}
	list := func(path string, want int) {
		t.Helper()
		w := call(app.listJobs, "GET", path, 0)
		var data struct {
			Items   []jobCall
			Total   int
			Options struct{ Cities []jobOption }
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &data) != nil || data.Total != want || len(data.Items) != want {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		for _, item := range data.Items {
			if item.Sample {
				t.Fatal("sample leaked")
			}
		}
		if want == 0 && len(data.Options.Cities) != 0 {
			t.Fatal("sample cities leaked")
		}
	}
	for _, scope := range []string{"", "?scope=all", "?scope=invitations", "?scope=applications"} {
		list("/jobs"+scope, 0)
	}
	if w := call(app.getJob, "GET", "/jobs/1", sample); w.Code != 404 {
		t.Fatalf("sample detail: %d %s", w.Code, w.Body)
	}
	if w := call(app.saveCallWorkflow, "POST", "/jobs/1/applications", sample); w.Code != 404 {
		t.Fatalf("sample application: %d %s", w.Code, w.Body)
	}
	if w := call(app.dashboard, "GET", "/dashboard", 0); w.Code != 200 || w.Body.String() != "{\"invitations\":0,\"applications\":0,\"received\":0}\n" {
		t.Fatalf("sample counters: %d %s", w.Code, w.Body)
	}
	var real int64
	if err = db.QueryRow(ctx, `INSERT INTO job_calls(title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('Real call','acting','job','Real city','any','beginner','',CURRENT_DATE+10,false,true) RETURNING id`).Scan(&real); err != nil {
		t.Fatal(err)
	}
	list("/jobs", 1)
	if w := call(app.getJob, "GET", "/jobs/real", real); w.Code != 200 {
		t.Fatalf("real detail: %d %s", w.Code, w.Body)
	}
	if err = db.QueryRow(ctx, "SELECT count(*) FROM job_calls WHERE is_sample").Scan(&count); err != nil || count != 1 {
		t.Fatal("sample fixture was changed")
	}
}
