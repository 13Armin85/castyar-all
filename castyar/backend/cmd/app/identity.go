package main

import (
	"context"
	"fmt"

	"castyar/backend/internal/identity"
	pb "castyar/backend/internal/identitypb"
)

// Remove the temporary credential source only after every user is visible via
// the external gRPC service. Backups belong outside the live application schema.
func finalizeIdentity(ctx context.Context, rt deps) error {
	var present bool
	if err := rt.infra.DB.QueryRow(ctx, "SELECT to_regclass('public.legacy_users') IS NOT NULL").Scan(&present); err != nil {
		return err
	}
	if !present {
		return removeLegacyAuth(ctx, rt)
	}
	users, err := identity.New(rt.cfg.Identity)
	if err != nil {
		return err
	}
	defer func() { _ = users.Close() }()
	tx, err := rt.infra.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "LOCK TABLE legacy_users IN ACCESS EXCLUSIVE MODE"); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, "SELECT md5('castyar:legacy:'||id::text)::uuid::text,lower(btrim(email)) FROM legacy_users ORDER BY id")
	if err != nil {
		return err
	}
	type item struct{ id, email string }
	items := []item{}
	for rows.Next() {
		var value item
		if err := rows.Scan(&value.id, &value.email); err != nil {
			rows.Close()
			return err
		}
		items = append(items, value)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, value := range items {
		user, err := users.API.GetUser(ctx, &pb.GetUserRequest{Id: value.id})
		if err != nil {
			return fmt.Errorf("verify migrated identity %s: %w", value.id, err)
		}
		if user.Email != value.email {
			return fmt.Errorf("identity mismatch for migrated UUID %s", value.id)
		}
	}
	if _, err := tx.Exec(ctx, "DROP TABLE legacy_users"); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	rt.logger.Info("identity migration finalized; legacy credentials removed", "users", len(items))
	return removeLegacyAuth(ctx, rt)
}

func removeLegacyAuth(ctx context.Context, rt deps) error {
	removed := 0
	for _, pattern := range []string{"castyar:session:*", "castyar:auth:*"} {
		iterator := rt.infra.Redis.Scan(ctx, 0, pattern, 100).Iterator()
		for iterator.Next(ctx) {
			if err := rt.infra.Redis.Unlink(ctx, iterator.Val()).Err(); err != nil {
				return err
			}
			removed++
		}
		if err := iterator.Err(); err != nil {
			return err
		}
	}
	rt.logger.Info("legacy application authentication cache removed", "keys", removed)
	return nil
}
