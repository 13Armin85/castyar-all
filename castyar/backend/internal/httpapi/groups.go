package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"castyar/backend/internal/membership"
	"github.com/jackc/pgx/v5"
)

var groupTopics = []string{"تئاتر", "موسیقی", "نمایش خیابانی", "رقص و حرکات موزون", "فیلم کوتاه", "عروسکی", "نقالی و نمایش سنتی", "کمدی و استندآپ"}

type groupMember struct {
	Name      string `json:"name"`
	PID       string `json:"pid"`
	ProfileID int64  `json:"profileId"`
}
type artGroup struct {
	Name      string        `json:"name"`
	Year      int           `json:"year"`
	Topic     string        `json:"topic"`
	City      string        `json:"city"`
	Instagram string        `json:"instagram"`
	Travel    bool          `json:"travel"`
	Cover     []Media       `json:"cover"`
	Images    []Media       `json:"images"`
	Videos    []Media       `json:"videos"`
	Members   []groupMember `json:"members"`
	Agreed    bool          `json:"agreed"`
	Status    string        `json:"status"`
	Version   int64         `json:"version"`
}

func validateArtGroup(g artGroup, year int) error {
	if strings.TrimSpace(g.Name) == "" || utf8.RuneCountInString(g.Name) > 80 || g.Year < 1300 || g.Year > year || strings.TrimSpace(g.City) == "" || utf8.RuneCountInString(g.City) > 200 || utf8.RuneCountInString(g.Instagram) > 200 || !g.Agreed {
		return errors.New("اطلاعات گروه و پذیرش قوانین لازم است")
	}
	valid := false
	for _, topic := range groupTopics {
		if topic == g.Topic {
			valid = true
		}
	}
	if !valid {
		return errors.New("موضوع گروه معتبر نیست")
	}
	if len(g.Cover) != 1 || len(g.Images) < 1 || len(g.Images) > 20 || len(g.Videos) > 10 || len(g.Members) > 49 {
		return errors.New("سقف فایل‌ها یا اعضای گروه رعایت نشده است")
	}
	for _, m := range g.Members {
		if !handlePattern.MatchString(normalizeHandle(m.PID)) || m.ProfileID < 1 {
			return errors.New("هر عضو باید با آیدی معتبر کست‌یار انتخاب و تأیید شود")
		}
	}
	return nil
}

func readArtGroup(ctx context.Context, q queryer, owner int64) (*artGroup, error) {
	g := &artGroup{Cover: []Media{}, Images: []Media{}, Videos: []Media{}, Members: []groupMember{}}
	err := q.QueryRow(ctx, "SELECT name,year,topic,city,instagram,travel,status,version FROM art_groups WHERE profile_id=$1", owner).Scan(&g.Name, &g.Year, &g.Topic, &g.City, &g.Instagram, &g.Travel, &g.Status, &g.Version)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	rows, err := q.Query(ctx, `SELECT COALESCE((SELECT NULLIF(vp.display_name,'') FROM site_publication vp WHERE vp.profile_id=p.id),NULLIF(btrim(a.first_name || ' ' || a.last_name),''),m.name),COALESCE(p.handle,m.pid),COALESCE(m.member_profile_id,0) FROM art_group_members m LEFT JOIN profiles p ON p.id=m.member_profile_id LEFT JOIN profile_accounts a ON a.profile_id=p.id WHERE m.profile_id=$1 ORDER BY m.position`, owner)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var m groupMember
		if err = rows.Scan(&m.Name, &m.PID, &m.ProfileID); err != nil {
			rows.Close()
			return nil, err
		}
		g.Members = append(g.Members, m)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	rows, err = q.Query(ctx, "SELECT a.kind,m.id,m.name FROM art_group_media a JOIN media m ON m.id=a.media_id AND m.profile_id=a.profile_id WHERE a.profile_id=$1 ORDER BY a.kind,a.position", owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var m Media
		if err = rows.Scan(&kind, &m.ID, &m.Name); err != nil {
			return nil, err
		}
		m.URL = fmt.Sprintf("/api/v1/media/%d", m.ID)
		m.Done = true
		switch kind {
		case "cover":
			g.Cover = append(g.Cover, m)
		case "images":
			g.Images = append(g.Images, m)
		case "videos":
			g.Videos = append(g.Videos, m)
		}
	}
	return g, rows.Err()
}

