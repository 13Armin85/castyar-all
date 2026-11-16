package httpapi

import (
	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/membership"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type callField struct {
	Key         string `json:"key"`
	Title       string `json:"title"`
	Type        string `json:"type"`
	Hint        string `json:"hint"`
	Min         int    `json:"min"`
	Max         int    `json:"max"`
	MaxWords    int    `json:"maxWords,omitempty"`
	MaxDuration int    `json:"maxDuration,omitempty"`
}
type callSchema struct {
	Attendance bool        `json:"attendance"`
	Fee        int64       `json:"fee"`
	Note       string      `json:"note"`
	Fields     []callField `json:"fields"`
}
type callPayload struct {
	Values  map[string]string  `json:"values"`
	Files   map[string][]Media `json:"files"`
	Consent bool               `json:"consent"`
}
type callEvent struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	Message   string    `json:"message"`
	Actor     string    `json:"actor"`
	CreatedAt time.Time `json:"createdAt"`
}
type callWorkflow struct {
	Project          string      `json:"project"`
	Schema           callSchema  `json:"schema"`
	Invited          bool        `json:"invited"`
	CanSend          bool        `json:"canSend"`
	Payload          callPayload `json:"payload"`
	Version          int64       `json:"version"`
	Status           string      `json:"status"`
	Revised          bool        `json:"revised"`
	RevisionKey      string      `json:"revisionKey"`
	Events           []callEvent `json:"events"`
	SubmittedPayload callPayload `json:"submittedPayload"`
}

