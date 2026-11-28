package httpapi

import (
	"castyar/backend/internal/membership"
	"context"
	"net/http"
)

func readMembershipOffers(ctx context.Context, q rowQuerier) ([]membership.Offer, error) {
	var raw []byte
	if err := q.QueryRow(ctx, `SELECT data->'PLAN_DATA' FROM site_settings WHERE key='public_design'`).Scan(&raw); err != nil {
		return nil, err
	}
	return membership.ParseOffers(raw)
}
func (a *Application) publicMembership(w http.ResponseWriter, r *http.Request) {
	offers, err := readMembershipOffers(r.Context(), a.db)
	if err != nil {
		a.failure(w, err)
		return
	}
	// Payment stays disabled until a verified gateway and server-side payment
	// workflow exist. A browser or a CMS setting cannot activate purchases.
	writeJSON(w, 200, map[string]any{"plans": offers, "paymentAvailable": false})
}
