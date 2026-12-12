package httpapi

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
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

//go:embed specialty-taxonomy-seed.json
var taxonomySeedJSON []byte

func TestTaxonomyValidation(t *testing.T) {
	for _, raw := range []string{"javascript:alert(1)", "data:text/html,x", "//example.com", "https://name:password@example.com", "https://example.com/\ntext", "not a url", ""} {
		value := &SpecialtyTaxonomy{CategoryIDs: []int64{1}, WorkLinks: []WorkLink{{URL: raw}}}
		if validateTaxonomy(value) == nil {
			t.Fatalf("accepted unsafe URL %q", raw)
		}
	}
	good := &SpecialtyTaxonomy{CategoryIDs: []int64{1, 2}, WorkLinks: []WorkLink{{Title: "نمونه‌کار", URL: "https://example.com/فیلم?a=1&b=2"}}}
	if e := validateTaxonomy(good); e != nil {
		t.Fatal(e)
	}
	for _, ids := range [][]int64{nil, {1, 1}, {0}, {-1}} {
		if validateTaxonomy(&SpecialtyTaxonomy{CategoryIDs: ids}) == nil {
			t.Fatal("accepted invalid category IDs", ids)
		}
	}
}

func TestTaxonomyDatabase(t *testing.T) {
	dsn := os.Getenv("TAXONOMY_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable taxonomy_test database")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var dbname string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&dbname); err != nil || dbname != "taxonomy_test" {
		t.Fatal("refusing customer database", err)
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
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	// Exercise an upgrade with saved choices in the retired categories. Keep
	// their IDs and links so users never get silently reassigned to new roles.
	for _, expected := range []int64{24, 23} {
		if version, e := migrator.Down(ctx); e != nil || version != expected {
			t.Fatal("cannot prepare pre-revision database", version, e)
		}
	}
	legacyOwner, err := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: "Existing choices"})
	if err != nil {
		t.Fatal(err)
	}
	var retiredSpecialty int64
	if err = db.QueryRow(ctx, `INSERT INTO specialties(profile_id,group_key,step) VALUES($1,'acting',2) RETURNING id`, legacyOwner).Scan(&retiredSpecialty); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO specialty_taxonomy_details(specialty_id,profile_id,artistic_bio) VALUES($1,$2,'preserved biography')`, retiredSpecialty, legacyOwner)
	retiredIDs := []int64{10145, 10158, 10165, 10166}
	for i, id := range retiredIDs {
		exec(`INSERT INTO specialty_category_links(specialty_id,profile_id,category_id,position) VALUES($1,$2,$3,$4)`, retiredSpecialty, legacyOwner, id, i)
	}
	if versions, e := migrator.Up(ctx); e != nil || !reflect.DeepEqual(versions, []int64{23, 24}) {
		t.Fatal("category revision upgrade failed", versions, e)
	}
	legacyTaxonomy, err := readSpecialtyTaxonomy(ctx, db, retiredSpecialty)
	if err != nil || legacyTaxonomy == nil || !reflect.DeepEqual(legacyTaxonomy.CategoryIDs, retiredIDs) || legacyTaxonomy.ArtisticBio != "preserved biography" || len(legacyTaxonomy.Categories) != 4 {
		t.Fatal("revision lost existing choices or details", legacyTaxonomy, err)
	}
	all, err := readSpecialtyCategories(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	var seed []struct {
		ID     int64  `json:"id"`
		Name   string `json:"name_fa"`
		Parent *int64 `json:"parent_id"`
		Root   int64  `json:"root_id"`
		Slug   string `json:"slug"`
		Order  int    `json:"sort_order"`
	}
	if err = json.Unmarshal(taxonomySeedJSON, &seed); err != nil {
		t.Fatal(err)
	}
	if len(seed) != 166 || len(all) != len(seed)+21 {
		t.Fatal("missing or extra source categories", len(seed), len(all))
	}
	updatedNames := map[int64]string{
		10137: "تهیه کننده", 10138: "سینمایی", 10139: "تلویزیونی", 10140: "تئاتر",
		10141: "فیلم کوتاه", 10142: "پلتفرم", 10143: "رئالیتی شو", 10144: "سرمایه گذار",
		10148: "مدیر پخش و اجرا", 10149: "مدیر امور بین‌المللی", 10150: "مجری طراح", 10153: "حمل و نقل", 10155: "صدا پیشه",
	}
	updatedOrders := map[int64]int{10159: 3, 10160: 4, 10161: 5, 10162: 6, 10163: 7, 10164: 8}
	retired := map[int64]bool{10145: true, 10158: true, 10165: true, 10166: true}
	byID := map[int64]*SpecialtyCategory{}
	byPath := map[string]*SpecialtyCategory{}
	roots := 0
	for _, c := range all {
		byID[c.ID] = c
		byPath[strings.Join(c.Path, "/")] = c
		if c.ParentID == nil {
			roots++
		}
		if c.Active == retired[c.ID] {
			t.Fatal("unexpected category activation", c)
		}
	}
	if roots != 6 {
		t.Fatal("wrong roots", roots)
	}
	for _, s := range seed {
		if name, ok := updatedNames[s.ID]; ok {
			s.Name = name
		}
		if order, ok := updatedOrders[s.ID]; ok {
			s.Order = order
		}
		c := byID[s.ID]
		if c == nil || c.NameFa != s.Name || c.Slug != s.Slug || c.SortOrder != s.Order || c.RootID != s.Root || !reflect.DeepEqual(c.ParentID, s.Parent) {
			t.Fatal("seed mismatch", s, c)
		}
	}
	expected := []string{
		"انواع ژانر/ترسناک/زامبی", "انواع ژانر/علمی‌تخیلی/استیم‌پانک", "انواع ژانر/کمدی/کمدی سیاه",
		"گروه کارگردانی/کارگردان/فیلم/فیلم بلند/کمدی", "گروه کارگردانی/کارگردان/فیلم/مستند/شاعرانه",
		"گروه کارگردانی/کارگردان/سریال/پلتفرم", "گروه کارگردانی/کارگردان/تئاتر/رئالیسم",
		"گروه کارگردانی/کارگردان/تبلیغاتی/تیزر", "گروه کارگردانی/کارگردان/رئالیتی شو/کارگردان هنری",
		"تیم تهیه و تولید/تهیه کننده/سینمایی", "تیم تهیه و تولید/مدیر تولید/مدیر مالی", "بازیگر/بازیگر کودک",
		"انواع ژانر/مستند/مشاهیر", "گروه کارگردانی/کارگردان/تبلیغاتی/موشن گرافیک"}
	for _, p := range expected {
		if byPath[p] == nil {
			t.Fatal("missing source path", p)
		}
	}
	directingRoot := byPath["گروه کارگردانی"]
	directChildren := 0
	for _, c := range all {
		if c.ParentID != nil && *c.ParentID == directingRoot.ID {
			directChildren++
		}
	}
	if directChildren != 7 {
		t.Fatal("unexpected directing roles", directChildren)
	}
	for _, name := range []string{"عکاس پشت صحنه", "بازیگردان"} {
		c := byPath["گروه کارگردانی/"+name]
		if c == nil || c.ParentID == nil || *c.ParentID != directingRoot.ID || c.Group != "directing" || len(c.Path) != 2 {
			t.Fatal("new role has wrong parent", name, c)
		}
		for _, other := range all {
			if other.ParentID != nil && *other.ParentID == c.ID {
				t.Fatal("new role unexpectedly has children", name)
			}
		}
	}
	newGroups := []struct {
		name, group string
		children    []string
	}{
		{"گروه تصویربرداری", "cinematography", []string{"مدیر فیلم برداری", "اپراتور دوربین", "فکوس پولر", "مدیر نورپردازی", "کی گریپ", "دالی گریپ", "گریپ"}},
		{"گروه نویسندگی", "writing", []string{"فیلم نامه نویس", "نمایشنامه نویس", "نویسنده تیزر تبلیغاتی و سوشال مدیا", "بازنویس و ادیت", "دیالوگ نویس", "طراح اولیه پژوهشگر"}},
		{"تیم تهیه و تولید", "production", []string{"تهیه کننده", "سرمایه گذار", "تهیه کننده و سرمایه گذار", "مدیر تولید", "مجری طراح", "دستیار و جانشین", "تدارکات", "حمل و نقل"}},
		{"بازیگر", "acting", []string{"صدا پیشه", "بازیگر سینما", "بازیگر تئاتر", "مجری بازیگر", "بازیگر کودک", "بازیگر نوجوان", "بازیگر تبلیغاتی", "هنرور", "مدل", "پرفورمر بدلکار"}},
	}
	for _, group := range newGroups {
		root := byPath[group.name]
		if root == nil || root.ParentID != nil || root.Group != group.group || root.RootID != root.ID {
			t.Fatal("new peer group missing", group.name)
		}
		var children []*SpecialtyCategory
		for _, c := range all {
			if c.Active && c.ParentID != nil && *c.ParentID == root.ID {
				children = append(children, c)
			}
		}
		if len(children) != len(group.children) {
			t.Fatal("incorrect new group children", group.name, children)
		}
		for i, name := range group.children {
			c := children[i]
			if c.NameFa != name || c.SortOrder != i || c.RootID != root.ID || c.Group != group.group || len(c.Path) != 2 {
				t.Fatal("new role parent, order or label mismatch", name, c)
			}
		}
	}
	for _, branch := range []struct {
		path     string
		children []string
	}{
		{"تیم تهیه و تولید/تهیه کننده", []string{"سینمایی", "تلویزیونی", "تئاتر", "فیلم کوتاه", "پلتفرم", "رئالیتی شو"}},
		{"تیم تهیه و تولید/مدیر تولید", []string{"مدیر مالی", "مدیر پخش و اجرا", "مدیر امور بین‌المللی"}},
	} {
		parent := byPath[branch.path]
		var names []string
		for _, c := range all {
			if c.Active && c.ParentID != nil && *c.ParentID == parent.ID {
				if c.RootID != parent.RootID || c.Group != "production" || c.SortOrder != len(names) || len(c.Path) != 3 {
					t.Fatal("production branch hierarchy mismatch", c)
				}
				names = append(names, c.NameFa)
			}
		}
		if !reflect.DeepEqual(names, branch.children) {
			t.Fatal("production branch labels mismatch", branch.path, names)
		}
	}
	lighting := byPath["گروه تصویربرداری/مدیر نورپردازی"]
	for i, name := range []string{"دستیار اول نور", "دستیار فنی نور"} {
		c := byPath["گروه تصویربرداری/مدیر نورپردازی/"+name]
		if c == nil || c.ParentID == nil || *c.ParentID != lighting.ID || c.SortOrder != i || c.Group != "cinematography" || len(c.Path) != 3 {
			t.Fatal("lighting assistant hierarchy mismatch", name, c)
		}
	}
	// Replay the actual seed statements, proving stable identities and no duplication.
	migration, err := os.ReadFile("../../migrations/00020_specialty_taxonomy.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(migration), "\n") {
		if strings.HasPrefix(line, "INSERT INTO specialty_categories(") {
			exec(line)
		}
	}
	additional, err := os.ReadFile("../../migrations/00021_directing_additional_roles.sql")
	if err != nil {
		t.Fatal(err)
	}
	up := strings.Split(strings.Split(string(additional), "-- +goose Down")[0], "INSERT INTO specialty_categories")[1]
	exec("INSERT INTO specialty_categories" + up)
	newGroupMigration, err := os.ReadFile("../../migrations/00022_cinematography_and_writing_groups.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(strings.Split(string(newGroupMigration), "-- +goose Down")[0])
	revisionMigration, err := os.ReadFile("../../migrations/00023_production_and_acting_revision.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(strings.Split(string(revisionMigration), "-- +goose Down")[0])
	replay, err := readSpecialtyCategories(ctx, db)
	if err != nil || !reflect.DeepEqual(all, replay) {
		t.Fatal("non-idempotent seed", err)
	}
	call := func(h http.HandlerFunc, method, path string, body any, owner int64, params ...string) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, strings.NewReader(string(raw)))
		r = r.WithContext(context.WithValue(r.Context(), userKey{}, owner))
		r = r.WithContext(context.WithValue(r.Context(), identityKey{}, &pb.User{}))
		route := chi.NewRouteContext()
		for i := 0; i < len(params); i += 2 {
			route.URLParams.Add(params[i], params[i+1])
		}
		r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, route))
		w := httptest.NewRecorder()
		h(w, r)
		return w
	}
	w := call(app.specialtyCategories, "GET", "/", nil, 0)
	var activeCategories []SpecialtyCategory
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &activeCategories) != nil || len(activeCategories) != 183 {
		t.Fatal("active catalog includes retired choices", w.Code, w.Body.String())
	}
	for _, id := range retiredIDs {
		w = call(app.specialtyCategories, "GET", "/", nil, 0, "id", strconv.FormatInt(id, 10))
		if w.Code != 404 {
			t.Fatal("retired role remains selectable", id, w.Code)
		}
		selection := Specialty{Step: 2, Version: 1, Taxonomy: &SpecialtyTaxonomy{CategoryIDs: []int64{id}}}
		w = call(app.saveSpecialty, "PUT", "/?submit=true", selection, legacyOwner, "id", strconv.FormatInt(retiredSpecialty, 10))
		if w.Code != 422 {
			t.Fatal("server accepted retired choice", id, w.Code, w.Body.String())
		}
	}
	w = call(app.specialtyCategories, "GET", "/", nil, 0, "view", "roots")
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var rootDTO []SpecialtyCategory
	_ = json.Unmarshal(w.Body.Bytes(), &rootDTO)
	if len(rootDTO) != 6 {
		t.Fatal("roots API")
	}
	theatre := byPath["گروه کارگردانی/کارگردان/تئاتر"]
	w = call(app.specialtyCategories, "GET", "/", nil, 0, "id", strconv.FormatInt(theatre.ID, 10), "view", "children")
	var sub []SpecialtyCategory
	_ = json.Unmarshal(w.Body.Bytes(), &sub)
	if w.Code != 200 || len(sub) != 14 {
		t.Fatal("theatre children", w.Body.String())
	}
	w = call(app.specialtyCategories, "GET", "/?slug=documentary", nil, 0)
	if w.Code != 409 {
		t.Fatal("ambiguous slug merged", w.Code)
	}
	// A deep branch cannot become its own parent or move under a descendant.
	director := byPath["گروه کارگردانی/کارگردان"]
	poetic := byPath[expected[4]]
	if _, e := db.Exec(ctx, "UPDATE specialty_categories SET parent_id=$2 WHERE id=$1", director.ID, poetic.ID); e == nil {
		t.Fatal("cycle accepted")
	}
	if _, e := db.Exec(ctx, "DELETE FROM specialty_categories WHERE id=$1", director.ID); e == nil {
		t.Fatal("parent deletion accepted")
	}
	// Reparenting repairs root IDs for the entire subtree.
	production := byPath["تیم تهیه و تولید"]
	exec("UPDATE specialty_categories SET parent_id=$2 WHERE id=$1", director.ID, production.ID)
	var root int64
	_ = db.QueryRow(ctx, "SELECT root_id FROM specialty_categories WHERE id=$1", poetic.ID).Scan(&root)
	if root != production.ID {
		t.Fatal("descendant root not synchronized", root)
	}
	exec("UPDATE specialty_categories SET parent_id=$2 WHERE id=$1", director.ID, byPath["گروه کارگردانی"].ID)
	// Effective activation follows the entire ancestry.
	exec("UPDATE specialty_categories SET is_active=false WHERE id=$1", director.ID)
	w = call(app.specialtyCategories, "GET", "/", nil, 0, "id", strconv.FormatInt(poetic.ID, 10))
	if w.Code != 404 {
		t.Fatal("inactive ancestor exposed")
	}
	exec("UPDATE specialty_categories SET is_active=true WHERE id=$1", director.ID)
	owner, err := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: "Taxonomy"})
	if err != nil {
		t.Fatal(err)
	}
	other, err := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	// New and revised groups save and reload through the server-owned taxonomy.
	for _, selectedPath := range []string{"گروه تصویربرداری/مدیر نورپردازی/دستیار اول نور", "گروه نویسندگی/فیلم نامه نویس", "تیم تهیه و تولید/تهیه کننده/رئالیتی شو", "تیم تهیه و تولید/مدیر تولید/مدیر امور بین‌المللی", "تیم تهیه و تولید/تهیه کننده و سرمایه گذار", "بازیگر/پرفورمر بدلکار"} {
		newOwner, e := app.ensureProfile(ctx, &pb.User{Id: uuid.NewString(), FirstName: "New group"})
		if e != nil {
			t.Fatal(e)
		}
		chosen := byPath[selectedPath]
		selection := Specialty{Step: 2, Taxonomy: &SpecialtyTaxonomy{CategoryIDs: []int64{chosen.ID}}}
		w = call(app.saveSpecialty, "POST", "/?submit=true", selection, newOwner)
		var savedSelection Specialty
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &savedSelection) != nil || savedSelection.Group != chosen.Group || savedSelection.Taxonomy == nil || len(savedSelection.Taxonomy.Categories) != 1 || savedSelection.Taxonomy.Categories[0].ID != chosen.ID {
			t.Fatal("new group selection failed", selectedPath, w.Code, w.Body.String())
		}
		w = call(app.listSpecialties, "GET", "/", nil, newOwner)
		var reloaded []Specialty
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &reloaded) != nil || len(reloaded) != 1 || !reflect.DeepEqual(reloaded[0].Taxonomy, savedSelection.Taxonomy) {
			t.Fatal("new group reload failed", selectedPath, w.Body.String())
		}
	}
	payload := Specialty{Step: 2, Taxonomy: &SpecialtyTaxonomy{CategoryIDs: []int64{poetic.ID, byPath["بازیگر/بازیگر کودک"].ID}, ArtisticBio: "زندگی هنری", DirectingStyle: "رویکرد", Portfolio: "پروژه‌ها", Awards: "افتخارات", WorkLinks: []WorkLink{{Title: "اثر", URL: "https://example.com/work"}}}}

	// A free or expired account may select exactly one path, even in a draft.
	for _, submit := range []string{"", "?submit=true"} {
		w = call(app.saveSpecialty, "POST", "/"+submit, payload, owner)
		if w.Code != 403 {
			t.Fatal("free multi-root category bypass", w.Code, w.Body.String())
		}
		sameRoot := Specialty{Step: 2, Taxonomy: &SpecialtyTaxonomy{CategoryIDs: []int64{poetic.ID, theatre.ID}}}
		w = call(app.saveSpecialty, "POST", "/"+submit, sameRoot, owner)
		if w.Code != 403 {
			t.Fatal("free multiple children bypass", w.Code, w.Body.String())
		}
	}
	single := Specialty{Step: 2, Taxonomy: &SpecialtyTaxonomy{CategoryIDs: []int64{poetic.ID}}}
	w = call(app.saveSpecialty, "POST", "/?submit=true", single, other)
	if w.Code != 200 {
		t.Fatal("free single deep path rejected", w.Code, w.Body.String())
	}
	var freeSaved Specialty
	if err = json.Unmarshal(w.Body.Bytes(), &freeSaved); err != nil {
		t.Fatal(err)
	}
	exec(`UPDATE profiles SET plan='gold',plan_expires_at=now()-interval '1 day' WHERE id=$1`, other)
	freeSaved.Taxonomy.CategoryIDs = []int64{poetic.ID, theatre.ID}
	w = call(app.saveSpecialty, "PUT", "/?submit=true", freeSaved, other, "id", strconv.FormatInt(freeSaved.ID, 10))
	if w.Code != 403 {
		t.Fatal("expired plan multiple children bypass", w.Code, w.Body.String())
	}
	var untouched int
	if err = db.QueryRow(ctx, `SELECT count(*) FROM specialty_category_links WHERE specialty_id=$1`, freeSaved.ID).Scan(&untouched); err != nil || untouched != 1 {
		t.Fatal("rejected edit changed existing choices", err)
	}
	exec(`UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '1 day' WHERE id=$1`, owner)
	w = call(app.saveSpecialty, "POST", "/?submit=true", payload, owner)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var saved Specialty
	if err = json.Unmarshal(w.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.ID == 0 || saved.Version != 1 || saved.Status != "submitted" || len(saved.Taxonomy.Categories) != 2 || len(saved.Roles) != 2 {
		t.Fatal("incomplete saved specialty", w.Body.String())
	}
	w = call(app.listSpecialties, "GET", "/", nil, owner)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var list []Specialty
	_ = json.Unmarshal(w.Body.Bytes(), &list)
	if len(list) != 1 || !reflect.DeepEqual(list[0].Taxonomy, saved.Taxonomy) {
		t.Fatal("save/reload lost data", w.Body.String())
	}
	path := "/" + strconv.FormatInt(saved.ID, 10) + "?submit=true"
	w = call(app.saveSpecialty, "PUT", path, saved, other, "id", strconv.FormatInt(saved.ID, 10))
	if w.Code != 404 {
		t.Fatal("cross-user mutation", w.Code)
	}
	stale := saved
	stale.Version = 0
	w = call(app.saveSpecialty, "PUT", path, stale, owner, "id", strconv.FormatInt(saved.ID, 10))
	if w.Code != 409 {
		t.Fatal("stale edit accepted", w.Code)
	}
	saved.Taxonomy.CategoryIDs = []int64{999999}
	w = call(app.saveSpecialty, "PUT", path, saved, owner, "id", strconv.FormatInt(saved.ID, 10))
	if w.Code != 422 {
		t.Fatal("invented category", w.Code)
	}
	exec(`UPDATE profiles SET plan='free',plan_expires_at=NULL WHERE id=$1`, owner)
	w = call(app.saveSpecialty, "POST", "/", single, owner)
	if w.Code != 403 {
		t.Fatal("plan quota bypassed", w.Code)
	}
	exec(`UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '1 day' WHERE id=$1`, owner)
	public := map[string]any{"id": float64(saved.ID), "catalog": map[string]any{}, "credits": []string{"stale"}}
	if err = app.addPublicTaxonomy(ctx, public); err != nil {
		t.Fatal(err)
	}
	if public["bio"] != "زندگی هنری" || public["directingStyle"] != "رویکرد" || len(public["workLinks"].([]WorkLink)) != 1 {
		t.Fatal("public data missing", public)
	}
	if _, exists := public["catalog"]; exists {
		t.Fatal("legacy raw data exposed")
	}
	// Public handlers use the same data only after publication and approval.
	var handle string
	if err = db.QueryRow(ctx, `SELECT handle FROM profiles WHERE id=$1`, owner).Scan(&handle); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO site_publication(profile_id,profile_visible) VALUES($1,true)`, owner)
	w = call(app.publicTalent, "GET", "/", nil, 0, "handle", handle)
	if w.Code != 404 {
		t.Fatal("unreviewed taxonomy published", w.Code)
	}
	exec(`UPDATE specialties SET review_status='active' WHERE id=$1`, saved.ID)
	w = call(app.publicTalent, "GET", "/?group=acting", nil, 0, "handle", handle)
	if w.Code != 200 {
		t.Fatal("public taxonomy failed", w.Code, w.Body.String())
	}
	var detail map[string]any
	if err = json.Unmarshal(w.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	presentation := detail["profile"].(map[string]any)
	if presentation["group"] != "acting" || presentation["bio"] != "زندگی هنری" || presentation["directingStyle"] != "رویکرد" || len(profileMaps(presentation["workLinks"])) != 1 || len(profileMaps(detail["specialties"])) != 1 {
		t.Fatal("public handler lost fields", w.Body.String())
	}
	w = call(app.publicTalents, "GET", "/?group=acting", nil, 0)
	var page sitePage
	if err = json.Unmarshal(w.Body.Bytes(), &page); err != nil || w.Code != 200 || page.Total != 1 {
		t.Fatal("secondary category absent from server filter", w.Code, w.Body.String(), err)
	}
	// Switching an old specialty to the new editor keeps its legacy biography,
	// portfolio JSON, national ID and media untouched in their original tables.
	exec(`UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '1 day' WHERE id=$1`, owner)
	var legacyID int64
	if err = db.QueryRow(ctx, `INSERT INTO specialties(profile_id,group_key,step,catalog) VALUES($1,'directing',1,'{"typeId":4,"fields":{"artistic_bio":"original"}}') RETURNING id`, owner).Scan(&legacyID); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO specialty_details(specialty_id,biography,national_id) VALUES($1,'original biography','1234567890')`, legacyID)
	exec(`INSERT INTO specialty_appearance(specialty_id,height) VALUES($1,'180')`, legacyID)
	replacement := Specialty{Step: 4, Version: 1, Taxonomy: &SpecialtyTaxonomy{CategoryIDs: []int64{poetic.ID}, ArtisticBio: "new biography"}}
	w = call(app.saveSpecialty, "PUT", "/?submit=true", replacement, owner, "id", strconv.FormatInt(legacyID, 10))
	if w.Code != 200 {
		t.Fatal("legacy conversion failed", w.Code, w.Body.String())
	}
	var biography, nid, height, raw string
	if err = db.QueryRow(ctx, `SELECT d.biography,d.national_id,a.height,s.catalog::text FROM specialties s JOIN specialty_details d ON d.specialty_id=s.id JOIN specialty_appearance a ON a.specialty_id=s.id WHERE s.id=$1`, legacyID).Scan(&biography, &nid, &height, &raw); err != nil || biography != "original biography" || nid != "1234567890" || height != "180" || !strings.Contains(raw, "original") {
		t.Fatal("legacy source fields overwritten", err)
	}
	// Database ownership and FK constraints also protect direct writes.
	if _, err = db.Exec(ctx, `INSERT INTO specialty_category_links(specialty_id,profile_id,category_id,position) VALUES($1,$2,$3,0)`, saved.ID, other, theatre.ID); err == nil {
		t.Fatal("cross-owner junction accepted")
	}
	if _, err = db.Exec(ctx, "DELETE FROM specialty_categories WHERE id=$1", poetic.ID); err == nil {
		t.Fatal("referenced category deleted")
	}
	t.Log(fmt.Sprintf("Verified %d exact source categories, deep paths, replay, cycles, activation, ownership, quota, links, versions and readback", len(all)))
}
