package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"castyar/backend/internal/platform/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestHandleNormalization(t *testing.T) {
	for _, input := range []string{"Sara_Art", " @SARA_art ", "sara_art"} {
		if got := normalizeHandle(input); got != "sara_art" {
			t.Fatalf("%q => %q", input, got)
		}
	}
	for _, input := range []string{"abc", "9sara", "sara.art", "sara art", "سارا", "sara\nart", strings.Repeat("a", 31)} {
		if handlePattern.MatchString(normalizeHandle(input)) {
			t.Fatalf("invalid handle accepted: %q", input)
		}
	}
}

// Only runs against an explicitly named disposable database; never production.
func TestProfileHandlesDatabase(t *testing.T) {
	dsn := os.Getenv("HANDLE_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set disposable HANDLE_TEST_DATABASE_URL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var dbName string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&dbName); err != nil || dbName != "handles_test" {
		t.Fatal("requires disposable handles_test database")
	}
	migrator, err := database.NewMigrator(db, "../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	defer migrator.Close()
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	create := func(name string) (int64, string) {
		t.Helper()
		var id int64
		var handle string
		if err := db.QueryRow(ctx, "INSERT INTO profiles(identity_user_id,plan) VALUES($1,'gold') RETURNING id,handle", uuid.NewString()).Scan(&id, &handle); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, "INSERT INTO profile_accounts(profile_id,first_name,last_name) VALUES($1,$2,'Artist')", id, name); err != nil {
			t.Fatal(err)
		}
		if handle != fmt.Sprintf("castyar_%d", id) {
			t.Fatal("missing generated handle")
		}
		return id, handle
	}
	owner, ownerHandle := create("Owner")
	member, memberHandle := create("Member")
	other, otherHandle := create("Other")
	app := NewApplication(db, nil, nil, false, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	rename := func(id int64, old, new string) int {
		body, _ := json.Marshal(map[string]string{"handle": new, "expectedHandle": old})
		r := httptest.NewRequest("PUT", "/me/handle", strings.NewReader(string(body)))
		r = r.WithContext(context.WithValue(r.Context(), userKey{}, id))
		w := httptest.NewRecorder()
		app.updateHandle(w, r)
		return w.Code
	}
	// Unique-index arbitration under genuinely simultaneous requests.
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for _, entry := range []struct {
		id     int64
		handle string
	}{{member, memberHandle}, {other, otherHandle}} {
		wg.Add(1)
		go func(id int64, old string) { defer wg.Done(); statuses <- rename(id, old, "@Shared_Artist") }(entry.id, entry.handle)
	}
	wg.Wait()
	close(statuses)
	counts := map[int]int{}
	for code := range statuses {
		counts[code]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatalf("concurrent uniqueness failed: %v", counts)
	}
	if rename(owner, ownerHandle, "SHARED_ARTIST") != 409 {
		t.Fatal("case variant duplicate accepted")
	}
	if rename(owner, ownerHandle, "castyar_999999") != 422 {
		t.Fatal("generated namespace stolen")
	}
	if rename(owner, "stale_handle", "new_owner") != 409 {
		t.Fatal("stale rename accepted")
	}
	if rename(owner, ownerHandle, "owner_artist") != 200 {
		t.Fatal("owner rename failed")
	}
	var winningID int64
	if err = db.QueryRow(ctx, "SELECT id FROM profiles WHERE handle='shared_artist'").Scan(&winningID); err != nil {
		t.Fatal(err)
	}
	var mediaID int64
	if err = db.QueryRow(ctx, "INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'images',$2,'cover.png','image/png',1) RETURNING id", owner, uuid.NewString()).Scan(&mediaID); err != nil {
		t.Fatal(err)
	}
	media := Media{ID: mediaID, Name: "cover.png", URL: fmt.Sprintf("/api/v1/media/%d", mediaID), Done: true}
	group := artGroup{Name: "گروه آزمایشی", Year: 1400, Topic: "تئاتر", City: "تهران", Agreed: true, Cover: []Media{media}, Images: []Media{media}, Members: []groupMember{{Name: "Forged Name", PID: "SHARED_ARTIST", ProfileID: winningID}}}
	save := func(g artGroup) *httptest.ResponseRecorder {
		body, _ := json.Marshal(g)
		r := httptest.NewRequest("PUT", "/groups", strings.NewReader(string(body)))
		r = r.WithContext(context.WithValue(r.Context(), userKey{}, owner))
		w := httptest.NewRecorder()
		app.saveArtGroup(w, r)
		return w
	}
	response := save(group)
	if response.Code != 200 {
		t.Fatalf("save group: %d %s", response.Code, response.Body.String())
	}
	var saved artGroup
	if err = json.Unmarshal(response.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.Members[0].Name == "Forged Name" || saved.Members[0].PID != "shared_artist" {
		t.Fatal("browser supplied identity trusted")
	}
	saved.Agreed = true
	original := saved.Members[0]
	saved.Members = append(saved.Members, original)
	if save(saved).Code != 422 {
		t.Fatal("duplicate member accepted")
	}
	saved.Members = []groupMember{{Name: "Self", PID: "owner_artist", ProfileID: owner}}
	if save(saved).Code != 422 {
		t.Fatal("leader added twice")
	}
	saved.Members = []groupMember{{Name: "Missing", PID: "missing_artist", ProfileID: winningID}}
	if save(saved).Code != 422 {
		t.Fatal("wrong handle/profile pair accepted")
	}
	if rename(winningID, "shared_artist", "renamed_artist") != 200 {
		t.Fatal("member rename failed")
	}
	got, err := readArtGroup(ctx, db, owner)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Members) != 1 || got.Members[0].PID != "renamed_artist" || got.Members[0].ProfileID != winningID {
		t.Fatal("rename broke membership")
	}
	if _, err = db.Exec(ctx, "UPDATE profiles SET handle='RENAMED_ARTIST' WHERE id=$1", owner); err == nil {
		t.Fatal("database accepted noncanonical case")
	}
	if _, err = db.Exec(ctx, "UPDATE profiles SET handle='renamed_artist' WHERE id=$1", owner); err == nil {
		t.Fatal("database accepted duplicate")
	}
	if _, err = db.Exec(ctx, "INSERT INTO art_group_members(profile_id,position,name,pid,member_profile_id) VALUES($1,2,'duplicate','renamed_artist',$2)", owner, winningID); err == nil {
		t.Fatal("database accepted duplicate member")
	}
	// Rollback leaves prior business rows intact; reapplying backfills all handles.
	if _, err = migrator.Down(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	var total, distinct, missing int
	if err = db.QueryRow(ctx, "SELECT count(*),count(DISTINCT handle),count(*) FILTER(WHERE handle IS NULL OR handle='') FROM profiles").Scan(&total, &distinct, &missing); err != nil || total != distinct || missing != 0 {
		t.Fatalf("backfill uniqueness failed: %d %d %d %v", total, distinct, missing, err)
	}
}
