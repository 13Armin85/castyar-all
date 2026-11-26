package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

const siteCallVisible = ` j.published AND NOT j.is_sample AND j.visibility<>'invite' AND j.closes_on>=(now() AT TIME ZONE 'Asia/Tehran')::date AND p.data->>'status'='active' AND p.data->>'type'='casting' AND castyar_effective_plan(owner.plan,owner.plan_expires_at)='gold' `
const siteCallJSON = `jsonb_build_object('id',j.id,'title',j.title,'group',j.group_key,'type',j.call_type,'city',j.city,'gender',j.gender,'experience',j.experience,'image',CASE WHEN COALESCE((p.data->>'coverId')::bigint,0)>0 THEN '/api/v1/public/media/'||(p.data->>'coverId') ELSE '/site/img/hero.webp' END,'intro',j.description,'project',j.project_name,'organizer',j.organizer,'remainingDays',GREATEST(0,j.closes_on-(now() AT TIME ZONE 'Asia/Tehran')::date+1),'endsAt',(j.closes_on+1)::timestamp AT TIME ZONE 'Asia/Tehran','applicants',(SELECT count(*) FROM job_applications a WHERE a.call_id=j.id),'views',j.views+(SELECT count(*) FROM site_daily_views sv WHERE sv.kind='call' AND sv.target=j.id::text),'ages',COALESCE((SELECT jsonb_agg(age_group) FROM job_call_age_groups WHERE call_id=j.id),'[]'::jsonb),'roleCount',COALESCE(j.casting_config->'capacity','0'::jsonb),'organizerJoined',owner.created_at,'organizerActiveCalls',(SELECT count(*) FROM job_calls ownedcall JOIN projects ownedproject ON ownedproject.id=ownedcall.project_id WHERE ownedproject.profile_id=owner.id AND ownedcall.published AND NOT ownedcall.is_sample AND ownedcall.visibility='public' AND ownedcall.closes_on>=current_date),'requirements',j.application_schema,'createdAt',j.created_at)`

func (a *Application) siteCalls(ctx context.Context, r *http.Request) (sitePage, error) {
	page, size, err := sitePaging(r)
	out := sitePage{Items: []map[string]any{}, Page: page, PageSize: size}
	if err != nil {
		return out, err
	}
	q := r.URL.Query()
	if !validJobOption(jobTypes, q.Get("type")) || !validJobOption(jobAges, q.Get("age")) || !validJobOption(jobGenders, q.Get("gender")) || !validJobOption(jobExperience, q.Get("experience")) {
		return out, errors.New("فیلتر نامعتبر است")
	}
	where := siteCallVisible + ` AND j.visibility='public' AND ($1='' OR j.title ILIKE '%'||$1||'%' OR j.description ILIKE '%'||$1||'%') AND ($2='' OR j.group_key=$2) AND ($3='' OR j.city=$3) AND ($4='' OR j.gender=$4 OR j.gender='any') AND ($5='' OR j.call_type=$5) AND ($6='' OR j.experience=$6) AND ($7='' OR EXISTS(SELECT 1 FROM job_call_age_groups age WHERE age.call_id=j.id AND age.age_group=$7))`
	base := ` FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles owner ON owner.id=p.profile_id WHERE ` + where
	params := []any{siteSearch(q.Get("q")), siteGroupID(q.Get("group")), q.Get("city"), q.Get("gender"), q.Get("type"), q.Get("experience"), q.Get("age")}
	if err = a.db.QueryRow(ctx, "SELECT count(*)"+base, params...).Scan(&out.Total); err != nil {
		return out, err
	}
	order := "j.created_at DESC,j.id DESC"
	switch q.Get("sort") {
	case "deadline":
		order = "j.closes_on,j.id DESC"
	case "popular":
		order = "j.views DESC,j.id DESC"
	case "", "newest":
	default:
		return out, errors.New("ترتیب نامعتبر است")
	}
	params = append(params, size, (page-1)*size)
	out.Items, err = siteJSONRows(ctx, a.db, "SELECT "+siteCallJSON+base+" ORDER BY "+order+" LIMIT $8 OFFSET $9", params...)
	return out, err
}
func (a *Application) publicCalls(w http.ResponseWriter, r *http.Request) {
	out, err := a.siteCalls(r.Context(), r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	writeJSON(w, 200, out)
}
func (a *Application) publicCall(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		apiError(w, 404, "فراخوان در دسترس نیست")
		return
	}
	items, err := siteJSONRows(r.Context(), a.db, "SELECT "+siteCallJSON+` FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles owner ON owner.id=p.profile_id WHERE j.id=$1 AND `+siteCallVisible, id)
	if err != nil {
		a.siteError(w, err)
		return
	}
	if len(items) == 0 {
		apiError(w, 404, "فراخوان در دسترس نیست")
		return
	}
	a.siteView(r, "call", strconv.FormatInt(id, 10))
	writeJSON(w, 200, items[0])
}

