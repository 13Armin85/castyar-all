package httpapi

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

func TestProfileReferencePayloads(t *testing.T) {
	inputFile := os.Getenv("PROFILE_RENDER_INPUT")
	if inputFile == "" {
		t.Skip("optional supplied-reference rendering fixtures")
	}
	read := func(name string) []byte {
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	var input struct {
		Config  map[string]any   `json:"config"`
		Records []map[string]any `json:"records"`
	}
	if err := json.Unmarshal(read(inputFile), &input); err != nil {
		t.Fatal(err)
	}
	var source []map[string]any
	if err := json.Unmarshal(read(os.Getenv("PROFILE_RENDER_SOURCE")), &source); err != nil {
		t.Fatal(err)
	}
	if len(input.Records) != 26 || len(source) != 26 {
		t.Fatal("requires all 26 supplied source profiles")
	}
	labels := map[string]string{}
	if err := json.Unmarshal(profileLabelsJSON, &labels); err != nil {
		t.Fatal(err)
	}
	groups := []map[string]any{}
	for _, display := range siteDisplayGroups() {
		for _, existing := range profileMaps(input.Config["groups"]) {
			if display["id"] == existing["id"] {
				existing["name"] = display["name"]
				existing["icon"] = display["icon"]
				groups = append(groups, existing)
				break
			}
		}
	}
	input.Config["groups"] = groups
	payloads := map[string]any{"/api/v1/public/config": input.Config}
	contexts := 0
	for i, record := range input.Records {
		rawRef := record["referencePortfolio"].(map[string]any)
		for _, key := range []string{"metrics", "reel", "voiceDurationLabel", "specialties"} {
			rawRef[key] = source[i][key]
		}
		var ref referencePortfolio
		encoded, _ := json.Marshal(rawRef)
		if err := json.Unmarshal(encoded, &ref); err != nil {
			t.Fatal(err)
		}
		for index, specialty := range profileMaps(record["specialties"]) {
			var item map[string]any
			encoded, _ := json.Marshal(record)
			if err := json.Unmarshal(encoded, &item); err != nil {
				t.Fatal(err)
			}
			applySiteReference(item, &ref)
			group := profileText(specialty["group"])
			view, err := buildSiteProfilePresentation(item, &ref, group, labels)
			if err != nil {
				t.Fatal(err)
			}
			if view["group"] != group || view["specialtyId"] != specialty["id"] {
				t.Fatal("specialty selection is not controlled by Go", group)
			}
			var expected [][]string
			for _, s := range ref.Specialties {
				if siteGroupID(s.Group) == group {
					expected = s.Specifications
					if len(view["credits"].([][]string)) != len(s.Credits) {
						t.Fatal("source credits changed", ref.Name, group)
					}
				}
			}
			if !reflect.DeepEqual(view["specifications"], expected) {
				t.Fatal("source specifications changed", ref.Name, group)
			}
			expectedGalleries := len(ref.Galleries)
			if specialty["level"] == "interested" {
				expectedGalleries = 1
			}
			if len(view["galleries"].([]map[string]any)) != expectedGalleries {
				t.Fatal("source gallery groups missing", ref.Name, group)
			}
			related := []map[string]any{}
			for j, candidate := range input.Records {
				if j == i {
					continue
				}
				matching := candidate["city"] == record["city"]
				choice := profileMaps(candidate["specialties"])[0]
				for _, s := range profileMaps(candidate["specialties"]) {
					if s["group"] == group {
						choice = s
						matching = true
						break
					}
				}
				if !matching {
					continue
				}
				role := profileText(choice["role"])
				if role == "" {
					roles := profileStrings(choice["roles"])
					if len(roles) > 0 {
						role = roles[0]
					}
				}
				related = append(related, map[string]any{"id": candidate["id"], "publicHandle": candidate["publicHandle"], "name": candidate["name"], "city": candidate["city"], "img": candidate["img"], "plan": candidate["plan"], "specialties": candidate["specialties"], "displayRole": role, "displayGroup": choice["group"]})
				if len(related) == 4 {
					break
				}
			}
			view["similar"] = related
			item["profile"] = view
			for _, id := range []string{profileText(item["id"]), profileText(item["publicHandle"])} {
				key := "/api/v1/public/talents/" + id
				payloads[key+"?group="+group] = item
				if index == 0 {
					payloads[key] = item
				}
			}
			contexts++
		}
	}
	if contexts != 35 {
		t.Fatal("missing supplied specialties", contexts)
	}
	if output := os.Getenv("PROFILE_RENDER_OUTPUT"); output != "" {
		data, err := json.Marshal(payloads)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(output, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	t.Log("All 35 original specialty field sets and gallery selections rendered by Go")
}
