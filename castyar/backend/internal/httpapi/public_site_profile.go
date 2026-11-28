package httpapi

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"castyar/backend/internal/catalog"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

//go:embed public-site-profile.json
var profileLabelsJSON []byte

//go:embed public-site-gates.json
var profileGatesJSON []byte

func siteProfileGates() map[string]any {
	var gates map[string]any
	_ = json.Unmarshal(profileGatesJSON, &gates)
	return gates
}

func profileText(value any) string {
	if value == nil {
		return ""
	}
	return fmt.Sprint(value)
}
func profileNumber(value any) int { n, _ := strconv.ParseFloat(profileText(value), 64); return int(n) }
func profileStrings(value any) []string {
	out := []string{}
	switch v := value.(type) {
	case []string:
		return v
	case []any:
		for _, s := range v {
			out = append(out, profileText(s))
		}
	}
	return out
}
func profileMaps(value any) []map[string]any {
	out := []map[string]any{}
	switch v := value.(type) {
	case []map[string]any:
		return v
	case []any:
		for _, m := range v {
			if item, ok := m.(map[string]any); ok {
				out = append(out, item)
			}
		}
	}
	return out
}
func profileFA(value any) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return '۰' + r - '0'
		}
		return r
	}, profileText(value))
}

func siteDisplayGroups() []map[string]any {
	var design struct {
		Groups []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			Icon string `json:"icon"`
		} `json:"GROUPS"`
	}
	if json.Unmarshal(publicSiteDesign, &design) != nil {
		return nil
	}
	out := []map[string]any{}
	for _, g := range design.Groups {
		id := siteGroupID(g.ID)
		if catalog.FindGroup(id) != nil {
			out = append(out, map[string]any{"id": id, "name": g.Name, "icon": g.Icon})
		}
	}
	return out
}

func (a *Application) siteProfileLabels(ctx context.Context) (map[string]string, error) {
	labels := map[string]string{}
	var saved []byte
	if err := a.db.QueryRow(ctx, "SELECT data FROM site_settings WHERE key='profile_labels'").Scan(&saved); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(saved, &labels); err != nil {
		return nil, err
	}
	var raw []byte
	err := a.db.QueryRow(ctx, `SELECT data->'labels' FROM site_content WHERE kind='config' AND slug='profile-template' AND published AND NOT is_example`).Scan(&raw)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if len(raw) > 0 {
		var overrides map[string]string
		if err := json.Unmarshal(raw, &overrides); err != nil {
			return nil, err
		}
		for key, value := range overrides {
			if _, ok := labels[key]; ok && len(value) > 0 && len(value) <= 600 {
				labels[key] = value
			}
		}
	}
	return labels, nil
}

// The API owns reference adaptation too. The browser receives the same complete
// DTO for real and operator-imported profiles and never invents profile content.
func applySiteReference(item map[string]any, p *referencePortfolio) {
	if p == nil {
		return
	}
	item["img"] = p.Image
	if p.Metrics != nil {
		item["views"] = p.Metrics.Views
		item["weeklyViews"] = p.Metrics.WeeklyViews
		item["invites"] = p.Metrics.Invites
	}
	item["languages"] = p.Languages
	item["appearance"] = map[string]any{"height": strconv.Itoa(p.Height), "hair": p.Hair, "eyes": p.Eyes}
	media := []map[string]any{}
	id := -1
	for i, g := range p.Galleries {
		category := "images"
		if i == 0 {
			category = "general"
		}
		for _, url := range g.Images {
			media = append(media, map[string]any{"id": id, "url": url, "name": g.Name, "type": "image/webp", "category": category, "galleryName": g.Name})
			id--
		}
	}
	if p.Voice != "" {
		media = append(media, map[string]any{"id": id, "url": p.Voice, "name": "نمونه صدا", "type": "audio/mpeg", "category": "voice", "durationLabel": p.VoiceDurationLabel})
	}
	item["gallery"] = media
	for _, s := range profileMaps(item["specialties"]) {
		for _, ref := range p.Specialties {
			if siteGroupID(ref.Group) != s["group"] {
				continue
			}
			s["role"] = ref.Role
			s["roles"] = []string{ref.Role}
			s["years"] = ref.Years
			s["bio"] = ref.Bio
			s["skills"] = ref.Skills
			s["interests"] = ref.Interests
			s["languages"] = ref.Languages
			if len(ref.Languages) == 0 {
				s["languages"] = p.Languages
			}
			s["structuredCredits"] = ref.Credits
			s["resume"] = ""
			s["specifications"] = ref.Specifications
			credits := []string{}
			for _, c := range ref.Credits {
				if len(c) > 1 {
					credits = append(credits, c[1])
				}
			}
			s["credits"] = credits
		}
	}
}

