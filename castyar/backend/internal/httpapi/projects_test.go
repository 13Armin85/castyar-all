package httpapi

import (
	"testing"
	"time"
)

func TestCastingDeadlinePersian(t *testing.T) {
	for _, tc := range []struct{ value, want string }{{"۱۴۰۵/۰۱/۰۱", "2026-03-21"}, {"1405/09/01", "2026-11-22"}, {"۱۴۰۳/۱۲/۳۰", "2025-03-20"}, {"2026-11-16", "2026-11-16"}} {
		got, err := castingDeadline(tc.value)
		if err != nil || got.Format("2006-01-02") != tc.want {
			t.Errorf("%s: got %s, %v; want %s", tc.value, got.Format("2006-01-02"), err, tc.want)
		}
	}
	for _, value := range []string{"1404/12/30", "1405/07/31", "1405/13/01", "invalid", "1405/00/01"} {
		if _, err := castingDeadline(value); err == nil {
			t.Errorf("accepted invalid date %s", value)
		}
	}
}
func TestCastingSchemaRejectsTampering(t *testing.T) {
	valid := castingData{ProjectID: 1, Role: "writer", Title: "Screenwriter", Description: "An original screenplay for a short film.", Gender: "فرقی ندارد", AgeMin: 18, AgeMax: 60, Deadline: time.Now().AddDate(0, 0, 30).Format("2006-01-02"), Capacity: 1, Visibility: "public", Status: "open", Subs: map[string]submissionRule{"text": {On: true, Required: true, Words: 300}, "file": {On: true, Required: false}}}
	schema, _, err := validateCasting(valid)
	if err != nil {
		t.Fatal(err)
	}
	if len(schema.Fields) != 2 || schema.Fields[0].Key != "text" || schema.Fields[0].MaxWords != 300 || schema.Fields[1].Min != 0 {
		t.Fatalf("schema mismatch: %+v", schema)
	}
	for _, change := range []func(*castingData){func(c *castingData) { c.Role = "admin" }, func(c *castingData) { c.Visibility = "unknown" }, func(c *castingData) { c.AgeMax = 1 }, func(c *castingData) { c.Capacity = 0 }, func(c *castingData) { c.Deadline = "2000-01-01" }} {
		copy := valid
		change(&copy)
		if _, _, err := validateCasting(copy); err == nil {
			t.Fatal("accepted tampered casting")
		}
	}
}

func TestProjectCreationOnlyCastingWithAllowedOwnerModes(t *testing.T) {
	p := projectData{Type: "casting", Owner: "personal", OwnerName: "Creator", Name: "Project", Summary: "Project summary", City: "Tehran", Genre: "Film", Status: "active"}
	if err := validProject(p); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"equipment", "education", "entertainment", "contest", "investor"} {
		copy := p
		copy.Type = kind
		if validProject(copy) == nil {
			t.Fatalf("accepted disabled project type %s", kind)
		}
	}
	group := p
	group.Owner = "group"
	if err := validProject(group); err != nil {
		t.Fatalf("registered group ownership rejected: %v", err)
	}
	for _, owner := range []string{"company", "", "other"} {
		copy := p
		copy.Owner = owner
		if validProject(copy) == nil {
			t.Fatalf("accepted owner mode %s", owner)
		}
	}
}

func TestProjectLocationAndOptionalDates(t *testing.T) {
	p := projectData{Type: "casting", Owner: "personal", OwnerName: "Creator", Name: "Project", Summary: "Project summary", Province: "تهران", City: "تهران", Genre: "Film", Status: "active"}
	if len(projectLocations) != 31 {
		t.Fatal("all provinces must be available")
	}
	for _, dates := range [][2]string{{"", ""}, {"1405/09/01", ""}, {"", "۱۴۰۵/۱۰/۰۱"}, {"1403/12/30", "1404/01/01"}, {"1405/09/01", "1405/09/01"}} {
		p.Start, p.End = dates[0], dates[1]
		if err := validProject(p); err != nil {
			t.Fatalf("valid dates %v: %v", dates, err)
		}
	}
	for _, dates := range [][2]string{{"1405/09/02", "1405/09/01"}, {"1404/12/30", ""}, {"1405/07/31", ""}, {"1405/01/01extra", ""}, {"", "bad"}} {
		p.Start, p.End = dates[0], dates[1]
		if validProject(p) == nil {
			t.Fatalf("accepted invalid dates %v", dates)
		}
	}
	p.Start, p.End, p.City = "", "", "شیراز"
	if validProject(p) == nil {
		t.Fatal("accepted city in wrong province")
	}
	p.Province = "استان نامعتبر"
	if validProject(p) == nil {
		t.Fatal("accepted unknown province")
	}
}