func (a *Application) getArtGroup(w http.ResponseWriter, r *http.Request) {
	tx, err := a.db.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	g, err := readArtGroup(r.Context(), tx, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, g)
}

func (a *Application) saveArtGroup(w http.ResponseWriter, r *http.Request) {
	var g artGroup
	if !decodeJSON(w, r, &g) {
		return
	}
	if err := validateArtGroup(g, persianYear(time.Now())); err != nil {
		apiError(w, 422, err.Error())
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	owner := userID(r)
	var plan string
	if err = tx.QueryRow(r.Context(), "SELECT castyar_effective_plan(plan,plan_expires_at) FROM profiles WHERE id=$1 FOR NO KEY UPDATE", owner).Scan(&plan); err != nil {
		a.failure(w, err)
		return
	}
	if !membership.For(plan).CanManageGroups {
		apiError(w, 403, "برای مدیریت گروه هنری پلن نقره‌ای یا طلایی فعال لازم است")
		return
	}
	var version int64
	err = tx.QueryRow(r.Context(), "SELECT version FROM art_groups WHERE profile_id=$1", owner).Scan(&version)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		a.failure(w, err)
		return
	}
	if g.Version != version {
		apiError(w, 409, "اطلاعات گروه تغییر کرده است؛ صفحه را تازه کنید")
		return
	}
	// Resolve within this transaction; never trust a name entered by the browser.
	// Store the stable profile key so later handle changes cannot reassign a member.
	if err = resolveGroupMembers(r.Context(), tx, owner, g.Members); err != nil {
		var invalid *invalidGroupMember
		if errors.As(err, &invalid) {
			apiError(w, 422, invalid.Error())
		} else {
			a.failure(w, err)
		}
		return
	}
	imageIDs, videoIDs := []int64{}, []int64{}
	uniqueImages := map[int64]bool{}
	for kind, items := range map[string][]Media{"cover": g.Cover, "images": g.Images, "videos": g.Videos} {
		seen := map[int64]bool{}
		for _, m := range items {
			if seen[m.ID] {
				apiError(w, 422, "فایل تکراری است")
				return
			}
			seen[m.ID] = true
			if !m.Done || m.ID < 1 || m.URL != fmt.Sprintf("/api/v1/media/%d", m.ID) {
				apiError(w, 422, "فایل باید ابتدا بارگذاری شود")
				return
			}
			if kind == "videos" {
				videoIDs = append(videoIDs, m.ID)
			} else if !uniqueImages[m.ID] {
				uniqueImages[m.ID] = true
				imageIDs = append(imageIDs, m.ID)
			}
		}
	}
	var mediaCount int
	if err = tx.QueryRow(r.Context(), `SELECT count(*) FROM media WHERE profile_id=$1 AND ((kind='images' AND id=ANY($2::bigint[])) OR (kind='videos' AND id=ANY($3::bigint[])))`, owner, imageIDs, videoIDs).Scan(&mediaCount); err != nil {
		a.failure(w, err)
		return
	}
	if mediaCount != len(imageIDs)+len(videoIDs) {
		apiError(w, 422, "فایل معتبر یا متعلق به حساب شما نیست")
		return
	}
	err = tx.QueryRow(r.Context(), `INSERT INTO art_groups(profile_id,name,year,topic,city,instagram,travel) VALUES($1,$2,$3,$4,$5,$6,$7)
 ON CONFLICT(profile_id) DO UPDATE SET name=EXCLUDED.name,year=EXCLUDED.year,topic=EXCLUDED.topic,city=EXCLUDED.city,instagram=EXCLUDED.instagram,travel=EXCLUDED.travel,status='review',version=art_groups.version+1,updated_at=now() RETURNING version`, owner, strings.TrimSpace(g.Name), g.Year, g.Topic, g.City, g.Instagram, g.Travel).Scan(&g.Version)
	if err != nil {
		a.failure(w, err)
		return
	}
	for _, sql := range []string{"DELETE FROM art_group_members WHERE profile_id=$1", "DELETE FROM art_group_media WHERE profile_id=$1"} {
		if _, err = tx.Exec(r.Context(), sql, owner); err != nil {
			a.failure(w, err)
			return
		}
	}
	for i, m := range g.Members {
		if _, err = tx.Exec(r.Context(), "INSERT INTO art_group_members(profile_id,position,name,pid,member_profile_id) VALUES($1,$2,$3,$4,$5)", owner, i, m.Name, m.PID, m.ProfileID); err != nil {
			a.failure(w, err)
			return
		}
	}
	for kind, items := range map[string][]Media{"cover": g.Cover, "images": g.Images, "videos": g.Videos} {
		for i, m := range items {
			if _, err = tx.Exec(r.Context(), "INSERT INTO art_group_media(profile_id,media_id,kind,position) VALUES($1,$2,$3,$4)", owner, m.ID, kind, i); err != nil {
				a.failure(w, err)
				return
			}
		}
	}
	if _, err = tx.Exec(r.Context(), "INSERT INTO account_events(profile_id,title,description,icon) VALUES($1,$2,$3,'users-round')", owner, "ثبت گروه هنری", g.Name+"؛ در انتظار بررسی کارشناسان"); err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	g.Status = "review"
	g.Agreed = false
	writeJSON(w, 200, g)
}

