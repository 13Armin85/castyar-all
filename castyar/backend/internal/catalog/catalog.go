// Package catalog serves the profile-type and specialty-group definitions
// exactly as supplied by the catalog API and validates user answers against
// them. The JSON files under data/ are byte-for-byte copies of that API.
package catalog

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

//go:embed data/profile-types.json
var ProfileTypesJSON []byte

//go:embed data/specialty-groups.json
var SpecialtyGroupsJSON []byte

type Option struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type FieldOptions struct {
	Items     []Option        `json:"items"`
	Multiple  bool            `json:"multiple"`
	Max       int             `json:"max"`
	Accepted  json.RawMessage `json:"accepted"`
	ItemLabel string          `json:"item_label"`
}

type Field struct {
	Key        string        `json:"key"`
	Label      string        `json:"label"`
	Type       string        `json:"type"`
	Options    *FieldOptions `json:"options"`
	IsRequired bool          `json:"is_required"`
	SortOrder  int           `json:"sort_order"`
}

type Subtype struct {
	ID     int64   `json:"id"`
	Slug   string  `json:"slug"`
	Name   string  `json:"name"`
	Fields []Field `json:"fields"`
}

type ProfileType struct {
	ID       int64     `json:"id"`
	Slug     string    `json:"slug"`
	Name     string    `json:"name"`
	Fields   []Field   `json:"fields"`
	Subtypes []Subtype `json:"subtypes"`
}

type Section struct {
	Title string   `json:"title"`
	Items []string `json:"items"`
}

type Group struct {
	ID              string    `json:"id"`
	Icon            string    `json:"icon"`
	Label           string    `json:"label"`
	Jobs            []string  `json:"jobs"`
	ProfileTypeSlug string    `json:"profile_type_slug"`
	Schema          []Section `json:"schema"`
}

// LabelPrefix marks schema items that are headings rather than choices.
const LabelPrefix = "__LABEL__:"

var (
	Types  []ProfileType
	Groups []Group
)

func init() {
	if err := json.Unmarshal(ProfileTypesJSON, &Types); err != nil {
		panic("catalog: profile types: " + err.Error())
	}
	var groups struct {
		Data []Group `json:"data"`
	}
	if err := json.Unmarshal(SpecialtyGroupsJSON, &groups); err != nil {
		panic("catalog: specialty groups: " + err.Error())
	}
	Groups = groups.Data
}

func FindType(id int64) *ProfileType {
	for i := range Types {
		if Types[i].ID == id {
			return &Types[i]
		}
	}
	return nil
}

func FindGroup(id string) *Group {
	for i := range Groups {
		if Groups[i].ID == id {
			return &Groups[i]
		}
	}
	return nil
}

// Fields returns the type's own fields followed by those of the chosen subtypes.
func (t *ProfileType) AllFields(subtypes []int64) []Field {
	fields := append([]Field{}, t.Fields...)
	for _, id := range subtypes {
		for _, s := range t.Subtypes {
			if s.ID == id {
				fields = append(fields, s.Fields...)
			}
		}
	}
	return fields
}

// Profile is a user's answers: one profile type with its subtypes and field
// values, plus one specialty group with its jobs and schema choices.
type Profile struct {
	TypeID     int64                      `json:"typeId"`
	SubtypeIDs []int64                    `json:"subtypeIds"`
	Fields     map[string]json.RawMessage `json:"fields"`
	GroupID    string                     `json:"groupId"`
	Jobs       []string                   `json:"jobs"`
	Filters    map[string][]string        `json:"filters"`
}

type Media struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	URL  string `json:"url"`
	Done bool   `json:"done"`
}

func IsMedia(f Field) bool {
	return f.Type == "gallery" || f.Type == "video_gallery" || f.Type == "file"
}

// MediaLimit is the number of files a media field may hold.
func MediaLimit(f Field) int {
	if f.Options != nil && f.Options.Max > 0 {
		return f.Options.Max
	}
	if f.Type == "file" {
		return 10
	}
	return 20
}

