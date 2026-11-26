package httpapi

import (
	"castyar/backend/internal/catalog"
	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"context"
	"encoding/json"
	"fmt"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestServerDataDatabase(t *testing.T) {
	dsn := os.Getenv("SERVER_DATA_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable SERVER_DATA_TEST_DATABASE_URL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "server_data_test" {
		t.Fatal("refusing customer database")
	}
	// Exercise the live upgrade path with a record already present in schema 17.
	previousDir := t.TempDir()
	files, e := filepath.Glob("../../migrations/*.sql")
	if e != nil {
		t.Fatal(e)
	}
	for _, file := range files {
		if filepath.Base(file) >= "00018" {
			continue
		}
		body, e := os.ReadFile(file)
		if e != nil {
			t.Fatal(e)
		}
		if e = os.WriteFile(filepath.Join(previousDir, filepath.Base(file)), body, 0600); e != nil {
			t.Fatal(e)
		}
	}
	previous, e := database.NewMigrator(db, previousDir)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = previous.Up(ctx); e != nil {
		t.Fatal(e)
	}
	previous.Close()
	var archived int64
	if e = db.QueryRow(ctx, "INSERT INTO profiles(identity_user_id,handle) VALUES($1,'archive_upgrade') RETURNING id", uuid.NewString()).Scan(&archived); e != nil {
		t.Fatal(e)
	}
	for _, query := range []string{
		`INSERT INTO site_publication(profile_id) VALUES($1)`,
		`INSERT INTO profile_import_batches(id,source_sha256,source_filename,row_count) VALUES('upgrade',repeat('0',64),'disposable.xlsx',1)`,
		`INSERT INTO profile_import_accounts(id,primary_profile_id) VALUES('upgrade-account',$1)`,
		`INSERT INTO profile_import_records(batch_id,source_profile_id,source_row,source_user_id,account_id,profile_id,entity,organization,profile_type,specialty_text,display_name,original_status,registered_at,original_cells) VALUES('upgrade',1,2,'upgrade','upgrade-account',$1,'شخص','Archive Company','Actor','Stage','Archived name','تایید شده',now(),'{"I2":"Archived name","private":"untouched"}')`,
	} {
		args := []any{archived}
		if strings.Contains(query, "profile_import_batches") {
			args = nil
		}
		if _, e = db.Exec(ctx, query, args...); e != nil {
			t.Fatal(e)
		}
	}
	migration, err := database.NewMigrator(db, "../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	defer migration.Close()
	if _, err = migration.Up(ctx); err != nil {
		t.Fatal(err)
	}
	var migratedName, original string
	var custom, known bool
	if e = db.QueryRow(ctx, "SELECT v.display_name,v.display_name_custom,v.availability_known,i.original_cells->>'private' FROM site_publication v JOIN profile_import_records i ON i.profile_id=v.profile_id WHERE v.profile_id=$1", archived).Scan(&migratedName, &custom, &known, &original); e != nil || migratedName != "Archived name" || !custom || known || original != "untouched" {
		t.Fatal("live-upgrade archive or display data changed", e)
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, e := db.Exec(ctx, query, args...); e != nil {
			t.Fatal(e)
		}
	}
	owner := func(first string) int64 {
		t.Helper()
		id, e := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: first})
		if e != nil {
			t.Fatal(e)
		}
		return id
	}
	call := func(h http.HandlerFunc, path, body string, user int64, params ...string) map[string]any {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "PUT"
		}
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r = r.WithContext(context.WithValue(r.Context(), userKey{}, user))
		r = r.WithContext(context.WithValue(r.Context(), identityKey{}, &pb.User{Phone: "09120000000"}))
		route := chi.NewRouteContext()
		for i := 0; i < len(params); i += 2 {
			route.URLParams.Add(params[i], params[i+1])
		}
		r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, route))
		w := httptest.NewRecorder()
		h(w, r)
		if w.Code != 200 {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		var data map[string]any
		if e := json.Unmarshal(w.Body.Bytes(), &data); e != nil {
			t.Fatal(e)
		}
		return data
	}
	viewer, foreign := owner("Viewer"), owner("Foreign")
	exec("UPDATE profiles SET plan='gold' WHERE id IN($1,$2)", viewer, foreign)
	artists := []int64{}
	handles := []string{}
	for i := 0; i < 55; i++ {
		id := owner(fmt.Sprintf("Artist %02d", i))
		artists = append(artists, id)
		var handle string
		if e := db.QueryRow(ctx, "SELECT handle FROM profiles WHERE id=$1", id).Scan(&handle); e != nil {
			t.Fatal(e)
		}
		handles = append(handles, handle)
		exec("INSERT INTO site_publication(profile_id,profile_visible,display_name) VALUES($1,true,$2)", id, fmt.Sprintf("Artist %02d", i))
		exec("INSERT INTO specialties(profile_id,status,group_key,step,review_status) VALUES($1,'submitted','acting',4,'active')", id)
		exec("INSERT INTO site_bookmarks(profile_id,kind,target) VALUES($1,'talent',$2)", viewer, handle)
	}
	for i := 0; i < 17; i++ {
		exec("INSERT INTO site_content(kind,slug,title,published,starts_at) VALUES('workshop',$1,$2,true,now()+interval '1 month')", fmt.Sprintf("workshop-%02d", i), fmt.Sprintf("Artist workshop %02d", i))
	}
	exec("INSERT INTO site_registrations(content_id,profile_id,status) SELECT id,$1,'confirmed' FROM site_content WHERE kind='workshop'", viewer)
	// All matching entities share one stable SQL page, rather than six from each kind.
	seen := map[string]bool{}
	for page := 1; page <= 6; page++ {
		data := call(app.publicSearch, fmt.Sprintf("/?q=Artist&limit=12&page=%d", page), "", 0)
		if profileNumber(data["total"]) != 72 {
			t.Fatalf("search total %v", data)
		}
		rows := profileMaps(data["results"])
		if len(rows) != 12 {
			t.Fatal("search page size", len(rows))
		}
		for _, r := range rows {
			key := profileText(r["kind"]) + ":" + profileText(r["id"])
			if seen[key] {
				t.Fatal("duplicate search row")
			}
			seen[key] = true
		}
	}
	if len(seen) != 72 {
		t.Fatal("missing search rows")
	}
	sitemap := call(app.publicSitemap, "/?page=2&limit=36", "", 0)
	if profileNumber(sitemap["total"]) != 72 || len(profileMaps(sitemap["items"])) != 36 {
		t.Fatal("sitemap lost off-page profiles")
	}
	data := call(app.siteBookmarks, "/?page=5&limit=12", "", viewer)
	if profileNumber(data["total"]) != 55 || len(profileMaps(data["items"])) != 7 {
		t.Fatal("bookmark last page", data)
	}
	data = call(app.siteBookmarks, "/?page=1&limit=12", "", foreign)
	if profileNumber(data["total"]) != 0 {
		t.Fatal("foreign bookmarks leaked")
	}
	data = call(app.siteBookmarkStatus, "/", fmt.Sprintf(`{"targets":[{"kind":"talent","target":%q}]}`, handles[0]), viewer)
	if profileMaps(data["items"])[0]["saved"] != true {
		t.Fatal("bookmark status missing")
	}
	data = call(app.siteRegistrations, "/?page=2&limit=12", "", viewer)
	if profileNumber(data["total"]) != 17 || len(profileMaps(data["items"])) != 5 {
		t.Fatal("registration paging", data)
	}
	projects := []int64{}
	for i := 0; i < 27; i++ {
		var id int64
		e := db.QueryRow(ctx, `INSERT INTO projects(profile_id,data) VALUES($1,jsonb_build_object('type','casting','status','active','name',$2::text)) RETURNING id`, viewer, fmt.Sprintf("Project %02d", i)).Scan(&id)
		if e != nil {
			t.Fatal(e)
		}
		projects = append(projects, id)
	}
	exec(`INSERT INTO projects(profile_id,data) VALUES($1,'{"name":"Foreign project","type":"casting","status":"active"}')`, foreign)
	data = call(app.listProjects, "/?page=3&limit=12", "", viewer)
	if profileNumber(data["total"]) != 27 || len(profileMaps(data["items"])) != 3 {
		t.Fatal("project paging", data)
	}
	data = call(app.listProjects, "/", "", viewer, "id", fmt.Sprint(projects[0]))
	if profileNumber(data["id"]) != int(projects[0]) {
		t.Fatal("off-page detail missing")
	}
	var casting int64
	for i := 0; i < 17; i++ {
		var id int64
		e := db.QueryRow(ctx, `INSERT INTO job_calls(project_id,title,group_key,call_type,city,gender,experience,image_path,closes_on,published,casting_config) VALUES($1,$2,'acting','job','Tehran','any','beginner','',current_date+10,true,jsonb_build_object('projectId',$1::bigint,'status','open')) RETURNING id`, projects[0], fmt.Sprintf("Call %02d", i)).Scan(&id)
		if e != nil {
			t.Fatal(e)
		}
		if i == 0 {
			casting = id
		}
	}
	data = call(app.listManagedCalls, "/?page=2&limit=12&status=open", "", viewer)
	if profileNumber(data["total"]) != 17 || len(profileMaps(data["items"])) != 5 || profileText(profileMaps(data["items"])[0]["projectName"]) == "" {
		t.Fatal("call paging", data)
	}
	for i, id := range artists {
		exec("INSERT INTO job_applications(call_id,profile_id,rating,payload) VALUES($1,$2,$3,'{\"values\":{},\"files\":{}}')", casting, id, i%6)
	}
	data = call(app.managedApplications, "/?page=5&limit=12&sort=rating", "", viewer, "id", fmt.Sprint(casting))
	if profileNumber(data["total"]) != 55 || len(profileMaps(data["items"])) != 7 {
		t.Fatal("application paging", data)
	}
	var application int64
	if e := db.QueryRow(ctx, "SELECT min(id) FROM job_applications WHERE call_id=$1", casting).Scan(&application); e != nil {
		t.Fatal(e)
	}
	data = call(app.managedApplications, "/", "", viewer, "id", fmt.Sprint(casting), "application", fmt.Sprint(application))
	if profileNumber(data["id"]) != int(application) {
		t.Fatal("deep application link")
	}
	r := httptest.NewRequest("GET", "/?page=1", nil)
	r = r.WithContext(context.WithValue(r.Context(), userKey{}, foreign))
	route := chi.NewRouteContext()
	route.URLParams.Add("id", fmt.Sprint(casting))
	r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, route))
	w := httptest.NewRecorder()
	app.managedApplications(w, r)
	if w.Code != 404 {
		t.Fatal("foreign call notes leaked", w.Code)
	}
	for i := 0; i < 40; i++ {
		exec("INSERT INTO account_events(profile_id,title,description,icon) VALUES($1,'Event','Entry','info')", viewer)
	}
	data = call(app.accountHistory, "/?page=2&limit=12", "", viewer)
	if profileNumber(data["total"]) < 40 || len(profileMaps(data["items"])) != 12 {
		t.Fatal("history truncated")
	}
	// Persist an edited public identity, then read it back through the public API.
	data = call(app.sitePublication, "/", "", artists[0])
	settings := data["settings"].(map[string]any)
	settings["details"] = map[string]string{"name": "Edited Artist", "entity": "شخص", "organization": "Company", "profileType": "Actor", "specialty": "Stage"}
	body, _ := json.Marshal(settings)
	call(app.saveSitePublication, "/", string(body), artists[0])
	data = call(app.publicTalent, "/", "", 0, "handle", handles[0])
	if data["name"] != "Edited Artist" || data["publicDetails"].(map[string]any)["organization"] != "Company" {
		t.Fatal("public edit did not persist")
	}
	// Settings are read from PostgreSQL, rather than an embedded frontend value.
	exec(`UPDATE site_settings SET data=jsonb_set(data,'{available}','"Custom availability"') WHERE key='profile_labels'`)
	data = call(app.publicTalent, "/", "", 0, "handle", handles[0])
	if data["profile"].(map[string]any)["labels"].(map[string]any)["available"] != "Custom availability" {
		t.Fatal("database template ignored")
	}
	var acting int64
	for _, typ := range catalog.Types {
		if typ.Slug == catalog.FindGroup("acting").ProfileTypeSlug {
			acting = typ.ID
		}
	}
	raw, _ := json.Marshal(map[string]any{"typeId": acting, "fields": map[string]any{"bio": "Professional biography", "height": 181, "languages": []string{"فارسی"}, "contact_info": map[string]string{"phone": "private-secret"}, "birth_date": "private-birth", "physical_condition": "private-health", "special_abilities_docs": []map[string]any{{"id": 123, "url": "private-document"}}}})
	exec("UPDATE specialties SET catalog=$2 WHERE profile_id=$1", artists[1], raw)
	data = call(app.publicTalent, "/", "", 0, "handle", handles[1])
	encoded, _ := json.Marshal(data)
	if !strings.Contains(string(encoded), "Professional biography") || !strings.Contains(string(encoded), "181") {
		t.Fatal("professional fields missing")
	}
	for _, secret := range []string{"private-secret", "private-birth", "private-health", "private-document", "contact_info", "\"catalog\""} {
		if strings.Contains(string(encoded), secret) {
			t.Fatal("private catalog field leaked", secret)
		}
	}
	var documentImage int64
	if e := db.QueryRow(ctx, `INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'gallery','fixture/private-health.jpg','private-health.jpg','image/jpeg',12) RETURNING id`, artists[1]).Scan(&documentImage); e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO specialty_catalog_media(specialty_id,profile_id,field_key,media_id,position) SELECT id,profile_id,'special_abilities_docs',$2,0 FROM specialties WHERE profile_id=$1", artists[1], documentImage)
	var documentPublic bool
	if e := db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM media m WHERE m.id=$1 AND "+sitePublicMediaWhere+")", documentImage).Scan(&documentPublic); e != nil || documentPublic {
		t.Fatal("private document image became public", e)
	}
	data = call(app.publicTalent, "/", "", 0, "handle", handles[1])
	for _, item := range profileMaps(data["gallery"]) {
		if profileNumber(item["id"]) == int(documentImage) {
			t.Fatal("private document listed in gallery")
		}
	}
	var image int64
	if e := db.QueryRow(ctx, `INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'gallery','fixture/general.jpg','general.jpg','image/jpeg',12) RETURNING id`, archived).Scan(&image); e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO profile_media(profile_id,kind,media_id,position) VALUES($1,'gallery',$2,0)", archived, image)
	exec("UPDATE site_publication SET profile_visible=true WHERE profile_id=$1", archived)
	var mediaVisible bool
	if e := db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM media m WHERE m.id=$1 AND "+sitePublicMediaWhere+")", image).Scan(&mediaVisible); e != nil || !mediaVisible {
		t.Fatal("approved general profile gallery is broken", e)
	}
	exec("UPDATE profile_import_records SET original_status='رد شده' WHERE profile_id=$1", archived)
	if e := db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM media m WHERE m.id=$1 AND "+sitePublicMediaWhere+")", image).Scan(&mediaVisible); e != nil || mediaVisible {
		t.Fatal("unapproved general profile media became public", e)
	}
	t.Log("Verified SQL paging, counts, deep links, database edits/templates, general profile media and private-field/owner boundaries")
}
