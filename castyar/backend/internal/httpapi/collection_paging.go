package httpapi

import (
	"context"
	"errors"
	"github.com/go-chi/chi/v5"
	"net/http"
	"strconv"
)

func collectionID(r *http.Request, key string) (int64, error) {
	raw := r.URL.Query().Get(key)
	if chi.URLParam(r, key) != "" {
		raw = chi.URLParam(r, key)
	}
	if raw == "" {
		return 0, nil
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n <= 0 {
		return 0, errors.New("Invalid record identifier")
	}
	return n, nil
}
func (a *Application) collectionCounts(ctx context.Context, query string, owner int64) (map[string]int, error) {
	rows, err := a.db.Query(ctx, query, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{"all": 0}
	for rows.Next() {
		var key string
		var count int
		if err = rows.Scan(&key, &count); err != nil {
			return nil, err
		}
		out[key] = count
		out["all"] += count
	}
	return out, rows.Err()
}

// Existing integrations may still expect an array. Application screens use
// explicit page/limit and always receive the bounded SQL page and exact count.
func collectionResult(w http.ResponseWriter, r *http.Request, items any, total, page, size int, counts map[string]int) {
	if !r.URL.Query().Has("page") && !r.URL.Query().Has("limit") {
		writeJSON(w, 200, items)
		return
	}
	writeJSON(w, 200, map[string]any{"items": items, "total": total, "page": page, "pageSize": size, "counts": counts})
}
