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
	"strings"
	"testing"
	"time"

	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPublicSiteValidation(t *testing.T) {
	for _, q := range []string{"page=0", "page=1001", "limit=37", "page=x", "q=" + strings.Repeat("a", 81)} {
		if _, _, e := sitePaging(httptest.NewRequest("GET", "/?"+q, nil)); e == nil {
			t.Fatalf("accepted %s", q)
		}
	}
	if got := siteSearch(`a%_\`); got != `a\%\_\\` {
		t.Fatalf("wildcards: %q", got)
	}
	app := NewApplication(nil, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	w := httptest.NewRecorder()
	app.siteCheckout(w, httptest.NewRequest("POST", "/", strings.NewReader(`{"plan":"gold"}`)))
	if w.Code != 503 {
		t.Fatalf("checkout must remain disabled: %d", w.Code)
	}
	r := httptest.NewRequest("POST", "/calls/1/invitations", strings.NewReader(`{"handle":"mock_artist_1","message":"`+strings.Repeat("م", 1001)+`"}`))
	params := chi.NewRouteContext()
	params.URLParams.Add("id", "1")
	r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, params))
	w = httptest.NewRecorder()
	app.inviteApplicant(w, r)
	if w.Code != 422 {
		t.Fatalf("oversized invitation must be rejected before DB access: %d", w.Code)
	}
}

// Isolated PostgreSQL only. Never run these fixtures against customer data.
func TestPublicSiteDatabase(t *testing.T) {
	dsn := os.Getenv("PUBLIC_SITE_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set disposable PUBLIC_SITE_TEST_DATABASE_URL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if e := db.QueryRow(ctx, "SELECT current_database()").Scan(&name); e != nil || name != "public_site_test" {
		t.Fatal("requires disposable public_site_test database")
	}
	migrator, err := database.NewMigrator(db, "../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	defer migrator.Close()
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(os.Stderr, nil)), nil)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	uid := func(first string) int64 {
		t.Helper()
		id, e := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: first, LastName: "Fixture"})
		if e != nil {
			t.Fatal(e)
		}
		return id
	}
	owner, viewer := uid("Public"), uid("Viewer")
	var handle string
	if err = db.QueryRow(ctx, "SELECT handle FROM profiles WHERE id=$1", owner).Scan(&handle); err != nil {
		t.Fatal(err)
	}
	call := func(h http.HandlerFunc, method, path, body string, user int64, params ...string) *httptest.ResponseRecorder {
		t.Helper()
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
		return w
	}
	check := func(w *httptest.ResponseRecorder, code int) {
		t.Helper()
		if w.Code != code {
			t.Fatalf("want %d got %d: %s", code, w.Code, w.Body)
		}
	}
	for _, h := range []http.HandlerFunc{app.publicHome, app.publicSiteConfig, app.publicSiteStats, app.publicTalents, app.publicCalls, app.publicGroups, app.publicProducers} {
		check(call(h, "GET", "/", "", 0), 200)
	}
	check(call(app.publicSearch, "GET", "/?q=Public", "", 0), 200)
	check(call(app.publicTalent, "GET", "/", "", 0, "handle", handle), 404)
	// Consent without approval does not expose anything.
	exec(`INSERT INTO site_publication(profile_id,profile_visible,contact_phone) VALUES($1,true,'09120000000')`, owner)
	check(call(app.publicTalent, "GET", "/", "", 0, "handle", handle), 404)
	var spec int64
	if err = db.QueryRow(ctx, `INSERT INTO specialties(profile_id,group_key,step,status,review_status) VALUES($1,'acting',4,'submitted','active') RETURNING id`, owner).Scan(&spec); err != nil {
		t.Fatal(err)
	}
	// Read every real detail SQL branch; no national IDs/contact/identity UUIDs.
	w := call(app.publicTalent, "GET", "/", "", 0, "handle", handle)
	check(w, 200)
	for _, s := range []string{"national_id", "nationalId", "09120000000", "identity_user_id", "contact_email"} {
		if strings.Contains(w.Body.String(), s) {
			t.Fatalf("private value leaked: %s", s)
		}
	}
	check(call(app.publicTalentContact, "GET", "/", "", viewer, "handle", handle), 403)
	exec(`UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '1 day' WHERE id=$1`, viewer)
	check(call(app.publicTalentContact, "GET", "/", "", viewer, "handle", handle), 404)
	exec(`UPDATE site_publication SET share_contact=true WHERE profile_id=$1`, owner)
	check(call(app.publicTalentContact, "GET", "/", "", viewer, "handle", handle), 200)
	check(call(app.saveSiteBookmark, "PUT", "/", `{"kind":"talent","target":"`+handle+`","saved":true}`, viewer), 200)
	var data struct{ Items []any }
	w = call(app.siteBookmarks, "GET", "/", "", owner)
	check(w, 200)
	json.Unmarshal(w.Body.Bytes(), &data)
	if len(data.Items) != 0 {
		t.Fatal("cross-user bookmarks")
	}
	exec(`UPDATE site_publication SET profile_visible=false WHERE profile_id=$1`, owner)
	check(call(app.publicTalent, "GET", "/", "", 0, "handle", handle), 404)
	check(call(app.saveSiteBookmark, "PUT", "/", `{"kind":"talent","target":"`+handle+`","saved":true}`, viewer), 404)
	// Even a valid private media ID is denied before touching object storage.
	var media int64
	if err = db.QueryRow(ctx, `INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'gallery','fixture/private.pdf','private.pdf','application/pdf',12) RETURNING id`, owner).Scan(&media); err != nil {
		t.Fatal(err)
	}
	check(call(app.publicSiteMedia, "GET", "/", "", 0, "id", fmt.Sprint(media)), 404)
	// Group publication and casting publication both require an active owner plan.
	exec(`UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '2 days' WHERE id=$1`, owner)
	exec(`INSERT INTO art_groups(profile_id,name,year,topic,city,status) VALUES($1,'Reviewed group',1405,'Theater','Tehran','approved')`, owner)
	exec(`UPDATE site_publication SET group_visible=true WHERE profile_id=$1`, owner)
	check(call(app.publicGroup, "GET", "/", "", 0, "handle", handle), 200)
	var project, casting int64
	if err = db.QueryRow(ctx, `INSERT INTO projects(profile_id,data) VALUES($1,'{"type":"casting","status":"active","name":"Real casting project"}') RETURNING id`, owner).Scan(&project); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO job_calls(project_id,title,group_key,call_type,city,gender,experience,image_path,closes_on,published) VALUES($1,'Reviewed real casting','acting','job','Tehran','any','beginner','',current_date+10,true) RETURNING id`, project).Scan(&casting); err != nil {
		t.Fatal(err)
	}
	check(call(app.publicCall, "GET", "/", "", 0, "id", fmt.Sprint(casting)), 200)
	exec(`UPDATE job_calls SET visibility='invite' WHERE id=$1`, casting)
	check(call(app.publicCall, "GET", "/", "", 0, "id", fmt.Sprint(casting)), 404)
	exec(`UPDATE job_calls SET visibility='link' WHERE id=$1`, casting)
	w = call(app.publicCalls, "GET", "/", "", 0)
	check(w, 200)
	if strings.Contains(w.Body.String(), "Reviewed real casting") {
		t.Fatal("unlisted casting leaked")
	}
	exec(`UPDATE profiles SET plan_expires_at=now()-interval '1 day' WHERE id=$1`, owner)
	check(call(app.publicCall, "GET", "/", "", 0, "id", fmt.Sprint(casting)), 404)
	check(call(app.publicGroup, "GET", "/", "", 0, "handle", handle), 404)
	// Fake/example and unpublished CMS records are excluded.
	exec(`INSERT INTO site_content(kind,slug,title,published,is_example) VALUES('article','draft','Fixture draft',false,false),('article','example','Fixture example',true,true),('article','real','Real reviewed content',true,false)`)
	w = call(app.publicContent, "GET", "/", "", 0, "kind", "article")
	check(w, 200)
	if strings.Contains(w.Body.String(), "Fixture") {
		t.Fatal("example leaked")
	}
	check(call(app.publicContentDetail, "GET", "/", "", 0, "kind", "article", "slug", "real"), 200)
	// Paid registration is rejected; free registration is durable and idempotent.
	exec(`INSERT INTO site_content(kind,slug,title,published,starts_at,capacity,price_toman) VALUES('workshop','free','Free real workshop',true,now()+interval '3 days',1,0),('workshop','paid','Paid real workshop',true,now()+interval '3 days',1,100)`)
	check(call(app.registerSiteWorkshop, "POST", "/", `{"consent":true}`, viewer, "slug", "paid"), 503)
	check(call(app.registerSiteWorkshop, "POST", "/", `{"consent":true}`, viewer, "slug", "free"), 200)
	check(call(app.registerSiteWorkshop, "POST", "/", `{"consent":true}`, viewer, "slug", "free"), 200)
	check(call(app.registerSiteWorkshop, "POST", "/", `{"consent":true}`, owner, "slug", "free"), 409)
	w = call(app.siteRegistrations, "GET", "/", "", viewer)
	check(w, 200)
	if !strings.Contains(w.Body.String(), "Free real workshop") {
		t.Fatal("registration missing")
	}
	check(call(app.siteSupport, "POST", "/", `{"name":"Test User","email":"test@example.invalid","topic":"contact","message":"A valid support message.","consent":true}`, 0), 201)
	// Expiry remains authoritative for contacts as well as dashboard entitlements.
	exec(`UPDATE profiles SET plan_expires_at=$2 WHERE id=$1`, viewer, time.Now().Add(-time.Hour))
	check(call(app.publicTalentContact, "GET", "/", "", viewer, "handle", handle), 403)
	// Reference data is bound to a synthetic account's immutable identity UUID.
	var identity string
	if err = db.QueryRow(ctx, `SELECT identity_user_id::text FROM profiles WHERE id=$1`, owner).Scan(&identity); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO site_content(kind,slug,title,data,published) VALUES('config',$1,'Reference test',jsonb_build_object('identityId',$2::text,'portfolio',jsonb_build_object('group','acting','img','/site/img/hero.webp','specialties','[]'::jsonb,'galleries','[]'::jsonb)),true)`, "mock-profile-"+handle, identity)
	if portfolio, e := app.siteReferencePortfolio(ctx, handle); e != nil || portfolio != nil {
		t.Fatal("reference leaked into normal account", e)
	}
	exec(`UPDATE profiles SET handle='mock_artist_901' WHERE id=$1`, owner)
	exec(`UPDATE site_content SET slug='mock-profile-mock_artist_901',data=jsonb_set(data,'{identityId}','"different-identity"') WHERE slug=$1`, "mock-profile-"+handle)
	if portfolio, e := app.siteReferencePortfolio(ctx, "mock_artist_901"); e != nil || portfolio != nil {
		t.Fatal("reference accepted mismatched identity", e)
	}
	exec(`UPDATE site_content SET data=jsonb_set(data,'{identityId}',to_jsonb($1::text)) WHERE slug='mock-profile-mock_artist_901'`, identity)
	if portfolio, e := app.siteReferencePortfolio(ctx, "mock_artist_901"); e != nil || portfolio == nil || portfolio.Image != "/site/img/hero.webp" {
		t.Fatal("bound reference not returned", e)
	}
	// Source slugs resolve through the operator-owned identity binding, while
	// visibility, expiry, verification and account handles remain authoritative.
	exec(`UPDATE site_content SET data=jsonb_set(data,'{portfolio}',data->'portfolio'||'{"id":"reference-test-artist","name":"Reference artist","verified":true}'::jsonb) WHERE slug='mock-profile-mock_artist_901'`)
	check(call(app.publicTalent, "GET", "/", "", 0, "handle", "reference-test-artist"), 404)
	exec(`UPDATE site_publication SET profile_visible=true WHERE profile_id=$1`, owner)
	w = call(app.publicTalent, "GET", "/", "", 0, "handle", "reference-test-artist")
	check(w, 200)
	var reference map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &reference); err != nil {
		t.Fatal(err)
	}
	if reference["id"] != "mock_artist_901" || reference["publicHandle"] != "reference-test-artist" || reference["name"] != "Reference artist" || reference["verified"] != false {
		t.Fatal("invalid reference projection", reference)
	}
	exec(`UPDATE site_content SET data=jsonb_set(data,'{identityId}','"different-identity"') WHERE slug='mock-profile-mock_artist_901'`)
	check(call(app.publicTalent, "GET", "/", "", 0, "handle", "reference-test-artist"), 404)
	exec(`UPDATE site_content SET data=jsonb_set(data,'{identityId}',to_jsonb($1::text)) WHERE slug='mock-profile-mock_artist_901'`, identity)

	groupOwner := uid("Reference group")
	var groupIdentity string
	if err := db.QueryRow(ctx, `UPDATE profiles SET handle='mock_group_901',plan='silver',plan_expires_at=now()+interval '2 days' WHERE id=$1 RETURNING identity_user_id::text`, groupOwner).Scan(&groupIdentity); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO art_groups(profile_id,name,year,topic,city,status) VALUES($1,'Reference group',1400,'Theater','Tehran','approved')`, groupOwner)
	exec(`INSERT INTO site_publication(profile_id,profile_visible,group_visible) VALUES($1,false,true) ON CONFLICT(profile_id) DO UPDATE SET group_visible=true,profile_visible=false`, groupOwner)
	exec(`INSERT INTO art_group_members(profile_id,member_profile_id,name,pid,position) VALUES($1,$2,'Reference artist','mock_artist_901',0)`, groupOwner, owner)
	exec(`INSERT INTO site_content(kind,slug,title,data,published) VALUES('config','mock-group-mock_group_901','Reference group',jsonb_build_object('identityId',$1::text,'group','{"id":"reference-test-group","cover":"/site/img/jobs/call-31.webp","gallery":[31,6]}'::jsonb),true)`, groupIdentity)
	w = call(app.publicTalent, "GET", "/", "", 0, "handle", "reference-test-artist")
	check(w, 200)
	if !strings.Contains(w.Body.String(), `"publicHandle":"reference-test-group"`) {
		t.Fatal("source membership omitted", w.Body)
	}
	w = call(app.publicGroup, "GET", "/", "", 0, "handle", "reference-test-group")
	check(w, 200)
	if err := json.Unmarshal(w.Body.Bytes(), &reference); err != nil {
		t.Fatal(err)
	}
	if reference["memberCount"] != float64(1) || len(reference["gallery"].([]any)) != 2 || reference["cover"] != "/site/img/jobs/call-31.webp" {
		t.Fatal("reference group projection", reference)
	}
	exec(`UPDATE site_publication SET group_visible=false WHERE profile_id=$1`, groupOwner)
	check(call(app.publicGroup, "GET", "/", "", 0, "handle", "reference-test-group"), 404)
	// Profile content and template edits are returned by Go, with no browser-side
	// synthesis. Synthetic data does not grant identity or private media access.
	exec(`UPDATE specialties SET experience='experienced' WHERE profile_id=$1`, owner)
	exec(`UPDATE site_content SET data=jsonb_set(data,'{portfolio}',data->'portfolio'||'{"metrics":{"views":468,"weeklyViews":117,"invites":23},"reel":{"durationSeconds":102,"durationLabel":"01:42","headingDuration":"1:42","previewSeconds":12},"reelImage":"/site/img/hero.webp","specialties":[{"group":"acting","role":"Presenter","level":"experienced","years":13,"bio":"Biography from Go","credits":[["1404","A credit","Main role"]],"specifications":[["Server field","Original value"]]}]}'::jsonb) WHERE slug='mock-profile-mock_artist_901'`)
	w = call(app.publicTalent, "GET", "/?group=acting", "", 0, "handle", "reference-test-artist")
	check(w, 200)
	if err := json.Unmarshal(w.Body.Bytes(), &reference); err != nil {
		t.Fatal(err)
	}
	presentation := reference["profile"].(map[string]any)
	if presentation["bio"] != "Biography from Go" || presentation["specifications"].([]any)[0].([]any)[1] != "Original value" || presentation["metrics"].([]any)[0].(map[string]any)["value"] != float64(468) {
		t.Fatal("incomplete server profile", presentation)
	}
	exec(`UPDATE site_content SET data=jsonb_set(data,'{portfolio,specialties,0,specifications,0,1}','"Changed in database"') WHERE slug='mock-profile-mock_artist_901'`)
	exec(`INSERT INTO site_content(kind,slug,title,data,published) VALUES('config','profile-template','Profile labels','{"labels":{"specifications":"Server heading"}}',true)`)
	w = call(app.publicTalent, "GET", "/", "", 0, "handle", "reference-test-artist")
	check(w, 200)
	if err := json.Unmarshal(w.Body.Bytes(), &reference); err != nil {
		t.Fatal(err)
	}
	presentation = reference["profile"].(map[string]any)
	if presentation["specifications"].([]any)[0].([]any)[1] != "Changed in database" || presentation["labels"].(map[string]any)["specifications"] != "Server heading" || reference["verified"] != false {
		t.Fatal("server changes or identity boundary lost")
	}
	check(call(app.siteTalentReel, "GET", "/?group=acting", "", 0, "handle", "reference-test-artist"), 401)
	check(call(app.siteTalentReel, "GET", "/?group=acting", "", viewer, "handle", "reference-test-artist"), 200)
	exec(`UPDATE site_publication SET profile_visible=false WHERE profile_id=$1`, owner)
	check(call(app.siteTalentReel, "GET", "/?group=acting", "", viewer, "handle", "reference-test-artist"), 404)
	exec(`UPDATE site_publication SET profile_visible=true WHERE profile_id=$1`, owner)
	var video int64
	if err := db.QueryRow(ctx, `INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'gallery','fixture/protected.mp4','protected.mp4','video/mp4',12) RETURNING id`, owner).Scan(&video); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO specialty_media(profile_id,specialty_id,media_id,kind,position) SELECT $1,min(id),$2,'videos',0 FROM specialties WHERE profile_id=$1`, owner, video)
	check(call(app.publicSiteMedia, "GET", "/", "", 0, "id", fmt.Sprint(video)), 401)
	exec(`UPDATE site_publication SET group_visible=true WHERE profile_id=$1`, groupOwner)
	exec(`UPDATE profiles SET plan_expires_at=now()-interval '1 day' WHERE id=$1`, groupOwner)
	check(call(app.publicGroup, "GET", "/", "", 0, "handle", "reference-test-group"), 404)
}
