package httpapi

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"castyar/backend/internal/membership"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

//go:embed project-catalog.json
var projectCatalog []byte

//go:embed iran-locations.json
var iranLocationsJSON []byte

var projectLocations = func() map[string]map[string]bool {
	var rows []struct {
		Name   string   `json:"name"`
		Cities []string `json:"cities"`
	}
	if err := json.Unmarshal(iranLocationsJSON, &rows); err != nil {
		panic(err)
	}
	result := make(map[string]map[string]bool)
	for _, row := range rows {
		result[row.Name] = make(map[string]bool)
		for _, city := range row.Cities {
			result[row.Name][city] = true
		}
	}
	return result
}()

type projectData struct {
	Type        string `json:"type"`
	Owner       string `json:"owner"`
	OwnerName   string `json:"ownerName"`
	RegNo       string `json:"regNo"`
	Members     string `json:"members"`
	Leader      string `json:"leader"`
	DocumentID  int64  `json:"documentId"`
	CoverID     int64  `json:"coverId"`
	Name        string `json:"name"`
	Summary     string `json:"summary"`
	Genre       string `json:"genre"`
	City        string `json:"city"`
	Province    string `json:"province"`
	Start       string `json:"start"`
	End         string `json:"end"`
	Description string `json:"desc"`
	Status      string `json:"status"`
}
type managedProject struct {
	projectData
	ID               int64     `json:"id"`
	Version          int64     `json:"version"`
	CreatedAt        time.Time `json:"createdAt"`
	CallCount        int       `json:"callCount"`
	ApplicationCount int       `json:"applicationCount"`
}
type submissionRule struct {
	On          bool   `json:"on"`
	Required    bool   `json:"required"`
	Duration    int    `json:"dur"`
	Count       int    `json:"count"`
	Words       int    `json:"words"`
	Brief       string `json:"brief"`
	Script      string `json:"script"`
	Orientation string `json:"orient"`
}
type castingData struct {
	ProjectID   int64                     `json:"projectId"`
	Role        string                    `json:"role"`
	Title       string                    `json:"title"`
	Description string                    `json:"desc"`
	Gender      string                    `json:"gender"`
	AgeMin      int                       `json:"ageMin"`
	AgeMax      int                       `json:"ageMax"`
	Looks       []string                  `json:"looks"`
	Skills      []string                  `json:"skills"`
	VoiceTone   []string                  `json:"voiceTone"`
	Language    string                    `json:"lang"`
	Cooperation string                    `json:"coop"`
	Fee         string                    `json:"fee"`
	Experience  string                    `json:"exp"`
	Topic       string                    `json:"topic"`
	Subs        map[string]submissionRule `json:"subs"`
	Deadline    string                    `json:"deadline"`
	Capacity    int                       `json:"capacity"`
	Visibility  string                    `json:"visibility"`
	AutoMessage string                    `json:"autoMsg"`
	Status      string                    `json:"status"`
}

const managedStatusSQL = `CASE WHEN j.casting_config->>'status'='draft' THEN 'draft' WHEN NOT j.published OR j.closes_on<(now() AT TIME ZONE 'Asia/Tehran')::date THEN 'closed' ELSE COALESCE(j.casting_config->>'status','closed') END`

type managedCall struct {
	ProjectName    string `json:"projectName"`
	ProjectCoverID int64  `json:"projectCoverId"`
	castingData
	ID               int64 `json:"id"`
	Version          int64 `json:"version"`
	DaysLeft         int   `json:"daysLeft"`
	Views            int64 `json:"views"`
	ApplicationCount int   `json:"applicationCount"`
}

