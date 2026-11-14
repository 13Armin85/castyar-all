//go:build integration

package integration

import (
	"bytes"
	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/catalog"
	"castyar/backend/internal/httpapi"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/storage"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func TestOpportunityDiscoveryAndSpecialtyTitles(t *testing.T) {
	ctx := context.Background()
	identity := startIdentity(t, ctx)
	cfg := loadConfig(t, merge(baseEnv(), startPostgres(t, ctx), startRedis(t, ctx), startMinio(t, ctx)))
	if _, err := storage.New(cfg.Storage).EnsureBucket(ctx); err != nil {
		t.Fatal(err)
	}
	infra, err := bootstrap.Connect(ctx, cfg, logging.Discard(), bootstrap.Requirements{Database: true, Cache: true, Storage: true})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = infra.Close(ctx) })
	migrator, err := database.NewMigrator(infra.DB, filepath.Join("..", "..", "migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	_ = migrator.Close()
	app := httpapi.NewApplication(infra.DB, infra.Redis, infra.Storage, false, logging.Discard(), identity.client)
	server := httptest.NewServer(httpapi.NewHandler("test", "test", nil, time.Second, logging.Discard(), app))
	defer server.Close()
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar, Timeout: 20 * time.Second}
	call := func(method, path string, body any, want int) []byte {
		t.Helper()
		var input io.Reader
		if body != nil {
			b, e := json.Marshal(body)
			if e != nil {
				t.Fatal(e)
			}
			input = bytes.NewReader(b)
		}
		req, e := http.NewRequestWithContext(ctx, method, server.URL+"/api/v1"+path, input)
		if e != nil {
			t.Fatal(e)
		}
		req.Header.Set("X-Requested-With", "Castyar")
		req.Header.Set("Content-Type", "application/json")
		r, e := client.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		defer r.Body.Close()
		b, _ := io.ReadAll(r.Body)
		if r.StatusCode != want {
			t.Fatalf("%s: %d %s", path, r.StatusCode, b)
		}
		return b
	}
	call("GET", "/jobs", nil, 401)
	call("GET", "/jobs/1", nil, 401)
	call("POST", "/jobs/1/applications", nil, 401)
	call("POST", "/auth/register", map[string]string{"email": "opportunities@example.test", "password": "opportunities-password", "first": "Job", "last": "Test"}, 201)
	type item struct {
		ID          int64  `json:"id"`
		Gender      string `json:"gender"`
		City        string `json:"city"`
		Group       string `json:"group"`
		Sample      bool   `json:"sample"`
		Recommended bool   `json:"recommended"`
		Remaining   int    `json:"remainingDays"`
	}
	type list struct {
		Items   []item `json:"items"`
		Total   int    `json:"total"`
		HasMore bool   `json:"hasMore"`
	}
	decode := func(path string) list {
		t.Helper()
		var l list
		if e := json.Unmarshal(call("GET", path, nil, 200), &l); e != nil {
			t.Fatal(e)
		}
		return l
	}
	if seeded := decode("/jobs"); seeded.Total != 0 || len(seeded.Items) != 0 {
		t.Fatal("production samples must not appear in discovery")
	}
	// This disposable database uses the historical seed shapes as explicit test
	// fixtures. Production never reclassifies sample records as real calls.
	if _, err = infra.DB.Exec(ctx, "UPDATE job_calls SET is_sample=false WHERE is_sample"); err != nil {
		t.Fatal(err)
	}
	all := decode("/jobs")
	if all.Total != 35 || len(all.Items) != 35 {
		t.Fatalf("test calls missing: %+v", all)
	}
	if mine := decode("/jobs?mode=mine"); mine.Total != 0 || len(mine.Items) != 0 || mine.HasMore {
		t.Fatal("profile without specialties must not receive unrelated personal recommendations")
	}
	for _, j := range all.Items {
		if j.Sample || j.Remaining < 1 || j.Recommended {
			t.Fatal("incorrect call/recommendation")
		}
	}
	// Detail copy and the current user's application are read from PostgreSQL.
	detailPath := fmt.Sprintf("/jobs/%d", all.Items[0].ID)
	applicationPath := detailPath + "/applications"
	type application struct {
		ID        int64     `json:"id"`
		CreatedAt time.Time `json:"createdAt"`
	}
	type detail struct {
		ID           int64        `json:"id"`
		Description  string       `json:"description"`
		Requirements string       `json:"requirements"`
		Organizer    string       `json:"organizer"`
		Application  *application `json:"application"`
		RequiresPlan bool         `json:"requiresPlan"`
	}
	readDetail := func(path string) detail {
		t.Helper()
		var d detail
		if e := json.Unmarshal(call("GET", path, nil, 200), &d); e != nil {
			t.Fatal(e)
		}
		return d
	}
	if d := readDetail(detailPath); d.ID != all.Items[0].ID || d.Description == "" || d.Requirements == "" || d.Organizer == "" || d.Application != nil {
		t.Fatalf("missing detail or application leaked: %+v", d)
	}
	if _, err = infra.DB.Exec(ctx, "UPDATE job_calls SET description=$1 WHERE id=$2", "Database detail update", all.Items[0].ID); err != nil {
		t.Fatal(err)
	}
	if readDetail(detailPath).Description != "Database detail update" {
		t.Fatal("detail did not read updated database copy")
	}

	// Server-backed v4 workflow: entitlements, drafts, submissions and revisions.
	workflow := func() map[string]any {
		var value map[string]any
		if err := json.Unmarshal(call("GET", detailPath, nil, 200), &value); err != nil {
			t.Fatal(err)
		}
		return value["workflow"].(map[string]any)
	}
	call("POST", applicationPath, map[string]any{"plan": "gold"}, 403)
	if workflow()["canSend"] != false {
		t.Fatal("free plan bypassed entitlement")
	}
	var firstOwner int64
	if err = infra.DB.QueryRow(ctx, "SELECT id FROM profiles LIMIT 1").Scan(&firstOwner); err != nil {
		t.Fatal(err)
	}
	if _, err = infra.DB.Exec(ctx, "INSERT INTO job_invitations(call_id,profile_id) VALUES($1,$2)", all.Items[0].ID, firstOwner); err != nil {
		t.Fatal(err)
	}
	if workflow()["invited"] != true || workflow()["canSend"] != true {
		t.Fatal("direct invitation did not unlock submission")
	}
	if decode("/jobs?scope=invitations").Total != 1 {
		t.Fatal("invitation list missing")
	}
	// Use a text specification to test persistence without synthetic file bytes.
	if _, err = infra.DB.Exec(ctx, `UPDATE job_calls SET application_schema='{"attendance":false,"fee":0,"note":"","fields":[{"key":"material0","title":"Writing","type":"text","hint":"","min":1,"max":1}]}' WHERE id=$1`, all.Items[0].ID); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"values": map[string]string{"material0": "A durable text sample containing more than twenty characters."}, "files": map[string]any{}, "consent": false}
	var draftSaved map[string]any
	if err = json.Unmarshal(call("PUT", detailPath+"/draft", map[string]any{"payload": payload, "version": 0}, 200), &draftSaved); err != nil {
		t.Fatal(err)
	}
	if workflow()["version"] != float64(1) {
		t.Fatal("draft lost after reopening")
	}
	call("PUT", detailPath+"/draft", map[string]any{"payload": payload, "version": 0}, 409)
	call("POST", applicationPath, map[string]any{"payload": payload, "version": 1}, 200)
	if workflow()["status"] != "pending" || decode("/jobs?scope=applications").Total != 1 {
		t.Fatal("submission not persisted")
	}
	call("POST", applicationPath, map[string]any{"payload": payload, "version": 2}, 409)
	call("POST", detailPath+"/sample-response", nil, 404)
	// Applicants cannot manufacture organizer decisions. Simulate an external
	// organizer only inside this isolated fixture database.
	if _, err = infra.DB.Exec(ctx, "UPDATE job_applications SET status='revision',revision_key='material0',version=version+1 WHERE call_id=$1 AND profile_id=$2", all.Items[0].ID, firstOwner); err != nil {
		t.Fatal(err)
	}
	if workflow()["status"] != "revision" {
		t.Fatal("organizer revision missing")
	}
	call("PUT", detailPath+"/draft", map[string]any{"payload": payload, "version": 3}, 200)
	if workflow()["version"] != float64(4) {
		t.Fatal("revision draft lost")
	}
	call("POST", applicationPath, map[string]any{"payload": payload, "version": 4}, 200)
	call("POST", detailPath+"/sample-response", nil, 404)
	if _, err = infra.DB.Exec(ctx, "UPDATE job_applications SET status='accepted',revision_key='',version=version+1 WHERE call_id=$1 AND profile_id=$2", all.Items[0].ID, firstOwner); err != nil {
		t.Fatal(err)
	}
	if workflow()["status"] != "accepted" {
		t.Fatal("revised application did not reach acceptance")
	}
	firstClient := client
	otherJar, _ := cookiejar.New(nil)
	client = &http.Client{Jar: otherJar, Timeout: 20 * time.Second}
	call("POST", "/auth/register", map[string]string{"email": "other-opportunity@example.test", "password": "opportunities-password", "first": "Other", "last": "Artist"}, 201)
	if workflow()["status"] != "" || workflow()["invited"] != false || decode("/jobs?scope=all").Total != 0 {
		t.Fatal("another account's data leaked")
	}
	call("POST", applicationPath, nil, 403)
	client = firstClient
	for _, path := range []string{"/jobs/0", "/jobs/-1", "/jobs/invalid", "/jobs/9223372036854775808", "/jobs/9999999"} {
		call("GET", path, nil, 404)
		call("POST", path+"/applications", nil, 404)
	}
	females := decode("/jobs?gender=female")
	for _, j := range females.Items {
		if j.Gender != "female" && j.Gender != "any" {
			t.Fatal("gender predicate failed")
		}
	}
	page := decode("/jobs?limit=3&offset=2")
	// Submitted calls remain in My Jobs and are excluded from discovery.
	if len(page.Items) != 3 || page.Total != all.Total-1 || !page.HasMore || page.Items[0].ID != all.Items[3].ID {
		t.Fatal("pagination failed")
	}
	for _, path := range []string{"/jobs?group=invalid", "/jobs?gender=unknown", "/jobs?mode=evil", "/jobs?limit=0", "/jobs?city=%27%20OR%20true%20--&gender=invalid"} {
		call("GET", path, nil, 422)
	}
	var me struct {
		Account httpapi.Account `json:"account"`
		Profile httpapi.Profile `json:"profile"`
		Version int64           `json:"version"`
		UserID  string          `json:"userId"`
	}
	if err = json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	me.Account.City = "تهران"
	me.Account.Gender = "female"
	me.Account.Birth = &httpapi.Birth{Y: 1380, M: 1, D: 1}
	call("PUT", "/me/account", map[string]any{"account": me.Account, "version": me.Version, "nid": ""}, 200)
	_ = json.Unmarshal(call("GET", "/me", nil, 200), &me)
	me.Profile.Catalog = &catalog.Profile{TypeID: 1, GroupID: "acting", SubtypeIDs: []int64{}, Jobs: []string{}, Fields: map[string]json.RawMessage{}, Filters: map[string][]string{}}
	call("PUT", "/me/profile", map[string]any{"profile": me.Profile, "version": me.Version}, 200)
	mine := decode("/jobs?mode=mine&city=اصفهان")
	if len(mine.Items) == 0 {
		t.Fatal("expected personalized matches")
	}
	for _, j := range mine.Items {
		if j.City != "تهران" || j.Group != "acting" || (j.Gender != "female" && j.Gender != "any") || !j.Recommended {
			t.Fatal("personal filters trusted query or invented profile")
		}
	}
	if _, err = infra.DB.Exec(ctx, "UPDATE job_calls SET published=false WHERE id=$1", all.Items[0].ID); err != nil {
		t.Fatal(err)
	}
	if decode("/jobs").Total != 34 {
		t.Fatal("unpublished call returned")
	}
	call("GET", detailPath, nil, 404)
	call("POST", applicationPath, nil, 404)
	if _, err = infra.DB.Exec(ctx, "UPDATE job_calls SET closes_on=CURRENT_DATE-2 WHERE id=$1", all.Items[1].ID); err != nil {
		t.Fatal(err)
	}
	if decode("/jobs").Total != 33 {
		t.Fatal("expired call returned")
	}
	expiredPath := fmt.Sprintf("/jobs/%d", all.Items[1].ID)
	call("GET", expiredPath, nil, 404)
	call("POST", expiredPath+"/applications", nil, 404)
	var owner, media int64
	if err = infra.DB.QueryRow(ctx, "SELECT id FROM profiles WHERE identity_user_id=$1", me.UserID).Scan(&owner); err != nil {
		t.Fatal(err)
	}
	if err = infra.DB.QueryRow(ctx, "INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'images','test/credit','credit.png','image/png',100) RETURNING id", owner).Scan(&media); err != nil {
		t.Fatal(err)
	}
	s := httpapi.Specialty{Group: "directing", Step: 4, Roles: []string{"کارگردان"}, Experience: "interested", Travel: "no", Images: []httpapi.Media{{ID: media, URL: fmt.Sprintf("/api/v1/media/%d", media), Name: "credit.png", Done: true, ProjectTitle: "فیلم کوتاه من"}}, ReviewStatus: "active"}
	var saved httpapi.Specialty
	if err = json.Unmarshal(call("POST", "/specialties?submit=true", s, 200), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.ReviewStatus != "review" {
		t.Fatal("client approved its own specialty")
	}
	var records []httpapi.Specialty
	_ = json.Unmarshal(call("GET", "/specialties", nil, 200), &records)
	if len(records) != 1 || records[0].Images[0].ProjectTitle != "فیلم کوتاه من" {
		t.Fatal("project title lost")
	}
	if _, err = infra.DB.Exec(ctx, "UPDATE specialties SET review_status='revision' WHERE id=$1", saved.ID); err != nil {
		t.Fatal(err)
	}
	_ = json.Unmarshal(call("GET", "/specialties", nil, 200), &records)
	if records[0].ReviewStatus != "revision" {
		t.Fatal("review status not read from database")
	}
	s.ID = saved.ID
	s.Images[0].ProjectTitle = "نام ویرایش‌شده"
	call("PUT", fmt.Sprintf("/specialties/%d?submit=true", s.ID), s, 200)
	_ = json.Unmarshal(call("GET", "/specialties", nil, 200), &records)
	if records[0].ReviewStatus != "review" || records[0].Images[0].ProjectTitle != "نام ویرایش‌شده" {
		t.Fatal("edit/re-review failed")
	}
	// Real database entitlements, independent of browser controls or a forged body.
	call("POST", "/specialties", httpapi.Specialty{Group: "directing", Step: 1}, 403)
	call("PUT", "/me", map[string]any{"plan": "gold", "version": me.Version}, 400)
	uninvitedPath := fmt.Sprintf("/jobs/%d", all.Items[2].ID)
	call("PUT", uninvitedPath+"/draft", map[string]any{}, 403)
	var mediaItems, videoItems []httpapi.Media
	for _, kind := range []string{"images", "videos"} {
		count, contentType := 21, "image/png"
		if kind == "videos" {
			count, contentType = 6, "video/webm"
		}
		for i := 0; i < count; i++ {
			var id int64
			key := fmt.Sprintf("test/plan/%s/%d", kind, i)
			if err := infra.DB.QueryRow(ctx, "INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,$2,$3,$3,$4,100) RETURNING id", owner, kind, key, contentType).Scan(&id); err != nil {
				t.Fatal(err)
			}
			m := httpapi.Media{ID: id, URL: fmt.Sprintf("/api/v1/media/%d", id), Name: key, Done: true}
			if kind == "images" {
				mediaItems = append(mediaItems, m)
			} else {
				videoItems = append(videoItems, m)
			}
		}
	}
	mediaDraft := httpapi.Specialty{Group: "directing", Step: 4, Images: mediaItems[:6]}
	call("POST", "/specialties", mediaDraft, 422)
	mediaDraft.Images, mediaDraft.Videos = mediaItems[:5], videoItems[:2]
	call("POST", "/specialties", mediaDraft, 422)
	for _, plan := range []string{"silver", "gold"} {
		if _, err := infra.DB.Exec(ctx, "UPDATE profiles SET plan=$2 WHERE id=$1", owner, plan); err != nil {
			t.Fatal(err)
		}
		var snapshot map[string]any
		_ = json.Unmarshal(call("GET", "/me", nil, 200), &snapshot)
		limits := snapshot["entitlements"].(map[string]any)
		if snapshot["plan"] != plan || limits["specialties"] != nil || limits["specialtyVideos"] != nil || limits["canApply"] != true {
			t.Fatalf("incorrect paid entitlements: %v", snapshot)
		}
		var detail map[string]any
		_ = json.Unmarshal(call("GET", uninvitedPath, nil, 200), &detail)
		if detail["workflow"].(map[string]any)["canSend"] != true {
			t.Fatal("paid non-invited user cannot send")
		}
		mediaDraft.Images, mediaDraft.Videos = mediaItems[:20], videoItems
		call("POST", "/specialties", mediaDraft, 200)
		mediaDraft.Images = mediaItems
		call("POST", "/specialties", mediaDraft, 422)
		// The supplied prototype has no paid specialty-count cap.
		for i := 0; i < 21; i++ {
			call("POST", "/specialties", httpapi.Specialty{Group: "directing", Step: 1}, 200)
		}
	}
	if _, err := infra.DB.Exec(ctx, "UPDATE profiles SET plan='free' WHERE id=$1", owner); err != nil {
		t.Fatal(err)
	}
	call("PUT", uninvitedPath+"/draft", map[string]any{}, 403)
	call("POST", "/specialties", httpapi.Specialty{Group: "directing", Step: 1}, 403)
	// The complete JSON catalog is transported unchanged, never a shortened list.
	if !bytes.Equal(call("GET", "/catalog/profile-types", nil, 200), catalog.ProfileTypesJSON) || !bytes.Equal(call("GET", "/catalog/specialty-groups", nil, 200), catalog.SpecialtyGroupsJSON) {
		t.Fatal("catalog API changed the supplied JSON")
	}
	apiJar, _ := cookiejar.New(nil)
	client = &http.Client{Jar: apiJar, Timeout: 20 * time.Second}
	call("POST", "/auth/register", map[string]string{"email": "specialty-api@example.test", "password": "specialty-api-password"}, 201)
	_ = json.Unmarshal(call("GET", "/me", nil, 200), &me)
	var apiOwner int64
	if err := infra.DB.QueryRow(ctx, "SELECT id FROM profiles WHERE identity_user_id=$1", me.UserID).Scan(&apiOwner); err != nil {
		t.Fatal(err)
	}
	apiSpecialty := httpapi.Specialty{Group: "acting", Roles: catalog.FindGroup("acting").Jobs[:1], Step: 2, Catalog: &catalog.Profile{TypeID: 2, SubtypeIDs: []int64{8}, Fields: map[string]json.RawMessage{}}}
	var apiSaved httpapi.Specialty
	_ = json.Unmarshal(call("POST", "/specialties", apiSpecialty, 200), &apiSaved)
	apiSpecialty.ID = apiSaved.ID
	apiPath := fmt.Sprintf("/specialties/%d?submit=true", apiSaved.ID)
	call("PUT", apiPath, apiSpecialty, 422)
	apiSpecialty.Catalog.Fields["first_name"] = json.RawMessage(`"API"`)
	apiSpecialty.Catalog.Fields["last_name"] = json.RawMessage(`"Artist"`)
	apiSpecialty.Catalog.Fields["height"] = json.RawMessage(`"172"`)
	var apiMedia []catalog.Media
	for i := 0; i < 6; i++ {
		var mediaID int64
		if err := infra.DB.QueryRow(ctx, "INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'catalog',$2,'photo.png','image/png',100) RETURNING id", apiOwner, fmt.Sprintf("test/api/%d", i)).Scan(&mediaID); err != nil {
			t.Fatal(err)
		}
		apiMedia = append(apiMedia, catalog.Media{ID: mediaID, URL: fmt.Sprintf("/api/v1/media/%d", mediaID), Name: "photo.png", Done: true})
	}
	apiSpecialty.Catalog.Fields["photo_gallery"], _ = json.Marshal(apiMedia)
	// API field max=50 remains intact, including on free. Only title/count are restricted.
	call("PUT", apiPath, apiSpecialty, 200)
	_ = json.Unmarshal(call("GET", "/specialties", nil, 200), &records)
	if len(records) != 1 || records[0].Catalog == nil || string(records[0].Catalog.Fields["height"]) != `"172"` || records[0].Catalog.SubtypeIDs[0] != 8 {
		t.Fatal("API answers did not survive persistence")
	}
	call("DELETE", fmt.Sprintf("/media/%d", apiMedia[0].ID), nil, 409)
	apiSpecialty.Roles = catalog.FindGroup("acting").Jobs[:2]
	call("PUT", apiPath, apiSpecialty, 422)
	apiSpecialty.Roles = apiSpecialty.Roles[:1]
	call("POST", "/specialties", apiSpecialty, 403)
	if _, err := infra.DB.Exec(ctx, "UPDATE profiles SET plan='silver' WHERE id=$1", apiOwner); err != nil {
		t.Fatal(err)
	}
	apiSpecialty.Roles = catalog.FindGroup("acting").Jobs[:2]
	call("POST", "/specialties", apiSpecialty, 200)
}