const siteGroupVisible = ` v.group_visible AND g.status='approved' AND castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') `
const siteGroupJSON = `jsonb_build_object('id',p.handle,'publicHandle',COALESCE(` + siteGroupReference + `->>'id',p.handle),'name',g.name,'topic',g.topic,'city',g.city,'year',g.year,'travel',g.travel,'about',v.group_bio,'works',v.group_works,'memberCount',CASE WHEN ` + siteGroupReference + ` IS NOT NULL THEN 0 ELSE 1 END+(SELECT count(*) FROM art_group_members gm WHERE gm.profile_id=p.id),'cover',COALESCE(` + siteGroupReference + `->>'cover',(SELECT '/api/v1/public/media/'||media_id FROM art_group_media WHERE profile_id=p.id AND kind='cover' ORDER BY position LIMIT 1),'/site/img/group-theater.webp'),'createdAt',g.updated_at,'instagram',g.instagram,'contactShared',v.share_contact)`

func (a *Application) siteGroups(ctx context.Context, r *http.Request) (sitePage, error) {
	page, size, err := sitePaging(r)
	out := sitePage{Items: []map[string]any{}, Page: page, PageSize: size}
	if err != nil {
		return out, err
	}
	q := r.URL.Query()
	base := ` FROM art_groups g JOIN profiles p ON p.id=g.profile_id JOIN site_publication v ON v.profile_id=p.id WHERE ` + siteGroupVisible + ` AND ($1='' OR g.name ILIKE '%'||$1||'%') AND ($2='' OR g.city=$2) AND ($3='' OR g.topic=$3) AND ($4::boolean=false OR g.travel)`
	params := []any{siteSearch(q.Get("q")), q.Get("city"), q.Get("topic"), q.Get("travel") == "true"}
	if err = a.db.QueryRow(ctx, `SELECT count(*)`+base, params...).Scan(&out.Total); err != nil {
		return out, err
	}
	params = append(params, size, (page-1)*size)
	out.Items, err = siteJSONRows(ctx, a.db, `SELECT `+siteGroupJSON+base+` ORDER BY g.updated_at DESC,p.id DESC LIMIT $5 OFFSET $6`, params...)
	return out, err
}
func (a *Application) publicGroups(w http.ResponseWriter, r *http.Request) {
	out, err := a.siteGroups(r.Context(), r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	writeJSON(w, 200, out)
}
func (a *Application) publicGroup(w http.ResponseWriter, r *http.Request) {
	handle, err := a.siteReferenceHandle(r.Context(), "group", chi.URLParam(r, "handle"))
	if err != nil {
		a.failure(w, err)
		return
	}
	items, err := siteJSONRows(r.Context(), a.db, `SELECT `+siteGroupJSON+` FROM art_groups g JOIN profiles p ON p.id=g.profile_id JOIN site_publication v ON v.profile_id=p.id WHERE p.handle=$1 AND `+siteGroupVisible, handle)
	if err != nil {
		a.siteError(w, err)
		return
	}
	if len(items) == 0 {
		apiError(w, 404, "گروه در دسترس نیست")
		return
	}
	item := items[0]
	item["members"], err = siteJSONRows(r.Context(), a.db, `SELECT jsonb_build_object('id',member.handle,'publicHandle',COALESCE(ref.data->>'id',member.handle),'name',COALESCE((SELECT NULLIF(vp.display_name,'') FROM site_publication vp WHERE vp.profile_id=member.id),ref.data->>'name',btrim(pa.first_name||' '||pa.last_name)),'city',pa.city,'img',COALESCE(ref.data->>'img',(SELECT '/api/v1/public/media/'||sm.media_id FROM specialty_media sm JOIN specialties spec ON spec.id=sm.specialty_id WHERE spec.profile_id=member.id AND spec.status='submitted' AND spec.review_status='active' AND sm.kind='images' AND (castyar_effective_plan(member.plan,member.plan_expires_at) IN('silver','gold') OR spec.id=(SELECT min(id) FROM specialties WHERE profile_id=member.id AND status='submitted' AND review_status='active')) ORDER BY sm.position LIMIT 1),''),'role',CASE WHEN member.id=owner.id THEN 'سرپرست گروه' ELSE 'عضو گروه' END) FROM profiles owner JOIN profiles member ON member.id=owner.id OR EXISTS(SELECT 1 FROM art_group_members gm WHERE gm.profile_id=owner.id AND gm.member_profile_id=member.id) JOIN profile_accounts pa ON pa.profile_id=member.id JOIN site_publication mv ON mv.profile_id=member.id LEFT JOIN LATERAL(SELECT c.data->'portfolio' AS data FROM site_content c WHERE c.kind='config' AND c.slug='mock-profile-'||member.handle AND c.published AND NOT c.is_example AND member.handle LIKE 'mock_artist_%' AND c.data->>'identityId'=member.identity_user_id::text) ref ON true WHERE owner.handle=$1 AND mv.profile_visible AND EXISTS(SELECT 1 FROM specialties s WHERE s.profile_id=member.id AND s.status='submitted' AND s.review_status='active') ORDER BY member.id`, handle)
	if err != nil {
		a.siteError(w, err)
		return
	}
	item["gallery"], err = siteJSONRows(r.Context(), a.db, `SELECT jsonb_build_object('id',m.id,'name',m.name,'url','/api/v1/public/media/'||m.id,'type',m.content_type) FROM art_group_media gm JOIN profiles p ON p.id=gm.profile_id JOIN media m ON m.id=gm.media_id WHERE p.handle=$1 AND gm.kind IN('images','videos') AND m.content_type ~ '^(image|video)/' ORDER BY gm.kind,gm.position LIMIT 30`, handle)
	if err != nil {
		a.siteError(w, err)
		return
	}
	if gallery, err := a.siteReferenceGroupGallery(r.Context(), handle); err != nil {
		a.failure(w, err)
		return
	} else if gallery != nil {
		item["gallery"] = gallery
	}
	a.siteView(r, "group", handle)
	writeJSON(w, 200, item)
}

func siteContentKind(raw string) string {
	switch raw {
	case "article", "articles":
		return "article"
	case "workshop", "workshops":
		return "workshop"
	case "testimonial", "testimonials":
		return "testimonial"
	}
	return ""
}

const siteContentJSON = `jsonb_build_object('id',c.slug,'title',c.title,'summary',c.summary,'image',c.image,'data',c.data,'startsAt',c.starts_at,'registrationOpen',COALESCE(c.starts_at>now(),false),'capacity',c.capacity,'price',c.price_toman,'createdAt',c.created_at,'availableSeats',GREATEST(0,c.capacity-(SELECT count(*) FROM site_registrations r WHERE r.content_id=c.id AND r.status<>'cancelled')))`

func (a *Application) siteContent(ctx context.Context, r *http.Request, kind string) (sitePage, error) {
	page, size, err := sitePaging(r)
	out := sitePage{Items: []map[string]any{}, Page: page, PageSize: size}
	if err != nil {
		return out, err
	}
	if kind == "" {
		return out, errors.New("نوع محتوا نامعتبر است")
	}
	q := r.URL.Query()
	where := ` FROM site_content c WHERE c.kind=$1 AND c.published AND NOT c.is_example AND ($2='' OR c.title ILIKE '%'||$2||'%' OR c.summary ILIKE '%'||$2||'%') AND ($3='' OR c.data->>'category'=$3) AND ($4='' OR c.data->>'city'=$4) AND ($5='' OR c.data->>'type'=$5)`
	params := []any{kind, siteSearch(q.Get("q")), q.Get("category"), q.Get("city"), q.Get("type")}
	if err = a.db.QueryRow(ctx, `SELECT count(*)`+where, params...).Scan(&out.Total); err != nil {
		return out, err
	}
	params = append(params, size, (page-1)*size)
	out.Items, err = siteJSONRows(ctx, a.db, `SELECT `+siteContentJSON+where+` ORDER BY c.created_at DESC,c.id DESC LIMIT $6 OFFSET $7`, params...)
	return out, err
}
func (a *Application) publicContent(w http.ResponseWriter, r *http.Request) {
	out, err := a.siteContent(r.Context(), r, siteContentKind(chi.URLParam(r, "kind")))
	if err != nil {
		a.siteError(w, err)
		return
	}
	writeJSON(w, 200, out)
}
func (a *Application) publicContentDetail(w http.ResponseWriter, r *http.Request) {
	kind := siteContentKind(chi.URLParam(r, "kind"))
	items, err := siteJSONRows(r.Context(), a.db, `SELECT `+siteContentJSON+` FROM site_content c WHERE c.kind=$1 AND c.slug=$2 AND c.published AND NOT c.is_example`, kind, chi.URLParam(r, "slug"))
	if err != nil {
		a.siteError(w, err)
		return
	}
	if len(items) == 0 {
		apiError(w, 404, "محتوا در دسترس نیست")
		return
	}
	if kind == "article" {
		a.siteView(r, "article", chi.URLParam(r, "slug"))
	}
	writeJSON(w, 200, items[0])
}

func (a *Application) publicHome(w http.ResponseWriter, r *http.Request) {
	request := r.Clone(r.Context())
	u := *r.URL
	query := u.Query()
	query.Set("limit", "6")
	query.Set("sort", "newest")
	u.RawQuery = query.Encode()
	request.URL = &u
	talents, err := a.siteTalents(r.Context(), request, false)
	if err != nil {
		a.siteError(w, err)
		return
	}
	calls, err := a.siteCalls(r.Context(), request)
	if err != nil {
		a.siteError(w, err)
		return
	}
	groups, err := a.siteGroups(r.Context(), request)
	if err != nil {
		a.siteError(w, err)
		return
	}
	articles, err := a.siteContent(r.Context(), request, "article")
	if err != nil {
		a.siteError(w, err)
		return
	}
	events, err := a.siteContent(r.Context(), request, "workshop")
	if err != nil {
		a.siteError(w, err)
		return
	}
	testimonials, err := a.siteContent(r.Context(), request, "testimonial")
	if err != nil {
		a.siteError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"talents": talents.Items, "calls": calls.Items, "groups": groups.Items, "articles": articles.Items, "events": events.Items, "testimonials": testimonials.Items, "stats": map[string]int{"talents": talents.Total, "calls": calls.Total, "groups": groups.Total, "events": events.Total}})
}

