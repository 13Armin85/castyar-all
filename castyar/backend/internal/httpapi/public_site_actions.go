package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/membership"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type sitePublication struct {
	ProfileVisible bool     `json:"profileVisible"`
	GroupVisible   bool     `json:"groupVisible"`
	ShareContact   bool     `json:"shareContact"`
	Available      bool     `json:"available"`
	Headline       string   `json:"headline"`
	GroupBio       string   `json:"groupBio"`
	GroupWorks     []string `json:"groupWorks"`
	Version        int64    `json:"version"`
}

func (a *Application) sitePublication(w http.ResponseWriter, r *http.Request) {
	items, err := siteJSONRows(r.Context(), a.db, `SELECT jsonb_build_object('profileVisible',v.profile_visible,'groupVisible',v.group_visible,'shareContact',v.share_contact,'available',v.available,'headline',v.headline,'groupBio',v.group_bio,'groupWorks',v.group_works,'version',v.version) FROM site_publication v WHERE v.profile_id=$1`, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	var result any = sitePublication{Available: true, GroupWorks: []string{}}
	if len(items) > 0 {
		result = items[0]
	}
	var eligible int
	var approvedGroup bool
	if err = a.db.QueryRow(r.Context(), `SELECT (SELECT count(*) FROM specialties WHERE profile_id=$1 AND status='submitted' AND review_status='active'),EXISTS(SELECT 1 FROM art_groups WHERE profile_id=$1 AND status='approved')`, userID(r)).Scan(&eligible, &approvedGroup); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"settings": result, "approvedSpecialties": eligible, "approvedGroup": approvedGroup})
}

func (a *Application) saveSitePublication(w http.ResponseWriter, r *http.Request) {
	var in sitePublication
	if !decodeJSON(w, r, &in) {
		return
	}
	if utf8.RuneCountInString(in.Headline) > 160 || utf8.RuneCountInString(in.GroupBio) > 3000 || len(in.GroupWorks) > 20 || in.Version < 0 {
		apiError(w, 422, "اطلاعات انتشار نامعتبر است")
		return
	}
	for _, s := range in.GroupWorks {
		if utf8.RuneCountInString(s) > 200 {
			apiError(w, 422, "عنوان سابقه بیش از حد طولانی است")
			return
		}
	}
	phone := ""
	if u, ok := r.Context().Value(identityKey{}).(*pb.User); ok {
		phone = identityPhone(u.Phone)
	}
	if in.ShareContact && (len(phone) != 11 || !strings.HasPrefix(phone, "09")) {
		apiError(w, 422, "اشتراک راه ارتباطی به شماره موبایل تأییدشده نیاز دارد")
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var plan string
	if err = tx.QueryRow(r.Context(), `SELECT castyar_effective_plan(plan,plan_expires_at) FROM profiles WHERE id=$1 FOR UPDATE`, userID(r)).Scan(&plan); err != nil {
		a.failure(w, err)
		return
	}
	if in.GroupVisible && !membership.For(plan).CanManageGroups {
		apiError(w, 403, "انتشار گروه هنری به عضویت نقره‌ای یا طلایی فعال نیاز دارد")
		return
	}
	if in.GroupWorks == nil {
		in.GroupWorks = []string{}
	}
	works, _ := json.Marshal(in.GroupWorks)
	var version int64
	err = tx.QueryRow(r.Context(), `INSERT INTO site_publication(profile_id,profile_visible,group_visible,share_contact,available,headline,group_bio,group_works,contact_phone) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9 WHERE $10::bigint=0 OR EXISTS(SELECT 1 FROM site_publication WHERE profile_id=$1) ON CONFLICT(profile_id) DO UPDATE SET profile_visible=EXCLUDED.profile_visible,group_visible=EXCLUDED.group_visible,share_contact=EXCLUDED.share_contact,available=EXCLUDED.available,headline=EXCLUDED.headline,group_bio=EXCLUDED.group_bio,group_works=EXCLUDED.group_works,contact_phone=EXCLUDED.contact_phone,version=site_publication.version+1,updated_at=now() WHERE site_publication.version=$10 RETURNING version`, userID(r), in.ProfileVisible, in.GroupVisible, in.ShareContact, in.Available, strings.TrimSpace(in.Headline), in.GroupBio, works, phone, in.Version).Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 409, "تنظیمات هم‌زمان تغییر کرده است؛ دوباره دریافت کنید")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]int64{"version": version})
}

