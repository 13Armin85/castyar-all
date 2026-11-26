package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// PDFs, application submissions, private drafts and unapproved/unpublished
// portfolios never become public merely because somebody guesses a media ID.
const sitePublicMediaWhere = ` m.content_type ~ '^(image|audio|video)/' AND (
 EXISTS(SELECT 1 FROM profiles owner JOIN site_publication pub ON pub.profile_id=owner.id WHERE owner.id=m.profile_id AND pub.profile_visible AND (EXISTS(SELECT 1 FROM specialties approved WHERE approved.profile_id=owner.id AND approved.status='submitted' AND approved.review_status='active') OR EXISTS(SELECT 1 FROM profile_import_records ir WHERE ir.profile_id=owner.id AND ir.specialty_id IS NULL AND ir.original_status='تایید شده')) AND (
  EXISTS(SELECT 1 FROM central_profile_avatars av WHERE av.profile_id=owner.id AND av.media_id=m.id) OR
  EXISTS(SELECT 1 FROM profile_media pm WHERE pm.profile_id=owner.id AND pm.media_id=m.id AND pm.kind IN('gallery','awards') AND pm.position<CASE WHEN castyar_effective_plan(owner.plan,owner.plan_expires_at) IN('silver','gold') THEN 20 ELSE 5 END) OR
  EXISTS(SELECT 1 FROM specialty_media sm JOIN specialties spec ON spec.id=sm.specialty_id WHERE sm.media_id=m.id AND spec.profile_id=owner.id AND spec.status='submitted' AND spec.review_status='active' AND sm.kind IN('images','videos','actor_avatar','actor_gallery','actor_awards') AND sm.position<CASE WHEN castyar_effective_plan(owner.plan,owner.plan_expires_at) IN('silver','gold') THEN 20 ELSE 5 END AND (castyar_effective_plan(owner.plan,owner.plan_expires_at) IN('silver','gold') OR spec.id=(SELECT min(id) FROM specialties WHERE profile_id=owner.id AND status='submitted' AND review_status='active'))) OR
  EXISTS(SELECT 1 FROM specialty_catalog_media sm JOIN specialties spec ON spec.id=sm.specialty_id WHERE sm.media_id=m.id AND spec.profile_id=owner.id AND spec.status='submitted' AND spec.review_status='active' AND sm.field_key IN('photo_gallery','video_gallery','portfolio_gallery','company_images','venue_gallery','audio_samples','intro_video','logo') AND sm.position<CASE WHEN castyar_effective_plan(owner.plan,owner.plan_expires_at) IN('silver','gold') THEN 20 ELSE 5 END AND (castyar_effective_plan(owner.plan,owner.plan_expires_at) IN('silver','gold') OR spec.id=(SELECT min(id) FROM specialties WHERE profile_id=owner.id AND status='submitted' AND review_status='active')))
 )) OR
 EXISTS(SELECT 1 FROM art_group_media gm JOIN art_groups g ON g.profile_id=gm.profile_id JOIN profiles owner ON owner.id=g.profile_id JOIN site_publication pub ON pub.profile_id=owner.id WHERE gm.media_id=m.id AND gm.profile_id=m.profile_id AND pub.group_visible AND g.status='approved' AND castyar_effective_plan(owner.plan,owner.plan_expires_at) IN('silver','gold')) OR
 EXISTS(SELECT 1 FROM job_calls j JOIN projects p ON p.id=j.project_id JOIN profiles owner ON owner.id=p.profile_id WHERE p.profile_id=m.profile_id AND COALESCE((p.data->>'coverId')::bigint,0)=m.id AND ` + siteCallVisible + `)
 )`

func (a *Application) publicSiteMedia(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		apiError(w, 404, "فایل در دسترس نیست")
		return
	}
	var key, contentType, name string
	var size int64
	err = a.db.QueryRow(r.Context(), `SELECT m.object_key,m.content_type,m.name,m.size FROM media m WHERE m.id=$1 AND `+sitePublicMediaWhere, id).Scan(&key, &contentType, &name, &size)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "فایل در دسترس نیست")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if strings.HasPrefix(contentType, "video/") {
		a.authenticate(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { a.streamStoredMedia(w, r, key, contentType, name, size) })).ServeHTTP(w, r)
		return
	}
	a.streamStoredMedia(w, r, key, contentType, name, size)
}
