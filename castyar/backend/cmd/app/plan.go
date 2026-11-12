package main

import (
	"context"
	"fmt"
	"io"
	"strconv"
	"time"

	"castyar/backend/internal/membership"
)

func parsePlanArgs(args []string) (int64, string, error) {
	if (len(args) != 3 && len(args) != 5) || args[0] != "set" {
		return 0, "", fmt.Errorf("%w: plan set <profile-id> <free|silver|gold> [--expires RFC3339]", errUsage)
	}
	id, err := strconv.ParseInt(args[1], 10, 64)
	if _, ok := membership.Get(args[2]); err != nil || id < 1 || !ok {
		return 0, "", fmt.Errorf("%w: valid profile ID and plan required", errUsage)
	}
	if len(args) == 5 {
		if _, err := time.Parse(time.RFC3339, args[4]); args[3] != "--expires" || err != nil || args[2] == "free" {
			return 0, "", fmt.Errorf("%w: paid plans require a valid RFC3339 expiry", errUsage)
		}
	}
	return id, args[2], nil
}

// Only an operator with backend command access may grant a plan. There is no
// public mutation endpoint or browser-selected plan, and no payment is implied.
func setPlan(ctx context.Context, rt deps, id int64, plan string, out io.Writer, expiry ...*time.Time) error {
	var expires *time.Time
	if plan != "free" {
		until := time.Now().UTC().AddDate(1, 0, 0)
		expires = &until
	}
	if len(expiry) > 0 {
		expires = expiry[0]
	}
	tx, err := rt.infra.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var previous string
	if err := tx.QueryRow(ctx, "SELECT plan FROM profiles WHERE id=$1 FOR UPDATE", id).Scan(&previous); err != nil {
		return fmt.Errorf("read profile: %w", err)
	}
	if _, err := tx.Exec(ctx, "UPDATE profiles SET plan=$2,plan_expires_at=$3,version=version+1,updated_at=now() WHERE id=$1", id, plan, expires); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	rt.logger.Info("profile plan assigned", "profile_id", id, "previous", previous, "plan", plan, "expires_at", expires)
	_, err = fmt.Fprintf(out, "Profile %d: %s -> %s\n", id, previous, plan)
	return err
}