func (a *Application) projectAccess(w http.ResponseWriter, r *http.Request) bool {
	var plan string
	if err := a.db.QueryRow(r.Context(), "SELECT castyar_effective_plan(plan,plan_expires_at) FROM profiles WHERE id=$1", userID(r)).Scan(&plan); err != nil {
		a.failure(w, err)
		return false
	}
	if !membership.For(plan).CanManageProjects {
		apiError(w, 403, "مدیریت پروژه و فراخوان به پلن طلایی فعال نیاز دارد")
		return false
	}
	return true
}
func (a *Application) projectConfiguration(w http.ResponseWriter, r *http.Request) {
	var data any
	_ = json.Unmarshal(projectCatalog, &data)
	writeJSON(w, 200, data)
}
func (a *Application) listProjects(w http.ResponseWriter, r *http.Request) {
	if !a.projectAccess(w, r) {
		return
	}
	page, size, err := sitePaging(r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	status := r.URL.Query().Get("status")
	if !oneOf(status, "", "all", "active", "draft", "archived") {
		apiError(w, 422, "Invalid project status")
		return
	}
	if status == "all" {
		status = ""
	}
	id, err := collectionID(r, "id")
	if err != nil {
		apiError(w, 422, err.Error())
		return
	}
	base := ` FROM projects p WHERE p.profile_id=$1 AND ($2='' OR p.data->>'status'=$2) AND ($3::bigint=0 OR p.id=$3) AND ($4='' OR p.data->>'name' ILIKE '%'||$4||'%')`
	args := []any{userID(r), status, id, siteSearch(r.URL.Query().Get("q"))}
	var total int
	if err = a.db.QueryRow(r.Context(), "SELECT count(*)"+base, args...).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	counts, err := a.collectionCounts(r.Context(), "SELECT COALESCE(data->>'status','draft'),count(*) FROM projects WHERE profile_id=$1 GROUP BY 1", userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	rows, err := a.db.Query(r.Context(), `SELECT p.id,p.data,p.version,p.created_at,(SELECT count(*) FROM job_calls j WHERE j.project_id=p.id),(SELECT count(*) FROM job_applications x JOIN job_calls j ON j.id=x.call_id WHERE j.project_id=p.id)`+base+` ORDER BY p.id DESC LIMIT $5 OFFSET $6`, append(args, size, (page-1)*size)...)
	if err != nil {
		a.failure(w, err)
		return
	}
	defer rows.Close()
	out := []managedProject{}
	for rows.Next() {
		var p managedProject
		var data []byte
		if err = rows.Scan(&p.ID, &data, &p.Version, &p.CreatedAt, &p.CallCount, &p.ApplicationCount); err != nil {
			a.failure(w, err)
			return
		}
		if err = json.Unmarshal(data, &p.projectData); err != nil {
			a.failure(w, err)
			return
		}
		out = append(out, p)
	}
	if err = rows.Err(); err != nil {
		a.failure(w, err)
		return
	}
	if chi.URLParam(r, "id") != "" {
		if len(out) == 0 {
			apiError(w, 404, "Project not found")
			return
		}
		writeJSON(w, 200, out[0])
		return
	}
	collectionResult(w, r, out, total, page, size, counts)
}
func validProject(p projectData) error {
	// Older projects did not store a province. Validate a supplied province and
	// city together without making those existing records unreadable.
	if p.Province != "" && !projectLocations[p.Province][p.City] {
		return errors.New("شهر انتخاب‌شده متعلق به استان انتخاب‌شده نیست")
	}
	var start, end time.Time
	for _, item := range []struct {
		value  string
		target *time.Time
	}{{p.Start, &start}, {p.End, &end}} {
		if item.value == "" {
			continue
		}
		value := strings.Map(func(r rune) rune {
			if r >= '۰' && r <= '۹' {
				return '0' + r - '۰'
			}
			if r >= '٠' && r <= '٩' {
				return '0' + r - '٠'
			}
			return r
		}, item.value)
		var y, m, d int
		if _, err := fmt.Sscanf(value, "%d/%d/%d", &y, &m, &d); err != nil || value != fmt.Sprintf("%04d/%02d/%02d", y, m, d) {
			return errors.New("تاریخ پروژه را از تقویم شمسی انتخاب کنید")
		}
		parsed, err := castingDeadline(value)
		if err != nil {
			return err
		}
		*item.target = parsed
	}
	if !start.IsZero() && !end.IsZero() && end.Before(start) {
		return errors.New("پایان پروژه نمی‌تواند قبل از شروع آن باشد")
	}
	if p.Type != "casting" || !oneOf(p.Owner, "personal", "group") || !oneOf(p.Status, "active", "draft", "archived") {
		return errors.New("نوع، مالکیت یا وضعیت پروژه نامعتبر است")
	}
	if utf8.RuneCountInString(strings.TrimSpace(p.Name)) < 2 || utf8.RuneCountInString(p.Name) > 160 || utf8.RuneCountInString(strings.TrimSpace(p.Summary)) < 6 || utf8.RuneCountInString(p.Summary) > 200 || strings.TrimSpace(p.OwnerName) == "" || strings.TrimSpace(p.City) == "" || strings.TrimSpace(p.Genre) == "" {
		return errors.New("نام، مالک، خلاصه (۶ تا ۲۰۰ نویسه)، شهر و گونه پروژه را تکمیل کنید")
	}
	for _, v := range []string{p.OwnerName, p.RegNo, p.Members, p.Leader, p.Genre, p.City, p.Province, p.Start, p.End} {
		if utf8.RuneCountInString(v) > 200 {
			return errors.New("اطلاعات پروژه بیش از حد طولانی است")
		}
	}
	if utf8.RuneCountInString(p.Description) > 8000 || p.DocumentID < 0 || p.CoverID < 0 {
		return errors.New("توضیحات یا مدرک پروژه نامعتبر است")
	}
	return nil
}
func oneOf(v string, values ...string) bool {
	for _, x := range values {
		if v == x {
			return true
		}
	}
	return false
}
func (a *Application) saveProject(w http.ResponseWriter, r *http.Request) {
	if !a.projectAccess(w, r) {
		return
	}
	var in struct {
		Data    projectData `json:"data"`
		Version int64       `json:"version"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Lock membership so an expiry/plan edit cannot race the write.
	var allowed bool
	if err = tx.QueryRow(r.Context(), "SELECT castyar_effective_plan(plan,plan_expires_at)='gold' FROM profiles WHERE id=$1 FOR UPDATE", userID(r)).Scan(&allowed); err != nil {
		a.failure(w, err)
		return
	}
	if !allowed {
		apiError(w, 403, "پلن طلایی فعال لازم است")
		return
	}
	// Resolve the selected owner from records belonging to the authenticated
	// creator. Neither a browser-supplied name nor another group's ID is trusted.
	switch in.Data.Owner {
	case "personal":
		account, err := readAccount(r.Context(), tx, userID(r))
		if err != nil {
			a.failure(w, err)
			return
		}
		in.Data.OwnerName = strings.TrimSpace(account.First + " " + account.Last)
	case "group":
		err := tx.QueryRow(r.Context(), "SELECT name FROM art_groups WHERE profile_id=$1 FOR SHARE", userID(r)).Scan(&in.Data.OwnerName)
		if errors.Is(err, pgx.ErrNoRows) {
			apiError(w, 422, "برای ثبت پروژه به نام گروه، ابتدا گروه هنری خود را ثبت کنید.")
			return
		}
		if err != nil {
			a.failure(w, err)
			return
		}
	default:
		apiError(w, 422, "پروژه فقط به نام خودتان یا گروه هنری ثبت‌شده شما قابل ثبت است.")
		return
	}
	in.Data.RegNo, in.Data.Members, in.Data.Leader, in.Data.DocumentID = "", "", "", 0
	if err := validProject(in.Data); err != nil {
		apiError(w, 422, err.Error())
		return
	}
	if in.Data.DocumentID > 0 {
		var ok bool
		if err = tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM media WHERE id=$1 AND profile_id=$2 AND content_type IN ('application/pdf','image/png','image/jpeg'))", in.Data.DocumentID, userID(r)).Scan(&ok); err != nil {
			a.failure(w, err)
			return
		}
		if !ok {
			apiError(w, 422, "مدرک پروژه متعلق به این حساب نیست")
			return
		}
	}
	if in.Data.CoverID > 0 {
		var ok bool
		if err = tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM media WHERE id=$1 AND profile_id=$2 AND content_type IN ('image/png','image/jpeg'))", in.Data.CoverID, userID(r)).Scan(&ok); err != nil {
			a.failure(w, err)
			return
		}
		if !ok {
			apiError(w, 422, "کاور پروژه متعلق به این حساب نیست یا تصویر معتبر ندارد")
			return
		}
	}
	raw, _ := json.Marshal(in.Data)
	var id, version int64
	if r.Method == http.MethodPost {
		err = tx.QueryRow(r.Context(), "INSERT INTO projects(profile_id,data) VALUES($1,$2) RETURNING id,version", userID(r), raw).Scan(&id, &version)
	} else {
		id, _ = strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
		err = tx.QueryRow(r.Context(), "UPDATE projects SET data=$3,version=version+1,updated_at=now() WHERE id=$1 AND profile_id=$2 AND version=$4 RETURNING version", id, userID(r), raw, in.Version).Scan(&version)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 409, "پروژه پیدا نشد یا هم‌زمان تغییر کرده است")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	_, err = tx.Exec(r.Context(), "SELECT castyar_notify($1,$2,$3,'clapperboard',$4,NULL)", userID(r), "پروژه ذخیره شد", in.Data.Name, fmt.Sprintf("/projects/%d", id))
	if err != nil {
		a.failure(w, err)
		return
	}
	// Archived projects immediately stop receiving applications.
	if in.Data.Status != "active" {
		_, err = tx.Exec(r.Context(), "UPDATE job_calls SET published=false WHERE project_id=$1", id)
		if err != nil {
			a.failure(w, err)
			return
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"id": id, "version": version})
}

var roleGroups = map[string]string{"actor": "acting", "voice": "voice", "model": "acting", "dancer": "movement", "singer": "music", "stunt": "acting", "host": "voice", "writer": "writing", "director": "directing", "ad": "directing", "dop": "image", "editor": "editing", "sound": "sound", "composer": "music", "makeup": "makeup", "costume": "costume", "set": "scene", "photo": "photo"}

// Dates entered by the Persian UI are converted on the server, never trusted as
// a browser-calculated publication/expiry decision.
func castingDeadline(value string) (time.Time, error) {
	value = strings.Map(func(r rune) rune {
		if r >= '۰' && r <= '۹' {
			return '0' + r - '۰'
		}
		if r >= '٠' && r <= '٩' {
			return '0' + r - '٠'
		}
		return r
	}, strings.TrimSpace(value))
	zone, _ := time.LoadLocation("Asia/Tehran")
	if t, e := time.ParseInLocation("2006-01-02", value, zone); e == nil {
		return t, nil
	}
	var y, m, d int
	if _, e := fmt.Sscanf(value, "%d/%d/%d", &y, &m, &d); e != nil || y < 1300 || y > 1600 || m < 1 || m > 12 || d < 1 || d > 31 {
		return time.Time{}, errors.New("تاریخ باید به شکل ۱۴۰۵/۰۹/۰۱ یا YYYY-MM-DD باشد")
	}
	// Find Nowruz using the same Borkowski year calculation as the account calendar.
	start := time.Date(y+621, time.March, 19, 0, 0, 0, 0, zone)
	for persianYear(start) < y {
		start = start.AddDate(0, 0, 1)
	}
	offset := (m - 1) * 31
	if m > 6 {
		offset = 186 + (m-7)*30
	}
	t := start.AddDate(0, 0, offset+d-1)
	maxDay := 31
	if m > 6 {
		maxDay = 30
	}
	if m == 12 && persianYear(t.AddDate(0, 0, 30-d)) != y {
		maxDay = 29
	}
	if d > maxDay {
		return time.Time{}, errors.New("روز تاریخ معتبر نیست")
	}
	return t, nil
}
func validateCasting(c castingData) (callSchema, time.Time, error) {
	fail := func(s string) (callSchema, time.Time, error) { return callSchema{}, time.Time{}, errors.New(s) }
	if _, ok := roleGroups[c.Role]; !ok {
		return fail("نقش نامعتبر است")
	}
	if c.ProjectID < 1 || utf8.RuneCountInString(strings.TrimSpace(c.Title)) < 3 || utf8.RuneCountInString(c.Title) > 240 || utf8.RuneCountInString(strings.TrimSpace(c.Description)) < 6 || utf8.RuneCountInString(c.Description) > 8000 {
		return fail("عنوان و توضیح فراخوان را کامل کنید")
	}
	if !oneOf(c.Gender, "زن", "مرد", "فرقی ندارد") || c.AgeMin < 0 || c.AgeMax < c.AgeMin || c.AgeMax > 120 || c.Capacity < 1 || c.Capacity > 10000 || !oneOf(c.Visibility, "public", "link", "invite") || !oneOf(c.Status, "open", "closed", "draft") {
		return fail("سن، ظرفیت یا تنظیمات انتشار نامعتبر است")
	}
	if len(c.Subs) > 6 || utf8.RuneCountInString(c.AutoMessage) > 2000 {
		return fail("نیازمندی‌ها نامعتبر است")
	}
	for _, list := range [][]string{c.Looks, c.Skills, c.VoiceTone} {
		if len(list) > 30 {
			return fail("تعداد ویژگی‌ها بیش از حد مجاز است")
		}
		for _, v := range list {
			if utf8.RuneCountInString(v) > 100 {
				return fail("ویژگی نامعتبر است")
			}
		}
	}
	for _, v := range []string{c.Language, c.Cooperation, c.Fee, c.Experience, c.Topic} {
		if utf8.RuneCountInString(v) > 300 {
			return fail("متن تنظیمات بیش از حد طولانی است")
		}
	}
	schema := callSchema{Fields: []callField{}, Note: c.AutoMessage}
	for _, k := range []string{"video", "audio", "text", "image", "file", "link"} {
		s, ok := c.Subs[k]
		if !ok || !s.On {
			continue
		}
		if utf8.RuneCountInString(s.Brief) > 2000 || utf8.RuneCountInString(s.Script) > 5000 {
			return fail("راهنمای ارسالی بیش از حد طولانی است")
		}
		maxCount := 1
		if k == "image" {
			maxCount = s.Count
			if maxCount < 1 || maxCount > 10 {
				return fail("تعداد عکس باید بین ۱ و ۱۰ باشد")
			}
		}
		if (k == "video" || k == "audio") && (s.Duration < 1 || s.Duration > 1800) {
			return fail("مدت رسانه نامعتبر است")
		}
		if k == "text" && (s.Words < 1 || s.Words > 2000) {
			return fail("تعداد کلمات نامعتبر است")
		}
		minimum := 0
		if s.Required {
			minimum = maxCount
		}
		schema.Fields = append(schema.Fields, callField{Key: k, Title: map[string]string{"video": "اتود ویدیویی", "audio": "فایل صوتی", "text": "متن", "image": "عکس", "file": "رزومه", "link": "لینک نمونه‌کار"}[k], Type: k, Hint: strings.TrimSpace(s.Brief + "\n" + s.Script), Min: minimum, Max: maxCount, MaxWords: s.Words, MaxDuration: s.Duration})
	}
	for k := range c.Subs {
		if !oneOf(k, "video", "audio", "text", "image", "file", "link") {
			return fail("نوع ارسالی نامعتبر است")
		}
	}
	if len(schema.Fields) == 0 {
		return fail("حداقل یک نوع ارسالی انتخاب کنید")
	}
	deadline, err := castingDeadline(c.Deadline)
	if err != nil {
		return callSchema{}, time.Time{}, err
	}
	if deadline.Before(time.Now().Add(-24*time.Hour)) || deadline.After(time.Now().AddDate(2, 0, 0)) {
		return fail("مهلت باید از امروز تا دو سال آینده باشد")
	}
	return schema, deadline, nil
}
func (a *Application) listManagedCalls(w http.ResponseWriter, r *http.Request) {
	if !a.projectAccess(w, r) {
		return
	}
	page, size, err := sitePaging(r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	status := r.URL.Query().Get("status")
	if !oneOf(status, "", "all", "open", "closed", "draft") {
		apiError(w, 422, "Invalid call status")
		return
	}
	if status == "all" {
		status = ""
	}
	id, err := collectionID(r, "id")
	if err != nil {
		apiError(w, 422, err.Error())
		return
	}
	project, err := collectionID(r, "project")
	if err != nil {
		apiError(w, 422, err.Error())
		return
	}
	base := ` FROM job_calls j JOIN projects p ON p.id=j.project_id WHERE p.profile_id=$1 AND ($2='' OR (` + managedStatusSQL + `)=$2) AND ($3::bigint=0 OR j.id=$3) AND ($4::bigint=0 OR p.id=$4) AND ($5='' OR j.title ILIKE '%'||$5||'%')`
	if r.URL.Query().Get("invitable") == "true" {
		base += ` AND p.data->>'status'='active' AND p.data->>'type'='casting' AND (` + managedStatusSQL + `)='open'`
	}
	args := []any{userID(r), status, id, project, siteSearch(r.URL.Query().Get("q"))}
	var total int
	if err = a.db.QueryRow(r.Context(), "SELECT count(*)"+base, args...).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	counts, err := a.collectionCounts(r.Context(), `SELECT `+managedStatusSQL+`,count(*) FROM job_calls j JOIN projects p ON p.id=j.project_id WHERE p.profile_id=$1 GROUP BY 1`, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	rows, err := a.db.Query(r.Context(), `SELECT j.id,j.casting_config,j.version,GREATEST(0,j.closes_on-(now() AT TIME ZONE 'Asia/Tehran')::date+1),j.views,(SELECT count(*) FROM job_applications x WHERE x.call_id=j.id),j.published,COALESCE(p.data->>'name',''),COALESCE((p.data->>'coverId')::bigint,0)`+base+` ORDER BY j.id DESC LIMIT $6 OFFSET $7`, append(args, size, (page-1)*size)...)
	if err != nil {
		a.failure(w, err)
		return
	}
	defer rows.Close()
	out := []managedCall{}
	for rows.Next() {
		var c managedCall
		var raw []byte
		var pub bool
		if err = rows.Scan(&c.ID, &raw, &c.Version, &c.DaysLeft, &c.Views, &c.ApplicationCount, &pub, &c.ProjectName, &c.ProjectCoverID); err != nil {
			a.failure(w, err)
			return
		}
		if err = json.Unmarshal(raw, &c.castingData); err != nil {
			a.failure(w, err)
			return
		}
		if c.Status != "draft" && (!pub || c.DaysLeft == 0) {
			c.Status = "closed"
		}
		out = append(out, c)
	}
	if err = rows.Err(); err != nil {
		a.failure(w, err)
		return
	}
	if chi.URLParam(r, "id") != "" {
		if len(out) == 0 {
			apiError(w, 404, "Call not found")
			return
		}
		writeJSON(w, 200, out[0])
		return
	}
	collectionResult(w, r, out, total, page, size, counts)
}
func (a *Application) saveManagedCall(w http.ResponseWriter, r *http.Request) {
	if !a.projectAccess(w, r) {
		return
	}
	var in struct {
		Data    castingData `json:"data"`
		Version int64       `json:"version"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	schema, deadline, err := validateCasting(in.Data)
	if err != nil {
		apiError(w, 422, err.Error())
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var p projectData
	var raw []byte
	var plan string
	err = tx.QueryRow(r.Context(), `SELECT p.data,castyar_effective_plan(u.plan,u.plan_expires_at) FROM projects p JOIN profiles u ON u.id=p.profile_id WHERE p.id=$1 AND p.profile_id=$2 FOR UPDATE OF p,u`, in.Data.ProjectID, userID(r)).Scan(&raw, &plan)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "پروژه پیدا نشد")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if plan != "gold" {
		apiError(w, 403, "پلن طلایی فعال لازم است")
		return
	}
	if err = json.Unmarshal(raw, &p); err != nil {
		a.failure(w, err)
		return
	}
	if p.Type != "casting" || p.Status != "active" {
		apiError(w, 422, "ساخت فراخوان برای این پروژه فعال نیست")
		return
	}
	raw, _ = json.Marshal(in.Data)
	schemaRaw, _ := json.Marshal(schema)
	gender := map[string]string{"زن": "female", "مرد": "male", "فرقی ندارد": "any"}[in.Data.Gender]
	experience := "beginner"
	if in.Data.Experience != "فرقی ندارد" && in.Data.Experience != "" {
		experience = "experienced"
	}
	published := in.Data.Status == "open"
	var id, version int64
	args := []any{in.Data.Title, roleGroups[in.Data.Role], p.City, gender, experience, deadline.Format("2006-01-02"), p.OwnerName, in.Data.Description, p.Name, schemaRaw, in.Data.ProjectID, in.Data.Role, raw, in.Data.Visibility, published}
	if r.Method == http.MethodPost {
		err = tx.QueryRow(r.Context(), `INSERT INTO job_calls(title,group_key,city,gender,experience,closes_on,organizer,description,project_name,application_schema,project_id,casting_role,casting_config,visibility,published,call_type,image_path) VALUES($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,$13,$14,$15,'job','/images/jobs/call-01.webp') RETURNING id,version`, args...).Scan(&id, &version)
	} else {
		id, _ = strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
		args = append(args, id, in.Version, userID(r))
		err = tx.QueryRow(r.Context(), `UPDATE job_calls j SET title=$1,group_key=$2,city=$3,gender=$4,experience=$5,closes_on=$6::date,organizer=$7,description=$8,project_name=$9,application_schema=$10,project_id=$11,casting_role=$12,casting_config=$13,visibility=$14,published=$15,version=version+1,updated_at=now() WHERE j.id=$16 AND j.version=$17 AND j.project_id IN(SELECT id FROM projects WHERE profile_id=$18) AND NOT EXISTS(SELECT 1 FROM job_applications WHERE call_id=j.id) RETURNING version`, args...).Scan(&version)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 409, "فراخوان تغییر کرده یا درخواست دریافت کرده است؛ ویرایش ساختار آن ممکن نیست")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if _, err = tx.Exec(r.Context(), "DELETE FROM job_call_age_groups WHERE call_id=$1", id); err != nil {
		a.failure(w, err)
		return
	}
	for _, band := range []struct {
		key    string
		lo, hi int
	}{{"child", 0, 12}, {"teen", 13, 17}, {"young", 18, 35}, {"middle", 36, 59}, {"senior", 60, 120}} {
		if in.Data.AgeMin <= band.hi && in.Data.AgeMax >= band.lo {
			if _, err = tx.Exec(r.Context(), "INSERT INTO job_call_age_groups(call_id,age_group) VALUES($1,$2)", id, band.key); err != nil {
				a.failure(w, err)
				return
			}
		}
	}
	if _, err = tx.Exec(r.Context(), "SELECT castyar_notify($1,'فراخوان ذخیره شد',$2,'megaphone',$3,NULL)", userID(r), in.Data.Title, fmt.Sprintf("/calls/%d", id)); err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"id": id, "version": version})
}

func managedCallAccess(ctx context.Context, q queryer, call, owner int64) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles u ON u.id=p.profile_id WHERE j.id=$1 AND p.profile_id=$2 AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold')`, call, owner).Scan(&ok)
	return ok, err
}

func (a *Application) changeCallStatus(w http.ResponseWriter, r *http.Request) {
	id, ok := jobID(w, r)
	if !ok {
		return
	}
	var in struct {
		Status  string `json:"status"`
		Version int64  `json:"version"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if !oneOf(in.Status, "open", "closed") {
		apiError(w, 422, "وضعیت فراخوان نامعتبر است")
		return
	}
	var version int64
	err := a.db.QueryRow(r.Context(), `UPDATE job_calls j SET published=($3='open'),casting_config=jsonb_set(casting_config,'{status}',to_jsonb($3::text)),version=j.version+1 WHERE j.id=$1 AND j.version=$4 AND EXISTS(SELECT 1 FROM projects p JOIN profiles u ON u.id=p.profile_id WHERE p.id=j.project_id AND p.profile_id=$2 AND p.data->>'status'='active' AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold') AND ($3='closed' OR closes_on>=(now() AT TIME ZONE 'Asia/Tehran')::date) RETURNING version`, id, userID(r), in.Status, in.Version).Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 409, "فراخوان تغییر کرده، مهلت گذشته یا دسترسی غیرفعال است")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"version": version})
}
