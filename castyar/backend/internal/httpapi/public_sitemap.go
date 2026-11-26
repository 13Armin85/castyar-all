package httpapi

import (
	"net/http"
	"strconv"
)

// Lightweight, bounded records for XML generation; never fetch full profiles
// or private publication data to construct a sitemap.
func (a *Application) publicSitemap(w http.ResponseWriter, r *http.Request) {
	page, size := 1, 500
	for key, target := range map[string]*int{"page": &page, "limit": &size} {
		if raw := r.URL.Query().Get(key); raw != "" {
			n, e := strconv.Atoi(raw)
			if e != nil || n < 1 || key == "limit" && n > 1000 || key == "page" && n > 100000 {
				apiError(w, 422, "Invalid sitemap page")
				return
			}
			*target = n
		}
	}
	base := `WITH entries AS (
 SELECT 'talent'::text AS kind,p.handle AS id,GREATEST(p.updated_at,v.updated_at) AS modified FROM profiles p JOIN site_publication v ON v.profile_id=p.id WHERE ` + siteTalentWhere + `
 UNION ALL SELECT 'call',j.id::text,j.updated_at FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles owner ON owner.id=p.profile_id WHERE ` + siteCallVisible + ` AND j.visibility='public'
 UNION ALL SELECT 'group',p.handle,GREATEST(g.updated_at,v.updated_at) FROM art_groups g JOIN profiles p ON p.id=g.profile_id JOIN site_publication v ON v.profile_id=p.id WHERE ` + siteGroupVisible + `
 UNION ALL SELECT c.kind,c.slug,c.updated_at FROM site_content c WHERE c.kind IN('article','workshop') AND c.published AND NOT c.is_example ) `
	var total int
	if e := a.db.QueryRow(r.Context(), base+"SELECT count(*) FROM entries").Scan(&total); e != nil {
		a.failure(w, e)
		return
	}
	items, e := siteJSONRows(r.Context(), a.db, base+`SELECT jsonb_build_object('kind',kind,'id',id,'modified',modified) FROM entries ORDER BY kind,id LIMIT $1 OFFSET $2`, size, (page-1)*size)
	if e != nil {
		a.failure(w, e)
		return
	}
	writeJSON(w, 200, sitePage{Items: items, Total: total, Page: page, PageSize: size})
}