func (a *Application) siteProfileSimilar(ctx context.Context, item map[string]any, group string, reference bool) ([]map[string]any, error) {
	where := siteTalentWhere + ` AND p.handle<>$2 AND (pa.city=$3 OR EXISTS(SELECT 1 FROM specialties related WHERE related.profile_id=p.id AND related.group_key=$4 AND related.status='submitted' AND related.review_status='active'))`
	order := `CASE castyar_effective_plan(p.plan,p.plan_expires_at) WHEN 'gold' THEN 0 WHEN 'silver' THEN 1 ELSE 2 END,p.id`
	if reference {
		where += ` AND p.handle ~ '^mock_artist_[0-9]+$' AND ` + siteArtistReference + ` IS NOT NULL`
		order = `substring(p.handle from '[0-9]+$')::integer`
	}
	rows, err := siteJSONRows(ctx, a.db, `SELECT `+siteTalentJSON+` FROM profiles p JOIN profile_accounts pa ON pa.profile_id=p.id JOIN site_publication v ON v.profile_id=p.id WHERE `+where+` ORDER BY `+order+` LIMIT 4`, persianYear(time.Now()), item["id"], item["city"], group)
	for _, row := range rows {
		importedProfileSummary(row)
		specialties := profileMaps(row["specialties"])
		if len(specialties) == 0 {
			continue
		}
		chosen := specialties[0]
		for _, s := range specialties {
			if s["group"] == group {
				chosen = s
				break
			}
		}
		row["displayRole"] = chosen["role"]
		row["displayGroup"] = chosen["group"]
	}
	return rows, err
}

// A legacy general profile is not an invented specialty. Supply its original
// category to the public view while keeping the normalized specialty table empty.
func importedProfileSummary(item map[string]any) {
	if len(profileMaps(item["specialties"])) > 0 {
		return
	}
	if imported, ok := item["importedProfile"].(map[string]any); ok {
		role := profileText(imported["profileType"])
		if role == "" {
			role = profileText(imported["specialty"])
		}
		item["specialties"] = []map[string]any{{"id": 0, "group": "general", "role": role, "roles": []string{role}, "level": ""}}
	}
}

func (a *Application) siteProfilePresentation(ctx context.Context, item map[string]any, p *referencePortfolio, requested string) (map[string]any, error) {
	labels, err := a.siteProfileLabels(ctx)
	if err != nil {
		return nil, err
	}
	presentation, err := buildSiteProfilePresentation(item, p, requested, labels)
	if err != nil {
		return nil, err
	}
	similar, err := a.siteProfileSimilar(ctx, item, profileText(presentation["group"]), p != nil)
	if err != nil {
		return nil, err
	}
	presentation["similar"] = similar
	var designRaw []byte
	if err = a.db.QueryRow(ctx, "SELECT data->'GROUPS' FROM site_settings WHERE key='public_design'").Scan(&designRaw); err != nil {
		return nil, err
	}
	var definitions []map[string]any
	if err = json.Unmarshal(designRaw, &definitions); err != nil {
		return nil, err
	}
	for _, definition := range definitions {
		if siteGroupID(profileText(definition["id"])) == presentation["group"] {
			if presentation["roleLabel"] == presentation["groupName"] || presentation["roleLabel"] == presentation["group"] {
				presentation["roleLabel"] = definition["name"]
			}
			presentation["groupName"] = definition["name"]
			presentation["groupIcon"] = definition["icon"]
			break
		}
	}
	return presentation, nil
}

