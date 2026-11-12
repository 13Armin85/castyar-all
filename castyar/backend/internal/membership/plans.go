// Package membership implements only the entitlements in castyar-4.zip.
package membership

import (
	_ "embed"
	"encoding/json"
)

// A nil limit means that the reference defines no plan-specific count limit.
// Normal request-size, file-size and ownership validation still applies.
type Plan struct {
	ID                string `json:"id"`
	Name              string `json:"name"`
	Specialties       *int   `json:"specialties"`
	SpecialtyRoles    *int   `json:"specialtyRoles"`
	SpecialtyImages   int    `json:"specialtyImages"`
	SpecialtyVideos   *int   `json:"specialtyVideos"`
	PublicGallery     int    `json:"publicGallery"`
	Awards            int    `json:"awards"`
	CanApply          bool   `json:"canApply"`
	CanManageProjects bool   `json:"canManageProjects"`
	CanManageGroups   bool   `json:"canManageGroups"`
}

//go:embed plans.json
var catalog []byte

var plans []Plan

func init() {
	if err := json.Unmarshal(catalog, &plans); err != nil {
		panic(err)
	}
}

func Get(id string) (Plan, bool) {
	for _, p := range plans {
		if p.ID == id {
			return p, true
		}
	}
	return Plan{}, false
}

// For fails closed to free entitlements for unrecognized plans.
func For(id string) Plan {
	if p, ok := Get(id); ok {
		return p
	}
	return plans[0]
}

func All() []Plan { return append([]Plan(nil), plans...) }

func Exceeded(limit *int, count int) bool { return limit != nil && count > *limit }
