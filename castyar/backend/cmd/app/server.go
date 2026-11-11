package main

import (
	"context"
	"fmt"
	"io"
	"net"
	"time"

	"castyar/backend/internal/doctor"
	"castyar/backend/internal/httpapi"
	"castyar/backend/internal/identity"
	"castyar/backend/internal/platform/storage"
	"castyar/backend/internal/sharedauth"
)

// initialize is safe to run again: migrations and bucket creation are idempotent.
// Production buckets must already exist and are never created by the app.
func initialize(ctx context.Context, rt deps, stdout io.Writer) error {
	if err := migrate(ctx, rt, []string{"up"}, stdout); err != nil {
		return err
	}
	if rt.cfg.App.IsProduction() {
		checkCtx, cancel := context.WithTimeout(ctx, rt.cfg.Storage.ConnectTimeout)
		defer cancel()
		return storage.New(rt.cfg.Storage).CheckBucket(checkCtx)
	}
	return storageCmd(ctx, rt, []string{"init-dev-bucket"}, stdout)
}

func serve(ctx context.Context, rt deps) error {
	users, err := identity.New(rt.cfg.Identity)
	if err != nil {
		return err
	}
	defer func() { _ = users.Close() }()
	if err := users.Check(ctx); err != nil {
		return fmt.Errorf("connect identity gRPC: %w", err)
	}
	var legacy bool
	if err := rt.infra.DB.QueryRow(ctx, "SELECT to_regclass('public.legacy_users') IS NOT NULL").Scan(&legacy); err != nil {
		return err
	}
	if legacy {
		return fmt.Errorf("identity migration is pending: import legacy users and run app identity-finalize before serving")
	}
	var avatarsPending bool
	if err := rt.infra.DB.QueryRow(ctx, "SELECT to_regclass('public.legacy_avatar_media') IS NOT NULL").Scan(&avatarsPending); err != nil {
		return err
	}
	if avatarsPending {
		return fmt.Errorf("avatar migration is pending: run app avatar-migrate using a privileged identity RPC client before serving")
	}
	checks := []doctor.Check{
		{Name: "postgres", Run: rt.infra.DB.Ping},
		{Name: "redis", Run: func(ctx context.Context) error { return rt.infra.Redis.Ping(ctx).Err() }},
		{Name: "storage", Run: rt.infra.Storage.CheckBucket},
		{Name: "identity", Run: users.Check},
	}
	application := httpapi.NewApplication(rt.infra.DB, rt.infra.Redis, rt.infra.Storage, rt.cfg.HTTP.CookieSecure, rt.logger, users, rt.cfg.HTTP.ProxyToken.Reveal())
	if rt.cfg.SharedAuth.BaseURL != "" {
		cfg := rt.cfg.SharedAuth
		central, err := sharedauth.New(sharedauth.Config{BaseURL: cfg.BaseURL, AppID: cfg.AppID, AppKey: cfg.AppKey})
		if err != nil {
			return err
		}
		defer central.Close()
		if err = central.Health(ctx); err != nil {
			return fmt.Errorf("connect shared identity: %w", err)
		}
		if err = application.EnableCentralAuth(central, cfg.AppID, cfg.VaultKey); err != nil {
			return err
		}
		checks = append(checks, doctor.Check{Name: "central-identity", Run: central.Health})
	}
	if rt.cfg.PhoneAuth {
		application.EnablePhoneAuth()
	} else if rt.cfg.PhoneUI {
		application.EnablePhoneUI()
	}
	handler := httpapi.NewHandler(rt.cfg.App.Name, version, checks, 3*time.Second, rt.logger, application)
	var listenConfig net.ListenConfig
	listener, err := listenConfig.Listen(ctx, "tcp", rt.cfg.HTTP.Addr)
	if err != nil {
		return fmt.Errorf("listen HTTP: %w", err)
	}
	rt.logger.Info("HTTP server listening", "address", listener.Addr().String(), "version", version)
	return httpapi.Serve(ctx, listener, handler, rt.cfg.App.ShutdownTimeout, rt.logger)
}