func (a *Application) siteBookmarks(w http.ResponseWriter, r *http.Request) {
	items, err := siteJSONRows(r.Context(), a.db, `SELECT jsonb_build_object('kind',kind,'target',target,'createdAt',created_at) FROM site_bookmarks WHERE profile_id=$1 ORDER BY created_at DESC LIMIT 300`, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}

func (a *Application) saveSiteBookmark(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind   string `json:"kind"`
		Target string `json:"target"`
		Saved  bool   `json:"saved"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if !oneOf(in.Kind, "talent", "call", "group", "workshop", "article") || len(in.Target) > 100 || in.Target == "" {
		apiError(w, 422, "ذخیره‌سازی نامعتبر است")
		return
	}
	if !in.Saved {
		_, err := a.db.Exec(r.Context(), `DELETE FROM site_bookmarks WHERE profile_id=$1 AND kind=$2 AND target=$3`, userID(r), in.Kind, in.Target)
		if err != nil {
			a.failure(w, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"saved": false})
		return
	}
	var exists bool
	var err error
	switch in.Kind {
	case "talent":
		err = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM profiles p JOIN site_publication v ON v.profile_id=p.id WHERE p.handle=$1 AND `+siteTalentWhere+`)`, in.Target).Scan(&exists)
	case "call":
		id, _ := strconv.ParseInt(in.Target, 10, 64)
		err = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles owner ON owner.id=p.profile_id WHERE j.id=$1 AND `+siteCallVisible+`)`, id).Scan(&exists)
	case "group":
		err = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM art_groups g JOIN profiles p ON p.id=g.profile_id JOIN site_publication v ON v.profile_id=p.id WHERE p.handle=$1 AND `+siteGroupVisible+`)`, in.Target).Scan(&exists)
	default:
		err = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM site_content WHERE kind=$1 AND slug=$2 AND published AND NOT is_example)`, in.Kind, in.Target).Scan(&exists)
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if !exists {
		apiError(w, 404, "این مورد دیگر عمومی نیست")
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var locked int64
	if err = tx.QueryRow(r.Context(), `SELECT id FROM profiles WHERE id=$1 FOR UPDATE`, userID(r)).Scan(&locked); err != nil {
		a.failure(w, err)
		return
	}
	var count int
	var already bool
	if err = tx.QueryRow(r.Context(), `SELECT count(*),EXISTS(SELECT 1 FROM site_bookmarks WHERE profile_id=$1 AND kind=$2 AND target=$3) FROM site_bookmarks WHERE profile_id=$1`, userID(r), in.Kind, in.Target).Scan(&count, &already); err != nil {
		a.failure(w, err)
		return
	}
	if count >= 300 && !already {
		apiError(w, 409, "حداکثر ۳۰۰ مورد قابل ذخیره است")
		return
	}
	_, err = tx.Exec(r.Context(), `INSERT INTO site_bookmarks(profile_id,kind,target) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, userID(r), in.Kind, in.Target)
	if err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"saved": true})
}

