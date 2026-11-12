package catalog

import (
	"encoding/json"
	"testing"
)

func raw(v any) json.RawMessage { b, _ := json.Marshal(v); return b }

func TestCatalogLoadsEverything(t *testing.T) {
	if len(Types) != 29 || len(Groups) != 29 {
		t.Fatalf("types=%d groups=%d", len(Types), len(Groups))
	}
	if FindType(2) == nil || FindGroup("acting") == nil {
		t.Fatal("known entries missing")
	}
}

func TestValidateProfile(t *testing.T) {
	ok := Profile{TypeID: 2, SubtypeIDs: []int64{8, 10}, Fields: map[string]json.RawMessage{
		"first_name":     raw("سارا"),
		"last_name":      raw("رضایی"),
		"birth_date":     raw("1375/06/21"),
		"residence_city": raw("tehran"),
		"eye_color":      raw([]string{"black", "brown"}),
		"height":         raw("172"),
		"extra_skills":   raw([]string{"پیانو"}),
	}, GroupID: "acting", Jobs: []string{"بازیگر سینما"}, Filters: map[string][]string{"0": {"مونولوگ"}}}
	if err := Validate(ok); err != nil {
		t.Fatal(err)
	}
	cases := map[string]func(p *Profile){
		"required":     func(p *Profile) { delete(p.Fields, "last_name") },
		"subtype":      func(p *Profile) { p.SubtypeIDs = []int64{34} },
		"option":       func(p *Profile) { p.Fields["residence_city"] = raw("paris") },
		"unknown key":  func(p *Profile) { p.Fields["company_name"] = raw("x") },
		"date":         func(p *Profile) { p.Fields["birth_date"] = raw("1375-06-21") },
		"number":       func(p *Profile) { p.Fields["height"] = raw("abc") },
		"job":          func(p *Profile) { p.Jobs = []string{"کارگردان"} },
		"label filter": func(p *Profile) { p.Filters = map[string][]string{"0": {"__LABEL__:x"}} },
		"group":        func(p *Profile) { p.GroupID = "nope" },
	}
	for name, mutate := range cases {
		p := ok
		p.Fields = map[string]json.RawMessage{}
		for k, v := range ok.Fields {
			p.Fields[k] = v
		}
		mutate(&p)
		if Validate(p) == nil {
			t.Errorf("%s: expected error", name)
		}
	}
}

func TestAccepted(t *testing.T) {
	f := Field{Type: "file", Options: &FieldOptions{Accepted: raw([]string{"application/pdf", "image/*"})}}
	if !Allows(f, "image/png") || !Allows(f, "application/pdf") || Allows(f, "video/mp4") {
		t.Fatal("accepted patterns")
	}
}

func TestCatalogDoesNotInventOptionsOrFileLimits(t *testing.T) {
	var critic *ProfileType
	for i := range Types {
		if Types[i].Slug == "film_critic" {
			critic = &Types[i]
		}
	}
	if critic == nil {
		t.Fatal("critic API type missing")
	}
	p := Profile{TypeID: critic.ID, Fields: map[string]json.RawMessage{"accepts_paid_reviews": raw("yes")}}
	if ValidateProfile(p) == nil {
		t.Fatal("an invented yes/no option was accepted")
	}
	if MediaLimit(Field{Type: "file"}) != 0 {
		t.Fatal("an unspecified file cap was invented")
	}
	p = Profile{TypeID: 2, Fields: map[string]json.RawMessage{"photo_gallery": raw(make([]Media, 50))}}
	if err := ValidateProfile(p); err != nil {
		t.Fatal(err)
	}
	p.Fields["photo_gallery"] = raw(make([]Media, 51))
	if ValidateProfile(p) == nil {
		t.Fatal("API max=50 was ignored")
	}
}

func TestProfileClassificationDoesNotRequireSpecialtyAnswers(t *testing.T) {
	p := Profile{TypeID: 2, SubtypeIDs: []int64{8, 10}}
	if err := ValidateProfile(p); err != nil {
		t.Fatal("classification alone must save", err)
	}
	if Validate(p) == nil {
		t.Fatal("full catalog validation must still require answers")
	}
	p.Fields = map[string]json.RawMessage{"height": raw("abc")}
	if ValidateProfile(p) == nil {
		t.Fatal("invalid existing answers must still be rejected")
	}
	p.Fields = nil
	p.SubtypeIDs = []int64{999999}
	if ValidateProfile(p) == nil {
		t.Fatal("invalid subtype accepted")
	}
}
