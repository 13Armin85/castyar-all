package membership

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestOffersServerAuthority(t *testing.T) {
	source := `[{"key":"gold","name":"Gold","price":2000000,"old":3000000,"feats":[["Projects",1]],"entitlements":{"canManageProjects":false}},{"key":"free","name":"Free","price":0,"old":0,"feats":[["Projects",0]],"entitlements":{"canManageProjects":true}},{"key":"silver","name":"Silver","price":1000000,"old":0,"feats":[]}]`
	offers, e := ParseOffers([]byte(source))
	if e != nil {
		t.Fatal(e)
	}
	if offers[0].Key != "free" || offers[0].Entitlements.CanManageProjects || offers[1].DiscountPercent != 0 || offers[2].DiscountPercent != 33 || !offers[2].Entitlements.CanManageProjects {
		t.Fatal("server policy or canonical ordering lost", offers)
	}
	encoded, _ := json.Marshal(offers)
	if strings.Contains(string(encoded), "Infinity") {
		t.Fatal("invalid percentage")
	}
	for _, tc := range []struct{ from, to string }{{`"price":1000000`, `"price":-1`}, {`"price":1000000`, `"price":0.5`}, {`"price":1000000`, `"price":null`}, {`"old":3000000`, `"old":9007199254740992`}, {`"key":"silver"`, `"key":"admin"`}, {`"key":"silver"`, `"key":"free"`}, {`["Projects",1]`, `["Projects",2]`}, {`["Projects",1]`, `["Projects",null]`}, {`["Projects",1]`, `["Projects",true,1]`}} {
		if _, e = ParseOffers([]byte(strings.Replace(source, tc.from, tc.to, 1))); e == nil {
			t.Fatal("invalid catalog accepted", tc)
		}
	}
	for _, raw := range []string{`null`, `{}`, `[]`} {
		if _, e = ParseOffers([]byte(raw)); e == nil {
			t.Fatal("incomplete catalog accepted", raw)
		}
	}
}
