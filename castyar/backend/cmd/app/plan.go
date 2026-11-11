package main

import (
	"context"
	"fmt"
	"io"
	"strconv"

	"castyar/backend/internal/membership"
)

func parsePlanArgs(args []string) (int64, string, error) {
	if len(args) != 3 || args[0] != "set" {
		return 0, "", fmt.Errorf("%w: plan set <profile-id> <free|silver|gold>", errUsage)
	}
	id, err := strconv.ParseInt(args[1], 10, 64)
	if _, ok := membership.Get(args[2]); err != nil || id < 1 || !ok {
		return 0, "", fmt.Errorf("%w: valid profile ID and plan required", errUsage)
	}
	return id, args[2], nil
}

// Only an operator with backend command access may grant a plan. There is no
// public mutation endpoint or browser-selected plan, and no payment is implied.
func setPlan(ctx context.Context, rt deps, id int64, plan string, out io.Writer) error {
	tx, err := rt.infra.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var previous string
	if err := tx.QueryRow(ctx, "SELECT plan FROM profiles WHERE id=$1 FOR UPDATE", id).Scan(&previous); err != nil {
		return fmt.Errorf("read profile: %w", err)
	}
	if previous != plan {
		if _, err := tx.Exec(ctx, "UPDATE profiles SET plan=$2,version=version+1,updated_at=now() WHERE id=$1", id, plan); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	rt.logger.Info("profile plan assigned", "profile_id", id, "previous", previous, "plan", plan)
	_, err = fmt.Fprintf(out, "Profile %d: %s -> %s\n", id, previous, plan)
	return err
}
