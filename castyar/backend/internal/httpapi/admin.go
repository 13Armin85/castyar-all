package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type adminResource struct {
	roles string
	query string
}

// Each list projects a fixed response. Authentication tokens, national IDs,
// private attachments, and raw imported cells are never part of these lists.
var adminResources = map[string]adminResource{
	"users": {"users", `SELECT p.id, p.version, btrim(a.first_name||' '||a.last_name) title, p.handle subtitle,
  CASE WHEN s.profile_id IS NULL THEN 'active' ELSE 'suspended' END status,
  p.plan, p.plan_expires_at "expiresAt", COALESCE(r.role,'none') role,
  l.central_user_id IS NOT NULL eligible, a.city, p.created_at "createdAt"
  FROM profiles p JOIN profile_accounts a ON a.profile_id=p.id
  LEFT JOIN admin_suspensions s ON s.profile_id=p.id LEFT JOIN admin_roles r ON r.profile_id=p.id
  LEFT JOIN central_identity_links l ON l.local_identity_id=p.identity_user_id WHERE p.owner_profile_id IS NULL`},
	"profiles": {"users moderator", `SELECT p.id, COALESCE(v.version,0) version, btrim(a.first_name||' '||a.last_name) title,
  p.handle subtitle, CASE WHEN v.profile_visible OR v.group_visible THEN 'published' ELSE 'hidden' END status,
  COALESCE(p.owner_profile_id,p.id) "ownerId", a.city, p.created_at "createdAt"
  FROM profiles p JOIN profile_accounts a ON a.profile_id=p.id LEFT JOIN site_publication v ON v.profile_id=p.id`},
	"specialties": {"moderator", `SELECT s.id,s.version,btrim(a.first_name||' '||a.last_name) title,
  COALESCE((SELECT string_agg(value,'، ' ORDER BY position) FROM specialty_roles WHERE specialty_id=s.id),s.group_key) subtitle,
  s.review_status status,s.profile_id "profileId",s.updated_at "createdAt",
  COALESCE(t.artistic_bio,d.biography,'') biography,COALESCE(t.directing_style,'') approach,
  COALESCE(t.portfolio,'') portfolio,COALESCE(t.awards,'') awards,t.work_links "workLinks"
  FROM specialties s JOIN profile_accounts a ON a.profile_id=s.profile_id
  LEFT JOIN specialty_taxonomy_details t ON t.specialty_id=s.id
  LEFT JOIN specialty_details d ON d.specialty_id=s.id WHERE s.status='submitted'`},
	"groups": {"moderator", `SELECT g.profile_id id,g.version,g.name title,g.topic subtitle,g.status,g.city,g.year,g.updated_at "createdAt",
  v.group_bio biography FROM art_groups g LEFT JOIN site_publication v ON v.profile_id=g.profile_id`},
	"projects": {"moderator", `SELECT id,version,data->>'name' title,data->>'type' subtitle,COALESCE(data->>'status','draft') status,
  data->>'city' city,data->>'summary' summary,profile_id "profileId",created_at "createdAt" FROM projects`},
	"calls": {"moderator", `SELECT id,version,title,city subtitle,CASE WHEN published THEN 'open' ELSE 'closed' END status,
  description,project_id "projectId",closes_on "closesOn",visibility,created_at "createdAt" FROM job_calls WHERE NOT is_sample`},
	"applications": {"moderator", `SELECT a.id,btrim(p.first_name||' '||p.last_name) title,j.title subtitle,
  a.review_status status,a.status workflow,a.call_id "callId",a.profile_id "profileId",a.created_at "createdAt"
  FROM job_applications a JOIN job_calls j ON j.id=a.call_id JOIN profile_accounts p ON p.profile_id=a.profile_id`},
	"content": {"editor", `SELECT id,version,title,slug subtitle,CASE WHEN published THEN 'published' ELSE 'draft' END status,
  kind,slug,summary,image,data,published,starts_at "startsAt",capacity,price_toman price,created_at "createdAt"
  FROM site_content WHERE kind IN ('article','workshop','testimonial') AND NOT is_example`},
	"categories": {"editor", `SELECT c.id,c.version,c.name_fa title,COALESCE(p.name_fa,c.slug) subtitle,
  CASE WHEN c.is_active THEN 'active' ELSE 'hidden' END status,c.slug,c.name_en "nameEn",c.parent_id "parentId",
  c.sort_order "order",c.is_active active FROM specialty_categories c LEFT JOIN specialty_categories p ON p.id=c.parent_id`},
	"registrations": {"editor support", `SELECT s.id,c.title,btrim(a.first_name||' '||a.last_name) subtitle,s.status,
  s.profile_id "profileId",s.created_at "createdAt" FROM site_registrations s JOIN site_content c ON c.id=s.content_id
  JOIN profile_accounts a ON a.profile_id=s.profile_id`},
	"support": {"support", `SELECT id,name title,topic subtitle,status,email,message,target,created_at "createdAt" FROM site_support_messages`},
	"offers": {"", `SELECT (CASE offer->>'key' WHEN 'free' THEN 1 WHEN 'silver' THEN 2 ELSE 3 END)::bigint id,
  offer->>'name' title,offer->>'desc' subtitle,'active' status,(offer->>'price')::bigint price,
  COALESCE((offer->>'old')::bigint,0) "oldPrice" FROM site_settings CROSS JOIN LATERAL jsonb_array_elements(data->'PLAN_DATA') offer
  WHERE key='public_design' AND offer->>'key' IN ('free','silver','gold')`},
	"settings": {"", `SELECT 1::bigint id,COALESCE(c.version,0) version,'پیوندهای سایت' title,'' subtitle,'active' status,
  c.data->>'instagram' instagram,c.data->>'telegram' telegram,c.data->>'youtube' youtube
  FROM (SELECT 1) singleton LEFT JOIN site_content c ON c.kind='config' AND c.slug='main' AND NOT c.is_example`},
	"audit": {"", `SELECT l.id,l.action title,l.section subtitle,'recorded' status,l.actor_id "actorId",
  l.target_id "targetId",l.reason,l.created_at "createdAt" FROM admin_audit l`},
}