func buildSiteProfilePresentation(item map[string]any, p *referencePortfolio, requested string, labels map[string]string) (map[string]any, error) {
	specialties := profileMaps(item["specialties"])
	if len(specialties) == 0 {
		return nil, errors.New("public profile has no approved specialty")
	}
	selected := specialties[0]
	for _, s := range specialties {
		if s["group"] == siteGroupID(requested) {
			selected = s
			break
		}
	}
	group := profileText(selected["group"])
	groupName, groupIcon := group, siteGroupIcon(group)
	if definition := catalog.FindGroup(group); definition != nil {
		groupName, groupIcon = definition.Label, definition.Icon
	}
	for _, g := range siteDisplayGroups() {
		if g["id"] == group {
			groupName = profileText(g["name"])
			groupIcon = profileText(g["icon"])
			break
		}
	}
	beginner := selected["level"] == "interested"
	level := labels["experienced"]
	if selected["level"] == "" && item["importedProfile"] != nil {
		level = "ثبت نشده"
	}
	if beginner {
		level = labels["interested"]
	}
	role := strings.Join(profileStrings(selected["roles"]), "، ")
	if role == "" {
		role = profileText(selected["role"])
	}
	if role == "" {
		role = groupName
	}
	rows := [][]string{}
	raw, _ := json.Marshal(selected["specifications"])
	_ = json.Unmarshal(raw, &rows)
	if imported, ok := item["importedProfile"].(map[string]any); ok {
		if imported["legacyBlueBadge"] == true {
			copied := make(map[string]string, len(labels))
			for key, value := range labels {
				copied[key] = value
			}
			copied["verified"] = "نشان آبی"
			labels = copied
		}
		if group == "general" {
			groupName = profileText(imported["profileType"])
			if groupName == "" {
				groupName = "پروفایل کاربر"
			}
			if role == "general" {
				role = groupName
			}
		}
		rows = append(rows, []string{"نوع پروفایل", profileText(imported["profileType"])}, []string{"تخصص ثبت‌شده", profileText(imported["specialty"])})
		if organization := profileText(imported["organization"]); organization != "" {
			rows = append(rows, []string{"سازمان", organization})
		}
	}
	if item["importedProfile"] == nil {
		if details, ok := item["publicDetails"].(map[string]any); ok {
			for _, pair := range [][2]string{{"profileType", "نوع پروفایل"}, {"specialty", "تخصص ثبت‌شده"}, {"organization", "سازمان"}} {
				if text := profileText(details[pair[0]]); text != "" {
					rows = append(rows, []string{pair[1], text})
				}
			}
		}
	}
	if len(rows) == 0 || p == nil {
		rows = append(rows, []string{"نقش", role}, []string{"شهر فعالیت", profileText(item["city"])}, []string{"سطح تجربه", level})
		if group == "acting" {
			appearance, _ := item["appearance"].(map[string]any)
			height := profileText(appearance["height"])
			if height != "" {
				height = profileFA(height) + " سانتی‌متر"
			} else {
				height = "—"
			}
			gender := "—"
			if item["gender"] == "male" {
				gender = "مرد"
			} else if item["gender"] == "female" {
				gender = "زن"
			}
			rows = append(rows, []string{"قد", height}, []string{"رنگ مو", profileText(appearance["hair"])}, []string{"رنگ چشم", profileText(appearance["eyes"])}, []string{"جنسیت", gender})
		}
		if filters, ok := selected["filters"].(map[string]any); ok {
			for key, value := range filters {
				values := profileStrings(value)
				if len(values) > 0 {
					rows = append(rows, []string{key, strings.Join(values, "، ")})
				}
			}
		}
	}
	languages := profileStrings(selected["languages"])
	if len(languages) == 0 {
		languages = profileStrings(item["languages"])
	}
	skills := profileStrings(selected["skills"])
	if beginner {
		skills = profileStrings(selected["interests"])
	}
	if len(skills) == 0 {
		skills = profileStrings(item["skills"])
	}
	joined := profileText(item["joined"])
	if date, err := time.Parse(time.RFC3339, joined); err == nil {
		joined = profileFA(persianYear(date))
	}
	if p != nil {
		joined = p.Joined
	}
	facts := []map[string]string{{"icon": "map-pin", "text": profileText(item["city"])}}
	if group == "acting" && item["age"] != nil {
		age := profileNumber(item["age"])
		ageLabel := "مسن"
		switch {
		case age < 12:
			ageLabel = "کودک"
		case age < 18:
			ageLabel = "نوجوان"
		case age < 36:
			ageLabel = "جوان"
		case age < 60:
			ageLabel = "میانسال"
		}
		facts = append(facts, map[string]string{"icon": "cake", "text": ageLabel + " (" + profileFA(age) + " سال)"})
	}
	if years := profileNumber(selected["years"]); !beginner && years > 0 {
		facts = append(facts, map[string]string{"icon": "briefcase-business", "text": profileFA(years) + " سال سابقه"})
	}
	facts = append(facts, map[string]string{"icon": "calendar", "text": "عضو از " + joined})
	media := []map[string]any{}
	for _, m := range profileMaps(item["gallery"]) {
		if m["specialtyId"] == nil || profileNumber(m["specialtyId"]) == profileNumber(selected["id"]) {
			media = append(media, m)
		}
	}
	general := []map[string]any{}
	personal := []map[string]any{}
	awarded := []map[string]any{}
	reels := []map[string]any{}
	audio := []map[string]any{}
	for _, m := range media {
		kind := profileText(m["type"])
		category := profileText(m["category"])
		switch {
		case strings.HasPrefix(kind, "image/"):
			if category == "awards" || category == "actor_awards" {
				if !beginner {
					awarded = append(awarded, m)
				}
			} else if category == "general" {
				general = append(general, m)
			} else {
				personal = append(personal, m)
			}
		case strings.HasPrefix(kind, "video/"):
			if !beginner && group != "voice" {
				reels = append(reels, map[string]any{"id": m["id"], "mode": "video", "url": m["url"], "poster": item["img"], "durationLabel": profileText(m["durationLabel"]), "headingDuration": "", "requiresLogin": true})
			}
		case strings.HasPrefix(kind, "audio/"):
			if group == "voice" {
				wave := []int{}
				for i := 0; i < 64; i++ {
					wave = append(wave, int(18+math.Abs(math.Sin(float64(i)*1.7)*60+math.Cos(float64(i)*0.6)*20)))
				}
				m["wave"] = wave
				audio = append(audio, m)
			}
		}
	}
	galleries := []map[string]any{{"name": labels["generalGallery"], "images": general}}
	if !beginner {
		indexes := map[string]int{}
		for _, m := range personal {
			name := profileText(m["galleryName"])
			if name == "" {
				name = labels["specialtyGallery"]
			}
			index, ok := indexes[name]
			if !ok {
				index = len(galleries)
				indexes[name] = index
				galleries = append(galleries, map[string]any{"name": name, "images": []map[string]any{}})
			}
			galleries[index]["images"] = append(galleries[index]["images"].([]map[string]any), m)
		}
	}
	awards := profileStrings(selected["awards"])
	if p != nil && !beginner && group == siteGroupID(p.Group) && len(p.Awards) > 0 {
		awards = p.Awards
	}
	if p != nil && !beginner && group != "voice" && p.ReelImage != "" {
		reels = append([]map[string]any{siteReferenceReel(p, profileText(item["id"]), group)}, reels...)
	}
	credits := [][]string{}
	raw, _ = json.Marshal(selected["structuredCredits"])
	_ = json.Unmarshal(raw, &credits)
	if credits == nil {
		credits = [][]string{}
	}
	if len(credits) == 0 {
		for _, title := range profileStrings(selected["credits"]) {
			credits = append(credits, []string{"", title, ""})
		}
		if len(credits) == 0 && profileText(selected["resume"]) != "" {
			credits = append(credits, []string{"", profileText(selected["resume"]), ""})
		}
	}
	views, weekly, invites := profileNumber(item["views"]), profileNumber(item["weeklyViews"]), profileNumber(item["invites"])
	if p != nil && p.Metrics != nil {
		views, weekly, invites = p.Metrics.Views, p.Metrics.WeeklyViews, p.Metrics.Invites
	}
	photoCount := 0
	for _, gallery := range galleries {
		photoCount += len(gallery["images"].([]map[string]any))
	}
	awardCount := len(awards)
	if awardCount == 0 {
		awardCount = len(awarded)
	}
	metrics := []map[string]any{}
	if !beginner {
		for _, m := range []struct {
			Icon, Label string
			Value       int
		}{{"eye", "views", views}, {"mail", "invites", invites}, {"images", "photos", photoCount}, {"award", "awardsCount", awardCount}} {
			metrics = append(metrics, map[string]any{"icon": m.Icon, "label": labels[m.Label], "value": m.Value})
		}
	}
	groups := profileMaps(item["memberOf"])
	if beginner {
		groups = []map[string]any{}
	}
	similar := []map[string]any{}
	bio := profileText(selected["bio"])
	if bio == "" {
		bio = profileText(item["bio"])
	}
	if bio == "" {
		bio = labels["emptyBio"]
	}
	if selected["taxonomy"] != nil {
		groupName = profileText(selected["taxonomyGroupName"])
		copied := make(map[string]string, len(labels))
		for k, v := range labels {
			copied[k] = v
		}
		labels = copied
		labels["credits"] = "پورتفولیو پروژه‌ها"
		labels["awards"] = "جوایز و افتخارات"
	}
	first := strings.Fields(profileText(item["name"]))
	about := labels["about"]
	if len(first) > 0 {
		about += " " + first[0]
	}
	if selected["taxonomy"] != nil {
		about = "بیوگرافی هنری"
	}
	return map[string]any{"directingStyle": selected["directingStyle"], "workLinks": selected["workLinks"], "specialtyId": selected["id"], "group": group, "groupName": groupName, "groupIcon": groupIcon, "beginner": beginner, "levelLabel": level, "roleLabel": role, "isDemo": p != nil, "aboutTitle": about, "bio": bio, "facts": facts, "labels": labels, "galleries": galleries, "specifications": rows, "languages": languages, "skills": skills, "credits": credits, "awards": awards, "awardMedia": awarded, "reels": reels, "audio": audio, "metrics": metrics, "weeklyMessage": strings.ReplaceAll(labels["weeklyViews"], "{count}", profileFA(weekly)), "memberOf": groups, "similar": similar}, nil
}

