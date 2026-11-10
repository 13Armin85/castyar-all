package httpapi

import (
	"strings"
	"testing"
	"time"
)

func TestOpportunityAgeAndCalendar(t *testing.T) {
	for _, x := range []struct {
		age  int
		want string
	}{{-1, ""}, {0, "child"}, {12, "child"}, {13, "teen"}, {17, "teen"}, {18, "young"}, {35, "young"}, {36, "middle"}, {59, "middle"}, {60, "senior"}, {151, ""}} {
		if got := ageBand(x.age); got != x.want {
			t.Fatalf("age %d: %s", x.age, got)
		}
	}
	zone := time.FixedZone("Iran", 3*3600+30*60)
	for _, x := range []struct {
		date string
		want int
	}{{"2025-03-20", 1403}, {"2025-03-21", 1404}, {"2026-03-20", 1404}, {"2026-03-21", 1405}, {"2026-11-10", 1405}} {
		date, err := time.ParseInLocation("2006-01-02", x.date, zone)
		if err != nil {
			t.Fatal(err)
		}
		if got := persianYear(date); got != x.want {
			t.Fatalf("%s: got %d want %d", x.date, got, x.want)
		}
	}
}
func TestRecommendationsDoNotInventProfileFields(t *testing.T) {
	j := jobCall{Group: "acting", City: "تهران", Gender: "any", Ages: []string{"young"}, Experience: "beginner"}
	p := jobPersonal{Groups: []string{"acting"}}
	if !recommendedJob(j, p) {
		t.Fatal("unknown fields should be unconstrained")
	}
	if recommendedJob(j, jobPersonal{Groups: []string{}}) {
		t.Fatal("no specialties must not label every call recommended")
	}
	p.City = "اصفهان"
	if recommendedJob(j, p) {
		t.Fatal("different city matched")
	}
	p.City = ""
	p.Gender = "female"
	if !recommendedJob(j, p) {
		t.Fatal("gender-neutral call rejected")
	}
	p.Age = "senior"
	if recommendedJob(j, p) {
		t.Fatal("different age matched")
	}
	if canonicalJobGroup("camera") != "image" || canonicalJobGroup("manager") != "talent_agent" {
		t.Fatal("legacy groups not normalized")
	}
}
func TestSpecialtyProjectTitleValidation(t *testing.T) {
	s := Specialty{Group: "directing", Step: 1, Images: []Media{{ProjectTitle: strings.Repeat("ش", 80)}}}
	if err := validateSpecialty(s, false, "free"); err != nil {
		t.Fatal(err)
	}
	s.Images[0].ProjectTitle = strings.Repeat("ش", 81)
	if validateSpecialty(s, false, "free") == nil {
		t.Fatal("long title accepted")
	}
	s.Images[0].ProjectTitle = "project\nname"
	if validateSpecialty(s, false, "free") == nil {
		t.Fatal("multiline title accepted")
	}
}
