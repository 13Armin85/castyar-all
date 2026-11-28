package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"castyar/backend/internal/membership"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type SpecialtyCategory struct {
	ID          int64                `json:"id"`
	NameFa      string               `json:"nameFa"`
	NameEn      string               `json:"nameEn"`
	Slug        string               `json:"slug"`
	ParentID    *int64               `json:"parentId"`
	RootID      int64                `json:"rootId"`
	Description string               `json:"description"`
	SortOrder   int                  `json:"sortOrder"`
	Active      bool                 `json:"isActive"`
	Group       string               `json:"group"`
	Path        []string             `json:"path"`
	PathIDs     []int64              `json:"pathIds"`
	PathSlugs   []string             `json:"pathSlugs"`
	Children    []*SpecialtyCategory `json:"children,omitempty"`
}
type WorkLink struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}
type SpecialtyTaxonomy struct {
	CategoryIDs    []int64              `json:"categoryIds"`
	Categories     []*SpecialtyCategory `json:"categories"`
	ArtisticBio    string               `json:"artisticBio"`
	DirectingStyle string               `json:"directingStyle"`
	Portfolio      string               `json:"portfolio"`
	Awards         string               `json:"awards"`
	WorkLinks      []WorkLink           `json:"workLinks"`
}

// Paths and effective activation are computed from the database, at any depth.
func readSpecialtyCategories(ctx context.Context, q queryer) ([]*SpecialtyCategory, error) {
	rows, err := q.Query(ctx, `WITH RECURSIVE tree AS (
 SELECT c.*,ARRAY[name_fa::text] AS names,ARRAY[id] AS ids,ARRAY[slug::text] AS slugs,
 ARRAY[sort_order::bigint,id] AS ordering,is_active AND NOT needs_confirmation AS enabled,group_key AS root_group
 FROM specialty_categories c WHERE parent_id IS NULL
 UNION ALL
 SELECT c.*,t.names||c.name_fa::text,t.ids||c.id,t.slugs||c.slug::text,t.ordering||ARRAY[c.sort_order::bigint,c.id],
 t.enabled AND c.is_active AND NOT c.needs_confirmation,t.root_group
 FROM specialty_categories c JOIN tree t ON c.parent_id=t.id
 ) SELECT id,name_fa,name_en,slug,parent_id,root_id,description,sort_order,enabled,root_group,names,ids,slugs FROM tree ORDER BY ordering`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*SpecialtyCategory{}
	for rows.Next() {
		var c SpecialtyCategory
		if err = rows.Scan(&c.ID, &c.NameFa, &c.NameEn, &c.Slug, &c.ParentID, &c.RootID, &c.Description, &c.SortOrder, &c.Active, &c.Group, &c.Path, &c.PathIDs, &c.PathSlugs); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	return out, rows.Err()
}
func taxonomySearch(s string) string {
	return strings.ToLower(strings.NewReplacer("ي", "ی", "ك", "ک", "\u200c", " ").Replace(strings.TrimSpace(s)))
}

// The user requested a replacement taxonomy without category administration.
func (a *Application) specialtyCategories(w http.ResponseWriter, r *http.Request) {
	all, err := readSpecialtyCategories(r.Context(), a.db)
	if err != nil {
		a.failure(w, err)
		return
	}
	mode := chi.URLParam(r, "view")
	rawID := chi.URLParam(r, "id")
	id, _ := strconv.ParseInt(rawID, 10, 64)
	if rawID != "" && id < 1 {
		apiError(w, 400, "شناسه نامعتبر است")
		return
	}
	byID := map[int64]*SpecialtyCategory{}
	active := []*SpecialtyCategory{}
	for _, c := range all {
		if c.Active {
			byID[c.ID] = c
			active = append(active, c)
		}
	}
	var selected *SpecialtyCategory
	if rawID != "" {
		selected = byID[id]
		if selected == nil {
			apiError(w, 404, "دسته‌بندی یافت نشد")
			return
		}
	}
	if path := r.URL.Query().Get("path"); path != "" {
		for _, c := range active {
			if strings.Join(c.PathSlugs, "/") == strings.Trim(path, "/") {
				selected = c
				break
			}
		}
		if selected == nil {
			apiError(w, 404, "دسته‌بندی یافت نشد")
			return
		}
	}
	if slug := r.URL.Query().Get("slug"); slug != "" {
		matches := []*SpecialtyCategory{}
		parent := r.URL.Query().Get("parentId")
		for _, c := range active {
			if c.Slug == slug && (parent == "" || (c.ParentID != nil && strconv.FormatInt(*c.ParentID, 10) == parent)) {
				matches = append(matches, c)
			}
		}
		if len(matches) != 1 {
			apiError(w, 409, "مسیر کامل یا شناسه والد را مشخص کنید")
			return
		}
		selected = matches[0]
	}
	if selected != nil && mode == "" {
		writeJSON(w, 200, selected)
		return
	}
	items := []*SpecialtyCategory{}
	if mode == "path" {
		for _, n := range selected.PathIDs {
			items = append(items, byID[n])
		}
		writeJSON(w, 200, items)
		return
	}
	term := taxonomySearch(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(term) > 200 {
		apiError(w, 400, "عبارت جست‌وجو طولانی است")
		return
	}
	for _, c := range active {
		if mode == "roots" && c.ParentID != nil {
			continue
		}
		if mode == "children" && (c.ParentID == nil || *c.ParentID != id) {
			continue
		}
		if mode == "descendants" {
			found := false
			for _, p := range c.PathIDs[:len(c.PathIDs)-1] {
				if p == id {
					found = true
					break
				}
			}
			if !found {
				continue
			}
		}
		if term != "" && !strings.Contains(taxonomySearch(strings.Join(c.Path, " ")+" "+c.NameEn), term) {
			continue
		}
		items = append(items, c)
	}
	if mode == "tree" {
		roots := []*SpecialtyCategory{}
		for _, c := range items {
			if c.ParentID == nil {
				roots = append(roots, c)
			} else if p := byID[*c.ParentID]; p != nil {
				p.Children = append(p.Children, c)
			}
		}
		writeJSON(w, 200, roots)
		return
	}
	writeJSON(w, 200, items)
}

func validateTaxonomy(t *SpecialtyTaxonomy) error {
	if len(t.CategoryIDs) < 1 || len(t.CategoryIDs) > 100 {
		return errors.New("بین یک تا ۱۰۰ دسته‌بندی انتخاب کنید")
	}
	seen := map[int64]bool{}
	for _, id := range t.CategoryIDs {
		if id < 1 || seen[id] {
			return errors.New("دسته‌بندی تکراری یا نامعتبر است")
		}
		seen[id] = true
	}
	for _, s := range []string{t.ArtisticBio, t.DirectingStyle, t.Portfolio, t.Awards} {
		if utf8.RuneCountInString(s) > 20000 || strings.ContainsRune(s, 0) {
			return errors.New("هر متن باید حداکثر ۲۰۰۰۰ حرف باشد")
		}
	}
	if len(t.WorkLinks) > 20 {
		return errors.New("حداکثر ۲۰ لینک نمونه‌کار ثبت کنید")
	}
	urls := map[string]bool{}
	for i := range t.WorkLinks {
		l := &t.WorkLinks[i]
		l.Title = strings.TrimSpace(l.Title)
		l.URL = strings.TrimSpace(l.URL)
		u, err := url.Parse(l.URL)
		if err != nil || len(l.URL) > 2000 || len(l.Title) > 600 || u == nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") || strings.ContainsFunc(l.URL, unicode.IsControl) {
			return errors.New("برای نمونه‌کار یک لینک کامل با http یا https وارد کنید")
		}
		if urls[l.URL] {
			return errors.New("لینک تکراری است")
		}
		urls[l.URL] = true
	}
	if t.WorkLinks == nil {
		t.WorkLinks = []WorkLink{}
	}
	return nil
}

func readSpecialtyTaxonomy(ctx context.Context, q queryer, id int64) (*SpecialtyTaxonomy, error) {
	t := &SpecialtyTaxonomy{CategoryIDs: []int64{}, Categories: []*SpecialtyCategory{}, WorkLinks: []WorkLink{}}
	var links []byte
	err := q.QueryRow(ctx, `SELECT artistic_bio,directing_style,portfolio,awards,work_links FROM specialty_taxonomy_details WHERE specialty_id=$1`, id).Scan(&t.ArtisticBio, &t.DirectingStyle, &t.Portfolio, &t.Awards, &links)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(links, &t.WorkLinks); err != nil {
		return nil, err
	}
	rows, err := q.Query(ctx, `SELECT category_id FROM specialty_category_links WHERE specialty_id=$1 ORDER BY position,category_id`, id)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var n int64
		if err = rows.Scan(&n); err != nil {
			rows.Close()
			return nil, err
		}
		t.CategoryIDs = append(t.CategoryIDs, n)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	all, err := readSpecialtyCategories(ctx, q)
	if err != nil {
		return nil, err
	}
	byID := map[int64]*SpecialtyCategory{}
	for _, c := range all {
		byID[c.ID] = c
	}
	for _, n := range t.CategoryIDs {
		if c := byID[n]; c != nil {
			t.Categories = append(t.Categories, c)
		}
	}
	return t, nil
}

func (a *Application) saveTaxonomySpecialty(w http.ResponseWriter, r *http.Request, s Specialty) {
	if err := validateTaxonomy(s.Taxonomy); err != nil {
		apiError(w, 422, err.Error())
		return
	}
	if s.Step < 1 || s.Step > 4 {
		apiError(w, 422, "مرحله نامعتبر است")
		return
	}
	id := int64(0)
	if raw := chi.URLParam(r, "id"); raw != "" {
		var e error
		id, e = strconv.ParseInt(raw, 10, 64)
		if e != nil || id < 1 {
			apiError(w, 400, "شناسه نامعتبر است")
			return
		}
	}
	submit := r.URL.Query().Get("submit") == "true"
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	ctx := r.Context()
	owner := userID(r)
	var plan string
	if err = tx.QueryRow(ctx, `SELECT castyar_effective_plan(plan,plan_expires_at) FROM profiles WHERE id=$1 FOR UPDATE`, owner).Scan(&plan); err != nil {
		a.failure(w, err)
		return
	}
	oldStatus := ""
	var oldVersion int64
	if id != 0 {
		err = tx.QueryRow(ctx, `SELECT status,version FROM specialties WHERE id=$1 AND profile_id=$2 FOR UPDATE`, id, owner).Scan(&oldStatus, &oldVersion)
		if errors.Is(err, pgx.ErrNoRows) {
			apiError(w, 404, "تخصص یافت نشد")
			return
		}
		if err != nil {
			a.failure(w, err)
			return
		}
		if s.Version != oldVersion {
			apiError(w, 409, "اطلاعات تغییر کرده است؛ صفحه را تازه‌سازی کنید")
			return
		}
		if !submit && oldStatus == "submitted" {
			apiError(w, 409, "ویرایش تخصص ثبت‌شده را در مرحله نهایی ارسال کنید")
			return
		}
	}
	limits := membership.For(plan)
	if membership.Exceeded(limits.SpecialtyRoles, len(s.Taxonomy.CategoryIDs)) {
		apiError(w, 403, "در پلن رایگان فقط یک دسته‌بندی و یک زیرمجموعه قابل انتخاب است")
		return
	}
	if id == 0 {
		var count int
		if err = tx.QueryRow(ctx, `SELECT count(*) FROM specialties WHERE profile_id=$1`, owner).Scan(&count); err != nil {
			a.failure(w, err)
			return
		}
		if membership.Exceeded(limits.Specialties, count+1) {
			apiError(w, 403, "سقف تخصص‌های پلن شما پر شده است")
			return
		}
	}
	if id != 0 && !limits.CanApply {
		var first int64
		if err = tx.QueryRow(ctx, `SELECT id FROM specialties WHERE profile_id=$1 ORDER BY (status='submitted') DESC,id LIMIT 1`, owner).Scan(&first); err != nil {
			a.failure(w, err)
			return
		}
		if first != id {
			apiError(w, 403, "این تخصص تا تمدید پلن قفل است")
			return
		}
	}
	categories, err := readSpecialtyCategories(ctx, tx)
	if err != nil {
		a.failure(w, err)
		return
	}
	byID := map[int64]*SpecialtyCategory{}
	for _, c := range categories {
		if c.Active {
			byID[c.ID] = c
		}
	}
	s.Group = ""
	s.Roles = []string{}
	for _, n := range s.Taxonomy.CategoryIDs {
		c := byID[n]
		if c == nil || c.ParentID == nil {
			apiError(w, 422, "یک تخصص از زیرمجموعه‌های فعال انتخاب کنید")
			return
		}
		if s.Group == "" || s.Group == "genres" {
			s.Group = c.Group
		}
		s.Roles = append(s.Roles, c.NameFa)
	}
	s.ID = id
	s.Status = "draft"
	if submit {
		s.Status = "submitted"
	}
	s.ReviewStatus = "review"
	s.Saved = true
	if id == 0 {
		err = tx.QueryRow(ctx, `INSERT INTO specialties(profile_id,status,group_key,step,experience,resume,resume_saved,filters) VALUES($1,$2,$3,$4,'','',false,'{}') RETURNING id,version`, owner, s.Status, s.Group, s.Step).Scan(&s.ID, &s.Version)
	} else {
		err = tx.QueryRow(ctx, `UPDATE specialties SET status=$3,group_key=$4,step=$5,review_status='review',version=version+1,updated_at=now() WHERE id=$1 AND profile_id=$2 RETURNING version`, id, owner, s.Status, s.Group, s.Step).Scan(&s.Version)
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	// Old profile/media/imported source fields stay intact; only the replacement editor's fields are written.
	for _, query := range []string{`INSERT INTO specialty_details(specialty_id) VALUES($1) ON CONFLICT DO NOTHING`, `INSERT INTO specialty_appearance(specialty_id) VALUES($1) ON CONFLICT DO NOTHING`} {
		if _, err = tx.Exec(ctx, query, s.ID); err != nil {
			a.failure(w, err)
			return
		}
	}
	if err = writeStrings(ctx, tx, "specialty_roles", s.ID, s.Roles); err != nil {
		a.failure(w, err)
		return
	}
	t := s.Taxonomy
	links, _ := json.Marshal(t.WorkLinks)
	_, err = tx.Exec(ctx, `INSERT INTO specialty_taxonomy_details(specialty_id,profile_id,artistic_bio,directing_style,portfolio,awards,work_links) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(specialty_id) DO UPDATE SET artistic_bio=EXCLUDED.artistic_bio,directing_style=EXCLUDED.directing_style,portfolio=EXCLUDED.portfolio,awards=EXCLUDED.awards,work_links=EXCLUDED.work_links`, s.ID, owner, t.ArtisticBio, t.DirectingStyle, t.Portfolio, t.Awards, links)
	if err != nil {
		a.failure(w, err)
		return
	}
	if _, err = tx.Exec(ctx, `DELETE FROM specialty_category_links WHERE specialty_id=$1 AND profile_id=$2`, s.ID, owner); err != nil {
		a.failure(w, err)
		return
	}
	for i, n := range t.CategoryIDs {
		if _, err = tx.Exec(ctx, `INSERT INTO specialty_category_links(specialty_id,profile_id,category_id,position) VALUES($1,$2,$3,$4)`, s.ID, owner, n, i); err != nil {
			a.failure(w, err)
			return
		}
	}
	if err = readSpecialtyChildren(ctx, tx, &s); err != nil {
		a.failure(w, err)
		return
	}
	if s.Taxonomy, err = readSpecialtyTaxonomy(ctx, tx, s.ID); err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, s)
}

func (a *Application) addPublicTaxonomy(ctx context.Context, s map[string]any, requested ...string) error {
	t, err := readSpecialtyTaxonomy(ctx, a.db, int64(profileNumber(s["id"])))
	if err != nil || t == nil {
		return err
	}
	delete(s, "catalog")
	if len(requested) > 0 && requested[0] != "" {
		group := siteGroupID(requested[0])
		for _, c := range t.Categories {
			if c.Active && c.Group == group {
				s["group"] = group
				break
			}
		}
	}
	for _, c := range t.Categories {
		if c.Group == profileText(s["group"]) {
			s["taxonomyGroupName"] = c.Path[0]
			break
		}
	}
	s["taxonomy"] = t
	s["bio"] = t.ArtisticBio
	s["resume"] = t.Portfolio

	s["credits"] = []string{}
	if t.Portfolio != "" {
		s["credits"] = []string{t.Portfolio}
	}
	s["structuredCredits"] = [][]string{}
	s["directingStyle"] = t.DirectingStyle
	s["workLinks"] = t.WorkLinks
	s["awards"] = []string{}
	if t.Awards != "" {
		s["awards"] = []string{t.Awards}
	}
	rows := [][]string{}
	roles := []string{}
	for _, c := range t.Categories {
		if !c.Active {
			continue
		}
		rows = append(rows, []string{c.Path[0], strings.Join(c.Path[1:], " ← ")})
		roles = append(roles, c.NameFa)
	}
	s["roles"] = roles
	s["specifications"] = rows
	return nil
}