func adminCanRead(role string, resource adminResource) bool {
	return role == "owner" || role != "" && strings.Contains(" "+resource.roles+" ", " "+role+" ")
}

func (a *Application) adminAccountAllowed(w http.ResponseWriter, r *http.Request, id int64) bool {
	var suspended bool
	if err := a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM admin_suspensions WHERE profile_id=$1)", id).Scan(&suspended); err != nil {
		a.failure(w, err)
		return false
	}
	if suspended {
		apiError(w, 403, "دسترسی این حساب تعلیق شده است.")
		return false
	}
	return true
}

func (a *Application) adminRole(w http.ResponseWriter, r *http.Request) (string, bool) {
	w.Header().Set("Cache-Control", "private, no-store")
	session, ok := r.Context().Value(centralSessionKey{}).(*centralSessionState)
	if !ok || session == nil {
		apiError(w, 403, "دسترسی مدیریت تنها با نشست معتبر پیامکی ممکن است.")
		return "", false
	}
	var role string
	err := a.db.QueryRow(r.Context(), `SELECT r.role FROM admin_roles r JOIN profiles p ON p.id=r.profile_id
  JOIN central_identity_links l ON l.local_identity_id=p.identity_user_id
  WHERE r.profile_id=$1 AND l.central_user_id=$2 AND p.owner_profile_id IS NULL
  AND NOT EXISTS(SELECT 1 FROM admin_suspensions WHERE profile_id=r.profile_id)`,
		ownerProfileID(r), session.User).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 403, "شما به پنل مدیریت دسترسی ندارید.")
		return "", false
	}
	if err != nil {
		a.failure(w, err)
		return "", false
	}
	return role, true
}

func (a *Application) adminAccess(w http.ResponseWriter, r *http.Request) {
	role, ok := a.adminRole(w, r)
	if !ok {
		return
	}
	sections := []string{}
	for key, resource := range adminResources {
		if adminCanRead(role, resource) {
			sections = append(sections, key)
		}
	}
	writeJSON(w, 200, map[string]any{"role": role, "sections": sections, "profileId": ownerProfileID(r)})
}