func (a *Application) publicSearch(w http.ResponseWriter, r *http.Request) {
	page, size, err := sitePaging(r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	result := map[string]any{"results": []map[string]any{}, "total": 0, "page": page, "pageSize": size}
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if len([]rune(query)) < 2 {
		writeJSON(w, 200, result)
		return
	}
	kind := r.URL.Query().Get("kind")
	if !oneOf(kind, "", "talent", "call", "group", "workshop", "article") {
		apiError(w, 422, "Invalid search category")
		return
	}
	base := `WITH results AS (
 SELECT 'talent' AS kind,p.handle AS id,COALESCE(NULLIF(v.display_name,''),btrim(pa.first_name||' '||pa.last_name)) AS title,pa.city,p.created_at
 FROM profiles p JOIN profile_accounts pa ON pa.profile_id=p.id JOIN site_publication v ON v.profile_id=p.id
 WHERE ` + siteTalentWhere + ` AND (COALESCE(NULLIF(v.display_name,''),pa.first_name||' '||pa.last_name)||' '||v.headline||' '||v.specialty_text||' '||v.profile_type) ILIKE '%'||$1||'%'
 UNION ALL SELECT 'call',j.id::text,j.title,j.city,j.created_at FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles owner ON owner.id=p.profile_id WHERE ` + siteCallVisible + ` AND j.visibility='public' AND (j.title||' '||j.description) ILIKE '%'||$1||'%'
 UNION ALL SELECT 'group',p.handle,g.name,g.city,g.updated_at FROM art_groups g JOIN profiles p ON p.id=g.profile_id JOIN site_publication v ON v.profile_id=p.id WHERE ` + siteGroupVisible + ` AND g.name ILIKE '%'||$1||'%'
 UNION ALL SELECT c.kind,c.slug,c.title,COALESCE(c.data->>'city',''),c.created_at FROM site_content c WHERE c.kind IN('workshop','article') AND c.published AND NOT c.is_example AND (c.title||' '||c.summary) ILIKE '%'||$1||'%'
 ) `
	params := []any{siteSearch(query), kind}
	var total int
	if err = a.db.QueryRow(r.Context(), base+"SELECT count(*) FROM results WHERE ($2='' OR kind=$2)", params...).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	items, err := siteJSONRows(r.Context(), a.db, base+`SELECT jsonb_build_object('kind',kind,'id',id,'title',title,'name',title,'city',city) FROM results WHERE ($2='' OR kind=$2) ORDER BY created_at DESC,kind,id LIMIT $3 OFFSET $4`, append(params, size, (page-1)*size)...)
	if err != nil {
		a.failure(w, err)
		return
	}
	result["results"] = items
	result["total"] = total
	writeJSON(w, 200, result)
}

func (a *Application) publicTalentContact(w http.ResponseWriter, r *http.Request) {
	var allowed bool
	if err := a.db.QueryRow(r.Context(), `SELECT castyar_effective_plan(plan,plan_expires_at)='gold' FROM profiles WHERE id=$1`, userID(r)).Scan(&allowed); err != nil {
		a.failure(w, err)
		return
	}
	if !allowed {
		apiError(w, 403, "مشاهده راه‌های ارتباطی به پلن طلایی فعال نیاز دارد")
		return
	}
	var phone, email string
	err := a.db.QueryRow(r.Context(), `SELECT v.contact_phone,pa.contact_email FROM profiles p JOIN site_publication v ON v.profile_id=p.id JOIN profile_accounts pa ON pa.profile_id=p.id WHERE p.handle=$1 AND v.share_contact AND ((`+siteTalentWhere+`) OR (v.group_visible AND castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') AND EXISTS(SELECT 1 FROM art_groups g WHERE g.profile_id=p.id AND g.status='approved')))`, normalizeHandle(chi.URLParam(r, "handle"))).Scan(&phone, &email)
	if err != nil {
		a.siteError(w, err)
		return
	}
	writeJSON(w, 200, map[string]string{"phone": phone, "email": email})
}

func (a *Application) publicSiteStats(w http.ResponseWriter, r *http.Request) {
	var profiles, calls, groups int
	err := a.db.QueryRow(r.Context(), `SELECT (SELECT count(*) FROM profiles p JOIN site_publication v ON v.profile_id=p.id WHERE `+siteTalentWhere+`),(SELECT count(*) FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles owner ON owner.id=p.profile_id WHERE `+siteCallVisible+` AND j.visibility='public'),(SELECT count(*) FROM art_groups g JOIN profiles p ON p.id=g.profile_id JOIN site_publication v ON v.profile_id=p.id WHERE `+siteGroupVisible+`)`).Scan(&profiles, &calls, &groups)
	if err != nil {
		a.failure(w, err)
		return
	}
	var events int
	if err = a.db.QueryRow(r.Context(), `SELECT count(*) FROM site_content WHERE kind='workshop' AND published AND NOT is_example`).Scan(&events); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"talents": profiles, "calls": calls, "groups": groups, "events": events, "year": persianYear(time.Now())})
}
