// Package avatarmigration moves legacy images to their global user via gRPC.
// Run with application writers stopped and a temporary privileged RPC client.
package avatarmigration

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5/pgxpool"

	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/platform/storage"
)

type legacyAvatar struct {
	id               int64
	user, key, name  string
	current          bool
	target, checksum *string
}

func Transfer(ctx context.Context, db *pgxpool.Pool, objects *storage.Client, rpc pb.AvatarServiceClient) (int, error) {
	lock, err := db.Acquire(ctx)
	if err != nil {
		return 0, err
	}
	defer lock.Release()
	var locked bool
	if err := lock.QueryRow(ctx, "SELECT pg_try_advisory_lock(23194782)").Scan(&locked); err != nil {
		return 0, err
	}
	if !locked {
		return 0, errors.New("another avatar migration is running")
	}
	defer func() { _, _ = lock.Exec(context.WithoutCancel(ctx), "SELECT pg_advisory_unlock(23194782)") }()
	var pending bool
	if err := db.QueryRow(ctx, "SELECT to_regclass('public.legacy_avatar_media') IS NOT NULL").Scan(&pending); err != nil {
		return 0, err
	}
	if !pending {
		return 0, nil
	}
	rows, err := db.Query(ctx, "SELECT l.media_id,l.identity_user_id::text,l.is_current,l.target_id::text,l.sha256,m.object_key,m.name FROM legacy_avatar_media l JOIN media m ON m.id=l.media_id ORDER BY l.media_id")
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	var items []legacyAvatar
	for rows.Next() {
		var item legacyAvatar
		if err := rows.Scan(&item.id, &item.user, &item.current, &item.target, &item.checksum, &item.key, &item.name); err != nil {
			return 0, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return 0, err
	}
	rows.Close()
	completed := 0
	for _, item := range items {
		if err := transferOne(ctx, db, objects, rpc, item); err != nil {
			return completed, fmt.Errorf("avatar media %d: %w", item.id, err)
		}
		completed++
	}
	// No source rows are removed before a verified destination copy exists.
	_, err = db.Exec(ctx, "DROP TABLE legacy_avatar_media; ALTER TABLE media VALIDATE CONSTRAINT media_no_avatar")
	return completed, err
}

func transferOne(ctx context.Context, db *pgxpool.Pool, objects *storage.Client, rpc pb.AvatarServiceClient, item legacyAvatar) error {
	if item.target == nil {
		source, err := objects.S3().GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(objects.Bucket()), Key: aws.String(item.key)})
		if err != nil {
			return err
		}
		data, err := io.ReadAll(io.LimitReader(source.Body, 2*1024*1024+1))
		closeErr := source.Body.Close()
		if err != nil || closeErr != nil {
			return errors.Join(err, closeErr)
		}
		hash := sha256.Sum256(data)
		checksum := hex.EncodeToString(hash[:])
		avatar, err := rpc.ImportAvatar(ctx, &pb.ImportAvatarRequest{UserId: item.user, SourceReference: fmt.Sprintf("castyar:avatar:%s:%d", item.user, item.id), Data: data, Name: item.name, IsCurrent: item.current})
		if err != nil {
			return err
		}
		if avatar.Sha256 != checksum || avatar.UserId != item.user || avatar.IsCurrent != item.current {
			return errors.New("import metadata does not match source")
		}
		if _, err := db.Exec(ctx, "UPDATE legacy_avatar_media SET target_id=$2,sha256=$3 WHERE media_id=$1", item.id, avatar.Id, checksum); err != nil {
			return err
		}
		item.target, item.checksum = &avatar.Id, &checksum
	}
	if item.checksum == nil {
		return errors.New("migration checksum missing")
	}
	copy, err := rpc.GetAvatar(ctx, &pb.GetAvatarRequest{UserId: item.user, AvatarId: *item.target})
	if err != nil {
		return err
	}
	hash := sha256.Sum256(copy.Data)
	if hex.EncodeToString(hash[:]) != *item.checksum || copy.Avatar.Sha256 != *item.checksum || copy.Avatar.UserId != item.user || copy.Avatar.IsCurrent != item.current {
		return errors.New("destination image verification failed")
	}
	if _, err := objects.S3().DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(objects.Bucket()), Key: aws.String(item.key)}); err != nil {
		return err
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "DELETE FROM legacy_avatar_media WHERE media_id=$1", item.id); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "DELETE FROM media WHERE id=$1 AND kind='avatar'", item.id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