func siteReferenceReel(p *referencePortfolio, handle, group string) map[string]any {
	return map[string]any{"id": "reference-" + handle, "mode": "preview", "poster": p.ReelImage, "url": "", "resolveUrl": "/site/talents/" + handle + "/reel?group=" + group, "durationLabel": p.Reel.DurationLabel, "headingDuration": p.Reel.HeadingDuration, "durationSeconds": p.Reel.DurationSeconds, "previewSeconds": p.Reel.PreviewSeconds, "requiresLogin": true}
}

func (a *Application) siteTalentReel(w http.ResponseWriter, r *http.Request) {
	if userID(r) < 1 {
		apiError(w, 401, "برای تماشا وارد شوید")
		return
	}
	handle, err := a.siteReferenceHandle(r.Context(), "talent", chi.URLParam(r, "handle"))
	if err != nil {
		a.failure(w, err)
		return
	}
	var group, experience string
	err = a.db.QueryRow(r.Context(), `SELECT s.group_key,s.experience FROM profiles p JOIN site_publication v ON v.profile_id=p.id JOIN specialties s ON s.profile_id=p.id WHERE p.handle=$1 AND `+siteTalentWhere+` AND s.status='submitted' AND s.review_status='active' AND ($2='' OR s.group_key=$2) AND (castyar_effective_plan(p.plan,p.plan_expires_at) IN('silver','gold') OR s.id=(SELECT min(id) FROM specialties WHERE profile_id=p.id AND status='submitted' AND review_status='active')) ORDER BY s.id LIMIT 1`, handle, siteGroupID(r.URL.Query().Get("group"))).Scan(&group, &experience)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && (group == "voice" || experience == "interested") {
		apiError(w, 404, "ویدیوی معرفی در دسترس نیست")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	p, err := a.siteReferencePortfolio(r.Context(), handle)
	if err != nil {
		a.failure(w, err)
		return
	}
	if p == nil || p.ReelImage == "" {
		apiError(w, 404, "ویدیوی معرفی در دسترس نیست")
		return
	}
	writeJSON(w, 200, siteReferenceReel(p, handle, group))
}
