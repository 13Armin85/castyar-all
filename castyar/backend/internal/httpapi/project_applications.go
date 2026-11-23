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
	// Internal notes and rating are only served through this owner-authorized endpoint.
	rows, err := a.db.Query(r.Context(), `SELECT x.id,x.profile_id,x.review_status,x.rating,x.internal_note,x.version,x.created_at,x.payload,pa.first_name,pa.last_name,pa.city,pa.birth_year,COALESCE(d.biography,''),COALESCE(ap.height,'') FROM job_applications x JOIN profile_accounts pa ON pa.profile_id=x.profile_id LEFT JOIN profile_details d ON d.profile_id=x.profile_id LEFT JOIN profile_appearance ap ON ap.profile_id=x.profile_id WHERE x.call_id=$1 ORDER BY x.id DESC LIMIT 500`, call)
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
		var raw []byte
		if err = rows.Scan(&id, &profile, &status, &rating, &note, &version, &created, &raw, &first, &last, &city, &birth, &bio, &height); err != nil {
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
		items = append(items, map[string]any{"id": id, "callId": call, "profileId": profile, "name": strings.TrimSpace(first + " " + last), "city": city, "age": age, "height": height, "bio": bio, "status": status, "rating": rating, "note": note, "version": version, "createdAt": created, "payload": payload, "requests": []any{}, "events": []any{}})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		a.failure(w, err)
		return
	}
	for _, item := range items {
		events := []callEvent{}
		rs, e := a.db.Query(r.Context(), "SELECT id,kind,message,actor,created_at FROM job_application_events WHERE application_id=$1 ORDER BY id", item["id"])
		if e != nil {
			a.failure(w, e)
			return
		}
		for rs.Next() {
			var event callEvent
			if e = rs.Scan(&event.ID, &event.Kind, &event.Message, &event.Actor, &event.CreatedAt); e != nil {
				rs.Close()
				a.failure(w, e)
				return
			}
			events = append(events, event)
		}
		e = rs.Err()
		rs.Close()
		if e != nil {
			a.failure(w, e)
			return
		}
		item["events"] = events
		rs, e = a.db.Query(r.Context(), "SELECT id,request_type,message,field_key,deadline,created_at,completed_at FROM application_requests WHERE application_id=$1 ORDER BY id", item["id"])
		if e != nil {
			a.failure(w, e)
			return
		}
		requests := []map[string]any{}
		for rs.Next() {
			var id int64
			var kind, msg, key string
			var deadline, at time.Time
			var completed *time.Time
			if e = rs.Scan(&id, &kind, &msg, &key, &deadline, &at, &completed); e != nil {
				rs.Close()
				a.failure(w, e)
				return
			}
			requests = append(requests, map[string]any{"id": id, "type": kind, "message": msg, "fieldKey": key, "deadline": deadline, "createdAt": at, "completedAt": completed})
		}
		e = rs.Err()
		rs.Close()
		if e != nil {
			a.failure(w, e)
			return
		}
		item["requests"] = requests
	}
	writeJSON(w, 200, items)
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
