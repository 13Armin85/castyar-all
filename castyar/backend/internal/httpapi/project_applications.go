package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

func (a *Application) managedApplications(w http.ResponseWriter, r *http.Request) {
	call, ok := jobID(w, r)
	if !ok {
		return
	}
	allowed, err := managedCallAccess(r.Context(), a.db, call, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	if !allowed {
		apiError(w, 404, "فراخوان در دسترس نیست")
		return
	}
	page, size, err := sitePaging(r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	status := r.URL.Query().Get("status")
	if !oneOf(status, "", "all", "new", "review", "pending", "short", "rejected", "accepted") {
		apiError(w, 422, "Invalid application status")
		return
	}
	if status == "all" {
		status = ""
	}
	id, err := collectionID(r, "application")
	if err != nil {
		apiError(w, 422, err.Error())
		return
	}
	base := ` FROM job_applications x JOIN profile_accounts pa ON pa.profile_id=x.profile_id LEFT JOIN profile_details d ON d.profile_id=x.profile_id LEFT JOIN profile_appearance ap ON ap.profile_id=x.profile_id WHERE x.call_id=$1 AND ($2='' OR x.review_status=$2) AND ($3::bigint=0 OR x.id=$3)`
	args := []any{call, status, id}
	var total int
	if err = a.db.QueryRow(r.Context(), "SELECT count(*)"+base, args...).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	counts, err := a.collectionCounts(r.Context(), "SELECT review_status,count(*) FROM job_applications WHERE call_id=$1 GROUP BY review_status", call)
	if err != nil {
		a.failure(w, err)
		return
	}
	order := "x.id DESC"
	switch r.URL.Query().Get("sort") {
	case "", "new":
	case "rating":
		order = "x.rating DESC,x.id DESC"
	default:
		apiError(w, 422, "Invalid sort")
		return
	}
	// Private notes, events and requests remain under the call owner's access check.
	rows, err := a.db.Query(r.Context(), `SELECT x.id,x.profile_id,x.review_status,x.rating,x.internal_note,x.version,x.created_at,x.payload,pa.first_name,pa.last_name,pa.city,pa.birth_year,COALESCE(d.biography,''),COALESCE(ap.height,''),
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'message',e.message,'actor',e.actor,'createdAt',e.created_at) ORDER BY e.id) FROM job_application_events e WHERE e.application_id=x.id),'[]'::jsonb),
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'type',r.request_type,'message',r.message,'fieldKey',r.field_key,'deadline',r.deadline,'createdAt',r.created_at,'completedAt',r.completed_at) ORDER BY r.id) FROM application_requests r WHERE r.application_id=x.id),'[]'::jsonb)`+base+` ORDER BY `+order+` LIMIT $4 OFFSET $5`, append(args, size, (page-1)*size)...)
	if err != nil {
		a.failure(w, err)
		return
	}
	items := []map[string]any{}
	for rows.Next() {
		var id, profile, version int64
		var rating int
		var status, note, first, last, city, bio, height string
		var birth *int
		var created time.Time
		var raw, events, requests []byte
		if err = rows.Scan(&id, &profile, &status, &rating, &note, &version, &created, &raw, &first, &last, &city, &birth, &bio, &height, &events, &requests); err != nil {
			rows.Close()
			a.failure(w, err)
			return
		}
		var payload callPayload
		if err = json.Unmarshal(raw, &payload); err != nil {
			rows.Close()
			a.failure(w, err)
			return
		}
		age := 0
		if birth != nil {
			age = persianYear(time.Now()) - *birth
		}
		items = append(items, map[string]any{"id": id, "callId": call, "profileId": profile, "name": strings.TrimSpace(first + " " + last), "city": city, "age": age, "height": height, "bio": bio, "status": status, "rating": rating, "note": note, "version": version, "createdAt": created, "payload": payload, "requests": json.RawMessage(requests), "events": json.RawMessage(events)})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		a.failure(w, err)
		return
	}
	if chi.URLParam(r, "application") != "" {
		if len(items) == 0 {
			apiError(w, 404, "Application not found")
			return
		}
		writeJSON(w, 200, items[0])
		return
	}
	collectionResult(w, r, items, total, page, size, counts)
}

func (a *Application) reviewApplication(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	var in struct {
		Status  string `json:"status"`
		Rating  int    `json:"rating"`
		Note    string `json:"note"`
		Version int64  `json:"version"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if !oneOf(in.Status, "new", "review", "pending", "short", "rejected", "accepted") || in.Rating < 0 || in.Rating > 5 || utf8.RuneCountInString(in.Note) > 8000 {
		apiError(w, 422, "وضعیت، امتیاز یا یادداشت معتبر نیست")
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var call, version int64
	var prior string
	err = tx.QueryRow(r.Context(), `SELECT x.call_id,x.version,x.review_status FROM job_applications x JOIN job_calls j ON j.id=x.call_id JOIN projects p ON p.id=j.project_id JOIN profiles u ON u.id=p.profile_id WHERE x.id=$1 AND p.profile_id=$2 AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold' FOR UPDATE OF x,u`, id, userID(r)).Scan(&call, &version, &prior)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "درخواست در دسترس نیست")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if version != in.Version {
		apiError(w, 409, "درخواست هم‌زمان تغییر کرده است؛ دوباره دریافت کنید")
		return
	}
	status := "pending"
	if in.Status == "accepted" {
		var capacity, accepted int
		if err = tx.QueryRow(r.Context(), "SELECT COALESCE((casting_config->>'capacity')::integer,1),(SELECT count(*) FROM job_applications WHERE call_id=$1 AND review_status='accepted' AND id<>$2) FROM job_calls WHERE id=$1", call, id).Scan(&capacity, &accepted); err != nil {
			a.failure(w, err)
			return
		}
		if accepted >= capacity {
			apiError(w, 422, "ظرفیت پذیرش این فراخوان تکمیل شده است")
			return
		}
		status = "accepted"
	}
	if in.Status == "rejected" {
		status = "rejected"
	}
	_, err = tx.Exec(r.Context(), `UPDATE job_applications SET review_status=$2,rating=$3,internal_note=$4,version=version+1,status=CASE WHEN status='revision' AND $2 NOT IN('accepted','rejected') THEN status ELSE $5 END WHERE id=$1`, id, in.Status, in.Rating, in.Note, status)
	if err != nil {
		a.failure(w, err)
		return
	}
	if prior != in.Status {
		_, err = tx.Exec(r.Context(), "INSERT INTO job_application_events(application_id,kind,message,actor) VALUES($1,'review',$2,'برگزارکننده')", id, "وضعیت: "+map[string]string{"new": "جدید", "review": "در حال بررسی", "pending": "منتظر تکمیل", "short": "لیست کوتاه", "accepted": "پذیرفته", "rejected": "رد شده"}[in.Status])
		if err != nil {
			a.failure(w, err)
			return
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "version": version + 1})
}

func (a *Application) requestApplication(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	var in struct {
		Type    string `json:"type"`
		Message string `json:"message"`
		Hours   int    `json:"hours"`
		Version int64  `json:"version"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if !oneOf(in.Type, "resend_video", "new_audio", "new_photo", "more_info", "resume", "invite") || utf8.RuneCountInString(strings.TrimSpace(in.Message)) < 5 || utf8.RuneCountInString(in.Message) > 2500 || !oneOf(strconv.Itoa(in.Hours), "24", "72", "168") {
		apiError(w, 422, "نوع درخواست، متن یا مهلت نامعتبر است")
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var profile, call, version int64
	var raw []byte
	err = tx.QueryRow(r.Context(), `SELECT x.profile_id,x.call_id,x.version,j.application_schema FROM job_applications x JOIN job_calls j ON j.id=x.call_id JOIN projects p ON p.id=j.project_id JOIN profiles u ON u.id=p.profile_id WHERE x.id=$1 AND p.profile_id=$2 AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold' FOR UPDATE OF x,j,u`, id, userID(r)).Scan(&profile, &call, &version, &raw)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "درخواست در دسترس نیست")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if version != in.Version {
		apiError(w, 409, "درخواست هم‌زمان تغییر کرده است")
		return
	}
	var schema callSchema
	if err = json.Unmarshal(raw, &schema); err != nil {
		a.failure(w, err)
		return
	}
	key := map[string]string{"resend_video": "video", "new_audio": "audio", "new_photo": "image", "more_info": "text", "resume": "file"}[in.Type]
	if in.Type != "invite" {
		found := false
		for _, f := range schema.Fields {
			if f.Type == key {
				key = f.Key
				found = true
				break
			}
		}
		if !found {
			if in.Type == "more_info" {
				key = "notes"
			}
		}
		var pending bool
		if err = tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM application_requests WHERE application_id=$1 AND completed_at IS NULL AND request_type<>'invite')", id).Scan(&pending); err != nil {
			a.failure(w, err)
			return
		}
		if pending {
			apiError(w, 409, "ابتدا منتظر پاسخ درخواست قبلی بمانید")
			return
		}
	}
	deadline := time.Now().Add(time.Duration(in.Hours) * time.Hour)
	var requestID int64
	err = tx.QueryRow(r.Context(), "INSERT INTO application_requests(application_id,request_type,message,field_key,deadline) VALUES($1,$2,$3,$4,$5) RETURNING id", id, in.Type, in.Message, key, deadline).Scan(&requestID)
	if err != nil {
		a.failure(w, err)
		return
	}
	if in.Type != "invite" {
		_, err = tx.Exec(r.Context(), "UPDATE job_applications SET status='revision',review_status='pending',revision_key=$2,version=version+1 WHERE id=$1", id, key)
	} else {
		_, err = tx.Exec(r.Context(), "UPDATE job_applications SET version=version+1 WHERE id=$1", id)
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if _, err = tx.Exec(r.Context(), "INSERT INTO job_application_events(application_id,kind,message,actor) VALUES($1,'request',$2,'برگزارکننده')", id, in.Message); err != nil {
		a.failure(w, err)
		return
	}
	if _, err = tx.Exec(r.Context(), "SELECT castyar_notify($1,$2,$3,'send','/my-jobs',$4)", profile, map[bool]string{true: "دعوت به تست حضوری", false: "درخواست تکمیل مدارک"}[in.Type == "invite"], in.Message, fmt.Sprintf("request:%d", requestID)); err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "version": version + 1})
}
func (a *Application) inviteApplicant(w http.ResponseWriter, r *http.Request) {
	call, ok := jobID(w, r)
	if !ok {
		return
	}
	var in struct {
		Handle  string `json:"handle"`
		Message string `json:"message"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	in.Message = strings.TrimSpace(in.Message)
	if utf8.RuneCountInString(in.Message) > 1000 {
		apiError(w, 422, "پیام دعوت نباید بیشتر از ۱۰۰۰ نویسه باشد")
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	allowed, err := managedCallAccess(r.Context(), tx, call, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	if !allowed {
		apiError(w, 404, "فراخوان در دسترس نیست")
		return
	}
	var profile int64
	err = tx.QueryRow(r.Context(), "SELECT id FROM profiles WHERE handle=$1 AND id<>$2", strings.TrimPrefix(strings.TrimSpace(in.Handle), "@"), userID(r)).Scan(&profile)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "کاربر پیدا نشد")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	inserted, err := tx.Exec(r.Context(), "INSERT INTO job_invitations(call_id,profile_id) VALUES($1,$2) ON CONFLICT DO NOTHING", call, profile)
	if err != nil {
		a.failure(w, err)
		return
	}
	if inserted.RowsAffected() > 0 && in.Message != "" {
		if _, err = tx.Exec(r.Context(), `UPDATE notifications SET description=description||'؛ '||$3 WHERE profile_id=$1 AND event_key=$2`, profile, "invite:"+strconv.FormatInt(call, 10), in.Message); err != nil {
			a.failure(w, err)
			return
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
