package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/jackc/pgx/v5"
)

func bootstrapAdmin(ctx context.Context, rt deps, handle string, out io.Writer) error {
	tx, err := rt.infra.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(1742294201)"); err != nil {
		return err
	}
	var id int64
	err = tx.QueryRow(ctx, `INSERT INTO admin_roles(profile_id,role)
  SELECT owner.id,'owner' FROM profiles requested
  JOIN profiles owner ON owner.id=COALESCE(requested.owner_profile_id,requested.id)
  JOIN central_identity_links link ON link.local_identity_id=owner.identity_user_id
  WHERE requested.handle=$1 AND NOT EXISTS(SELECT 1 FROM admin_roles)
  AND NOT EXISTS(SELECT 1 FROM admin_suspensions WHERE profile_id=owner.id)
  RETURNING profile_id`, strings.TrimSpace(handle)).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("bootstrap requires an existing SMS-linked profile and an empty administrator list")
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO admin_audit(actor_id,section,target_id,action,reason)
  VALUES($1,'users',$1,'bootstrap:owner','Initial owner provisioned by server operator')`, id); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	_, err = fmt.Fprintf(out, "Initial admin owner enabled for profile %d\n", id)
	return err
}
