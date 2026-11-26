package httpapi

import (
	"castyar/backend/internal/catalog"
	"encoding/json"
	"strings"
)

// Only these professional fields may leave the server. Contact details, birth
// dates, health information, certificates and document URLs stay private.
var publicProfessionalFields = map[string]bool{
	"stage_name": true, "display_name": true, "residence_city": true, "cities_of_activity": true,
	"height": true, "weight": true, "eye_color": true, "hair_color": true, "edu": true,
	"abilities": true, "extra_skills": true, "languages": true, "dialects": true,
	"experience_years": true, "bio": true, "artistic_bio": true, "critic_bio": true, "literary_bio": true,
	"awards": true, "literary_awards": true, "work_history": true, "events_performances": true,
	"published_works": true, "notable_works": true, "portfolio": true, "teaching_history": true,
	"company_name": true, "group_name": true, "studio_name": true, "venue_name": true,
	"directing_genres": true, "directing_style": true, "writing_style": true, "specialties": true, "specialty": true,
	"design_specialties": true, "design_style": true, "review_specialties": true, "software_tools": true,
	"instruments": true, "music_genres": true, "music_roles": true, "vocal_range": true,
	"equipment": true, "activity_region": true, "collaboration_media": true, "deliverable_formats": true,
	"studio_services": true, "capacity_facilities": true, "expertise": true, "typical_turnaround": true,
}

func addPublicCatalogFields(s map[string]any) {
	raw := s["catalog"]
	delete(s, "catalog")
	data, err := json.Marshal(raw)
	if err != nil {
		return
	}
	var answer catalog.Profile
	if json.Unmarshal(data, &answer) != nil {
		return
	}
	definition := catalog.FindType(answer.TypeID)
	if definition == nil {
		return
	}
	rows := [][]string{}
	for _, field := range definition.AllFields(answer.SubtypeIDs) {
		if !publicProfessionalFields[field.Key] {
			continue
		}
		var value any
		if json.Unmarshal(answer.Fields[field.Key], &value) != nil || value == nil {
			continue
		}
		values := profileStrings(value)
		if len(values) == 0 {
			values = []string{profileText(value)}
		}
		for i, v := range values {
			if field.Options != nil {
				for _, option := range field.Options.Items {
					if option.Value == v {
						values[i] = option.Label
						break
					}
				}
			}
			values[i] = safePublicText(values[i])
		}
		text := strings.TrimSpace(strings.Join(values, "، "))
		if text == "" {
			continue
		}
		switch field.Key {
		case "bio", "artistic_bio", "critic_bio", "literary_bio":
			if profileText(s["bio"]) == "" {
				s["bio"] = text
			}
		case "languages", "dialects":
			s["languages"] = append(profileStrings(s["languages"]), values...)
		case "abilities", "extra_skills":
			s["skills"] = append(profileStrings(s["skills"]), values...)
		case "experience_years":
			s["years"] = value
		case "awards", "literary_awards":
			s["awards"] = append(profileStrings(s["awards"]), text)
		case "work_history", "events_performances", "published_works", "notable_works", "portfolio", "teaching_history":
			s["credits"] = append(profileStrings(s["credits"]), text)
		default:
			rows = append(rows, []string{field.Label, text})
		}
	}
	s["specifications"] = rows
}
