package httpapi

import "net/http"

func (a *Application) publicCities(w http.ResponseWriter, r *http.Request) {
	page, size, err := sitePaging(r)
	if err != nil {
		a.siteError(w, err)
		return
	}
	base := ` FROM (SELECT min(name) AS name,name_key,array_agg(DISTINCT province ORDER BY province) AS provinces FROM iran_city_directory
 WHERE ($1='' OR name_key LIKE '%'||castyar_city_key($1)||'%' OR province_key LIKE '%'||castyar_city_key($1)||'%') GROUP BY name_key) cities `
	search := siteSearch(r.URL.Query().Get("q"))
	var total int
	if err = a.db.QueryRow(r.Context(), "SELECT count(*)"+base, search).Scan(&total); err != nil {
		a.failure(w, err)
		return
	}
	items, err := siteJSONRows(r.Context(), a.db, `SELECT jsonb_build_object('name',name,'provinces',provinces)`+base+` ORDER BY CASE WHEN name_key=castyar_city_key($1) THEN 0 WHEN name_key LIKE castyar_city_key($1)||'%' THEN 1 ELSE 2 END,name,name_key LIMIT $2 OFFSET $3`, search, size, (page-1)*size)
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, sitePage{Items: items, Total: total, Page: page, PageSize: size})
}
