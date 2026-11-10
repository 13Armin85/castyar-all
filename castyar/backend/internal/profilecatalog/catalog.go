// Package profilecatalog preserves the supplied profile types and specialty schemas.
package profilecatalog

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
	"math"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"
)

//go:embed data/profile-types.json
var typesJSON []byte

//go:embed data/specialty-groups.json
var groupsJSON []byte

type Option struct {
	Value string `json:"value"`
	Label string `json:"label"`
}
type Options struct {
	Items     []Option        `json:"items"`
	Multiple  bool            `json:"multiple"`
	Max       int             `json:"max"`
	Accepted  json.RawMessage `json:"accepted"`
	ItemLabel string          `json:"item_label"`
}
type Field struct {
	Key      string   `json:"key"`
	Label    string   `json:"label"`
	Type     string   `json:"type"`
	Options  *Options `json:"options"`
	Required bool     `json:"is_required"`
	Order    int      `json:"sort_order"`
}
type Subtype struct {
	ID          int64   `json:"id"`
	Slug        string  `json:"slug"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
	Fields      []Field `json:"fields"`
}
type Type struct {
	ID          int64     `json:"id"`
	Slug        string    `json:"slug"`
	Name        string    `json:"name"`
	Description *string   `json:"description"`
	Fields      []Field   `json:"fields"`
	Subtypes    []Subtype `json:"subtypes"`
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
type Catalog struct {
	Types  []Type  `json:"profileTypes"`
	Groups []Group `json:"groups"`
}
type Profile struct {
	TypeID     int64                      `json:"typeId"`
	SubtypeIDs []int64                    `json:"subtypeIds"`
	Fields     map[string]json.RawMessage `json:"fields"`
	Status     string                     `json:"status"`
}

var Data = load()

func load() Catalog {
	var c Catalog
	var g struct {
		Data []Group `json:"data"`
	}
	if err := json.Unmarshal(bytes.TrimPrefix(typesJSON, []byte{239, 187, 191}), &c.Types); err != nil {
		panic(err)
	}
	if err := json.Unmarshal(bytes.TrimPrefix(groupsJSON, []byte{239, 187, 191}), &g); err != nil {
		panic(err)
	}
	c.Groups = g.Data
	return c
}
func FindType(id int64) *Type {
	for i := range Data.Types {
		if Data.Types[i].ID == id {
			return &Data.Types[i]
		}
	}
	return nil
}
func FindGroup(id string) *Group {
	for i := range Data.Groups {
		if Data.Groups[i].ID == id {
			return &Data.Groups[i]
		}
	}
	return nil
}
func Contains(items []string, value string) bool {
	for _, x := range items {
		if x == value {
			return true
		}
	}
	return false
}
func Empty(value json.RawMessage) bool {
	if len(value) == 0 {
		return true
	}
	var s string
	if json.Unmarshal(value, &s) == nil {
		return strings.TrimSpace(s) == ""
	}
	return string(value) == "null" || string(value) == "[]" || string(value) == "{}"
}
func Validate(p Profile) error {
	t := FindType(p.TypeID)
	if t == nil {
		return fmt.Errorf("نوع پروفایل نامعتبر است")
	}
	if p.Status != "draft" && p.Status != "complete" {
		return fmt.Errorf("وضعیت پروفایل نامعتبر است")
	}
	allowed := map[int64]bool{}
	for _, s := range t.Subtypes {
		allowed[s.ID] = true
	}
	seen := map[int64]bool{}
	for _, id := range p.SubtypeIDs {
		if !allowed[id] || seen[id] {
			return fmt.Errorf("زیرنوع پروفایل نامعتبر یا تکراری است")
		}
		seen[id] = true
	}
	fields := map[string]Field{}
	for _, f := range t.Fields {
		fields[f.Key] = f
	}
	for key, value := range p.Fields {
		f, ok := fields[key]
		if !ok {
			return fmt.Errorf("فیلد %s برای این نوع پروفایل تعریف نشده است", key)
		}
		if err := validateValue(f, value); err != nil {
			return fmt.Errorf("%s: %w", f.Label, err)
		}
	}
	if p.Status == "complete" {
		for _, f := range t.Fields {
			if f.Required && Empty(p.Fields[f.Key]) {
				return fmt.Errorf("تکمیل «%s» الزامی است", f.Label)
			}
		}
	}
	return nil
}
func validateValue(f Field, v json.RawMessage) error {
	if Empty(v) {
		return nil
	}
	bad := func() error { return fmt.Errorf("مقدار نامعتبر است") }
	switch f.Type {
	case "text", "textarea", "rich_text", "select":
		var s string
		if json.Unmarshal(v, &s) != nil {
			return bad()
		}
		if utf8.RuneCountInString(s) > 20000 {
			return fmt.Errorf("متن بیش از حد طولانی است")
		}
		if f.Type == "text" && utf8.RuneCountInString(s) > 500 {
			return bad()
		}
		if f.Type == "select" {
			valid := false
			if f.Options != nil {
				for _, o := range f.Options.Items {
					if o.Value == s {
						valid = true
					}
				}
			}
			if !valid {
				return bad()
			}
		}
		if f.Type == "rich_text" {
			return safeHTML(s)
		}
	case "number":
		var n float64
		if json.Unmarshal(v, &n) != nil || math.IsNaN(n) || math.IsInf(n, 0) || n < 0 || n > 1e12 {
			return bad()
		}
	case "multiselect", "list":
		var items []string
		if json.Unmarshal(v, &items) != nil || len(items) > 200 {
			return bad()
		}
		seen := map[string]bool{}
		for _, s := range items {
			if strings.TrimSpace(s) == "" || len(s) > 2000 || seen[s] {
				return bad()
			}
			seen[s] = true
			if f.Type == "multiselect" {
				valid := false
				if f.Options != nil {
					for _, o := range f.Options.Items {
						if s == o.Value {
							valid = true
						}
					}
				}
				if !valid {
					return bad()
				}
			}
			if f.Key == "social_links" {
				u, err := url.Parse(s)
				if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
					return fmt.Errorf("لینک باید با http یا https شروع شود")
				}
			}
		}
	case "date":
		var d struct {
			Y int `json:"y"`
			M int `json:"m"`
			D int `json:"d"`
		}
		if json.Unmarshal(v, &d) != nil || d.Y < 1200 || d.Y > 1500 || d.M < 1 || d.M > 12 || d.D < 1 || d.D > 31 || d.M > 6 && d.D > 30 || d.M == 12 && d.D > esfand(d.Y) {
			return bad()
		}
	case "json":
		var obj map[string]json.RawMessage
		if json.Unmarshal(v, &obj) != nil || len(v) > 20000 {
			return fmt.Errorf("یک شیء JSON معتبر وارد کنید")
		}
	case "gallery", "video_gallery", "file":
		var items []json.RawMessage
		if json.Unmarshal(v, &items) != nil {
			return bad()
		}
		max := 1
		if f.Options != nil && f.Options.Max > 0 {
			max = f.Options.Max
		}
		if len(items) > max {
			return fmt.Errorf("حداکثر %d فایل مجاز است", max)
		}
	default:
		return fmt.Errorf("نوع فیلد پشتیبانی نمی‌شود")
	}
	return nil
}

// Persian leap-year calculation, matching the existing frontend calendar.
func esfand(y int) int {
	breaks := []int{-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178}
	jp := breaks[0]
	jump := 0
	for _, jm := range breaks[1:] {
		jump = jm - jp
		if y < jm {
			break
		}
		jp = jm
	}
	n := y - jp
	if jump-n < 6 {
		n = n - jump + (jump+4)/33*33
	}
	leap := ((n+1)%33 - 1) % 4
	if leap == -1 {
		leap = 4
	}
	if leap == 0 {
		return 30
	}
	return 29
}
func safeHTML(value string) error {
	nodes, err := html.ParseFragment(strings.NewReader(value), &html.Node{Type: html.ElementNode, Data: "div", DataAtom: atom.Div})
	if err != nil {
		return fmt.Errorf("متن غنی نامعتبر است")
	}
	allowed := map[string]bool{"p": true, "br": true, "b": true, "strong": true, "i": true, "em": true, "ul": true, "ol": true, "li": true, "h2": true, "h3": true, "blockquote": true, "a": true, "div": true}
	var check func(*html.Node) error
	check = func(n *html.Node) error {
		if n.Type == html.ElementNode {
			if !allowed[n.Data] {
				return fmt.Errorf("قالب HTML مجاز نیست")
			}
			for _, a := range n.Attr {
				if n.Data == "a" && a.Key == "href" {
					u, e := url.Parse(a.Val)
					if e != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
						return fmt.Errorf("لینک نامعتبر است")
					}
				} else {
					return fmt.Errorf("ویژگی HTML مجاز نیست")
				}
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			if e := check(c); e != nil {
				return e
			}
		}
		return nil
	}
	for _, n := range nodes {
		if e := check(n); e != nil {
			return e
		}
	}
	return nil
}
func ValidateAnswers(group string, answers map[string][]string) error {
	g := FindGroup(group)
	if g == nil {
		return fmt.Errorf("گروه شغلی نامعتبر است")
	}
	for key, values := range answers {
		index, err := strconv.Atoi(key)
		if err != nil || strconv.Itoa(index) != key || index < 0 || index >= len(g.Schema) {
			return fmt.Errorf("بخش تخصص نامعتبر است")
		}
		seen := map[string]bool{}
		for _, value := range values {
			if strings.HasPrefix(value, "__LABEL__:") || !Contains(g.Schema[index].Items, value) || seen[value] {
				return fmt.Errorf("گزینهٔ تخصص نامعتبر است")
			}
			seen[value] = true
		}
	}
	return nil
}
func Accepted(f Field) []string {
	if f.Type == "gallery" {
		return []string{"image/*"}
	}
	if f.Type == "video_gallery" {
		return []string{"video/*"}
	}
	if f.Options == nil {
		return nil
	}
	var s string
	if json.Unmarshal(f.Options.Accepted, &s) == nil {
		return []string{s}
	}
	var items []string
	_ = json.Unmarshal(f.Options.Accepted, &items)
	return items
}
func Allows(f Field, contentType string) bool {
	for _, x := range Accepted(f) {
		if x == contentType || strings.HasSuffix(x, "/*") && strings.HasPrefix(contentType, strings.TrimSuffix(x, "*")) {
			return true
		}
	}
	return false
}
