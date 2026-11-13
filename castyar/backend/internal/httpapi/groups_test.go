package httpapi

import "testing"

func TestGroupPublicationValidation(t *testing.T) {
	valid := artGroup{Name: "گروه تئاتر", Year: 1400, Topic: "تئاتر", City: "تهران", Agreed: true, Cover: []Media{{ID: 1}}, Images: []Media{{ID: 2}}}
	if err := validateArtGroup(valid, 1405); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name   string
		change func(*artGroup)
	}{
		{"missing consent", func(g *artGroup) { g.Agreed = false }},
		{"future year", func(g *artGroup) { g.Year = 1406 }},
		{"missing cover", func(g *artGroup) { g.Cover = nil }},
		{"missing portfolio", func(g *artGroup) { g.Images = nil }},
		{"unknown topic", func(g *artGroup) { g.Topic = "unknown" }},
		{"member overflow including leader", func(g *artGroup) { g.Members = make([]groupMember, 50) }},
		{"member not resolved", func(g *artGroup) { g.Members = []groupMember{{PID: "someone"}} }},
		{"member without handle", func(g *artGroup) { g.Members = []groupMember{{ProfileID: 1}} }},
		{"too many images", func(g *artGroup) { g.Images = make([]Media, 21) }},
		{"too many videos", func(g *artGroup) { g.Videos = make([]Media, 11) }},
	} {
		t.Run(test.name, func(t *testing.T) {
			g := valid
			test.change(&g)
			if validateArtGroup(g, 1405) == nil {
				t.Fatal("invalid publication accepted")
			}
		})
	}
}
