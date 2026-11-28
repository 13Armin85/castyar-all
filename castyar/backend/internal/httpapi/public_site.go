package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"castyar/backend/internal/catalog"
	"castyar/backend/internal/membership"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

//go:embed public-site.json
var publicSiteDesign []byte

type sitePage struct {
	Items    []map[string]any `json:"items"`
	Total    int              `json:"total"`
	Page     int              `json:"page"`
	PageSize int              `json:"pageSize"`
}

func siteJSONRows(ctx context.Context, q queryer, statement string, args ...any) ([]map[string]any, error) {
	rows, err := q.Query(ctx, statement, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var item map[string]any
		if err := json.Unmarshal(raw, &item); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func siteAsset(value string) string {
	if strings.HasPrefix(value, "/site/") || strings.HasPrefix(value, "/api/v1/public/media/") {
		return value
	}
	return "/site/img/hero.webp"
}

func sitePaging(r *http.Request) (page, size int, err error) {
	page, size = 1, 12
	for key, target := range map[string]*int{"page": &page, "limit": &size} {
		if v := r.URL.Query().Get(key); v != "" {
			n, e := strconv.Atoi(v)
			if e != nil || n < 1 || key == "page" && n > 1000 || key == "limit" && n > 36 {
				return 0, 0, errors.New("صفحه‌بندی نامعتبر است")
			}
			*target = n
		}
	}
	if utf8.RuneCountInString(r.URL.Query().Get("q")) > 80 {
		return 0, 0, errors.New("عبارت جست‌وجو بیش از حد طولانی است")
	}
	return
}

func siteSearch(raw string) string {
	raw = strings.TrimSpace(strings.NewReplacer("ي", "ی", "ك", "ک", "\u200c", " ").Replace(raw))
	return strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_").Replace(raw)
}

func siteGroupID(raw string) string {
	return canonicalJobGroup(raw)
}

// Public directory exposure requires both the owner's explicit publication
// preference and an approved specialty. Existing private records stay private.
const siteTalentWhere = ` v.profile_visible AND (EXISTS(SELECT 1 FROM specialties approved WHERE approved.profile_id=p.id AND approved.status='submitted' AND approved.review_status='active') OR EXISTS(SELECT 1 FROM profile_import_records ir WHERE ir.profile_id=p.id AND ir.specialty_id IS NULL AND ir.original_status='تایید شده')) `
const siteTalentJSON = `jsonb_build_object(
 'id',p.handle,'publicHandle',COALESCE(` + siteArtistReference + `->>'id',p.handle),'name',COALESCE(NULLIF(v.display_name,''),` + siteArtistReference + `->>'name',btrim(pa.first_name||' '||pa.last_name)),'city',pa.city,'gender',pa.gender,
 'age',CASE WHEN pa.birth_year IS NULL THEN NULL ELSE GREATEST(0,$1::integer-pa.birth_year) END,
 'plan',CASE WHEN castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') THEN p.plan ELSE 'free' END,
 'available',v.available,'availabilityKnown',v.availability_known,'headline',v.headline,'joined',COALESCE((SELECT registered_at FROM profile_import_records ir WHERE ir.profile_id=p.id),p.created_at),
 'verified',EXISTS(SELECT 1 FROM profile_identity_verifications iv JOIN profile_details pd ON pd.profile_id=iv.profile_id WHERE iv.profile_id=p.id AND iv.national_id=pd.national_id AND iv.phone=v.contact_phone) OR EXISTS(SELECT 1 FROM profile_import_records ir WHERE ir.profile_id=p.id AND ir.legacy_blue_badge),
 'publicDetails',jsonb_build_object('profileType',v.profile_type,'entity',v.entity,'organization',v.organization,'specialty',v.specialty_text),'importedProfile',(SELECT jsonb_build_object('profileType',v.profile_type,'entity',v.entity,'organization',v.organization,'specialty',v.specialty_text,'legacyBlueBadge',ir.legacy_blue_badge) FROM profile_import_records ir WHERE ir.profile_id=p.id),
 'img',COALESCE((SELECT c.data->'portfolio'->>'img' FROM site_content c WHERE c.kind='config' AND c.slug='mock-profile-'||p.handle AND c.published AND NOT c.is_example AND p.handle LIKE 'mock_artist_%' AND c.data->>'identityId'=p.identity_user_id::text),(SELECT '/api/v1/public/media/'||m.id FROM media m WHERE m.profile_id=p.id AND m.content_type LIKE 'image/%' AND (EXISTS(SELECT 1 FROM central_profile_avatars av WHERE av.profile_id=p.id AND av.media_id=m.id) OR EXISTS(SELECT 1 FROM specialty_media sm JOIN specialties s ON s.id=sm.specialty_id WHERE sm.media_id=m.id AND s.status='submitted' AND s.review_status='active' AND sm.kind IN('actor_avatar','images') AND (castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') OR s.id=(SELECT min(id) FROM specialties WHERE profile_id=p.id AND status='submitted' AND review_status='active')))) ORDER BY m.id LIMIT 1),''),
 'specialties',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'group',s.group_key,'level',s.experience,'role',COALESCE((SELECT value FROM specialty_roles sr WHERE sr.specialty_id=s.id ORDER BY position LIMIT 1),s.group_key))) FROM specialties s WHERE s.profile_id=p.id AND s.status='submitted' AND s.review_status='active' AND (castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') OR s.id=(SELECT min(id) FROM specialties WHERE profile_id=p.id AND status='submitted' AND review_status='active'))),'[]'::jsonb),
 'views',COALESCE((` + siteArtistReference + `->'metrics'->>'views')::bigint,(SELECT count(*) FROM site_daily_views sv WHERE sv.kind='talent' AND sv.target=p.handle AND sv.day>=current_date-30))
)`

func (a *Application) siteTalents(ctx context.Context, r *http.Request, producer bool) (sitePage, error) {
	page, size, err := sitePaging(r)
	out := sitePage{Items: []map[string]any{}, Page: page, PageSize: size}
	if err != nil {
		return out, err
	}
	q := r.URL.Query()
	group := siteGroupID(q.Get("group"))
	if group != "" && group != "genres" && catalog.FindGroup(group) == nil {
		return out, errors.New("گروه شغلی نامعتبر است")
	}
	if !oneOf(q.Get("gender"), "", "male", "female") || !oneOf(q.Get("age"), "", "child", "teen", "young", "middle", "senior") || !oneOf(q.Get("experience"), "", "interested", "experienced") || !oneOf(q.Get("plan"), "", "free", "silver", "gold") {
		return out, errors.New("فیلتر نامعتبر است")
	}
	ageMin, ageMax := 0, 150
	switch q.Get("age") {
	case "child":
		ageMax = 11
	case "teen":
		ageMin, ageMax = 12, 17
	case "young":
		ageMin, ageMax = 18, 35
	case "middle":
		ageMin, ageMax = 36, 59
	case "senior":
		ageMin = 60
	}
	for key, dest := range map[string]*int{"minAge": &ageMin, "maxAge": &ageMax} {
		if raw := q.Get(key); raw != "" {
			n, e := strconv.Atoi(raw)
			if e != nil || n < 0 || n > 150 {
				return out, errors.New("age: invalid")
			}
			*dest = n
		}
	}
	if ageMin > ageMax {
		return out, errors.New("age: invalid")
	}
	where := siteTalentWhere + ` AND ($2='' OR (COALESCE(NULLIF(v.display_name,''),pa.first_name||' '||pa.last_name)||' '||v.headline||' '||v.specialty_text||' '||v.profile_type) ILIKE '%'||$2||'%') AND ($3='' OR castyar_city_key(pa.city)=castyar_city_key($3)) AND ($4='' OR pa.gender=$4) AND ($5='' OR EXISTS(SELECT 1 FROM specialties s WHERE s.profile_id=p.id AND (s.group_key=$5 OR EXISTS(SELECT 1 FROM specialty_category_links link JOIN specialty_categories cat ON cat.id=link.category_id JOIN specialty_categories root ON root.id=cat.root_id WHERE link.specialty_id=s.id AND cat.is_active AND root.is_active AND root.group_key=$5)) AND s.status='submitted' AND s.review_status='active' AND (castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') OR s.id=(SELECT min(id) FROM specialties WHERE profile_id=p.id AND status='submitted' AND review_status='active')))) AND ($6='' OR EXISTS(SELECT 1 FROM specialties s WHERE s.profile_id=p.id AND s.status='submitted' AND s.review_status='active' AND s.experience=$6)) AND ($7='' OR castyar_effective_plan(p.plan,p.plan_expires_at)=$7) AND ($8::boolean=false OR v.available) AND ($9::boolean=false OR ($1::integer-pa.birth_year BETWEEN $10 AND $11))`
	if q.Get("verified") == "true" {
		where += ` AND (EXISTS(SELECT 1 FROM profile_identity_verifications iv JOIN profile_details pd ON pd.profile_id=iv.profile_id WHERE iv.profile_id=p.id AND iv.national_id=pd.national_id AND iv.phone=v.contact_phone) OR EXISTS(SELECT 1 FROM profile_import_records ir WHERE ir.profile_id=p.id AND ir.legacy_blue_badge))`
	}
	if producer {
		where += ` AND EXISTS(SELECT 1 FROM projects owned JOIN job_calls c ON c.project_id=owned.id WHERE owned.profile_id=p.id AND owned.data->>'status'='active' AND c.published AND c.visibility='public' AND castyar_effective_plan(p.plan,p.plan_expires_at)='gold')`
	}
	args := []any{persianYear(time.Now()), siteSearch(q.Get("q")), q.Get("city"), q.Get("gender"), group, q.Get("experience"), q.Get("plan"), q.Get("available") == "true", q.Get("age") != "" || q.Get("minAge") != "" || q.Get("maxAge") != "", ageMin, ageMax}
	base := ` FROM profiles p JOIN profile_accounts pa ON pa.profile_id=p.id JOIN site_publication v ON v.profile_id=p.id WHERE ` + where
	if err = a.db.QueryRow(ctx, `SELECT count(*)`+base, args...).Scan(&out.Total); err != nil {
		return out, err
	}
	order := "p.created_at DESC,p.id DESC"
	switch q.Get("sort") {
	case "popular":
		order = "(SELECT count(*) FROM site_daily_views sv WHERE sv.kind='talent' AND sv.target=p.handle AND sv.day>=current_date-30) DESC,p.id DESC"
	case "name":
		order = "COALESCE(NULLIF(v.display_name,''),btrim(pa.first_name||' '||pa.last_name)),p.id"
	case "", "recommended":
		order = "CASE castyar_effective_plan(p.plan,p.plan_expires_at) WHEN 'gold' THEN 0 WHEN 'silver' THEN 1 ELSE 2 END,(SELECT count(*) FROM site_daily_views sv WHERE sv.kind='talent' AND sv.target=p.handle AND sv.day>=current_date-30) DESC,p.id"
	case "newest":
	default:
		return out, errors.New("ترتیب نامعتبر است")
	}
	args = append(args, size, (page-1)*size)
	out.Items, err = siteJSONRows(ctx, a.db, `SELECT `+siteTalentJSON+base+` ORDER BY `+order+` LIMIT $12 OFFSET $13`, args...)
	for _, item := range out.Items {
		importedProfileSummary(item)
	}
	return out, err
}

func (a *Application) publicTalents(w http.ResponseWriter, r *http.Request) {
	out, err := a.siteTalents(r.Context(), r, false)
	if err != nil {
		a.siteError(w, err)
		return
	}
	writeJSON(w, 200, out)
}
func (a *Application) publicProducers(w http.ResponseWriter, r *http.Request) {
	out, err := a.siteTalents(r.Context(), r, true)
	if err != nil {
		a.siteError(w, err)
		return
	}
	writeJSON(w, 200, out)
}

func (a *Application) publicTalent(w http.ResponseWriter, r *http.Request) {
	handle, err := a.siteReferenceHandle(r.Context(), "talent", chi.URLParam(r, "handle"))
	if err != nil {
		a.failure(w, err)
		return
	}
	if !handlePattern.MatchString(handle) {
		apiError(w, 404, "پروفایل در دسترس نیست")
		return
	}
	items, err := siteJSONRows(r.Context(), a.db, `SELECT `+siteTalentJSON+`||jsonb_build_object('bio',pd.biography,'appearance',jsonb_build_object('height',ap.height,'weight',ap.weight,'hair',ap.hair,'eyes',ap.eyes),'languages',COALESCE((SELECT jsonb_agg(value ORDER BY position) FROM profile_languages WHERE profile_id=p.id),'[]'::jsonb),'skills',COALESCE((SELECT jsonb_agg(value ORDER BY position) FROM profile_personal_skills WHERE profile_id=p.id),'[]'::jsonb),'weeklyViews',(SELECT count(*) FROM site_daily_views WHERE kind='talent' AND target=p.handle AND day>=current_date-7),'invites',(SELECT count(*) FROM job_invitations WHERE profile_id=p.id),'contactShared',v.share_contact,'instagram',pa.instagram,'imdb',pa.imdb) FROM profiles p JOIN profile_accounts pa ON pa.profile_id=p.id JOIN site_publication v ON v.profile_id=p.id JOIN profile_details pd ON pd.profile_id=p.id LEFT JOIN profile_appearance ap ON ap.profile_id=p.id WHERE p.handle=$2 AND `+siteTalentWhere, persianYear(time.Now()), handle)
	if err != nil {
		a.siteError(w, err)
		return
	}
	if len(items) == 0 {
		apiError(w, 404, "پروفایل در دسترس نیست")
		return
	}
	item := items[0]
	gallery, err := siteJSONRows(r.Context(), a.db, `SELECT DISTINCT jsonb_build_object('id',m.id,'name',m.name,'url','/api/v1/public/media/'||m.id,'type',m.content_type,'specialtyId',COALESCE((SELECT sm.specialty_id FROM specialty_media sm WHERE sm.media_id=m.id ORDER BY sm.specialty_id LIMIT 1),(SELECT sm.specialty_id FROM specialty_catalog_media sm WHERE sm.media_id=m.id ORDER BY sm.specialty_id LIMIT 1)),'galleryName',COALESCE((SELECT NULLIF(sm.project_title,'') FROM specialty_media sm WHERE sm.media_id=m.id ORDER BY sm.specialty_id LIMIT 1),''),'category',CASE WHEN EXISTS(SELECT 1 FROM profile_media pm WHERE pm.media_id=m.id AND pm.kind='awards') THEN 'awards' WHEN EXISTS(SELECT 1 FROM profile_media pm WHERE pm.media_id=m.id AND pm.kind='gallery') THEN 'general' ELSE COALESCE((SELECT sm.kind FROM specialty_media sm WHERE sm.media_id=m.id LIMIT 1),'specialty') END) FROM media m JOIN profiles p ON p.id=m.profile_id WHERE p.handle=$1 AND (`+sitePublicMediaWhere+`) AND m.content_type ~ '^(image|audio|video)/' AND (EXISTS(SELECT 1 FROM profile_media pm WHERE pm.media_id=m.id AND pm.kind IN('gallery','awards')) OR EXISTS(SELECT 1 FROM specialty_media sm JOIN specialties s ON s.id=sm.specialty_id WHERE sm.media_id=m.id AND s.status='submitted' AND s.review_status='active') OR EXISTS(SELECT 1 FROM specialty_catalog_media sm JOIN specialties s ON s.id=sm.specialty_id WHERE sm.media_id=m.id AND s.status='submitted' AND s.review_status='active')) LIMIT 60`, handle)
	if err != nil {
		a.siteError(w, err)
		return
	}
	item["gallery"] = gallery
	specs, err := siteJSONRows(r.Context(), a.db, `SELECT jsonb_build_object('catalog',s.catalog,'id',s.id,'group',s.group_key,'level',s.experience,'resume',s.resume,'bio',COALESCE((SELECT biography FROM specialty_details WHERE specialty_id=s.id),''),'languages',COALESCE((SELECT jsonb_agg(value ORDER BY position) FROM specialty_languages WHERE specialty_id=s.id),'[]'::jsonb),'skills',COALESCE((SELECT jsonb_agg(value ORDER BY position) FROM specialty_personal_skills WHERE specialty_id=s.id),'[]'::jsonb),'credits',COALESCE((SELECT jsonb_agg(value ORDER BY position) FROM specialty_experiences WHERE specialty_id=s.id),'[]'::jsonb),'filters',s.filters,'roles',COALESCE((SELECT jsonb_agg(value ORDER BY position) FROM specialty_roles WHERE specialty_id=s.id),'[]'::jsonb)) FROM specialties s JOIN profiles p ON p.id=s.profile_id WHERE p.handle=$1 AND s.status='submitted' AND s.review_status='active' AND (castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') OR s.id=(SELECT min(id) FROM specialties WHERE profile_id=p.id AND status='submitted' AND review_status='active')) ORDER BY s.id`, handle)
	if err != nil {
		a.siteError(w, err)
		return
	}
	for _, specialty := range specs {
		addPublicCatalogFields(specialty)
		if err := a.addPublicTaxonomy(r.Context(), specialty, r.URL.Query().Get("group")); err != nil {
			a.failure(w, err)
			return
		}
	}
	item["specialties"] = specs
	importedProfileSummary(item)
	groups, err := siteJSONRows(r.Context(), a.db, `SELECT `+siteGroupJSON+` FROM art_groups g JOIN profiles p ON p.id=g.profile_id JOIN site_publication v ON v.profile_id=p.id WHERE `+siteGroupVisible+` AND (p.handle=$1 OR EXISTS(SELECT 1 FROM art_group_members m JOIN profiles member ON member.id=m.member_profile_id WHERE m.profile_id=p.id AND member.handle=$1)) ORDER BY p.id`, handle)
	if err != nil {
		a.siteError(w, err)
		return
	}
	item["memberOf"] = groups
	portfolio, err := a.siteReferencePortfolio(r.Context(), handle)
	if err != nil {
		a.failure(w, err)
		return
	}
	if portfolio != nil {
		item["referencePortfolio"] = portfolio
	}
	applySiteReference(item, portfolio)
	presentation, err := a.siteProfilePresentation(r.Context(), item, portfolio, r.URL.Query().Get("group"))
	if err != nil {
		a.failure(w, err)
		return
	}
	item["profile"] = presentation
	a.siteView(r, "talent", handle)
	writeJSON(w, 200, item)
}

func (a *Application) siteView(r *http.Request, kind, target string) {
	mac := hmac.New(sha256.New, []byte(a.proxyToken))
	fmt.Fprint(mac, a.clientIP(r))
	hash := hex.EncodeToString(mac.Sum(nil))
	_, err := a.db.Exec(r.Context(), `INSERT INTO site_daily_views(kind,target,visitor_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, kind, target, hash)
	if err != nil {
		a.logger.Warn("public view counter unavailable")
	}
}

func (a *Application) siteError(w http.ResponseWriter, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "این صفحه در دسترس نیست")
		return
	}
	// Validation errors are explicit; infrastructure errors remain server-side.
	if strings.HasSuffix(err.Error(), ": invalid") || strings.Contains(err.Error(), "نامعتبر") || strings.Contains(err.Error(), "عبارت جست‌وجو") {
		apiError(w, 422, err.Error())
		return
	}
	a.failure(w, err)
}

func (a *Application) publicSiteConfig(w http.ResponseWriter, r *http.Request) {
	var design map[string]any
	var raw []byte
	if err := a.db.QueryRow(r.Context(), "SELECT data FROM site_settings WHERE key='public_design'").Scan(&raw); err != nil {
		a.failure(w, err)
		return
	}
	if err := json.Unmarshal(raw, &design); err != nil {
		a.failure(w, err)
		return
	}
	groups := []map[string]any{}
	counts := map[string]int{}
	rows, err := a.db.Query(r.Context(), `SELECT s.group_key,count(DISTINCT p.id) FROM profiles p JOIN site_publication v ON v.profile_id=p.id JOIN specialties s ON s.profile_id=p.id WHERE v.profile_visible AND s.status='submitted' AND s.review_status='active' GROUP BY s.group_key`)
	if err != nil {
		a.failure(w, err)
		return
	}
	for rows.Next() {
		var key string
		var count int
		if err = rows.Scan(&key, &count); err != nil {
			rows.Close()
			a.failure(w, err)
			return
		}
		counts[key] = count
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		a.failure(w, err)
		return
	}
	for _, display := range profileMaps(design["GROUPS"]) {
		g := catalog.FindGroup(profileText(display["id"]))
		if g == nil {
			continue
		}
		groups = append(groups, map[string]any{"id": g.ID, "name": display["name"], "icon": display["icon"], "count": counts[g.ID], "roles": g.Jobs})
	}
	design["profileGates"] = siteProfileGates()
	// Parse monetary values from their original JSON, without a float64
	// round-trip through the presentation map.
	var offerSource struct {
		Plans json.RawMessage `json:"PLAN_DATA"`
	}
	if err = json.Unmarshal(raw, &offerSource); err != nil {
		a.failure(w, err)
		return
	}
	plans, err := membership.ParseOffers(offerSource.Plans)
	if err != nil {
		a.failure(w, err)
		return
	}
	var overrides []byte
	err = a.db.QueryRow(r.Context(), `SELECT data FROM site_content WHERE kind='config' AND slug='main' AND published AND NOT is_example`).Scan(&overrides)
	settings := map[string]any{}
	if err == nil {
		if err = json.Unmarshal(overrides, &settings); err != nil {
			a.failure(w, err)
			return
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		a.failure(w, err)
		return
	}
	cityRows, err := a.db.Query(r.Context(), "SELECT min(name) FROM iran_city_directory GROUP BY name_key ORDER BY min(name)")
	if err != nil {
		a.failure(w, err)
		return
	}
	cities := []string{}
	for cityRows.Next() {
		var name string
		if err = cityRows.Scan(&name); err != nil {
			cityRows.Close()
			a.failure(w, err)
			return
		}
		cities = append(cities, name)
	}
	err = cityRows.Err()
	cityRows.Close()
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"groups": groups, "plans": plans, "profileGates": design["profileGates"], "heroSlides": design["HERO_SLIDES"], "settings": settings, "paymentAvailable": false, "topics": groupTopics, "callTypes": jobTypes, "ages": jobAges, "cities": cities, "examples": false})
}

func projectLocationsCities() []string {
	out := []string{}
	seen := map[string]bool{}
	for _, cities := range projectLocations {
		for city := range cities {
			if !seen[city] {
				seen[city] = true
				out = append(out, city)
			}
		}
	}
	sort.Strings(out)
	return out
}
func siteGroupIcon(id string) string {
	switch id {
	case "acting":
		return "drama"
	case "voice":
		return "audio-lines"
	case "directing":
		return "clapperboard"
	case "production":
		return "clipboard-list"
	case "writing":
		return "pen-line"
	case "image":
		return "camera"
	case "editing":
		return "scissors"
	case "sound":
		return "mic"
	case "music":
		return "music"
	case "makeup":
		return "palette"
	case "costume":
		return "shirt"
	default:
		return "sparkles"
	}
}

// Public request budgets are shared across replicas and fail closed.
func (a *Application) limitPublicSite(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a.cache == nil {
			apiError(w, 503, "سرویس در دسترس نیست")
			return
		}
		hash := sha256.Sum256([]byte(a.clientIP(r)))
		budget := 600
		ttl := 60
		if r.Method != "GET" && r.Method != "HEAD" {
			budget, ttl = 8, 3600
			if strings.HasSuffix(r.URL.Path, "/preferences") {
				budget, ttl = 30, 60
			}
		}
		key := fmt.Sprintf("castyar:site:%s:%x", r.Method, hash[:])
		n, err := a.cache.Eval(r.Context(), `local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n`, []string{key}, ttl).Int()
		if err != nil {
			a.failure(w, err)
			return
		}
		if n > budget {
			w.Header().Set("Retry-After", strconv.Itoa(ttl))
			apiError(w, 429, "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید")
			return
		}
		next.ServeHTTP(w, r)
	})
}
