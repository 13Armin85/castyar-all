//go:build integration

package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"castyar/backend/internal/bootstrap"
	"castyar/backend/internal/catalog"
	"castyar/backend/internal/httpapi"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/storage"
)

// Uses isolated real PostgreSQL, Redis and MinIO, never the developer's data.
func TestApplicationFlow(t *testing.T) {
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
	t.Cleanup(func() {
		if err := infra.Close(ctx); err != nil {
			t.Error(err)
		}
	})
	migrator, err := database.NewMigrator(infra.DB, filepath.Join("..", "..", "migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if err := migrator.Close(); err != nil {
		t.Fatal(err)
	}
	app := httpapi.NewApplication(infra.DB, infra.Redis, infra.Storage, false, logging.Discard(), identity.client)
	server := httptest.NewServer(httpapi.NewHandler("test", "test", nil, time.Second, logging.Discard(), app))
	defer server.Close()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Jar: jar, Timeout: 20 * time.Second}
	call := func(method, path string, body any, want int) []byte {
		t.Helper()
		var input io.Reader
		if body != nil {
			data, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			input = bytes.NewReader(data)
		}
		req, err := http.NewRequestWithContext(ctx, method, server.URL+"/api/v1"+path, input)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("X-Requested-With", "Castyar")
		req.Header.Set("Content-Type", "application/json")
		response, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		data, err := io.ReadAll(response.Body)
		if err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != want {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, response.StatusCode, want, data)
		}
		return data
	}
	upload := func(kind, expected string, want int) httpapi.Media {
		t.Helper()
		var picture, body bytes.Buffer
		if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 3, 3))); err != nil {
			t.Fatal(err)
		}
		writer := multipart.NewWriter(&body)
		part, err := writer.CreateFormFile("file", "portrait.png")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(picture.Bytes()); err != nil {
			t.Fatal(err)
		}
		if err := writer.Close(); err != nil {
			t.Fatal(err)
		}
		path := "/api/v1/media?kind=" + kind
		switch kind {
		case "avatar":
			path = "/api/v1/avatar?expected=" + expected
		case "legacy-avatar":
			path = "/api/v1/media?kind=avatar"
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, server.URL+path, &body)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", writer.FormDataContentType())
		req.Header.Set("X-Requested-With", "Castyar")
		response, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		data, err := io.ReadAll(response.Body)
		if err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != want {
			t.Fatalf("upload = %d: %s", response.StatusCode, data)
		}
		if want != http.StatusCreated {
			return httpapi.Media{}
		}
		var media httpapi.Media
		if err := json.Unmarshal(data, &media); err != nil {
			t.Fatal(err)
		}
		return media
	}
	call("GET", "/me", nil, 401)
	credentials := map[string]string{"email": "artist@example.test", "password": "safe-integration-password", "first": "Artist", "last": "Test"}
	call("POST", "/auth/register", credentials, 201)
	var me struct {
		Account     httpapi.Account     `json:"account"`
		Profile     httpapi.Profile     `json:"profile"`
		Version     int64               `json:"version"`
		Preferences httpapi.Preferences `json:"preferences"`
	}
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Preferences.Theme != "light" {
		t.Fatal("new user theme is not light")
	}
	// Reject client-assigned privileges before any profile/version mutation.
	for _, field := range []string{"plan", "planExpiresAt", "identityId", "profileId", "verified"} {
		call("PUT", "/me", map[string]any{"account": me.Account, "profile": me.Profile, "version": me.Version, field: "gold"}, 400)
	}
	// Exercise query inputs through authenticated handlers and the real database.
	// A city is free text: SQL syntax must remain an ordinary bound value.
	injection := "' OR 1=1; SELECT pg_sleep(10); --"
	for _, key := range []string{"group", "type", "age", "gender", "experience", "mode", "scope", "limit", "offset"} {
		call("GET", "/jobs?"+url.Values{key: {injection}}.Encode(), nil, 422)
	}
	var filtered struct {
		Total int `json:"total"`
	}
	if err := json.Unmarshal(call("GET", "/jobs?"+url.Values{"city": {injection}}.Encode(), nil, 200), &filtered); err != nil || filtered.Total != 0 {
		t.Fatal("SQL query value altered the filter", err)
	}
	call("GET", "/jobs/"+url.PathEscape("1 OR 1=1"), nil, 404)
	call("PUT", "/me/preferences", map[string]string{"theme": "dark"}, 200)
	call("PUT", "/me/preferences", map[string]string{"theme": "system"}, 422)
	initialVersion := me.Version
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Preferences.Theme != "dark" || me.Version != initialVersion {
		t.Fatal("theme did not persist independently")
	}
	me.Profile.Biography = "A durable biography"
	call("PUT", "/me", map[string]any{"account": me.Account, "profile": me.Profile, "version": me.Version}, 200)
	call("PUT", "/me", map[string]any{"account": me.Account, "profile": me.Profile, "version": me.Version}, 409)
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Profile.Biography != "A durable biography" {
		t.Fatal("profile did not persist")
	}
	var biography string
	if err := infra.DB.QueryRow(ctx, "SELECT biography FROM profile_details LIMIT 1").Scan(&biography); err != nil || biography != "A durable biography" {
		t.Fatalf("normalized biography: %q, %v", biography, err)
	}
	var jsonColumns, credentialColumns int
	// Catalog answers intentionally use the three JSON fields added in migration 5.
	// Other application state and all authentication credentials stay normalized.
	if err := infra.DB.QueryRow(ctx, "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('json','jsonb') AND NOT (table_name='profile_catalog' AND column_name IN ('fields','filters') OR table_name='specialties' AND column_name IN ('filters','catalog') OR table_name='job_calls' AND column_name='application_schema' OR table_name IN ('job_application_drafts','job_applications') AND column_name='payload')").Scan(&jsonColumns); err != nil {
		t.Fatal(err)
	}
	if err := infra.DB.QueryRow(ctx, "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('password_hash','token_hash') AND NOT (table_name='central_browser_sessions' AND column_name='token_hash')").Scan(&credentialColumns); err != nil {
		t.Fatal(err)
	}
	if jsonColumns != 0 || credentialColumns != 0 {
		t.Fatal("application database contains document state or authentication credentials")
	}
	me.Account.First = "Account only"
	call("PUT", "/me/account", map[string]any{"account": me.Account, "nid": "0012345678", "version": me.Version}, 200)
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Profile.Biography != "A durable biography" || me.Account.First != "Account only" {
		t.Fatal("account save changed public profile")
	}
	me.Profile.Biography = "Explicit public save"
	me.Profile.NID = "9999999999"
	profileVersion := me.Version
	call("PUT", "/me/profile", map[string]any{"profile": me.Profile, "version": profileVersion}, 200)
	call("PUT", "/me/profile", map[string]any{"profile": me.Profile, "version": profileVersion}, 409)
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Profile.NID != "0012345678" || me.Account.First != "Account only" || me.Profile.Biography != "Explicit public save" {
		t.Fatal("public save changed account data")
	}
	me.Profile.Gallery = make([]httpapi.Media, 6)
	call("PUT", "/me", map[string]any{"account": me.Account, "profile": me.Profile, "version": me.Version}, 422)
	me.Profile.Gallery = nil
	me.Profile.Avatar = "https://evil.example/image.png"
	call("PUT", "/me", map[string]any{"account": me.Account, "profile": me.Profile, "version": me.Version}, 422)
	me.Profile.Avatar = ""
	call("POST", "/media?kind=avatar", nil, 400)
	avatar := upload("avatar", "", http.StatusCreated)
	upload("avatar", "", http.StatusConflict)
	previousAvatar := avatar
	avatar = upload("avatar", strings.TrimPrefix(previousAvatar.URL, "/api/v1/avatar/"), http.StatusCreated)
	call("GET", strings.TrimPrefix(previousAvatar.URL, "/api/v1"), nil, 404)
	call("GET", strings.TrimPrefix(avatar.URL, "/api/v1"), nil, 200)
	avatar = upload("legacy-avatar", "", http.StatusCreated)
	call("GET", strings.TrimPrefix(avatar.URL, "/api/v1"), nil, 200)
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Profile.Avatar != avatar.URL {
		t.Fatal("central avatar missing from profile")
	}
	// A normal profile save cannot clear the global user's avatar.
	me.Profile.Avatar = ""
	gallery := upload("gallery", "", http.StatusCreated)
	me.Profile.Gallery = []httpapi.Media{gallery}
	call("PUT", "/me", map[string]any{"account": me.Account, "profile": me.Profile, "version": me.Version}, 200)
	call("DELETE", "/media/"+strconv.FormatInt(gallery.ID, 10), nil, 409)
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Profile.Avatar != avatar.URL {
		t.Fatal("profile save erased central avatar")
	}
	me.Profile.Gallery = nil
	call("PUT", "/me", map[string]any{"account": me.Account, "profile": me.Profile, "version": me.Version}, 200)
	call("DELETE", "/media/"+strconv.FormatInt(gallery.ID, 10), nil, 200)
	call("GET", "/media/"+strconv.FormatInt(gallery.ID, 10), nil, 404)
	call("POST", "/me/identity", map[string]string{"nid": "0012345678"}, 501)
	media := upload("images", "", http.StatusCreated)
	call("GET", "/media/"+strconv.FormatInt(media.ID, 10), nil, 200)
	mediaPath := server.URL + "/api/v1/media/" + strconv.FormatInt(media.ID, 10)
	getMedia := func(headers map[string]string, want int) *http.Response {
		t.Helper()
		req, e := http.NewRequestWithContext(ctx, "GET", mediaPath, nil)
		if e != nil {
			t.Fatal(e)
		}
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		response, e := client.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		_, _ = io.Copy(io.Discard, response.Body)
		_ = response.Body.Close()
		if response.StatusCode != want {
			t.Fatalf("conditional/range media: got %d want %d", response.StatusCode, want)
		}
		return response
	}
	first := getMedia(nil, 200)
	etag := first.Header.Get("ETag")
	if etag == "" || first.Header.Get("Cache-Control") != "private, no-cache" || first.Header.Get("Vary") != "Cookie" {
		t.Fatal("private media cache is unsafe")
	}
	getMedia(map[string]string{"If-None-Match": etag}, 304)
	partial := getMedia(map[string]string{"Range": "bytes=0-9"}, 206)
	if partial.ContentLength != 10 || partial.Header.Get("Content-Range") == "" {
		t.Fatal("incorrect partial media response")
	}
	getMedia(map[string]string{"Range": "bytes=999999999-"}, 416)
	getMedia(map[string]string{"Range": "bytes=invalid"}, 416)
	getMedia(map[string]string{"Range": "bytes=0-9", "If-Range": etag}, 206)
	getMedia(map[string]string{"Range": "bytes=0-9", "If-Range": `"outdated"`}, 200)
	var beforeSequence, afterSequence int64
	if err := infra.DB.QueryRow(ctx, "SELECT last_value FROM profiles_id_seq").Scan(&beforeSequence); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 4; i++ {
		call("GET", "/me", nil, 200)
	}
	if err := infra.DB.QueryRow(ctx, "SELECT last_value FROM profiles_id_seq").Scan(&afterSequence); err != nil || beforeSequence != afterSequence {
		t.Fatal("authenticated reads allocated profile IDs", err)
	}
	s := httpapi.Specialty{Group: "acting", Step: 4, Roles: catalog.FindGroup("acting").Jobs[:1], Abilities: []string{"درام"}, Experience: "interested", Travel: "no", Images: []httpapi.Media{media}, Actor: httpapi.Profile{Langs: []string{"فارسی"}, SpecialAppearanceStatus: "no", Appearance: httpapi.Appearance{Height: "۱ تا ۱٫۳ متر", Weight: "متوسط", Hair: "مشکی", Eyes: "قهوه\u200cای"}}}
	var draft httpapi.Specialty
	if err := json.Unmarshal(call("POST", "/specialties", s, 200), &draft); err != nil {
		t.Fatal(err)
	}
	call("PUT", "/specialties/"+strconv.FormatInt(draft.ID, 10)+"?submit=true", s, 200)
	call("POST", "/specialties?submit=true", s, 403)
	var records []httpapi.Specialty
	if err := json.Unmarshal(call("GET", "/specialties", nil, 200), &records); err != nil {
		t.Fatal(err)
	}
	if len(records) != 1 || records[0].Status != "submitted" {
		t.Fatalf("specialties did not persist: %+v", records)
	}
	// Group ownership, publication, expiry, stale-write and injection regression.
	group := map[string]any{"name": "'); DROP TABLE profiles; --", "year": 1400, "topic": "تئاتر", "city": "تهران", "instagram": "", "travel": false, "cover": []httpapi.Media{media}, "images": []httpapi.Media{media}, "videos": []httpapi.Media{}, "members": []map[string]string{{"name": "عضو گروه", "pid": "artist"}}, "agreed": true, "status": "approved", "version": 0}
	call("PUT", "/groups", group, 403)
	var owner int64
	if err := infra.DB.QueryRow(ctx, "SELECT id FROM profiles ORDER BY id LIMIT 1").Scan(&owner); err != nil {
		t.Fatal(err)
	}
	if _, err := infra.DB.Exec(ctx, "UPDATE profiles SET plan='silver',plan_expires_at=now()+interval '1 day' WHERE id=$1", owner); err != nil {
		t.Fatal(err)
	}
	var savedGroup map[string]any
	if err := json.Unmarshal(call("PUT", "/groups", group, 200), &savedGroup); err != nil {
		t.Fatal(err)
	}
	if savedGroup["status"] != "review" || savedGroup["name"] != group["name"] {
		t.Fatal("publication state or parameterization failed", savedGroup)
	}
	call("PUT", "/groups", group, 409)
	group["version"] = savedGroup["version"]
	var extraSpecialty httpapi.Specialty
	if err := json.Unmarshal(call("POST", "/specialties?submit=true", s, 200), &extraSpecialty); err != nil {
		t.Fatal(err)
	}
	call("DELETE", strings.TrimPrefix(media.URL, "/api/v1"), nil, 409)
	if _, err := infra.DB.Exec(ctx, "UPDATE profiles SET plan_expires_at=now()-interval '1 second' WHERE id=$1", owner); err != nil {
		t.Fatal(err)
	}
	var snapshot map[string]any
	_ = json.Unmarshal(call("GET", "/me", nil, 200), &snapshot)
	if snapshot["plan"] != "expired" || snapshot["entitlements"].(map[string]any)["canApply"] != false {
		t.Fatal("expired subscription retained paid access")
	}
	call("PUT", "/groups", group, 403)
	call("PUT", "/specialties/"+strconv.FormatInt(extraSpecialty.ID, 10)+"?submit=true", s, 403)
	call("PUT", "/specialties/"+strconv.FormatInt(draft.ID, 10)+"?submit=true", s, 200)
	call("GET", "/groups", nil, 200)
	call("GET", "/history", nil, 200)
	call("GET", "/dashboard", nil, 200)
	if _, err := infra.DB.Exec(ctx, "UPDATE profiles SET plan='free',plan_expires_at=NULL WHERE id=$1", owner); err != nil {
		t.Fatal(err)
	}
	call("POST", "/auth/logout", nil, 200)
	call("GET", "/me", nil, 401)
	call("POST", "/auth/login", credentials, 200)
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Preferences.Theme != "dark" {
		t.Fatal("theme lost after login")
	}
	call("GET", "/specialties", nil, 200)
	call("DELETE", strings.TrimPrefix(avatar.URL, "/api/v1"), nil, 200)
	call("GET", strings.TrimPrefix(avatar.URL, "/api/v1"), nil, 404)
	call("POST", "/auth/logout", nil, 200)
	credentials["email"] = "another@example.test"
	call("POST", "/auth/register", credentials, 201)
	if err := json.Unmarshal(call("GET", "/me", nil, 200), &me); err != nil {
		t.Fatal(err)
	}
	if me.Preferences.Theme != "light" {
		t.Fatal("theme leaked across users")
	}
	call("GET", "/media/"+strconv.FormatInt(media.ID, 10), nil, 404)
	call("DELETE", "/media/"+strconv.FormatInt(media.ID, 10), nil, 404)
	getMedia(map[string]string{"Range": "bytes=0-9", "If-Range": etag}, 404)
	if got := strings.TrimSpace(string(call("GET", "/groups", nil, 200))); got != "null" {
		t.Fatal("group leaked across accounts", got)
	}
	if _, err := infra.DB.Exec(ctx, "UPDATE profiles SET plan='silver' WHERE id<>$1", owner); err != nil {
		t.Fatal(err)
	}
	group["version"] = 0
	call("PUT", "/groups", group, 422)
	getMedia(map[string]string{"If-None-Match": etag}, 404)
	call("PUT", "/specialties/"+strconv.FormatInt(draft.ID, 10)+"?submit=true", s, 404)
}