func (a *Application) adminList(w http.ResponseWriter, r *http.Request) {
	role, ok := a.adminRole(w, r)
	if !ok {
		return
	}
	resource, ok := adminResources[chi.URLParam(r, "section")]
	if !ok {
		apiError(w, 404, "بخش یافت نشد.")
		return
	}
	if !adminCanRead(role, resource) {
		apiError(w, 403, "دسترسی به این بخش مجاز نیست.")
		return
	}
	page, size, err := sitePaging(r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	question := strings.TrimSpace(r.URL.Query().Get("q"))
	status := r.URL.Query().Get("status")
	if len(status) > 30 {
		apiError(w, 422, "فیلتر نامعتبر است.")
		return
	}
	base := " FROM (" + resource.query + ") item WHERE ($1='' OR concat_ws(' ',title,subtitle,id::text) ILIKE '%'||$1||'%') AND ($2='' OR status=$2)"
	args := []any{siteSearch(question), status}
	if chi.URLParam(r, "section") == "users" && r.URL.Query().Get("admins") == "true" {
		base += " AND role<>'none'"
	}
	var total int
	if err = a.db.QueryRow(r.Context(), "SELECT count(*)"+base, args...).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	items, err := siteJSONRows(r.Context(), a.db, "SELECT to_jsonb(item)"+base+" ORDER BY id DESC LIMIT $3 OFFSET $4", append(args, size, (page-1)*size)...)
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, sitePage{Items: items, Total: total, Page: page, PageSize: size})
}

type adminChange struct {
	Action  string `json:"action"`
	Reason  string `json:"reason"`
	Version int64  `json:"version"`
	Value   struct {
		Status           string     `json:"status,omitempty"`
		PreviousRole     string     `json:"previousRole,omitempty"`
		PreviousStatus   string     `json:"previousStatus,omitempty"`
		Days             int        `json:"days,omitempty"`
		Name             string     `json:"name,omitempty"`
		NameEn           string     `json:"nameEn"`
		Slug             string     `json:"slug,omitempty"`
		ParentID         int64      `json:"parentId,omitempty"`
		Order            int        `json:"order"`
		Active           bool       `json:"active"`
		Kind             string     `json:"kind,omitempty"`
		Title            string     `json:"title"`
		Summary          string     `json:"summary"`
		Image            string     `json:"image"`
		Published        bool       `json:"published"`
		StartsAt         *time.Time `json:"startsAt"`
		Capacity         int        `json:"capacity"`
		Price            int64      `json:"price"`
		OldPrice         int64      `json:"oldPrice"`
		PreviousPrice    int64      `json:"previousPrice"`
		PreviousOldPrice int64      `json:"previousOldPrice"`
		Links            struct {
			Instagram string `json:"instagram"`
			Telegram  string `json:"telegram"`
			YouTube   string `json:"youtube"`
		} `json:"links"`
		Data struct {
			Text     string `json:"text,omitempty"`
			Category string `json:"category,omitempty"`
			Host     string `json:"host,omitempty"`
			City     string `json:"city,omitempty"`
			Type     string `json:"type,omitempty"`
			Name     string `json:"name,omitempty"`
			Role     string `json:"role,omitempty"`
			Quote    string `json:"quote,omitempty"`
		} `json:"data"`
	} `json:"value"`
}

