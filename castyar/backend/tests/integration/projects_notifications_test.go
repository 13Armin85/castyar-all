//go:build integration

package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"image"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/httpapi"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/storage"
)

// All state is in disposable PostgreSQL/Redis/MinIO/identity containers.
func TestProjectsNotificationsEndToEnd(t *testing.T) {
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
	defer infra.Close(ctx)
	migrator, err := database.NewMigrator(infra.DB, filepath.Join("..", "..", "migrations"))
	if err != nil {
		t.Fatal(err)
	}
	defer migrator.Close()
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	// Exercise the complete project workflow with the actual restricted runtime
	// policy; fixture setup deliberately retains a separate administrative pool.
	if _, err = infra.DB.Exec(ctx, "CREATE ROLE castyar_runtime_test NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS"); err != nil {
		t.Fatal(err)
	}
	var dbName, dbOwner string
	if err = infra.DB.QueryRow(ctx, "SELECT current_database(),current_user").Scan(&dbName, &dbOwner); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"runtime-db-grants.sql", "runtime-profile-grants.sql"} {
		policy, e := os.ReadFile(filepath.Join("..", "..", "..", "deploy", name))
		if e != nil {
			t.Fatal(e)
		}
		sql := strings.NewReplacer("__DATABASE__", dbName, "__OWNER__", dbOwner, "__RUNTIME__", "castyar_runtime_test").Replace(string(policy))
		if _, e = infra.DB.Exec(ctx, sql); e != nil {
			t.Fatal(e)
		}
	}
	runtimeConfig := infra.DB.Config()
	runtimeConfig.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, "SET ROLE castyar_runtime_test")
		return err
	}
	runtimeDB, err := pgxpool.NewWithConfig(ctx, runtimeConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer runtimeDB.Close()
	for _, sql := range []string{"CREATE TABLE public.forbidden_table(id integer)", "CREATE TEMP TABLE forbidden_temp(id integer)", "UPDATE profiles SET plan='gold'", "DELETE FROM goose_db_version", "SELECT rolpassword FROM pg_authid", "CREATE ROLE forbidden_role"} {
		if _, err := runtimeDB.Exec(ctx, sql); err == nil {
			t.Fatalf("runtime accepted privileged SQL: %s", sql)
		}
	}
	app := httpapi.NewApplication(runtimeDB, infra.Redis, infra.Storage, false, slog.New(slog.NewTextHandler(os.Stdout, nil)), identity.client)
	server := httptest.NewServer(httpapi.NewHandler("test", "test", nil, time.Second, logging.Discard(), app))
	defer server.Close()
	client := func() *http.Client {
		jar, _ := cookiejar.New(nil)
		return &http.Client{Jar: jar, Timeout: 20 * time.Second}
	}
	owner, artist, stranger := client(), client(), client()
	call := func(c *http.Client, method, path string, body any, want int) []byte {
		t.Helper()
		var input io.Reader
		if body != nil {
			raw, e := json.Marshal(body)
			if e != nil {
				t.Fatal(e)
			}
			input = bytes.NewReader(raw)
		}
		r, e := http.NewRequest(method, server.URL+"/api/v1"+path, input)
		if e != nil {
			t.Fatal(e)
		}
		r.Header.Set("X-Requested-With", "Castyar")
		r.Header.Set("Content-Type", "application/json")
		resp, e := c.Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer resp.Body.Close()
		raw, e := io.ReadAll(resp.Body)
		if e != nil {
			t.Fatal(e)
		}
		if resp.StatusCode != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, resp.StatusCode, want, raw)
		}
		return raw
	}
	register := func(c *http.Client, email string) int64 {
		t.Helper()
		call(c, "POST", "/auth/register", map[string]any{"email": email, "password": "reference-seven-integration-password", "first": "Artist", "last": "Test"}, 201)
		var identityID string
		var me map[string]any
		json.Unmarshal(call(c, "GET", "/me", nil, 200), &me)
		identityID = me["userId"].(string)
		var id int64
		if e := infra.DB.QueryRow(ctx, "SELECT id FROM profiles WHERE identity_user_id=$1", identityID).Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	ownerID := register(owner, "owner-seven@example.test")
	artistID := register(artist, "artist-seven@example.test")
	strangerID := register(stranger, "stranger-seven@example.test")
	lookup := fmt.Sprintf("/members/castyar_%d", ownerID)
	call(artist, "GET", lookup, nil, 200)
	lookupKey := fmt.Sprintf("castyar:member-lookups:%d", artistID)
	if err := infra.Redis.Set(ctx, lookupKey, "30", time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	call(artist, "GET", lookup, nil, 429)
	call(stranger, "GET", lookup, nil, 200)
	if err := infra.Redis.Del(ctx, lookupKey).Err(); err != nil {
		t.Fatal(err)
	}
	uploadPDF := func(c *http.Client) map[string]any {
		t.Helper()
		var data bytes.Buffer
		writer := multipart.NewWriter(&data)
		part, e := writer.CreateFormFile("file", "resume.pdf")
		if e != nil {
			t.Fatal(e)
		}
		part.Write([]byte("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"))
		writer.Close()
		req, e := http.NewRequest("POST", server.URL+"/api/v1/media?kind=catalog", &data)
		if e != nil {
			t.Fatal(e)
		}
		req.Header.Set("X-Requested-With", "Castyar")
		req.Header.Set("Content-Type", writer.FormDataContentType())
		resp, e := c.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != 201 {
			t.Fatalf("upload: %d %s", resp.StatusCode, raw)
		}
		var media map[string]any
		json.Unmarshal(raw, &media)
		return media
	}
	uploadCover := func(c *http.Client) map[string]any {
		t.Helper()
		var content, body bytes.Buffer
		if err := png.Encode(&content, image.NewNRGBA(image.Rect(0, 0, 2, 2))); err != nil {
			t.Fatal(err)
		}
		writer := multipart.NewWriter(&body)
		part, err := writer.CreateFormFile("file", "private-cover.png")
		if err != nil {
			t.Fatal(err)
		}
		part.Write(content.Bytes())
		writer.Close()
		req, _ := http.NewRequest("POST", server.URL+"/api/v1/media?kind=catalog", &body)
		req.Header.Set("X-Requested-With", "Castyar")
		req.Header.Set("Content-Type", writer.FormDataContentType())
		resp, err := c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != 201 {
			t.Fatalf("cover upload: %d", resp.StatusCode)
		}
		var media map[string]any
		if err := json.NewDecoder(resp.Body).Decode(&media); err != nil {
			t.Fatal(err)
		}
		return media
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, e := infra.DB.Exec(ctx, sql, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec("UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '1 year' WHERE id=$1", ownerID)
	exec("UPDATE profiles SET plan='silver',plan_expires_at=now()+interval '1 year' WHERE id=$1", artistID)
	exec("UPDATE profiles SET plan='gold',plan_expires_at=now()+interval '1 year' WHERE id=$1", strangerID)
	resume := uploadPDF(artist)
	call(owner, "GET", fmt.Sprintf("/media/%.0f", resume["id"].(float64)), nil, 404)
	project := map[string]any{"type": "casting", "owner": "personal", "ownerName": "Test producer", "name": "Reference seven project", "summary": "A real server-side casting project", "genre": "فیلم کوتاه", "province": "تهران", "city": "تهران", "start": "۱۴۰۵/۰۹/۰۱", "end": "۱۴۰۵/۱۰/۰۱", "status": "active"}
	project["city"] = "شیراز"
	call(owner, "POST", "/projects", map[string]any{"data": project}, 422)
	project["city"], project["end"] = "تهران", "۱۴۰۵/۰۸/۰۱"
	call(owner, "POST", "/projects", map[string]any{"data": project}, 422)
	project["end"] = "۱۴۰۵/۱۰/۰۱"
	cover := uploadCover(owner)
	coverPath := fmt.Sprintf("/media/%.0f", cover["id"].(float64))
	project["coverId"] = cover["id"]
	var created struct {
		ID      int64 `json:"id"`
		Version int64 `json:"version"`
	}
	json.Unmarshal(call(owner, "POST", "/projects", map[string]any{"data": project}, 200), &created)
	if created.ID == 0 {
		t.Fatal("missing project ID")
	}
	call(owner, "GET", coverPath, nil, 200)
	call(stranger, "GET", coverPath, nil, 404)
	var storedProvince, storedEnd string
	if err := infra.DB.QueryRow(ctx, "SELECT data->>'province', data->>'end' FROM projects WHERE id=$1", created.ID).Scan(&storedProvince, &storedEnd); err != nil || storedProvince != "تهران" || storedEnd != "۱۴۰۵/۱۰/۰۱" {
		t.Fatalf("project province/end not persisted: %q %q %v", storedProvince, storedEnd, err)
	}
	var storedOwner, expectedOwner string
	if err := infra.DB.QueryRow(ctx, "SELECT data->>'ownerName' FROM projects WHERE id=$1", created.ID).Scan(&storedOwner); err != nil {
		t.Fatal(err)
	}
	if err := infra.DB.QueryRow(ctx, "SELECT btrim(first_name || ' ' || last_name) FROM profile_accounts WHERE profile_id=$1", ownerID).Scan(&expectedOwner); err != nil {
		t.Fatal(err)
	}
	if storedOwner != expectedOwner {
		t.Fatal("personal owner name was taken from the browser")
	}
	project["owner"] = "group"
	project["ownerName"] = "Forged group name"
	call(owner, "POST", "/projects", map[string]any{"data": project}, 422)
	exec("INSERT INTO art_groups(profile_id,name,year,topic,city) VALUES($1,'Other group',1400,'theatre','Tehran')", strangerID)
	call(owner, "POST", "/projects", map[string]any{"data": project}, 422)
	exec("INSERT INTO art_groups(profile_id,name,year,topic,city) VALUES($1,'Owned group',1400,'theatre','Tehran')", ownerID)
	var grouped struct {
		ID      int64 `json:"id"`
		Version int64 `json:"version"`
	}
	json.Unmarshal(call(owner, "POST", "/projects", map[string]any{"data": project}, 200), &grouped)
	if err := infra.DB.QueryRow(ctx, "SELECT data->>'ownerName' FROM projects WHERE id=$1", grouped.ID).Scan(&storedOwner); err != nil || storedOwner != "Owned group" {
		t.Fatalf("group name not resolved from owner's record: %s %v", storedOwner, err)
	}
	exec("UPDATE art_groups SET name='Renamed group' WHERE profile_id=$1", ownerID)
	call(owner, "PUT", fmt.Sprint("/projects/", grouped.ID), map[string]any{"data": project, "version": grouped.Version}, 200)
	if err := infra.DB.QueryRow(ctx, "SELECT data->>'ownerName' FROM projects WHERE id=$1", grouped.ID).Scan(&storedOwner); err != nil || storedOwner != "Renamed group" {
		t.Fatalf("edited project did not use current group name: %s %v", storedOwner, err)
	}
	exec("DELETE FROM projects WHERE id=$1", grouped.ID)
	exec("DELETE FROM art_groups WHERE profile_id IN($1,$2)", ownerID, strangerID)
	project["owner"] = "company"
	call(owner, "POST", "/projects", map[string]any{"data": project}, 422)
	project["owner"] = "personal"
	project["type"] = "equipment"
	call(owner, "POST", "/projects", map[string]any{"data": project}, 422)
	project["type"] = "casting"
	call(artist, "POST", "/projects", map[string]any{"data": project}, 403)
	project["coverId"] = 0
	call(stranger, "PUT", fmt.Sprint("/projects/", created.ID), map[string]any{"data": project, "version": created.Version}, 409)
	project["coverId"] = cover["id"]
	var others []any
	json.Unmarshal(call(stranger, "GET", "/projects", nil, 200), &others)
	if len(others) != 0 {
		t.Fatal("foreign project leaked")
	}
	casting := map[string]any{"projectId": created.ID, "role": "writer", "title": "Screenwriter wanted", "desc": "Please send your original short synopsis for our project.", "gender": "فرقی ندارد", "ageMin": 18, "ageMax": 60, "subs": map[string]any{"text": map[string]any{"on": true, "required": true, "words": 300, "brief": "Synopsis"}}, "deadline": time.Now().AddDate(0, 0, 30).Format("2006-01-02"), "capacity": 2, "visibility": "public", "status": "open", "autoMsg": "Thank you, we received your submission."}
	var published struct {
		ID      int64 `json:"id"`
		Version int64 `json:"version"`
	}
	json.Unmarshal(call(owner, "POST", "/calls", map[string]any{"data": casting}, 200), &published)
	if published.ID == 0 {
		t.Fatal("missing call ID")
	}
	call(stranger, "GET", coverPath, nil, 200)
	exec("UPDATE job_calls SET visibility='invite' WHERE id=$1", published.ID)
	call(stranger, "GET", coverPath, nil, 404)
	call(artist, "GET", coverPath, nil, 404)
	exec("INSERT INTO job_invitations(call_id,profile_id) VALUES($1,$2) ON CONFLICT DO NOTHING", published.ID, artistID)
	call(artist, "GET", coverPath, nil, 200)
	exec("DELETE FROM job_invitations WHERE call_id=$1 AND profile_id=$2", published.ID, artistID)
	exec("UPDATE job_calls SET visibility='public',published=false WHERE id=$1", published.ID)
	call(stranger, "GET", coverPath, nil, 404)
	exec("UPDATE job_calls SET published=true WHERE id=$1", published.ID)
	call(stranger, "GET", fmt.Sprint("/calls/", published.ID, "/applications"), nil, 404)
	call(owner, "POST", fmt.Sprint("/jobs/", published.ID, "/applications"), map[string]any{"payload": map[string]any{}}, 404)
	casting["subs"].(map[string]any)["file"] = map[string]any{"on": true, "required": false}
	call(owner, "PUT", fmt.Sprint("/calls/", published.ID), map[string]any{"data": casting, "version": published.Version}, 200)
	answer := map[string]any{"values": map[string]string{"text": strings.Repeat("Original synopsis ", 5)}, "files": map[string]any{"file": []any{resume}}, "consent": true}
	var workflow struct {
		Version int64 `json:"version"`
	}
	json.Unmarshal(call(artist, "POST", fmt.Sprint("/jobs/", published.ID, "/applications"), map[string]any{"payload": answer, "version": 0}, 200), &workflow)
	var applications []struct {
		ID      int64  `json:"id"`
		Version int64  `json:"version"`
		Note    string `json:"note"`
	}
	json.Unmarshal(call(owner, "GET", fmt.Sprint("/calls/", published.ID, "/applications"), nil, 200), &applications)
	if len(applications) != 1 {
		t.Fatalf("applications: %d", len(applications))
	}
	a := applications[0]
	call(owner, "GET", fmt.Sprintf("/media/%.0f", resume["id"].(float64)), nil, 200)
	call(stranger, "GET", fmt.Sprintf("/media/%.0f", resume["id"].(float64)), nil, 404)
	path := fmt.Sprint("/applications/", a.ID, "/review")
	call(stranger, "PUT", path, map[string]any{"status": "accepted", "rating": 5, "note": "foreign", "version": a.Version}, 404)
	call(owner, "PUT", path, map[string]any{"status": "short", "rating": 4, "note": "Private review note", "version": a.Version}, 200)
	call(owner, "PUT", path, map[string]any{"status": "accepted", "rating": 4, "note": "stale", "version": a.Version}, 409)
	response := call(artist, "GET", fmt.Sprint("/jobs/", published.ID), nil, 200)
	if bytes.Contains(response, []byte("Private review note")) {
		t.Fatal("internal note leaked to artist")
	}
	call(owner, "POST", fmt.Sprint("/applications/", a.ID, "/requests"), map[string]any{"type": "more_info", "message": "Please revise the ending of the synopsis.", "hours": 72, "version": a.Version + 1}, 200)
	var detail struct {
		Workflow struct {
			Version int64  `json:"version"`
			Status  string `json:"status"`
		} `json:"workflow"`
	}
	json.Unmarshal(call(artist, "GET", fmt.Sprint("/jobs/", published.ID), nil, 200), &detail)
	if detail.Workflow.Status != "revision" {
		t.Fatal("revision not visible")
	}
	call(artist, "POST", fmt.Sprint("/jobs/", published.ID, "/applications"), map[string]any{"payload": answer, "version": detail.Workflow.Version}, 200)
	var pending int
	if err = infra.DB.QueryRow(ctx, "SELECT count(*) FROM application_requests WHERE application_id=$1 AND completed_at IS NULL", a.ID).Scan(&pending); err != nil || pending != 0 {
		t.Fatalf("request was not completed: %d %v", pending, err)
	}
	var inbox struct {
		Items []struct {
			ID    int64  `json:"id"`
			Title string `json:"t"`
			Href  string `json:"href"`
		} `json:"items"`
		Unread int `json:"unread"`
	}
	json.Unmarshal(call(artist, "GET", "/notifications/inbox", nil, 200), &inbox)
	if inbox.Unread < 3 {
		t.Fatalf("notifications missing: %d", inbox.Unread)
	}
	var ownerInbox struct {
		Items []struct {
			Title string `json:"t"`
		} `json:"items"`
	}
	json.Unmarshal(call(owner, "GET", "/notifications/inbox", nil, 200), &ownerInbox)
	found := false
	for _, n := range ownerInbox.Items {
		if n.Title == "درخواست جدید برای فراخوان" {
			found = true
		}
	}
	if !found {
		t.Fatal("owner missing application notification")
	}
	foreignNotice := inbox.Items[0].ID
	call(stranger, "POST", "/notifications/read", map[string]int64{"id": foreignNotice}, 200)
	var unread bool
	if err = infra.DB.QueryRow(ctx, "SELECT unread FROM notifications WHERE id=$1", foreignNotice).Scan(&unread); err != nil || !unread {
		t.Fatal("cross-user mark read changed notification")
	}
	call(artist, "POST", "/notifications/read", map[string]int{"id": 0}, 200)
	json.Unmarshal(call(artist, "GET", "/notifications/inbox", nil, 200), &inbox)
	if inbox.Unread != 0 {
		t.Fatal("read all did not persist")
	}
	exec("UPDATE profiles SET plan_expires_at=now()-interval '1 day' WHERE id=$1", ownerID)
	call(owner, "GET", "/projects", nil, 403)
	call(stranger, "GET", fmt.Sprint("/jobs/", published.ID), nil, 404)
	// Previously submitted applications stay available for follow-up after expiry.
	call(artist, "GET", fmt.Sprint("/jobs/", published.ID), nil, 200)
	exec("UPDATE profiles SET plan_expires_at=now()-interval '1 day' WHERE id=$1", artistID)
	var history struct {
		Total int `json:"total"`
	}
	json.Unmarshal(call(artist, "GET", "/jobs?scope=applications", nil, 200), &history)
	if history.Total != 1 {
		t.Fatalf("expired applicant lost submitted history: %d", history.Total)
	}
	var before, after int
	infra.DB.QueryRow(ctx, "SELECT count(*) FROM notifications WHERE profile_id=$1", ownerID).Scan(&before)
	call(owner, "GET", "/notifications/inbox", nil, 200)
	call(owner, "GET", "/notifications/inbox", nil, 200)
	infra.DB.QueryRow(ctx, "SELECT count(*) FROM notifications WHERE profile_id=$1", ownerID).Scan(&after)
	if after != before+1 {
		t.Fatalf("expiry reminder not idempotent: %d -> %d", before, after)
	}
}
