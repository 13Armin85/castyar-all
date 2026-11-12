package httpapi

import (
	"encoding/json"
	"testing"

	"castyar/backend/internal/catalog"
)

func answer(value any) json.RawMessage { b, _ := json.Marshal(value); return b }

func TestEveryAPIGroupHasACompleteSpecialtyContract(t *testing.T) {
	for _, group := range catalog.Groups {
		t.Run(group.ID, func(t *testing.T) {
			var typ *catalog.ProfileType
			for i := range catalog.Types {
				if catalog.Types[i].Slug == group.ProfileTypeSlug {
					typ = &catalog.Types[i]
					break
				}
			}
			if typ == nil {
				t.Fatal("API group has no matching profile type")
			}
			p := &catalog.Profile{TypeID: typ.ID, GroupID: group.ID, Jobs: group.Jobs[:1], Fields: map[string]json.RawMessage{}}
			for _, f := range typ.Fields {
				if f.IsRequired {
					value := "yes"
					if f.Options != nil && len(f.Options.Items) > 0 {
						value = f.Options.Items[0].Value
					}
					switch f.Type {
					case "select":
						p.Fields[f.Key] = answer(value)
					case "multiselect":
						p.Fields[f.Key] = answer([]string{value})
					default:
						p.Fields[f.Key] = answer("API required answer")
					}
				}
			}
			s := Specialty{Group: group.ID, Roles: group.Jobs[:1], Step: 4, Catalog: p}
			// No legacy appearance, experience, travel or cover-image requirement.
			if err := validateSpecialty(s, true, "free"); err != nil {
				t.Fatal(err)
			}
			if len(group.Jobs) > 1 {
				s.Roles = group.Jobs[:2]
				p.Jobs = s.Roles
				if validateSpecialty(s, false, "free") == nil {
					t.Fatal("two free titles accepted")
				}
				if err := validateSpecialty(s, true, "silver"); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}

func TestSpecialtyCatalogValidationIsNotOnlyVisual(t *testing.T) {
	p := &catalog.Profile{TypeID: 2, GroupID: "acting", Jobs: catalog.FindGroup("acting").Jobs[:1], Fields: map[string]json.RawMessage{}}
	s := Specialty{Group: "acting", Roles: p.Jobs, Step: 2, Catalog: p}
	if err := validateSpecialty(s, false, "free"); err != nil {
		t.Fatal(err)
	}
	if validateSpecialty(s, true, "free") == nil {
		t.Fatal("missing required names accepted")
	}
	p.Fields["first_name"], p.Fields["last_name"] = answer("API"), answer("Artist")
	if err := validateSpecialty(s, true, "free"); err != nil {
		t.Fatal(err)
	}
	p.Fields["eye_color"] = answer([]string{"invented"})
	if validateSpecialty(s, true, "free") == nil {
		t.Fatal("invented option accepted")
	}
	delete(p.Fields, "eye_color")
	p.Fields["invented_field"] = answer("value")
	if validateSpecialty(s, true, "free") == nil {
		t.Fatal("invented field accepted")
	}
	delete(p.Fields, "invented_field")
	p.SubtypeIDs = []int64{999999}
	if validateSpecialty(s, true, "free") == nil {
		t.Fatal("invalid subtype accepted")
	}
	p.SubtypeIDs = nil
	p.TypeID = 1
	if validateSpecialty(s, true, "free") == nil {
		t.Fatal("mismatched profile type accepted")
	}
}