func (a *Application) siteGuestPreferences(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Theme string `json:"theme"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if !oneOf(in.Theme, "light", "dark") {
		apiError(w, 422, "حالت نمایش نامعتبر است")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "castyar_site_theme", Value: in.Theme, Path: "/", MaxAge: 31536000, HttpOnly: true, Secure: r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https", SameSite: http.SameSiteLaxMode})
	writeJSON(w, 200, map[string]string{"theme": in.Theme})
}

func (a *Application) registerSiteWorkshop(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Consent bool `json:"consent"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if !in.Consent {
		apiError(w, 422, "پذیرش شرایط ثبت‌نام الزامی است")
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var id, price int64
	var capacity int
	var starts *time.Time
	err = tx.QueryRow(r.Context(), `SELECT id,price_toman,capacity,starts_at FROM site_content WHERE kind='workshop' AND slug=$1 AND published AND NOT is_example FOR UPDATE`, chi.URLParam(r, "slug")).Scan(&id, &price, &capacity, &starts)
	if err != nil {
		a.siteError(w, err)
		return
	}
	if price > 0 {
		apiError(w, 503, "ثبت‌نام پولی تا زمان تنظیم درگاه پرداخت غیرفعال است")
		return
	}
	if starts == nil || !starts.After(time.Now()) {
		apiError(w, 409, "مهلت ثبت‌نام این رویداد تمام شده است")
		return
	}
	var existing string
	err = tx.QueryRow(r.Context(), `SELECT status FROM site_registrations WHERE content_id=$1 AND profile_id=$2`, id, userID(r)).Scan(&existing)
	if err == nil && existing != "cancelled" {
		writeJSON(w, 200, map[string]any{"registered": true, "status": existing})
		return
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		a.failure(w, err)
		return
	}
	var used int
	if err = tx.QueryRow(r.Context(), `SELECT count(*) FROM site_registrations WHERE content_id=$1 AND status<>'cancelled'`, id).Scan(&used); err != nil {
		a.failure(w, err)
		return
	}
	if capacity > 0 && used >= capacity {
		apiError(w, 409, "ظرفیت رویداد تکمیل شده است")
		return
	}
	_, err = tx.Exec(r.Context(), `INSERT INTO site_registrations(content_id,profile_id,status) VALUES($1,$2,'confirmed') ON CONFLICT(content_id,profile_id) DO UPDATE SET status='confirmed'`, id, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	if _, err = tx.Exec(r.Context(), `SELECT castyar_notify($1,'ثبت‌نام کارگاه تأیید شد',$2,'calendar-check','/history',$3)`, userID(r), chi.URLParam(r, "slug"), "workshop:"+strconv.FormatInt(id, 10)); err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"registered": true, "status": "confirmed"})
}

func (a *Application) siteRegistrations(w http.ResponseWriter, r *http.Request) {
	items, err := siteJSONRows(r.Context(), a.db, `SELECT jsonb_build_object('id',r.id,'slug',c.slug,'title',c.title,'status',r.status,'startsAt',c.starts_at,'createdAt',r.created_at) FROM site_registrations r JOIN site_content c ON c.id=r.content_id WHERE r.profile_id=$1 ORDER BY r.created_at DESC LIMIT 200`, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}

func (a *Application) siteSupport(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name    string `json:"name"`
		Email   string `json:"email"`
		Topic   string `json:"topic"`
		Target  string `json:"target"`
		Message string `json:"message"`
		Website string `json:"website"`
		Consent bool   `json:"consent"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	address, err := mail.ParseAddress(strings.TrimSpace(in.Email))
	if err != nil || address.Address != strings.TrimSpace(in.Email) || len(in.Email) > 254 || utf8.RuneCountInString(strings.TrimSpace(in.Name)) < 2 || utf8.RuneCountInString(in.Name) > 160 || !oneOf(in.Topic, "support", "report", "contact") || len(in.Target) > 200 || utf8.RuneCountInString(strings.TrimSpace(in.Message)) < 10 || utf8.RuneCountInString(in.Message) > 4000 || !in.Consent || in.Website != "" {
		apiError(w, 422, "نام، ایمیل معتبر، متن و پذیرش شرایط را بررسی کنید")
		return
	}
	var id int64
	err = a.db.QueryRow(r.Context(), `INSERT INTO site_support_messages(name,email,topic,target,message) VALUES($1,$2,$3,$4,$5) RETURNING id`, strings.TrimSpace(in.Name), address.Address, in.Topic, in.Target, in.Message).Scan(&id)
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"id": id, "message": "پیام شما ثبت شد؛ شماره پیگیری را نگه دارید."})
}

func (a *Application) siteCheckout(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Plan string `json:"plan"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if !oneOf(in.Plan, "silver", "gold") {
		apiError(w, 422, "پلن نامعتبر است")
		return
	}
	apiError(w, 503, "خرید اشتراک تا زمان تنظیم درگاه پرداخت غیرفعال است؛ پلن حساب تغییری نکرد.")
}
