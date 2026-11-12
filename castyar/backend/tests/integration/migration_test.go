//go:build integration

package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/network"
	"github.com/testcontainers/testcontainers-go/wait"
	"golang.org/x/crypto/bcrypt"

	"castyar/backend/internal/avatarmigration"
	"castyar/backend/internal/catalog"
	"castyar/backend/internal/config"
	"castyar/backend/internal/httpapi"
	identityclient "castyar/backend/internal/identity"
	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/platform/logging"
	"castyar/backend/internal/platform/storage"
)

func TestLegacyMigrationPreservesAccountsAndDocuments(t *testing.T) {
	ctx := context.Background()
	identity := startIdentity(t, ctx)
	sourceEnv := startPostgres(t, ctx, network.WithNetwork([]string{"application-db"}, identity.network))
	cfg := loadConfig(t, merge(baseEnv(), sourceEnv, startMinio(t, ctx)))
	objects := storage.New(cfg.Storage)
	if _, err := objects.EnsureBucket(ctx); err != nil {
		t.Fatal(err)
	}
	picture := avatarPicture(t)
	if _, err := objects.S3().PutObject(ctx, &s3.PutObjectInput{Bucket: aws.String(objects.Bucket()), Key: aws.String("legacy/avatar"), Body: bytes.NewReader(picture), ContentType: aws.String("image/png")}); err != nil {
		t.Fatal(err)
	}
	pool, err := database.Open(ctx, cfg.Database, "migration-test")
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	legacyDir := t.TempDir()
	sql, err := os.ReadFile(filepath.Join("..", "..", "migrations", "00001_application.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacyDir, "00001_application.sql"), sql, 0600); err != nil {
		t.Fatal(err)
	}
	legacy, err := database.NewMigrator(pool, legacyDir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	password := "unchanged-legacy-password"
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		t.Fatal(err)
	}
	account := httpapi.Account{First: "Legacy", Last: "Artist", Gender: "female", Birth: &httpapi.Birth{Y: 1372, M: 4, D: 15}, Province: "تهران", City: "تهران", Email: "contact@example.test", Instagram: "legacy_artist", IMDB: "imdb.com/name/nm1234567"}
	var owner int64
	if err := pool.QueryRow(ctx, "INSERT INTO users(email,password_hash,account) VALUES($1,$2,$3) RETURNING id", "legacy@example.test", string(hash), account).Scan(&owner); err != nil {
		t.Fatal(err)
	}
	media := map[string]httpapi.Media{}
	for _, kind := range []string{"avatar", "gallery", "awards", "images", "videos"} {
		var id int64
		if err := pool.QueryRow(ctx, "INSERT INTO media(user_id,kind,object_key,name,content_type,size) VALUES($1,$2,$3,'legacy.png','image/png',100) RETURNING id", owner, kind, "legacy/"+kind).Scan(&id); err != nil {
			t.Fatal(err)
		}
		media[kind] = httpapi.Media{ID: id, Name: "legacy.png", URL: fmt.Sprintf("/api/v1/media/%d", id), Done: true}
	}
	profile := httpapi.Profile{Avatar: media["avatar"].URL, Biography: "زندگی\u200cنامهٔ قبلی", Langs: []string{"فارسی", "سایر"}, OtherLang: "بلوچی", Appearance: httpapi.Appearance{Height: "۱٫۶ تا ۱٫۸ متر", Weight: "متوسط", Hair: "مشکی", Eyes: "قهوه\u200cای"}, PersonalSkills: []string{"شنا", "رانندگی"}, SpecialAppearanceStatus: "yes", SpecialAppearance: "شرح ویژگی قبلی", NID: "0012345678", ProfileSaved: httpapi.SavedFields{Biography: true, OtherLang: true, SpecialAppearance: true}, Gallery: []httpapi.Media{media["gallery"]}, Awards: []httpapi.Media{media["awards"]}}
	if _, err := pool.Exec(ctx, "UPDATE users SET profile=$1 WHERE id=$2", profile, owner); err != nil {
		t.Fatal(err)
	}
	specialty := httpapi.Specialty{Group: "acting", Step: 4, Actor: profile, Roles: []string{"بازیگر", "مجری"}, Abilities: []string{"درام"}, Experience: "experienced", Experiences: []string{"تئاتر"}, Resume: "رزومهٔ قبلی", ResumeSaved: true, Travel: "yes", Images: []httpapi.Media{media["images"]}, Videos: []httpapi.Media{media["videos"]}, Saved: true, Status: "submitted"}
	if err := pool.QueryRow(ctx, "INSERT INTO specialties(user_id,status,data) VALUES($1,'submitted',$2) RETURNING id", owner, specialty).Scan(&specialty.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "INSERT INTO notifications(user_id,title) VALUES($1,'اعلان قبلی')", owner); err != nil {
		t.Fatal(err)
	}
	// Avatar transfer precedes central-auth migration 9, which intentionally
	// replaces the legacy avatar constraint. Exercise the real upgrade order.
	preCentralDir := t.TempDir()
	entries, err := os.ReadDir(filepath.Join("..", "..", "migrations"))
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if entry.Name() >= "00009_" {
			continue
		}
		data, err := os.ReadFile(filepath.Join("..", "..", "migrations", entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(preCentralDir, entry.Name()), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	current, err := database.NewMigrator(pool, preCentralDir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := current.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if err := current.Close(); err != nil {
		t.Fatal(err)
	}
	importEnv := map[string]string{}
	for key, value := range identity.environment {
		importEnv[key] = value
	}
	for key, value := range map[string]string{"SOURCE_DB_HOST": "application-db", "SOURCE_DB_PORT": "5432", "SOURCE_DB_NAME": sourceEnv["DB_NAME"], "SOURCE_DB_USER": sourceEnv["DB_USER"], "SOURCE_DB_PASSWORD": sourceEnv["DB_PASSWORD"]} {
		importEnv[key] = value
	}
	for attempt := 0; attempt < 2; attempt++ {
		importer, err := testcontainers.GenericContainer(ctx, testcontainers.GenericContainerRequest{ContainerRequest: testcontainers.ContainerRequest{Image: buildIdentityImage(t, ctx), Cmd: []string{"import-legacy"}, Env: importEnv, Networks: []string{identity.network.Name}, WaitingFor: wait.ForExit().WithExitTimeout(time.Minute)}, Started: true})
		testcontainers.CleanupContainer(t, importer)
		if err != nil {
			t.Fatal(err)
		}
		state, err := importer.State(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if state.ExitCode != 0 {
			logs, logErr := importer.Logs(ctx)
			if logErr != nil {
				t.Fatal(logErr)
			}
			data, readErr := io.ReadAll(logs)
			_ = logs.Close()
			if readErr != nil {
				t.Fatal(readErr)
			}
			t.Fatalf("identity importer exited %d: %s", state.ExitCode, data)
		}
	}
	var sameHash bool
	if err := identity.db.QueryRow(ctx, "SELECT password_hash=$1 FROM password_credentials", string(hash)).Scan(&sameHash); err != nil || !sameHash {
		t.Fatalf("legacy password was changed: %v", err)
	}
	var identityCount int
	if err := identity.db.QueryRow(ctx, "SELECT count(*) FROM users").Scan(&identityCount); err != nil || identityCount != 1 {
		t.Fatalf("import is not idempotent: %d, %v", identityCount, err)
	}
	if _, err := avatarmigration.Transfer(ctx, pool, objects, identity.client.Avatar); err == nil {
		t.Fatal("ordinary client migrated avatar")
	}
	var external string
	if err := pool.QueryRow(ctx, "SELECT identity_user_id::text FROM profiles WHERE id=$1", owner).Scan(&external); err != nil {
		t.Fatal(err)
	}
	privilegedConfig := identity.clientConfig
	privilegedConfig.ServiceID, privilegedConfig.Token = "avatar-import", config.Secret(avatarImportToken)
	privileged, err := identityclient.New(privilegedConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = privileged.Close() }()
	var imported *pb.Avatar
	for attempt := 0; attempt < 2; attempt++ {
		imported, err = privileged.Avatar.ImportAvatar(ctx, &pb.ImportAvatarRequest{UserId: external, SourceReference: fmt.Sprintf("castyar:avatar:%s:%d", external, media["avatar"].ID), Name: "legacy.png", Data: picture, IsCurrent: true})
		if err != nil {
			t.Fatal(err)
		}
	}
	if count, err := avatarmigration.Transfer(ctx, pool, objects, privileged.Avatar); err != nil || count != 1 {
		t.Fatalf("transfer: %d %v", count, err)
	}
	if count, err := avatarmigration.Transfer(ctx, pool, objects, privileged.Avatar); err != nil || count != 0 {
		t.Fatalf("repeated transfer: %d %v", count, err)
	}
	profile.Avatar = "/api/v1/avatar/" + imported.Id
	specialty.Actor.Avatar = profile.Avatar
	var remaining int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM media").Scan(&remaining); err != nil || remaining != 4 {
		t.Fatalf("unrelated media changed: %d %v", remaining, err)
	}
	if _, err := objects.S3().HeadObject(ctx, &s3.HeadObjectInput{Bucket: aws.String(objects.Bucket()), Key: aws.String("legacy/avatar")}); err == nil {
		t.Fatal("legacy avatar object retained")
	}
	latest, err := database.NewMigrator(pool, filepath.Join("..", "..", "migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := latest.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if err := latest.Close(); err != nil {
		t.Fatal(err)
	}
	app := httpapi.NewApplication(pool, nil, nil, false, logging.Discard(), identity.client)
	server := httptest.NewServer(httpapi.NewHandler("test", "test", nil, time.Second, logging.Discard(), app))
	defer server.Close()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Jar: jar, Timeout: 15 * time.Second}
	call := func(method, path string, body any) []byte {
		t.Helper()
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		request, err := http.NewRequestWithContext(ctx, method, server.URL+"/api/v1"+path, bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("X-Requested-With", "Castyar")
		request.Header.Set("Content-Type", "application/json")
		response, err := client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		data, err = io.ReadAll(response.Body)
		if err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != http.StatusOK {
			t.Fatalf("%s = %d: %s", path, response.StatusCode, data)
		}
		return data
	}
	call("POST", "/auth/login", map[string]string{"email": "legacy@example.test", "password": password})
	var actual struct {
		Account httpapi.Account `json:"account"`
		Profile httpapi.Profile `json:"profile"`
		UserID  string          `json:"userId"`
	}
	if err := json.Unmarshal(call("GET", "/me", nil), &actual); err != nil {
		t.Fatal(err)
	}
	// Migration 5 adds an empty catalog to legacy profiles without changing
	// their existing answers; migration 6 adds review metadata to specialties.
	profile.Catalog = &catalog.Profile{SubtypeIDs: []int64{}, Fields: map[string]json.RawMessage{}, Jobs: []string{}, Filters: map[string][]string{}}
	specialty.Filters = map[string][]string{}
	specialty.ReviewStatus = "review"
	if !reflect.DeepEqual(actual.Account, account) || !reflect.DeepEqual(actual.Profile, profile) {
		t.Fatalf("legacy forms changed: account=%+v profile=%+v", actual.Account, actual.Profile)
	}
	var records []httpapi.Specialty
	if err := json.Unmarshal(call("GET", "/specialties", nil), &records); err != nil {
		t.Fatal(err)
	}
	if len(records) != 1 || !reflect.DeepEqual(records[0], specialty) {
		t.Fatalf("legacy specialty changed: %+v", records)
	}
	var externalID string
	if err := pool.QueryRow(ctx, "SELECT identity_user_id::text FROM profiles WHERE id=$1", owner).Scan(&externalID); err != nil || externalID != actual.UserID {
		t.Fatalf("identity link changed: %v", err)
	}
	// The deploy finalizer verifies the same RPC identity before this removal.
	if _, err := pool.Exec(ctx, "DROP TABLE legacy_users"); err != nil {
		t.Fatal(err)
	}
	var jsonColumns int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('json','jsonb') AND NOT (table_name='profile_catalog' AND column_name IN ('fields','filters') OR table_name='specialties' AND column_name IN ('filters','catalog') OR table_name='job_calls' AND column_name='application_schema' OR table_name IN ('job_application_drafts','job_applications') AND column_name='payload')").Scan(&jsonColumns); err != nil || jsonColumns != 0 {
		t.Fatalf("document state survived normalization: %d, %v", jsonColumns, err)
	}
}
