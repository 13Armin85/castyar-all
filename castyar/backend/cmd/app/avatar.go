package main

import (
	"context"

	"castyar/backend/internal/avatarmigration"
	"castyar/backend/internal/identity"
)

func migrateAvatars(ctx context.Context, rt deps) error {
	client, err := identity.New(rt.cfg.Identity)
	if err != nil {
		return err
	}
	defer func() { _ = client.Close() }()
	count, err := avatarmigration.Transfer(ctx, rt.infra.DB, rt.infra.Storage, client.Avatar)
	if err != nil {
		return err
	}
	rt.logger.Info("avatar migration verified", "transferred", count)
	return nil
}