func (a *Application) accountHistory(w http.ResponseWriter, r *http.Request) {
	page, size, err := sitePaging(r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	base := ` FROM (
 SELECT id,title,description,icon,created_at FROM account_events WHERE profile_id=$1
 UNION ALL SELECT -id,'ثبت تخصص',group_key,'sparkles',created_at FROM specialties WHERE profile_id=$1
 UNION ALL SELECT 0,'اتمام اعتبار پلن','امکانات پولی تا تمدید پلن غیرفعال است. اطلاعات قبلی شما حفظ شده است.','lock',plan_expires_at FROM profiles WHERE id=$1 AND plan <> 'free' AND plan_expires_at <= now()
 ) e `
	var total int
	if err = a.db.QueryRow(r.Context(), "SELECT count(*)"+base, userID(r)).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	rows, err := a.db.Query(r.Context(), "SELECT id,title,description,icon,created_at"+base+" ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3", userID(r), size, (page-1)*size)
	if err != nil {
		a.failure(w, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id int64
		var title, description, icon string
		var at time.Time
		if err = rows.Scan(&id, &title, &description, &icon, &at); err != nil {
			a.failure(w, err)
			return
		}
		items = append(items, map[string]any{"id": id, "title": title, "description": description, "icon": icon, "createdAt": at})
	}
	if err = rows.Err(); err != nil {
		a.failure(w, err)
		return
	}
	collectionResult(w, r, items, total, page, size, nil)
}

func (a *Application) dashboard(w http.ResponseWriter, r *http.Request) {
	type stats struct {
		Invitations  int `json:"invitations"`
		Applications int `json:"applications"`
		Received     int `json:"received"`
	}
	var result stats
	key := fmt.Sprintf("castyar:dashboard:v3:%d", userID(r))
	// Only display counters are cached. Membership and ownership checks always
	// use PostgreSQL. Redis failure falls back to the authoritative query.
	if a.cache != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 100*time.Millisecond)
		raw, err := a.cache.Get(ctx, key).Bytes()
		cancel()
		if err == nil && json.Unmarshal(raw, &result) == nil {
			writeJSON(w, 200, result)
			return
		}
	}
	err := a.db.QueryRow(r.Context(), `SELECT (SELECT count(*) FROM job_invitations i JOIN job_calls j ON j.id=i.call_id WHERE i.profile_id=$1 AND NOT j.is_sample),(SELECT count(*) FROM job_applications a JOIN job_calls j ON j.id=a.call_id WHERE a.profile_id=$1 AND NOT j.is_sample),(SELECT count(*) FROM job_applications a JOIN job_calls j ON j.id=a.call_id JOIN projects p ON p.id=j.project_id WHERE p.profile_id=$1)`, userID(r)).Scan(&result.Invitations, &result.Applications, &result.Received)
	if err != nil {
		a.failure(w, err)
		return
	}
	if a.cache != nil {
		raw, _ := json.Marshal(result)
		ctx, cancel := context.WithTimeout(r.Context(), 100*time.Millisecond)
		_ = a.cache.Set(ctx, key, raw, 15*time.Second).Err()
		cancel()
	}
	writeJSON(w, 200, result)
}