// Accepted lists MIME patterns (e.g. "image/*") a media field allows.
func Accepted(f Field) []string {
	switch f.Type {
	case "gallery":
		return []string{"image/jpeg", "image/png"}
	case "video_gallery":
		return []string{"video/*"}
	}
	if f.Options == nil || len(f.Options.Accepted) == 0 {
		return []string{"application/pdf", "image/*", "video/*", "audio/*"}
	}
	var one string
	if json.Unmarshal(f.Options.Accepted, &one) == nil {
		return []string{one}
	}
	var many []string
	_ = json.Unmarshal(f.Options.Accepted, &many)
	return many
}

func Allows(f Field, contentType string) bool {
	for _, pattern := range Accepted(f) {
		if pattern == contentType || strings.HasSuffix(pattern, "/*") && strings.HasPrefix(contentType, strings.TrimSuffix(pattern, "*")) {
			return true
		}
	}
	return false
}

func selectItems(f Field) []Option {
	if f.Options != nil && len(f.Options.Items) > 0 {
		return f.Options.Items
	}
	// The API defines some yes/no selects without items.
	return []Option{{Value: "yes", Label: "بله"}, {Value: "no", Label: "خیر"}}
}

func hasOption(items []Option, value string) bool {
	for _, o := range items {
		if o.Value == value {
			return true
		}
	}
	return false
}

func Contains(items []string, value string) bool {
	for _, item := range items {
		if item == value {
			return true
		}
	}
	return false
}

// Empty reports whether a stored value carries no answer.
func Empty(raw json.RawMessage) bool {
	v := string(bytes.TrimSpace(raw))
	return v == "" || v == "null" || v == `""` || v == "[]" || v == "{}"
}

var (
	datePattern   = regexp.MustCompile(`^(\d{4})/(\d{1,2})/(\d{1,2})$`)
	numberPattern = regexp.MustCompile(`^\d{1,12}(\.\d{1,3})?$`)
)

func unique(values []string) bool {
	seen := map[string]bool{}
	for _, v := range values {
		if seen[v] {
			return false
		}
		seen[v] = true
	}
	return true
}

func validateField(f Field, raw json.RawMessage) error {
	bad := fmt.Errorf("مقدار «%s» نامعتبر است", f.Label)
	text := func(limit int) error {
		var s string
		if json.Unmarshal(raw, &s) != nil {
			return bad
		}
		if utf8.RuneCountInString(s) > limit {
			return fmt.Errorf("متن «%s» بیش از حد طولانی است", f.Label)
		}
		return nil
	}
	strs := func(limit, each int) ([]string, error) {
		var list []string
		if json.Unmarshal(raw, &list) != nil || len(list) > limit || !unique(list) {
			return nil, bad
		}
		for _, v := range list {
			if strings.TrimSpace(v) == "" || utf8.RuneCountInString(v) > each {
				return nil, bad
			}
		}
		return list, nil
	}
	switch f.Type {
	case "text":
		return text(300)
	case "textarea":
		return text(5000)
	case "rich_text":
		return text(20000)
	case "date":
		var s string
		if json.Unmarshal(raw, &s) != nil {
			return bad
		}
		m := datePattern.FindStringSubmatch(s)
		if m == nil {
			return fmt.Errorf("تاریخ «%s» را به شکل ۱۳۷۵/۰۶/۲۱ وارد کنید", f.Label)
		}
		y, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		d, _ := strconv.Atoi(m[3])
		if y < 1200 || y > 1500 || mo < 1 || mo > 12 || d < 1 || d > 31 || mo > 6 && d > 30 {
			return fmt.Errorf("تاریخ «%s» نامعتبر است", f.Label)
		}
	case "number":
		var s string
		if json.Unmarshal(raw, &s) != nil || !numberPattern.MatchString(s) {
			return fmt.Errorf("«%s» باید عدد باشد", f.Label)
		}
	case "select":
		var s string
		if json.Unmarshal(raw, &s) != nil || !hasOption(selectItems(f), s) {
			return bad
		}
	case "multiselect":
		list, err := strs(len(selectItems(f)), 200)
		if err != nil {
			return err
		}
		for _, v := range list {
			if !hasOption(selectItems(f), v) {
				return bad
			}
		}
	case "list":
		_, err := strs(30, 300)
		return err
	case "json":
		var m map[string]string
		if json.Unmarshal(raw, &m) != nil || len(m) > 30 {
			return bad
		}
		for k, v := range m {
			if strings.TrimSpace(k) == "" || utf8.RuneCountInString(k) > 100 || utf8.RuneCountInString(v) > 500 {
				return bad
			}
		}
	case "gallery", "video_gallery", "file":
		var items []Media
		if json.Unmarshal(raw, &items) != nil {
			return bad
		}
		if len(items) > MediaLimit(f) {
			return fmt.Errorf("حداکثر %d فایل برای «%s» مجاز است", MediaLimit(f), f.Label)
		}
	default:
		return bad
	}
	return nil
}

