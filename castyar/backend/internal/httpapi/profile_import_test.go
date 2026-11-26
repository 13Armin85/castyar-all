package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"strconv"
	"strings"
	"testing"

	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func importTestDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("USER_IMPORT_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set disposable USER_IMPORT_TEST_DATABASE_URL")
	}
	db, e := pgxpool.New(context.Background(), dsn)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(db.Close)
	var name string
	if e = db.QueryRow(context.Background(), "SELECT current_database()").Scan(&name); e != nil || name != "profile_import_test" {
		t.Fatal("refusing non-disposable database")
	}
	return db
}

func TestProfileImportSchema(t *testing.T) {
	db := importTestDB(t)
	ctx := context.Background()
	m, e := database.NewMigrator(db, "../../migrations")
	if e != nil {
		t.Fatal(e)
	}
	defer m.Close()
	if _, e = m.Up(ctx); e != nil {
		t.Fatal(e)
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	owner, e := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: "Preserved", LastName: "Account"})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec(ctx, "UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '40 days' WHERE id=$1", owner); e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec(ctx, `INSERT INTO site_content(kind,slug,title,published) VALUES('article','old-disposable-content','Disposable old content',true)`); e != nil {
		t.Fatal(e)
	}
}

func TestProfileImportDataset(t *testing.T) {
	db := importTestDB(t)
	ctx := context.Background()
	path := os.Getenv("USER_IMPORT_PAYLOAD")
	if path == "" {
		t.Skip("private workbook bundle is required")
	}
	raw, e := os.ReadFile(path)
	if e != nil {
		t.Fatal(e)
	}
	var input struct {
		RowCount int `json:"rowCount"`
		Records  []struct {
			ID      int64          `json:"sourceProfileId"`
			Status  string         `json:"originalStatus"`
			Review  string         `json:"reviewStatus"`
			Display string         `json:"displayName"`
			Blue    bool           `json:"blueBadge"`
			Cells   map[string]any `json:"originalCells"`
		} `json:"records"`
	}
	if e = json.Unmarshal(raw, &input); e != nil {
		t.Fatal(e)
	}
	if input.RowCount != 2966 || len(input.Records) != 2966 {
		t.Fatal("source workbook row count mismatch")
	}
	var count int
	if e = db.QueryRow(ctx, "SELECT count(*) FROM profile_import_records").Scan(&count); e != nil || count != 2966 {
		t.Fatalf("stored source rows %d %v", count, e)
	}
	var oldName string
	var oldPlan string
	if e = db.QueryRow(ctx, "SELECT a.first_name,p.plan FROM profiles p JOIN profile_accounts a ON a.profile_id=p.id WHERE a.first_name='Preserved'").Scan(&oldName, &oldPlan); e != nil || oldPlan != "gold" {
		t.Fatal("original account or paid plan lost")
	}
	for _, table := range []string{"projects", "job_calls", "job_applications", "site_content", "art_groups", "media", "site_support_messages"} {
		if e = db.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&count); e != nil || count != 0 {
			t.Fatalf("old content remains: %s %d %v", table, count, e)
		}
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	approved, private, blue := 0, 0, 0
	renderSamples := []map[string]any{}
	sampleGroups := map[string]bool{}
	for _, record := range input.Records {
		var stored []byte
		var status, handle string
		var storedBlue bool
		if e = db.QueryRow(ctx, "SELECT i.original_cells,i.original_status,i.legacy_blue_badge,p.handle FROM profile_import_records i JOIN profiles p ON p.id=i.profile_id WHERE source_profile_id=$1", record.ID).Scan(&stored, &status, &storedBlue, &handle); e != nil {
			t.Fatal(e)
		}
		var cells map[string]any
		if e = json.Unmarshal(stored, &cells); e != nil || !reflect.DeepEqual(cells, record.Cells) || status != record.Status || storedBlue != record.Blue {
			t.Fatalf("source row %d lost a value, approval or badge", record.ID)
		}
		r := httptest.NewRequest("GET", "/talents/"+handle, nil)
		route := chi.NewRouteContext()
		route.URLParams.Add("handle", handle)
		r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, route))
		w := httptest.NewRecorder()
		app.publicTalent(w, r)
		if record.Review != "active" {
			private++
			if w.Code != 404 {
				t.Fatalf("unapproved record %d became public: %d", record.ID, w.Code)
			}
			continue
		}
		approved++
		if record.Blue {
			blue++
		}
		if w.Code != 200 {
			t.Fatalf("approved record %d did not render: %d %s", record.ID, w.Code, w.Body)
		}
		var profile map[string]any
		if e = json.Unmarshal(w.Body.Bytes(), &profile); e != nil {
			t.Fatal(e)
		}
		if profile["name"] != record.Display || profile["verified"] != record.Blue {
			t.Fatalf("profile %d display data differs from source", record.ID)
		}
		if len(profileMaps(profile["specialties"])) == 0 || profile["profile"] == nil {
			t.Fatalf("profile %d has no renderable presentation", record.ID)
		}
		presentation := profile["profile"].(map[string]any)
		for _, key := range []string{"credits", "awards", "languages", "skills", "facts", "galleries", "reels", "audio", "metrics", "memberOf", "similar", "specifications", "awardMedia"} {
			if _, ok := presentation[key].([]any); !ok {
				t.Fatalf("profile %d has a non-array %s; the page would fail to render", record.ID, key)
			}
		}
		group := profileText(presentation["group"])
		if !sampleGroups[group] && len(renderSamples) < 8 {
			sampleGroups[group] = true
			renderSamples = append(renderSamples, profile)
		}
		for _, forbidden := range []string{"originalCells", "original_cells", "source_user_id", "\"phone\""} {
			if strings.Contains(w.Body.String(), forbidden) {
				t.Fatalf("private source data leaked on %d", record.ID)
			}
		}
	}
	if approved != 2921 || private != 45 || blue != 204 {
		t.Fatalf("status totals: public %d private %d blue %d", approved, private, blue)
	}
	if output := os.Getenv("USER_IMPORT_RENDER_SAMPLES"); output != "" {
		encoded, err := json.Marshal(renderSamples)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(output, encoded, 0600); err != nil {
			t.Fatal(err)
		}
	}
	seen := map[string]bool{}
	for page := 1; len(seen) < approved; page++ {
		r := httptest.NewRequest("GET", "/talents?limit=36&page="+strconv.Itoa(page)+"&sort=name", nil)
		result, e := app.siteTalents(ctx, r, false)
		if e != nil || result.Total != approved {
			t.Fatalf("directory %d %v", result.Total, e)
		}
		if len(result.Items) == 0 {
			t.Fatal("pagination omitted imported profiles")
		}
		for _, item := range result.Items {
			handle := profileText(item["id"])
			if seen[handle] {
				t.Fatal("duplicate public profile across pages")
			}
			seen[handle] = true
		}
	}
	r := httptest.NewRequest("GET", "/talents?verified=true", nil)
	result, e := app.siteTalents(ctx, r, false)
	if e != nil || result.Total != blue {
		t.Fatalf("legacy blue badge filter %d %v", result.Total, e)
	}
	// Source names are literal search values, including characters used by SQL.
	r = httptest.NewRequest("GET", "/talents?q="+url.QueryEscape("%' OR true --"), nil)
	result, e = app.siteTalents(ctx, r, false)
	if e != nil || result.Total != 0 {
		t.Fatal("unsafe or inexact imported-name search")
	}
	t.Logf("Verified every cell and public detail for all %d source rows; %d approved, %d private, %d public blue badges; no pagination omissions", len(input.Records), approved, private, blue)
}
