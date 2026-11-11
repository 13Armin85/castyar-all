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
	"sync"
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
	all := decode("/jobs")
	if all.Total != 35 || len(all.Items) != 35 {
		t.Fatalf("reference samples missing: %+v", all)
	}
	if mine := decode("/jobs?mode=mine"); mine.Total != 0 || len(mine.Items) != 0 || mine.HasMore {
		t.Fatal("profile without specialties must not receive unrelated personal recommendations")
	}
	for _, j := range all.Items {
		if !j.Sample || j.Remaining < 1 || j.Recommended {
			t.Fatal("incorrect sample/recommendation")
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
	var applied application
	if err = json.Unmarshal(call("POST", applicationPath, nil, 201), &applied); err != nil {
		t.Fatal(err)
	}
	if applied.ID == 0 || applied.CreatedAt.IsZero() {
		t.Fatal("application not persisted")
	}
	var duplicate application
	_ = json.Unmarshal(call("POST", applicationPath, nil, 200), &duplicate)
	if duplicate != applied {
		t.Fatal("retry changed the existing application")
	}
	if d := readDetail(detailPath); d.Application == nil || *d.Application != applied {
		t.Fatal("application missing after reopening")
	}
	// New sessions only see their own applications for the same call.
	firstClient := client
	otherJar, _ := cookiejar.New(nil)
	client = &http.Client{Jar: otherJar, Timeout: 20 * time.Second}
	call("POST", "/auth/register", map[string]string{"email": "other-opportunity@example.test", "password": "opportunities-password", "first": "Other", "last": "Artist"}, 201)
	if readDetail(detailPath).Application != nil {
		t.Fatal("another user's application exposed")
	}
	call("POST", applicationPath, nil, 201)
	client = firstClient
	if d := readDetail(detailPath); d.Application == nil || *d.Application != applied {
		t.Fatal("another user overwrote application")
	}
	for _, path := range []string{"/jobs/0", "/jobs/-1", "/jobs/invalid", "/jobs/9223372036854775808", "/jobs/9999999"} {
		call("GET", path, nil, 404)
		call("POST", path+"/applications", nil, 404)
	}
	// Simultaneous first submissions remain one durable record.
	concurrentPath := fmt.Sprintf("/jobs/%d/applications", all.Items[2].ID)
	var submissions sync.WaitGroup
	results := make(chan error, 6)
	for i := 0; i < 6; i++ {
		submissions.Add(1)
		go func() {
			defer submissions.Done()
			req, e := http.NewRequestWithContext(ctx, "POST", server.URL+"/api/v1"+concurrentPath, nil)
			if e != nil {
				results <- e
				return
			}
			req.Header.Set("X-Requested-With", "Castyar")
			r, e := client.Do(req)
			if e != nil {
				results <- e
				return
			}
			defer r.Body.Close()
			if r.StatusCode != 200 && r.StatusCode != 201 {
				results <- fmt.Errorf("concurrent application: %d", r.StatusCode)
			}
		}()
	}
	submissions.Wait()
	close(results)
	for e := range results {
		t.Error(e)
	}
	var count int
	if err = infra.DB.QueryRow(ctx, "SELECT count(*) FROM job_applications WHERE call_id=$1", all.Items[2].ID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("duplicate rows: %d, %v", count, err)
	}
	females := decode("/jobs?gender=female")
	for _, j := range females.Items {
		if j.Gender != "female" && j.Gender != "any" {
			t.Fatal("gender predicate failed")
		}
	}
	page := decode("/jobs?limit=3&offset=2")
	if len(page.Items) != 3 || page.Total != 35 || !page.HasMore || page.Items[0].ID != all.Items[2].ID {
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
}
