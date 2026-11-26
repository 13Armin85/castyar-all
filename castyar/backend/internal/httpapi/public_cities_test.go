package httpapi

import (
	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"context"
	"encoding/json"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"log/slog"
	"net/http/httptest"
	"net/url"
	"os"
	"strconv"
	"strings"
	"testing"
)

func TestCitySearchDatabase(t *testing.T) {
	dsn := os.Getenv("CITY_SEARCH_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable city_search_test")
	}
	ctx := context.Background()
	db, e := pgxpool.New(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	var name string
	if e = db.QueryRow(ctx, "SELECT current_database()").Scan(&name); e != nil || name != "city_search_test" {
		t.Fatal("refusing customer database")
	}
	migrator, e := database.NewMigrator(db, "../../migrations")
	if e != nil {
		t.Fatal(e)
	}
	defer migrator.Close()
	if _, e = migrator.Up(ctx); e != nil {
		t.Fatal(e)
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	request := func(query string) sitePage {
		t.Helper()
		w := httptest.NewRecorder()
		app.publicCities(w, httptest.NewRequest("GET", "/?"+query, nil))
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var page sitePage
		if e = json.Unmarshal(w.Body.Bytes(), &page); e != nil {
			t.Fatal(e)
		}
		return page
	}
	var count, provinces int
	if e = db.QueryRow(ctx, "SELECT count(*),count(DISTINCT province) FROM iran_city_directory").Scan(&count, &provinces); e != nil || count != 1460 || provinces != 31 {
		t.Fatal("source data mismatch", count, provinces, e)
	}
	var zones int
	if e = db.QueryRow(ctx, "SELECT count(*) FROM iran_city_directory WHERE name ~ '[0-9۰-۹]' ").Scan(&zones); e != nil || zones != 0 {
		t.Fatal("numbered urban zones remain", e)
	}
	first := request("limit=30")
	if first.Total < 1400 || len(first.Items) != 30 {
		t.Fatal("incomplete city directory", first.Total)
	}
	seen := map[string]bool{}
	for page := 1; page <= (first.Total+29)/30; page++ {
		part := request("limit=30&page=" + strconv.Itoa(page))
		for _, item := range part.Items {
			name := profileText(item["name"])
			if seen[name] {
				t.Fatal("duplicate city across pages", name)
			}
			seen[name] = true
			if len(profileStrings(item["provinces"])) == 0 {
				t.Fatal("missing province")
			}
		}
	}
	if len(seen) != first.Total {
		t.Fatal("city omitted")
	}
	for _, query := range []string{"شیراز", "شيراز"} {
		page := request("q=" + url.QueryEscape(query))
		if len(page.Items) == 0 || page.Items[0]["name"] != "شیراز" {
			t.Fatal("Persian normalization", query, page)
		}
	}
	page := request("limit=36&q=" + url.QueryEscape("البرز"))
	foundKaraj := false
	for _, item := range page.Items {
		if item["name"] == "کرج" {
			foundKaraj = true
		}
	}
	if !foundKaraj {
		t.Fatal("province search missing its cities")
	}
	page = request("q=" + url.QueryEscape("حاجی آباد"))
	if len(page.Items) == 0 || len(profileStrings(page.Items[0]["provinces"])) < 2 {
		t.Fatal("same-name provinces lost", page)
	}
	if page = request("q=" + url.QueryEscape("%' OR true --")); page.Total != 0 {
		t.Fatal("search accepted SQL/wildcard injection")
	}
	for _, query := range []string{"page=0", "limit=99", "q=" + strings.Repeat("ا", 81)} {
		w := httptest.NewRecorder()
		app.publicCities(w, httptest.NewRequest("GET", "/?"+query, nil))
		if w.Code < 400 {
			t.Fatal("bad paging accepted")
		}
	}
	for _, city := range []string{"شیراز", "شيراز", " شیراز ", "خرم‌آباد", "خرم آباد", "Mashhad", "مشهد"} {
		id, e := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: "City fixture"})
		if e != nil {
			t.Fatal(e)
		}
		for _, query := range []string{"UPDATE profile_accounts SET city=$2 WHERE profile_id=$1", "INSERT INTO site_publication(profile_id,profile_visible) VALUES($1,true)", "INSERT INTO specialties(profile_id,status,group_key,step,review_status) VALUES($1,'submitted','acting',4,'active')"} {
			args := []any{id}
			if strings.Contains(query, "city=$2") {
				args = append(args, city)
			}
			if _, e = db.Exec(ctx, query, args...); e != nil {
				t.Fatal(e)
			}
		}
	}
	for city, want := range map[string]int{"شیراز": 3, "خرم آباد": 2, "مشهد": 2} {
		page, e := app.siteTalents(ctx, httptest.NewRequest("GET", "/?city="+url.QueryEscape(city), nil), false)
		if e != nil || page.Total != want {
			t.Fatal("city filter mismatches stored spellings", city, page.Total, e)
		}
	}
	t.Logf("Verified %d source city rows across 31 provinces, %d unique filter names, stable paging and normalized city filtering", count, first.Total)
}
