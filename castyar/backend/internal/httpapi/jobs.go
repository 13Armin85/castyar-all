package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"castyar/backend/internal/catalog"
	"castyar/backend/internal/membership"
	"github.com/jackc/pgx/v5"
)

type jobOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

var jobTypes = []jobOption{{"job", "موقعیت شغلی"}, {"invitation", "دعوت"}, {"competition", "مسابقه"}, {"experience", "کسب تجربه"}}
var jobAges = []jobOption{{"child", "کودک"}, {"teen", "نوجوان"}, {"young", "جوان"}, {"middle", "میانسال"}, {"senior", "مسن"}}
var jobExperience = []jobOption{{"experienced", "با تجربه"}, {"beginner", "بدون تجربه"}}
var jobGenders = []jobOption{{"male", "مرد"}, {"female", "زن"}}

type jobFilters struct {
	Group      string `json:"group"`
	Type       string `json:"type"`
	City       string `json:"city"`
	Gender     string `json:"gender"`
	Age        string `json:"age"`
	Experience string `json:"experience"`
}
type jobPersonal struct {
	jobFilters
	Groups     []string `json:"groups"`
	Incomplete bool     `json:"incomplete"`
}
type jobCall struct {
	Attendance        bool     `json:"attendance"`
	ID                int64    `json:"id"`
	Title             string   `json:"title"`
	Group             string   `json:"group"`
	Type              string   `json:"type"`
	City              string   `json:"city"`
	Gender            string   `json:"gender"`
	Ages              []string `json:"ages"`
	Experience        string   `json:"experience"`
	Image             string   `json:"image"`
	RemainingDays     int      `json:"remainingDays"`
	ClosesOn          string   `json:"closesOn"`
	Sample            bool     `json:"sample"`
	Recommended       bool     `json:"recommended"`
	Invited           bool     `json:"invited"`
	ApplicationStatus string   `json:"applicationStatus"`
}

func validJobOption(options []jobOption, value string) bool {
	if value == "" {
		return true
	}
	for _, o := range options {
		if o.Value == value {
			return true
		}
	}
	return false
}
func canonicalJobGroup(group string) string {
	switch group {
	case "camera":
		return "image"
	case "manager":
		return "talent_agent"
	}
	return group
}

// A user's actual account and submitted specialties determine matching.
// Missing profile fields stay unconstrained; we never invent a city, age or gender.
func personalJobFilters(ctx context.Context, q queryer, owner int64, now time.Time) (jobPersonal, error) {
	p := jobPersonal{Groups: []string{}}
	account, err := readAccount(ctx, q, owner)
	if err != nil {
		return p, err
	}
	p.City = account.City
	p.Gender = account.Gender
	if account.Birth != nil {
		p.Age = ageBand(persianYear(now) - account.Birth.Y)
	}
	cat, err := readCatalog(ctx, q, owner)
	if err != nil {
		return p, err
	}
	add := func(g string) {
		g = canonicalJobGroup(g)
		if catalog.FindGroup(g) != nil && !catalog.Contains(p.Groups, g) {
			p.Groups = append(p.Groups, g)
		}
	}
	if cat != nil {
		if cat.GroupID != "" {
			add(cat.GroupID)
		}
		if len(p.Groups) == 0 {
			if typ := catalog.FindType(cat.TypeID); typ != nil {
				for _, g := range catalog.Groups {
					if g.ProfileTypeSlug == typ.Slug {
						add(g.ID)
					}
				}
			}
		}
		if p.City == "" {
			var city string
			_ = json.Unmarshal(cat.Fields["residence_city"], &city)
			if typ := catalog.FindType(cat.TypeID); typ != nil {
				for _, f := range typ.Fields {
					if f.Key == "residence_city" && f.Options != nil {
						for _, o := range f.Options.Items {
							if o.Value == city && city != "abroad" && city != "nationwide" {
								p.City = o.Label
							}
						}
					}
				}
			}
		}
	}
	rows, err := q.Query(ctx, "SELECT group_key,experience FROM specialties WHERE profile_id=$1 AND status='submitted' ORDER BY id", owner)
	if err != nil {
		return p, err
	}
	defer rows.Close()
	for rows.Next() {
		var g, e string
		if err = rows.Scan(&g, &e); err != nil {
			return p, err
		}
		add(g)
		if e == "experienced" {
			p.Experience = "experienced"
		} else if e == "interested" && p.Experience == "" {
			p.Experience = "beginner"
		}
	}
	if err = rows.Err(); err != nil {
		return p, err
	}
	if len(p.Groups) == 1 {
		p.Group = p.Groups[0]
	}
	p.Incomplete = len(p.Groups) == 0 || p.City == "" || p.Gender == "" || p.Age == ""
	return p, nil
}
func ageBand(age int) string {
	if age < 0 || age > 150 {
		return ""
	}
	switch {
	case age < 13:
		return "child"
	case age < 18:
		return "teen"
	case age < 36:
		return "young"
	case age < 60:
		return "middle"
	default:
		return "senior"
	}
}

