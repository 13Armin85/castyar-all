package profilecatalog

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"testing"
)

func TestSuppliedDataIntegrity(t *testing.T) {
	var manifest map[string]json.RawMessage
	data, err := os.ReadFile("data/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(data, &manifest); err != nil {
		t.Fatal(err)
	}
	for name, raw := range map[string][]byte{"profile-types.json": typesJSON, "specialty-groups.json": groupsJSON} {
		var expected struct {
			SHA string `json:"sha256"`
		}
		_ = json.Unmarshal(manifest[name], &expected)
		if fmt.Sprintf("%x", sha256.Sum256(raw)) != expected.SHA {
			t.Fatalf("source %s changed", name)
		}
	}
	if len(Data.Types) != 29 || len(Data.Groups) != 29 {
		t.Fatal("missing types or groups")
	}
	fields, subtypes, jobs, sections, items := 0, 0, 0, 0, 0
	for _, p := range Data.Types {
		fields += len(p.Fields)
		subtypes += len(p.Subtypes)
	}
	for _, g := range Data.Groups {
		jobs += len(g.Jobs)
		sections += len(g.Schema)
		for _, s := range g.Schema {
			items += len(s.Items)
		}
	}
	if fields != 104 || subtypes != 445 || jobs != 308 || sections != 230 || items != 3061 {
		t.Fatalf("incomplete supplied catalog: %d %d %d %d %d", fields, subtypes, jobs, sections, items)
	}
}
func TestProfileValidation(t *testing.T) {
	tests := []struct {
		name     string
		typeID   int64
		status   string
		fields   string
		subtypes []int64
		ok       bool
	}{
		{"general", 1, "complete", `{"display_name":"هنرمند"}`, nil, true},
		{"required actor names", 2, "complete", `{}`, nil, false},
		{"draft is allowed", 3, "draft", `{}`, nil, true},
		{"required company", 3, "complete", `{"company_name":"   "}`, nil, false},
		{"invalid option", 2, "draft", `{"eye_color":["evil"]}`, nil, false},
		{"known options", 2, "draft", `{"eye_color":["green","brown"]}`, nil, true},
		{"duplicate option", 2, "draft", `{"eye_color":["green","green"]}`, nil, false},
		{"unknown field", 1, "draft", `{"admin":true}`, nil, false},
		{"wrong parent subtype", 1, "draft", `{}`, []int64{8}, false},
		{"matching subtype", 2, "draft", `{}`, []int64{8}, true},
		{"negative number", 2, "draft", `{"age":-5}`, nil, false},
		{"number type", 2, "draft", `{"age":"30"}`, nil, false},
		{"valid leap date", 2, "draft", `{"birth_date":{"y":1403,"m":12,"d":30}}`, nil, true},
		{"invalid leap date", 2, "draft", `{"birth_date":{"y":1402,"m":12,"d":30}}`, nil, false},
		{"JSON requires object", 3, "draft", `{"contact_info":"oops"}`, nil, false},
		{"object", 3, "draft", `{"contact_info":{"phone":"021"}}`, nil, true},
		{"rich text", 4, "draft", `{"artistic_bio":"<p>سلام <b>سینما</b></p>"}`, nil, true},
		{"script blocked", 4, "draft", `{"artistic_bio":"<script>alert(1)</script>"}`, nil, false},
		{"event blocked", 4, "draft", `{"artistic_bio":"<p onclick='alert(1)'>a</p>"}`, nil, false},
		{"URL blocked", 4, "draft", `{"artistic_bio":"<a href='javascript:alert(1)'>a</a>"}`, nil, false},
		{"empty supplied select", 15, "draft", `{"accepts_paid_reviews":"yes"}`, nil, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			p := Profile{TypeID: tt.typeID, Status: tt.status, SubtypeIDs: tt.subtypes}
			if err := json.Unmarshal([]byte(tt.fields), &p.Fields); err != nil {
				t.Fatal(err)
			}
			err := Validate(p)
			if (err == nil) != tt.ok {
				t.Fatalf("allowed=%v, error=%v", tt.ok, err)
			}
		})
	}
}
func TestSchemaLabelsCannotBecomeAnswers(t *testing.T) {
	if ValidateAnswers("directing", map[string][]string{"0": {"__LABEL__:فیلترهای اصلی در بالای صفحه جست‌وجو"}}) == nil {
		t.Fatal("heading selectable")
	}
	if err := ValidateAnswers("acting", map[string][]string{"0": {"Self Tape"}}); err != nil {
		t.Fatal(err)
	}
	if ValidateAnswers("acting", map[string][]string{"8": {"fake"}}) == nil {
		t.Fatal("unknown section accepted")
	}
}
