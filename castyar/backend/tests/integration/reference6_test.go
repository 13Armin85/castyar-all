//go:build integration

package integration

import (
	"context"
	"path/filepath"
	"testing"

	"castyar/backend/internal/platform/database"
)

// Real PostgreSQL regression coverage for expiry, SQL parameterization,
// cross-owner media references, one group per account and migration rollback.
func TestReference6Database(t *testing.T) {
	ctx := context.Background()
	cfg := loadConfig(t, merge(baseEnv(), startPostgres(t, ctx)))
	db, err := database.Open(ctx, cfg.Database, "reference6-test")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	migrator, err := database.NewMigrator(db, filepath.Join("..", "..", "migrations"))
	if err != nil {
		t.Fatal(err)
	}
	defer migrator.Close()
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ tier, expiry, want string }{
		{"free", "NULL", "free"}, {"silver", "now()+interval '1 day'", "silver"}, {"gold", "now()+interval '1 day'", "gold"}, {"gold", "now()-interval '1 second'", "expired"}, {"silver", "now()", "expired"}, {"gold", "NULL", "gold"},
	} {
		var got string
		if err = db.QueryRow(ctx, "SELECT castyar_effective_plan($1,"+tc.expiry+")", tc.tier).Scan(&got); err != nil || got != tc.want {
			t.Fatalf("expiry %s %s: got %s want %s (%v)", tc.tier, tc.expiry, got, tc.want, err)
		}
	}
	var owner, other, media int64
	if err = db.QueryRow(ctx, "INSERT INTO profiles(identity_user_id) VALUES('00000000-0000-0000-0000-000000000001') RETURNING id").Scan(&owner); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, "INSERT INTO profiles(identity_user_id) VALUES('00000000-0000-0000-0000-000000000002') RETURNING id").Scan(&other); err != nil {
		t.Fatal(err)
	}
	injection := "'); DROP TABLE profiles; --"
	if _, err = db.Exec(ctx, "INSERT INTO art_groups(profile_id,name,year,topic,city) VALUES($1,$2,1400,'طھط¦ط§طھط±','طھظ‡ط±ط§ظ†')", owner, injection); err != nil {
		t.Fatal(err)
	}
	var name string
	if err = db.QueryRow(ctx, "SELECT name FROM art_groups WHERE profile_id=$1", owner).Scan(&name); err != nil || name != injection {
		t.Fatalf("parameterized input corrupted: %v", err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO art_groups(profile_id,name,year,topic,city) VALUES($1,'duplicate',1400,'طھط¦ط§طھط±','طھظ‡ط±ط§ظ†')", owner); err == nil {
		t.Fatal("duplicate group accepted")
	}
	if err = db.QueryRow(ctx, "INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,'images','foreign','foreign.png','image/png',1) RETURNING id", other).Scan(&media); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO art_group_media(profile_id,media_id,kind,position) VALUES($1,$2,'images',0)", owner, media); err == nil {
		t.Fatal("foreign media accepted")
	}
	if _, err = db.Exec(ctx, "UPDATE profiles SET plan='gold',plan_expires_at=now()-interval '1 day' WHERE id=$1", owner); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM account_events WHERE profile_id=$1", owner).Scan(&count); err != nil || count != 1 {
		t.Fatalf("membership event missing: %d %v", count, err)
	}
	if v, err := migrator.Down(ctx); err != nil || v != 13 {
		t.Fatalf("identity verification rollback: %d %v", v, err)
	}
	if v, err := migrator.Down(ctx); err != nil || v != 12 {
		t.Fatalf("handle rollback: %d %v", v, err)
	}
	if v, err := migrator.Down(ctx); err != nil || v != 11 {
		t.Fatalf("rollback: %d %v", v, err)
	}
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
}
