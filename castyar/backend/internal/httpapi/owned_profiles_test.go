package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"

	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/database"
	"castyar/backend/internal/sharedauth"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestOwnedProfilesDatabase(t *testing.T) {
	dsn := os.Getenv("PUBLIC_SITE_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires a disposable public_site_test database")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "public_site_test" {
		t.Fatal("refusing a non-test database")
	}
	migrator, err := database.NewMigrator(db, "../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	defer migrator.Close()
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	app := NewApplication(db, nil, nil, true, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	makeOwner := func(label string) (int64, string) {
		t.Helper()
		identity := uuid.NewString()
		id, e := app.ensureProfile(ctx, &pb.User{Id: identity, FirstName: label, LastName: "Owner"})
		if e != nil {
			t.Fatal(e)
		}
		return id, identity
	}
	child := func(owner int64, label string) int64 {
		t.Helper()
		var id int64
		if e := db.QueryRow(ctx, "INSERT INTO profiles(identity_user_id,owner_profile_id) VALUES(NULL,$1) RETURNING id", owner).Scan(&id); e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO profile_accounts(profile_id,first_name) VALUES($1,$2)", id, label)
		return id
	}
	owner, identity := makeOwner("Primary")
	other, _ := makeOwner("Other")
	owned := child(owner, "Owned profile")
	foreign := child(other, "Foreign profile")
	if _, e := db.Exec(ctx, "INSERT INTO profiles(identity_user_id,owner_profile_id) VALUES(NULL,$1)", owned); e == nil {
		t.Fatal("nested ownership accepted")
	}
	exec("UPDATE profiles SET plan='gold' WHERE id=$1", owned)
	var plan string
	_ = db.QueryRow(ctx, "SELECT plan FROM profiles WHERE id=$1", owned).Scan(&plan)
	if plan != "free" {
		t.Fatal("child granted itself paid access")
	}
	exec("UPDATE profiles SET plan='silver' WHERE id=$1", owner)
	_ = db.QueryRow(ctx, "SELECT plan FROM profiles WHERE id=$1", owned).Scan(&plan)
	if plan != "silver" {
		t.Fatal("owner plan did not propagate")
	}
	for _, test := range []struct {
		cookie string
		want   int64
	}{{strconv.FormatInt(owned, 10), owned}, {strconv.FormatInt(foreign, 10), owner}, {"-1", owner}, {"invalid", owner}} {
		r := httptest.NewRequest("GET", "/me", nil)
		r.AddCookie(&http.Cookie{Name: "castyar_active_profile", Value: test.cookie})
		got, e := app.selectedProfile(ctx, r, owner)
		if e != nil || got != test.want {
			t.Fatalf("cookie %s: got %d %v", test.cookie, got, e)
		}
	}
	for _, test := range []struct {
		id     int64
		status int
	}{{owned, 200}, {foreign, 404}} {
		r := httptest.NewRequest("POST", "/me/profiles/select", strings.NewReader(fmt.Sprintf(`{"id":%d}`, test.id)))
		r = r.WithContext(context.WithValue(r.Context(), userKey{}, owner))
		w := httptest.NewRecorder()
		app.selectOwnedProfile(w, r)
		if w.Code != test.status {
			t.Fatalf("profile selection %d", w.Code)
		}
		if w.Code == 200 {
			cookies := w.Result().Cookies()
			if len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure {
				t.Fatal("selection cookie is not protected")
			}
		}
	}
	list, e := app.ownedProfiles(ctx, owner)
	if e != nil || len(list) != 2 {
		t.Fatalf("owned profiles %v %v", list, e)
	}
	for _, p := range list {
		if int64(profileNumber(p["id"])) == foreign {
			t.Fatal("foreign profile leaked")
		}
	}
	// A newly registered central identity adopts its staged local profile after
	// SMS verification. Subsequent requests reuse the same stable mapping.
	phone := "+989123456789"
	account := uuid.NewString()
	exec("INSERT INTO profile_import_accounts(id,primary_profile_id,phone) VALUES($1,$2,$3)", account, owner, phone)
	central := sharedauth.User{ID: uuid.NewString(), Phone: phone, Name: "Verified owner"}
	_, got, e := app.centralProfile(ctx, central)
	if e != nil || got != owner {
		t.Fatalf("claim: %d %v", got, e)
	}
	_, got, e = app.centralProfile(ctx, central)
	if e != nil || got != owner {
		t.Fatalf("repeat claim: %d %v", got, e)
	}
	if identity == "" {
		t.Fatal("identity missing")
	}
	if _, e = app.importedCentralIdentity(ctx, sharedauth.User{ID: uuid.NewString(), Phone: phone}); e == nil {
		t.Fatal("claimed phone moved to a different central user")
	}
	// A pre-existing signed-in account retains its identity and receives all
	// imported variants as owned profiles, rather than losing its old account.
	established, establishedIdentity := makeOwner("Established")
	pending, _ := makeOwner("Imported")
	pendingChild := child(pending, "Imported second profile")
	centralID := uuid.NewString()
	exec("UPDATE profiles SET plan='gold' WHERE id=$1", established)
	exec("INSERT INTO central_identity_links(central_user_id,local_identity_id) VALUES($1,$2)", centralID, establishedIdentity)
	exec("INSERT INTO profile_import_accounts(id,primary_profile_id,phone) VALUES($1,$2,'+989123456780')", uuid.NewString(), pending)
	gotIdentity, e := app.importedCentralIdentity(ctx, sharedauth.User{ID: centralID, Phone: "+989123456780"})
	if e != nil || gotIdentity != establishedIdentity {
		t.Fatalf("existing account reconciliation %s %v", gotIdentity, e)
	}
	for _, id := range []int64{pending, pendingChild} {
		var parent int64
		var local *string
		if e = db.QueryRow(ctx, "SELECT owner_profile_id,identity_user_id::text,plan FROM profiles WHERE id=$1", id).Scan(&parent, &local, &plan); e != nil || parent != established || local != nil || plan != "gold" {
			t.Fatalf("reconciled profile %d: %d %v %s %v", id, parent, local, plan, e)
		}
	}
	// Listing only authorized variants does not publish the private source cells.
	b, _ := json.Marshal(list)
	if strings.Contains(string(b), "originalCells") || strings.Contains(string(b), phone) {
		t.Fatal("private import data leaked")
	}
}