// Match the Jalali year used by the existing frontend calendar, including Nowruz.
func persianYear(now time.Time) int {
	zone, err := time.LoadLocation("Asia/Tehran")
	if err == nil {
		now = now.In(zone)
	}
	y := now.Year() - 621
	gy := y + 621
	leapJ, jp, jump := -14, -61, 0
	breaks := []int{9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178}
	for _, jm := range breaks {
		jump = jm - jp
		if y < jm {
			break
		}
		leapJ += jump/33*8 + (jump%33)/4
		jp = jm
	}
	n := y - jp
	leapJ += n/33*8 + ((n%33)+3)/4
	if jump%33 == 4 && jump-n == 4 {
		leapJ++
	}
	leapG := gy/4 - ((gy/100+1)*3)/4 - 150
	march := 20 + leapJ - leapG
	if now.Month() < time.March || now.Month() == time.March && now.Day() < march {
		y--
	}
	return y
}
func recommendedJob(j jobCall, p jobPersonal) bool {
	if len(p.Groups) == 0 {
		return false
	}
	return catalog.Contains(p.Groups, j.Group) && (p.City == "" || p.City == j.City) && (p.Gender == "" || j.Gender == "any" || j.Gender == p.Gender) && (p.Age == "" || catalog.Contains(j.Ages, p.Age)) && (p.Experience == "" || p.Experience == j.Experience)
}
func (a *Application) listJobs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := jobFilters{canonicalJobGroup(q.Get("group")), q.Get("type"), q.Get("city"), q.Get("gender"), q.Get("age"), q.Get("experience")}
	mode := q.Get("mode")
	if mode == "" {
		mode = "all"
	}
	if mode != "all" && mode != "mine" {
		apiError(w, 422, "حالت نمایش نامعتبر است")
		return
	}
	if f.Group != "" && catalog.FindGroup(f.Group) == nil || !validJobOption(jobTypes, f.Type) || !validJobOption(jobAges, f.Age) || !validJobOption(jobGenders, f.Gender) || !validJobOption(jobExperience, f.Experience) || len(f.City) > 200 {
		apiError(w, 422, "فیلتر فرصت‌های شغلی نامعتبر است")
		return
	}
	limit, offset := 60, 0
	for key, target := range map[string]*int{"limit": &limit, "offset": &offset} {
		if raw := q.Get(key); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n < 0 || key == "limit" && (n < 1 || n > 100) || key == "offset" && n > 100000 {
				apiError(w, 422, "صفحه‌بندی نامعتبر است")
				return
			}
			*target = n
		}
	}
	tx, err := a.db.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	personal, err := personalJobFilters(r.Context(), tx, userID(r), time.Now())
	if err != nil {
		a.failure(w, err)
		return
	}
	groups := []string{}
	if f.Group != "" {
		groups = []string{f.Group}
	}
	if mode == "mine" {
		f = personal.jobFilters
		groups = personal.Groups
	}
	args := []any{}
	where := []string{"NOT j.is_sample"}
	currentUser := strconv.FormatInt(userID(r), 10)
	ownApplication := "EXISTS(SELECT 1 FROM job_applications own WHERE own.call_id=j.id AND own.profile_id=" + currentUser + ")"
	where = append(where, "("+ownApplication+" OR (j.published AND j.closes_on >= (now() AT TIME ZONE 'Asia/Tehran')::date AND (j.project_id IS NULL OR EXISTS(SELECT 1 FROM projects p JOIN profiles u ON u.id=p.profile_id WHERE p.id=j.project_id AND p.data->>'status'='active' AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold'))))")
	where = append(where, "(j.visibility='public' OR EXISTS(SELECT 1 FROM job_invitations inv WHERE inv.call_id=j.id AND inv.profile_id="+currentUser+") OR "+ownApplication+")")
	scope := q.Get("scope")
	if scope == "" {
		args = append(args, userID(r))
		where = append(where, "NOT EXISTS(SELECT 1 FROM job_applications a WHERE a.call_id=j.id AND a.profile_id=$1)")
	}
	if scope != "" && scope != "all" && scope != "invitations" && scope != "applications" {
		apiError(w, 422, "حالت فرصت‌های من نامعتبر است")
		return
	}
	if scope != "" {
		var plan string
		if err := tx.QueryRow(r.Context(), "SELECT castyar_effective_plan(plan,plan_expires_at) FROM profiles WHERE id=$1", userID(r)).Scan(&plan); err != nil {
			a.failure(w, err)
			return
		}
		args = append(args, userID(r))
		invite := "EXISTS(SELECT 1 FROM job_invitations i WHERE i.call_id=j.id AND i.profile_id=$1)"
		applied := "EXISTS(SELECT 1 FROM job_applications a WHERE a.call_id=j.id AND a.profile_id=$1)"
		if !membership.For(plan).CanApply {
			// The reference shows only invited calls in My Jobs for free users.
			applied = "(" + invite + " AND " + applied + ")"
		}
		switch scope {
		case "invitations":
			where = append(where, invite)
		case "applications":
			where = append(where, applied)
		default:
			where = append(where, "("+invite+" OR "+applied+")")
		}
	}
	if mode == "mine" && len(groups) == 0 {
		// Without a specialty we cannot identify suitable calls for this user.
		where = append(where, "false")
	}
	add := func(clause string, value any) {
		args = append(args, value)
		where = append(where, fmt.Sprintf(clause, len(args)))
	}
	if len(groups) > 0 {
		add("j.group_key = ANY($%d::text[])", groups)
	}
	if f.Type != "" {
		add("j.call_type=$%d", f.Type)
	}
	if f.City != "" {
		add("j.city=$%d", f.City)
	}
	if f.Gender != "" {
		add("(j.gender='any' OR j.gender=$%d)", f.Gender)
	}
	if f.Age != "" {
		add("EXISTS(SELECT 1 FROM job_call_age_groups a WHERE a.call_id=j.id AND a.age_group=$%d)", f.Age)
	}
	if f.Experience != "" {
		add("j.experience=$%d", f.Experience)
	}
	condition := strings.Join(where, " AND ")
	var total int
	if err = tx.QueryRow(r.Context(), "SELECT count(*) FROM job_calls j WHERE "+condition, args...).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	args = append(args, limit, offset)
	statement := fmt.Sprintf(`SELECT j.id,j.title,j.group_key,j.call_type,j.city,j.gender,j.experience,j.image_path,
 j.closes_on::text,(j.closes_on-(now() AT TIME ZONE 'Asia/Tehran')::date)+1,j.is_sample,
 ARRAY(SELECT a.age_group FROM job_call_age_groups a WHERE a.call_id=j.id ORDER BY a.age_group),COALESCE(j.application_schema->'attendance'='true'::jsonb,false)
 FROM job_calls j WHERE %s ORDER BY j.id LIMIT $%d OFFSET $%d`, condition, len(args)-1, len(args))
	rows, err := tx.Query(r.Context(), statement, args...)
	if err != nil {
		a.failure(w, err)
		return
	}
	items := []jobCall{}
	for rows.Next() {
		var j jobCall
		if err = rows.Scan(&j.ID, &j.Title, &j.Group, &j.Type, &j.City, &j.Gender, &j.Experience, &j.Image, &j.ClosesOn, &j.RemainingDays, &j.Sample, &j.Ages, &j.Attendance); err != nil {
			rows.Close()
			a.failure(w, err)
			return
		}
		j.Recommended = recommendedJob(j, personal)
		items = append(items, j)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		a.failure(w, err)
		return
	}
	// Fetch ownership-specific badges once for the returned page, not per card.
	if len(items) > 0 {
		ids := make([]int64, len(items))
		byID := map[int64]int{}
		for i, item := range items {
			ids[i] = item.ID
			byID[item.ID] = i
		}
		meta, e := tx.Query(r.Context(), `SELECT j.id,EXISTS(SELECT 1 FROM job_invitations i WHERE i.call_id=j.id AND i.profile_id=$1),COALESCE((SELECT status FROM job_applications a WHERE a.call_id=j.id AND a.profile_id=$1),'') FROM job_calls j WHERE j.id=ANY($2::bigint[])`, userID(r), ids)
		if e != nil {
			a.failure(w, e)
			return
		}
		for meta.Next() {
			var id int64
			var invited bool
			var status string
			if e = meta.Scan(&id, &invited, &status); e != nil {
				meta.Close()
				a.failure(w, e)
				return
			}
			i := byID[id]
			items[i].Invited = invited
			items[i].ApplicationStatus = status
		}
		e = meta.Err()
		meta.Close()
		if e != nil {
			a.failure(w, e)
			return
		}
	}
	options := map[string]any{"types": jobTypes, "genders": jobGenders, "ages": jobAges, "experience": jobExperience}
	groupOptions := []jobOption{}
	for _, g := range catalog.Groups {
		groupOptions = append(groupOptions, jobOption{g.ID, g.Label})
	}
	options["groups"] = groupOptions
	cities := []jobOption{}
	rows, err = tx.Query(r.Context(), "SELECT DISTINCT city FROM job_calls WHERE published AND NOT is_sample AND closes_on >= (now() AT TIME ZONE 'Asia/Tehran')::date ORDER BY city")
	if err != nil {
		a.failure(w, err)
		return
	}
	for rows.Next() {
		var c string
		if err = rows.Scan(&c); err != nil {
			rows.Close()
			a.failure(w, err)
			return
		}
		cities = append(cities, jobOption{c, c})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		a.failure(w, err)
		return
	}
	options["cities"] = cities
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"items": items, "filters": f, "personal": personal, "options": options, "total": total, "hasMore": offset+len(items) < total, "mode": mode})
}