func emptyCallPayload() callPayload {
	return callPayload{Values: map[string]string{}, Files: map[string][]Media{}}
}
func (a *Application) readWorkflow(ctx context.Context, tx pgx.Tx, id, owner int64) (callWorkflow, error) {
	w := callWorkflow{Payload: emptyCallPayload(), SubmittedPayload: emptyCallPayload(), Events: []callEvent{}}
	var raw []byte
	var plan string
	var first, last string
	err := tx.QueryRow(ctx, `SELECT j.project_name,j.application_schema,EXISTS(SELECT 1 FROM job_invitations i WHERE i.call_id=j.id AND i.profile_id=$2),castyar_effective_plan(p.plan,p.plan_expires_at),pa.first_name,pa.last_name FROM job_calls j CROSS JOIN profiles p JOIN profile_accounts pa ON pa.profile_id=p.id WHERE j.id=$1 AND p.id=$2`, id, owner).Scan(&w.Project, &raw, &w.Invited, &plan, &first, &last)
	if err != nil {
		return w, err
	}
	if err = json.Unmarshal(raw, &w.Schema); err != nil {
		return w, err
	}
	if w.Schema.Fields == nil {
		w.Schema.Fields = []callField{}
	}
	w.CanSend = membership.For(plan).CanApply || w.Invited
	err = tx.QueryRow(ctx, "SELECT payload,version FROM job_application_drafts WHERE call_id=$1 AND profile_id=$2", id, owner).Scan(&raw, &w.Version)
	if err == nil {
		if err = json.Unmarshal(raw, &w.Payload); err != nil {
			return w, err
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return w, err
	}
	var application, applicationVersion int64
	err = tx.QueryRow(ctx, "SELECT id,payload,version,status,revised,revision_key FROM job_applications WHERE call_id=$1 AND profile_id=$2", id, owner).Scan(&application, &raw, &applicationVersion, &w.Status, &w.Revised, &w.RevisionKey)
	if err == nil {
		if err = json.Unmarshal(raw, &w.SubmittedPayload); err != nil {
			return w, err
		}
		if applicationVersion >= w.Version {
			w.Version = applicationVersion
			w.Payload = w.SubmittedPayload
		}
		rows, e := tx.Query(ctx, "SELECT id,kind,message,actor,created_at FROM job_application_events WHERE application_id=$1 ORDER BY id", application)
		if e != nil {
			return w, e
		}
		defer rows.Close()
		for rows.Next() {
			var event callEvent
			if e = rows.Scan(&event.ID, &event.Kind, &event.Message, &event.Actor, &event.CreatedAt); e != nil {
				return w, e
			}
			w.Events = append(w.Events, event)
		}
		if e = rows.Err(); e != nil {
			return w, e
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return w, err
	}
	if application > 0 {
		requests, e := tx.Query(ctx, "SELECT field_key,request_type,message,completed_at FROM application_requests WHERE application_id=$1 AND request_type<>'invite' ORDER BY id", application)
		if e != nil {
			return w, e
		}
		for requests.Next() {
			var key, kind, message string
			var completed *time.Time
			if e = requests.Scan(&key, &kind, &message, &completed); e != nil {
				requests.Close()
				return w, e
			}
			found := false
			for i := range w.Schema.Fields {
				if w.Schema.Fields[i].Key == key {
					found = true
					if completed == nil {
						w.Schema.Fields[i].Hint += "\n" + message
					}
				}
			}
			if !found {
				typ := map[string]string{"resend_video": "video", "new_audio": "audio", "new_photo": "image", "more_info": "text", "resume": "file"}[kind]
				minimum := 0
				if completed == nil {
					minimum = 1
				}
				w.Schema.Fields = append(w.Schema.Fields, callField{Key: key, Title: map[string]string{"video": "اتود تکمیلی", "audio": "فایل صوتی تکمیلی", "image": "عکس تکمیلی", "text": "تکمیل اطلاعات", "file": "رزومه"}[typ], Type: typ, Hint: message, Min: minimum, Max: 1, MaxWords: 500})
			}
		}
		e = requests.Err()
		requests.Close()
		if e != nil {
			return w, e
		}
	}
	if w.Schema.Attendance && w.Status == "" {
		if w.Payload.Values == nil {
			w.Payload.Values = map[string]string{}
		}
		w.Payload.Values["fullName"] = strings.TrimSpace(first + " " + last)
		if user, ok := ctx.Value(identityKey{}).(*pb.User); ok && user.Phone != "" {
			phone := user.Phone
			if strings.HasPrefix(phone, "+98") {
				phone = "0" + phone[3:]
			}
			w.Payload.Values["phone"] = phone
		}
	}
	return w, nil
}

func validateCallPayload(ctx context.Context, tx pgx.Tx, owner int64, s callSchema, p *callPayload, submit bool) error {
	if p.Values == nil {
		p.Values = map[string]string{}
	}
	if p.Files == nil {
		p.Files = map[string][]Media{}
	}
	allowed := map[string]bool{"fullName": true, "phone": true, "notes": true}
	fields := map[string]callField{}
	for _, f := range s.Fields {
		allowed[f.Key] = true
		fields[f.Key] = f
	}
	if len(p.Values) > len(allowed) || len(p.Files) > len(s.Fields) {
		return errors.New("فیلد نامعتبر است")
	}
	for k, v := range p.Values {
		if !allowed[k] || utf8.RuneCountInString(v) > 2500 {
			return errors.New("متن یا فیلد نامعتبر است")
		}
	}
	seen := map[int64]bool{}
	for k, items := range p.Files {
		f, ok := fields[k]
		if !ok || f.Type == "text" || f.Type == "link" || len(items) > f.Max+5 {
			return errors.New("تعداد فایل‌ها نامعتبر است")
		}
		for i, m := range items {
			if m.ID <= 0 || seen[m.ID] || utf8.RuneCountInString(m.ProjectTitle) > 80 {
				return errors.New("فایل یا عنوان نامعتبر است")
			}
			seen[m.ID] = true
			var kind, name, contentType string
			var size int64
			err := tx.QueryRow(ctx, "SELECT kind,name,content_type,size FROM media WHERE id=$1 AND profile_id=$2 FOR KEY SHARE", m.ID, owner).Scan(&kind, &name, &contentType, &size)
			matches := strings.HasPrefix(contentType, f.Type+"/") || f.Type == "file" && contentType == "application/pdf"
			if err != nil || kind != "catalog" || !matches {
				return errors.New("فایل با نیازمندی یا مالک حساب مطابقت ندارد")
			}
			if f.Type == "audio" && size > 20*1024*1024 {
				return errors.New("حداکثر حجم فایل صوتی ۲۰ مگابایت است")
			}
			items[i] = Media{ID: m.ID, Name: name, URL: mediaURL(m.ID), Done: true, ProjectTitle: m.ProjectTitle}
		}
		p.Files[k] = items
	}
	if !submit {
		return nil
	}
	if s.Attendance {
		phone := strings.NewReplacer("۰", "0", "۱", "1", "۲", "2", "۳", "3", "۴", "4", "۵", "5", "۶", "6", "۷", "7", "۸", "8", "۹", "9").Replace(p.Values["phone"])
		if utf8.RuneCountInString(strings.TrimSpace(p.Values["fullName"])) < 3 || !regexp.MustCompile(`^09[0-9]{9}$`).MatchString(phone) || !p.Consent {
			return errors.New("نام، شماره همراه معتبر و پذیرش شرایط الزامی است")
		}
		p.Values["phone"] = phone
	} else {
		for _, f := range s.Fields {
			if f.Type == "text" {
				if (f.Min > 0 || p.Values[f.Key] != "") && utf8.RuneCountInString(strings.TrimSpace(p.Values[f.Key])) < 20 {
					return fmt.Errorf("%s را با حداقل ۲۰ نویسه تکمیل کنید", f.Title)
				}
				if f.MaxWords > 0 && len(strings.Fields(p.Values[f.Key])) > f.MaxWords {
					return fmt.Errorf("تعداد کلمات %s بیش از حد مجاز است", f.Title)
				}
			} else if f.Type == "link" {
				value := strings.TrimSpace(p.Values[f.Key])
				if value != "" || f.Min > 0 {
					u, e := url.Parse(value)
					if e != nil || u.Host == "" || u.Scheme != "https" && u.Scheme != "http" || u.User != nil {
						return errors.New("لینک نمونه‌کار باید یک آدرس HTTP یا HTTPS معتبر باشد")
					}
				}
			} else if len(p.Files[f.Key]) < f.Min {
				return fmt.Errorf("فایل‌های %s را تکمیل کنید", f.Title)
			}
		}
	}
	return nil
}

func (a *Application) saveCallWorkflow(w http.ResponseWriter, r *http.Request) {
	id, ok := jobID(w, r)
	if !ok {
		return
	}
	var input struct {
		Payload callPayload `json:"payload"`
		Version int64       `json:"version"`
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var available bool
	err = tx.QueryRow(r.Context(), `SELECT j.published AND NOT j.is_sample AND j.closes_on >= (now() AT TIME ZONE 'Asia/Tehran')::date AND (j.visibility<>'invite' OR EXISTS(SELECT 1 FROM job_invitations i WHERE i.call_id=j.id AND i.profile_id=$2)) AND (j.project_id IS NULL OR EXISTS(SELECT 1 FROM projects p JOIN profiles u ON u.id=p.profile_id WHERE p.id=j.project_id AND p.profile_id<>$2 AND p.data->>'status'='active' AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold')) FROM job_calls j WHERE j.id=$1 FOR SHARE OF j`, id, userID(r)).Scan(&available)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !available {
		apiError(w, 404, "این فراخوان در دسترس نیست یا مهلت آن تمام شده است")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	var owner int64
	if err = tx.QueryRow(r.Context(), "SELECT id FROM profiles WHERE id=$1 FOR UPDATE", userID(r)).Scan(&owner); err != nil {
		a.failure(w, err)
		return
	}
	workflow, err := a.readWorkflow(r.Context(), tx, id, owner)
	if err != nil {
		a.failure(w, err)
		return
	}
	if !workflow.CanSend {
		apiError(w, 403, "برای ارسال درخواست، پلن خود را ارتقا دهید؛ دعوت مستقیم برگزارکننده نیاز به پلن ندارد.")
		return
	}
	if r.ContentLength != 0 && !decodeJSON(w, r, &input) {
		return
	}
	if workflow.Version != input.Version {
		apiError(w, 409, "این درخواست تغییر کرده است؛ دوباره باز کنید.")
		return
	}
	if workflow.Status != "" && workflow.Status != "revision" {
		apiError(w, 409, "درخواست ارسال‌شده قابل ویرایش نیست")
		return
	}
	submit := r.Method == http.MethodPost
	if input.Payload.Values == nil {
		input.Payload.Values = map[string]string{}
	}
	if input.Payload.Files == nil {
		input.Payload.Files = map[string][]Media{}
	}
	if workflow.Schema.Attendance {
		input.Payload.Values["fullName"] = workflow.Payload.Values["fullName"]
		if user, ok := r.Context().Value(identityKey{}).(*pb.User); ok && user.Phone != "" {
			phone := user.Phone
			if strings.HasPrefix(phone, "+98") {
				phone = "0" + phone[3:]
			}
			input.Payload.Values["phone"] = phone
		}
	}
	if workflow.Status == "revision" {
		// Submitted files and answers stay immutable except for the requested field.
		key := workflow.RevisionKey
		for k, v := range workflow.SubmittedPayload.Values {
			if k != key {
				input.Payload.Values[k] = v
			}
		}
		for k, v := range workflow.SubmittedPayload.Files {
			if k != key {
				input.Payload.Files[k] = v
			}
		}
		for _, m := range workflow.SubmittedPayload.Files[key] {
			found := false
			for _, n := range input.Payload.Files[key] {
				if n.ID == m.ID {
					found = true
				}
			}
			if !found {
				input.Payload.Files[key] = append([]Media{m}, input.Payload.Files[key]...)
			}
		}
	}
	if err = validateCallPayload(r.Context(), tx, owner, workflow.Schema, &input.Payload, submit); err != nil {
		apiError(w, 422, err.Error())
		return
	}
	for _, field := range workflow.Schema.Fields {
		limit := field.Max
		if workflow.Status == "revision" && field.Key == workflow.RevisionKey {
			limit += 5
		}
		if len(input.Payload.Files[field.Key]) > limit {
			apiError(w, 422, "تعداد فایل‌ها بیش از حد مجاز است")
			return
		}
	}
	for _, f := range workflow.Schema.Fields {
		maximum := f.Max
		if workflow.Status == "revision" && f.Key == workflow.RevisionKey {
			maximum += 5
		}
		if len(input.Payload.Files[f.Key]) > maximum {
			apiError(w, 422, "تعداد فایل‌های ارسالی بیش از حد مجاز است")
			return
		}
	}
	if submit && workflow.Status == "revision" {
		for _, f := range workflow.Schema.Fields {
			if f.Key == workflow.RevisionKey && f.Type == "image" && len(input.Payload.Files[f.Key]) < len(workflow.SubmittedPayload.Files[f.Key])+min(2, f.Min) {
				apiError(w, 422, "تصاویر تکمیلی جدید را اضافه کنید")
				return
			}
		}
	}
	raw, _ := json.Marshal(input.Payload)
	version := workflow.Version + 1
	_, err = tx.Exec(r.Context(), `INSERT INTO job_application_drafts(call_id,profile_id,payload,version) VALUES($1,$2,$3,$4) ON CONFLICT(call_id,profile_id) DO UPDATE SET payload=EXCLUDED.payload,version=EXCLUDED.version,updated_at=now()`, id, owner, raw, version)
	if err != nil {
		a.failure(w, err)
		return
	}
	// References make an attached file impossible to delete while retained here.
	if _, err = tx.Exec(r.Context(), "DELETE FROM job_application_media WHERE call_id=$1 AND profile_id=$2", id, owner); err != nil {
		a.failure(w, err)
		return
	}
	for key, files := range input.Payload.Files {
		for _, file := range files {
			if _, err = tx.Exec(r.Context(), "INSERT INTO job_application_media(call_id,profile_id,media_id,field_key) VALUES($1,$2,$3,$4)", id, owner, file.ID, key); err != nil {
				a.failure(w, err)
				return
			}
		}
	}
	if submit {
		if workflow.Status == "revision" {
			var overdue bool
			if err = tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM application_requests WHERE application_id=(SELECT id FROM job_applications WHERE call_id=$1 AND profile_id=$2) AND completed_at IS NULL AND deadline<now() AND request_type<>'invite')", id, owner).Scan(&overdue); err != nil {
				a.failure(w, err)
				return
			}
			if overdue {
				apiError(w, 422, "مهلت تکمیل درخواست گذشته است")
				return
			}
		}
		var application int64
		err = tx.QueryRow(r.Context(), `INSERT INTO job_applications(call_id,profile_id,payload,version) VALUES($1,$2,$3,$4) ON CONFLICT(call_id,profile_id) DO UPDATE SET payload=EXCLUDED.payload,version=EXCLUDED.version,status='pending',revised=true RETURNING id`, id, owner, raw, version).Scan(&application)
		if err == nil {
			_, err = tx.Exec(r.Context(), "INSERT INTO job_application_events(application_id,kind,message,actor) VALUES($1,'submitted',$2,'شما')", application, map[bool]string{true: "موارد تکمیلی ارسال شد", false: "درخواست و نیازمندی‌ها دریافت شد"}[workflow.Status == "revision"])
		}
		if err != nil {
			a.failure(w, err)
			return
		}
		if _, err = tx.Exec(r.Context(), "UPDATE application_requests SET completed_at=now() WHERE application_id=$1 AND completed_at IS NULL AND request_type<>'invite'", application); err != nil {
			a.failure(w, err)
			return
		}
	}
	result, err := a.readWorkflow(r.Context(), tx, id, owner)
	if err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, result)
}