var adminSlug = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,99}$`)
var adminAsset = regexp.MustCompile(`^/site/[a-zA-Z0-9_/-]+\.(webp|png|jpg|jpeg|avif)$`)

func (in adminChange) valid(section string, target int64) bool {
	v := in.Value
	if l := utf8.RuneCountInString(strings.TrimSpace(in.Reason)); l < 3 || l > 500 {
		return false
	}
	switch section + ":" + in.Action {
	case "users:role":
		return target > 0 && oneOf(v.Status, "owner", "users", "moderator", "editor", "support", "none") && v.PreviousRole != ""
	case "users:plan":
		return target > 0 && in.Version > 0 && (v.Status == "free" || oneOf(v.Status, "silver", "gold") && v.Days >= 1 && v.Days <= 3650)
	case "users:suspend", "users:restore":
		return target > 0
	case "profiles:hide", "projects:archive", "calls:close":
		return target > 0 && in.Version > 0
	case "specialties:review":
		return target > 0 && in.Version > 0 && oneOf(v.Status, "review", "active", "revision", "rejected")
	case "groups:review":
		return target > 0 && in.Version > 0 && oneOf(v.Status, "review", "approved", "revision")
	case "applications:review":
		return target > 0 && oneOf(v.Status, "review", "short", "rejected", "accepted") && v.PreviousStatus != ""
	case "support:review":
		return target > 0 && oneOf(v.Status, "new", "review", "resolved") && v.PreviousStatus != ""
	case "registrations:cancel":
		return target > 0 && oneOf(v.PreviousStatus, "reserved", "confirmed")
	case "offers:pricing":
		return (target == 2 || target == 3) && v.Price >= 1 && v.Price <= 1000000000 && (v.OldPrice == 0 || v.OldPrice >= v.Price && v.OldPrice <= 1000000000)
	case "settings:links":
		return target == 1 && in.Version >= 0 && adminSocialLink(v.Links.Instagram, "instagram.com", "www.instagram.com") &&
			adminSocialLink(v.Links.Telegram, "t.me") && adminSocialLink(v.Links.YouTube, "youtube.com", "www.youtube.com", "youtu.be")
	case "categories:save":
		return strings.TrimSpace(v.Name) != "" && utf8.RuneCountInString(v.Name) <= 200 && utf8.RuneCountInString(v.NameEn) <= 200 &&
			v.Order >= 0 && v.Order <= 100000 && (target > 0 && in.Version > 0 || target == 0 && v.ParentID > 0 && adminSlug.MatchString(v.Slug))
	case "content:save":
		return strings.TrimSpace(v.Title) != "" && utf8.RuneCountInString(v.Title) <= 200 && len(v.Summary) <= 16000 &&
			len(v.Image) <= 300 && (v.Image == "" || adminAsset.MatchString(v.Image)) && v.Capacity >= 0 && v.Capacity <= 10000 &&
			v.Price >= 0 && v.Price <= 1000000000 && len(v.Data.Text) <= 48000 && len(v.Data.Quote) <= 8000 &&
			len(v.Data.Host) <= 400 && len(v.Data.City) <= 400 && len(v.Data.Category) <= 400 && len(v.Data.Type) <= 400 &&
			len(v.Data.Name) <= 400 && len(v.Data.Role) <= 400 &&
			(target > 0 && in.Version > 0 || target == 0 && oneOf(v.Kind, "article", "workshop", "testimonial") && adminSlug.MatchString(v.Slug))
	}
	return false
}

func adminSocialLink(raw string, hosts ...string) bool {
	if raw == "" {
		return true
	}
	u, err := url.Parse(raw)
	return len(raw) <= 500 && err == nil && u.Scheme == "https" && u.User == nil && oneOf(strings.ToLower(u.Host), hosts...)
}

func (a *Application) adminWrite(w http.ResponseWriter, r *http.Request) {
	role, ok := a.adminRole(w, r)
	if !ok {
		return
	}
	section := chi.URLParam(r, "section")
	resource, ok := adminResources[section]
	if !ok {
		apiError(w, 404, "بخش یافت نشد.")
		return
	}
	if !adminCanRead(role, resource) {
		apiError(w, 403, "دسترسی به این بخش مجاز نیست.")
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	var in adminChange
	if !decodeJSON(w, r, &in) {
		return
	}
	if err != nil || id < 0 || !in.valid(section, id) {
		apiError(w, 422, "اطلاعات عملیات یا دلیل ثبت‌شده معتبر نیست.")
		return
	}
	data, err := json.Marshal(in.Value)
	if err != nil {
		a.failure(w, err)
		return
	}
	var changed int64
	err = a.db.QueryRow(r.Context(), "SELECT castyar_admin_apply($1,$2,$3,$4,$5,$6,$7)",
		ownerProfileID(r), section, id, in.Action, data, strings.TrimSpace(in.Reason), in.Version).Scan(&changed)
	if err != nil {
		var sqlErr *pgconn.PgError
		if errors.As(err, &sqlErr) {
			switch sqlErr.Code {
			case "42501":
				apiError(w, 403, "این عملیات در سطح دسترسی شما نیست.")
				return
			case "40001", "23505":
				apiError(w, 409, "رکورد تغییر کرده یا تکراری است. فهرست را تازه‌سازی کنید.")
				return
			case "22023", "23514", "23503", "P0002":
				apiError(w, 422, "این عملیات برای رکورد انتخاب‌شده مجاز نیست.")
				return
			}
		}
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]int64{"id": changed})
}