// ValidateFilters checks schema choices for a specialty group; keys are
// section positions and values must be non-heading items of that section.
func ValidateFilters(groupID string, filters map[string][]string) error {
	if len(filters) == 0 {
		return nil
	}
	g := FindGroup(groupID)
	if g == nil {
		return errors.New("گروه تخصصی نامعتبر است")
	}
	for key, values := range filters {
		i, err := strconv.Atoi(key)
		if err != nil || i < 0 || i >= len(g.Schema) || strconv.Itoa(i) != key || !unique(values) {
			return errors.New("ویژگی‌های گروه تخصصی نامعتبر است")
		}
		for _, v := range values {
			if strings.HasPrefix(v, LabelPrefix) || !Contains(g.Schema[i].Items, v) {
				return fmt.Errorf("گزینهٔ «%s» در بخش «%s» وجود ندارد", v, g.Schema[i].Title)
			}
		}
	}
	return nil
}

// Validate checks every answer against the catalog, including required fields.
func Validate(p Profile) error {
	return validate(p, true)
}

// ValidateProfile allows classification without specialty answers. Existing
// answers still receive full structural and value validation.
func ValidateProfile(p Profile) error {
	return validate(p, false)
}

func validate(p Profile, requireFields bool) error {
	if p.TypeID == 0 {
		if len(p.SubtypeIDs) > 0 || len(p.Fields) > 0 {
			return errors.New("ابتدا نوع پروفایل را انتخاب کنید")
		}
	} else {
		t := FindType(p.TypeID)
		if t == nil {
			return errors.New("نوع پروفایل نامعتبر است")
		}
		seen := map[int64]bool{}
		for _, id := range p.SubtypeIDs {
			ok := false
			for _, s := range t.Subtypes {
				ok = ok || s.ID == id
			}
			if !ok || seen[id] {
				return errors.New("زیرمجموعهٔ انتخاب‌شده برای این نوع پروفایل معتبر نیست")
			}
			seen[id] = true
		}
		fields := t.AllFields(p.SubtypeIDs)
		known := map[string]bool{}
		for _, f := range fields {
			known[f.Key] = true
			raw, ok := p.Fields[f.Key]
			if !ok || Empty(raw) {
				if requireFields && f.IsRequired {
					return fmt.Errorf("تکمیل «%s» الزامی است", f.Label)
				}
				continue
			}
			if err := validateField(f, raw); err != nil {
				return err
			}
			if f.IsRequired && f.Type != "number" {
				var s string
				if json.Unmarshal(raw, &s) == nil && strings.TrimSpace(s) == "" {
					return fmt.Errorf("تکمیل «%s» الزامی است", f.Label)
				}
			}
		}
		for key := range p.Fields {
			if !known[key] {
				return errors.New("فیلد ارسال‌شده برای این نوع پروفایل تعریف نشده است")
			}
		}
	}
	if p.GroupID == "" {
		if len(p.Jobs) > 0 || len(p.Filters) > 0 {
			return errors.New("ابتدا گروه تخصصی را انتخاب کنید")
		}
		return nil
	}
	g := FindGroup(p.GroupID)
	if g == nil {
		return errors.New("گروه تخصصی نامعتبر است")
	}
	if !unique(p.Jobs) {
		return errors.New("عنوان شغلی تکراری است")
	}
	for _, job := range p.Jobs {
		if !Contains(g.Jobs, job) {
			return fmt.Errorf("عنوان «%s» در گروه «%s» وجود ندارد", job, g.Label)
		}
	}
	return ValidateFilters(p.GroupID, p.Filters)
}
