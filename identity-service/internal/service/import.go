package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// ImportLegacy is an idempotent, one-off migration. Only this process joins the
// source application's private database network. The running identity API never does.
func ImportLegacy(ctx context.Context, cfg Config, sourceURL string, logger *slog.Logger) (int, error) {
	s, err := Open(ctx, cfg, logger)
	if err != nil {
		return 0, err
	}
	defer s.Close()
	source, err := pgxpool.New(ctx, sourceURL)
	if err != nil {
		return 0, errors.New("configure legacy source database")
	}
	defer source.Close()
	var present bool
	if err := source.QueryRow(ctx, "SELECT to_regclass('public.legacy_users') IS NOT NULL").Scan(&present); err != nil {
		return 0, errors.New("connect to legacy source database")
	}
	if !present {
		return 0, nil
	}
	rows, err := source.Query(ctx, `SELECT id,md5('castyar:legacy:'||id::text)::uuid::text,email,password_hash,COALESCE(account->>'first',''),COALESCE(account->>'last',''),created_at FROM legacy_users ORDER BY id`)
	if err != nil {
		return 0, errors.New("read legacy users")
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var oldID int64
		var id, email, hash, first, last string
		var created time.Time
		if err := rows.Scan(&oldID, &id, &email, &hash, &first, &last, &created); err != nil {
			return count, err
		}
		if _, err := bcrypt.Cost([]byte(hash)); err != nil {
			return count, fmt.Errorf("legacy user %d has an unsupported password hash", oldID)
		}
		email = strings.ToLower(strings.TrimSpace(email))
		tx, err := s.DB.Begin(ctx)
		if err != nil {
			return count, err
		}
		committed := false
		func() {
			defer func() {
				if !committed {
					_ = tx.Rollback(ctx)
				}
			}()
			_, err = tx.Exec(ctx, "INSERT INTO users(id,email,first_name,last_name,created_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING", id, email, first, last, created)
			if err != nil {
				return
			}
			var storedEmail string
			err = tx.QueryRow(ctx, "SELECT email FROM users WHERE id=$1", id).Scan(&storedEmail)
			if err != nil {
				return
			}
			if storedEmail != email {
				err = fmt.Errorf("legacy identity conflict for source user %d", oldID)
				return
			}
			_, err = tx.Exec(ctx, "INSERT INTO password_credentials(user_id,password_hash,changed_at) VALUES($1,$2,$3) ON CONFLICT(user_id) DO NOTHING", id, hash, created)
			if err != nil {
				return
			}
			_, err = tx.Exec(ctx, "INSERT INTO legacy_imports(source,source_user_id,user_id) VALUES('castyar',$1,$2) ON CONFLICT DO NOTHING", oldID, id)
			if err != nil {
				return
			}
			err = tx.Commit(ctx)
			committed = err == nil
		}()
		if err != nil {
			return count, fmt.Errorf("import legacy source user %d: %w", oldID, err)
		}
		count++
	}
	return count, rows.Err()
}
