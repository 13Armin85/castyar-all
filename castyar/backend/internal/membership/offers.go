package membership

import (
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"
)

// Offer is a display contract. Entitlements always come from the server policy,
// never from CMS feature descriptions or a browser-supplied price or plan.
type Offer struct {
	Key             string    `json:"key"`
	Name            string    `json:"name"`
	Icon            string    `json:"icon"`
	Description     string    `json:"desc"`
	Price           int64     `json:"price"`
	Old             int64     `json:"old"`
	Recommended     bool      `json:"rec"`
	Features        []Feature `json:"feats"`
	DiscountPercent int64     `json:"discountPercent"`
	Entitlements    Plan      `json:"entitlements"`
}
type Feature struct {
	Text    string
	Enabled bool
}

func (f Feature) MarshalJSON() ([]byte, error) { return json.Marshal([2]any{f.Text, f.Enabled}) }

// ParseOffers accepts only the configured product plans and exact, nonnegative
// integer prices that JavaScript can represent. Invalid configuration fails
// closed instead of fabricating prices or returning a partially valid catalog.
func ParseOffers(data []byte) ([]Offer, error) {
	var raw []struct {
		Key         string              `json:"key"`
		Name        string              `json:"name"`
		Icon        string              `json:"icon"`
		Description string              `json:"desc"`
		Price       *int64              `json:"price"`
		Old         int64               `json:"old"`
		Recommended bool                `json:"rec"`
		Features    [][]json.RawMessage `json:"feats"`
	}
	invalid := errors.New("invalid membership catalog configuration")
	if json.Unmarshal(data, &raw) != nil || len(raw) != len(plans) {
		return nil, invalid
	}
	byID := map[string]Offer{}
	for _, r := range raw {
		policy, ok := Get(r.Key)
		if !ok || r.Price == nil || *r.Price < 0 || *r.Price > 9007199254740991 || r.Old < 0 || r.Old > 9007199254740991 || strings.TrimSpace(r.Name) == "" || len(r.Name) > 200 || len(r.Icon) > 80 || len(r.Description) > 1200 || len(r.Features) > 40 {
			return nil, invalid
		}
		if _, exists := byID[r.Key]; exists {
			return nil, invalid
		}
		if r.Key == "free" && (*r.Price != 0 || r.Old != 0) {
			return nil, invalid
		}
		p := Offer{Key: r.Key, Name: r.Name, Icon: r.Icon, Description: r.Description, Price: *r.Price, Old: r.Old, Recommended: r.Recommended, Entitlements: policy, Features: []Feature{}}
		if p.Old > p.Price {
			p.DiscountPercent = ((p.Old-p.Price)*100 + p.Old/2) / p.Old
		}
		for _, f := range r.Features {
			var text string
			if len(f) != 2 || json.Unmarshal(f[0], &text) != nil || strings.TrimSpace(text) == "" || utf8.RuneCountInString(text) > 300 {
				return nil, invalid
			}
			var enabled bool
			if json.Unmarshal(f[1], &enabled) != nil {
				var number int
				if json.Unmarshal(f[1], &number) != nil || (number != 0 && number != 1) {
					return nil, invalid
				}
				enabled = number == 1
			} else if string(f[1]) == "null" {
				return nil, invalid
			}
			p.Features = append(p.Features, Feature{Text: text, Enabled: enabled})
		}
		byID[r.Key] = p
	}
	out := make([]Offer, 0, len(plans))
	for _, p := range plans {
		offer, ok := byID[p.ID]
		if !ok {
			return nil, invalid
		}
		out = append(out, offer)
	}
	return out, nil
}
