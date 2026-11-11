package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"net/http"
	"path"
	"strings"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

const maxAvatarSize = 2 * 1024 * 1024

// Keep bytes out of user lookups; callers fetch image content explicitly.
const avatarColumns = "id::text,user_id::text,name,content_type,size,sha256,updated_at,is_current"

func scanAvatar(row pgx.Row) (*pb.Avatar, error) {
	var a pb.Avatar
	var updated time.Time
	err := row.Scan(&a.Id, &a.UserId, &a.Name, &a.ContentType, &a.Size, &a.Sha256, &updated, &a.IsCurrent)
	a.UpdatedAtUnix = updated.Unix()
	return &a, err
}

func (s *Service) attachAvatar(ctx context.Context, u *pb.User) error {
	a, err := scanAvatar(s.DB.QueryRow(ctx, "SELECT "+avatarColumns+" FROM avatar WHERE user_id=$1 AND is_current", u.Id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return s.internal(err)
	}
	u.Avatar = a
	return nil
}

func (s *Service) attachAvatars(ctx context.Context, users []*pb.User) error {
	if len(users) == 0 {
		return nil
	}
	ids := make([]string, 0, len(users))
	byID := make(map[string]*pb.User, len(users))
	for _, u := range users {
		ids = append(ids, u.Id)
		byID[u.Id] = u
	}
	rows, err := s.DB.Query(ctx, "SELECT "+avatarColumns+" FROM avatar WHERE user_id=ANY($1::uuid[]) AND is_current", ids)
	if err != nil {
		return s.internal(err)
	}
	defer rows.Close()
	for rows.Next() {
		a, err := scanAvatar(rows)
		if err != nil {
			return s.internal(err)
		}
		if u := byID[a.UserId]; u != nil {
			u.Avatar = a
		}
	}
	if err := rows.Err(); err != nil {
		return s.internal(err)
	}
	return nil
}

func avatarInput(data []byte, name string) (*pb.Avatar, error) {
	if len(data) == 0 || len(data) > maxAvatarSize {
		return nil, status.Error(codes.InvalidArgument, "avatar must be between 1 byte and 2 MiB")
	}
	contentType := http.DetectContentType(data)
	if contentType != "image/jpeg" && contentType != "image/png" {
		return nil, status.Error(codes.InvalidArgument, "avatar must be a JPEG or PNG image")
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 25000000 {
		return nil, status.Error(codes.InvalidArgument, "invalid avatar dimensions")
	}
	// Verify the entire image, not just its header.
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		return nil, status.Error(codes.InvalidArgument, "invalid avatar image")
	}
	name = path.Base(strings.ReplaceAll(name, "\\", "/"))
	if name == "." || name == "/" || len(name) > 240 || strings.ContainsAny(name, "\x00\r\n") {
		name = "avatar"
	}
	hash := sha256.Sum256(data)
	return &pb.Avatar{Id: uuid.NewString(), Name: name, ContentType: contentType, Size: int64(len(data)), Sha256: hex.EncodeToString(hash[:]), UpdatedAtUnix: time.Now().UTC().Unix(), IsCurrent: true}, nil
}

func (s *Service) SetAvatar(ctx context.Context, r *pb.SetAvatarRequest) (*pb.Avatar, error) {
	u, err := s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: r.SessionToken})
	if err != nil {
		return nil, err
	}
	release, err := s.acquireAvatar()
	if err != nil {
		return nil, err
	}
	defer release()
	a, err := avatarInput(r.Data, r.Name)
	if err != nil {
		return nil, err
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, s.internal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var owner string
	if err := tx.QueryRow(ctx, "SELECT id::text FROM users WHERE id=$1 AND active FOR UPDATE", u.Id).Scan(&owner); err != nil {
		return nil, s.internal(err)
	}
	var current string
	if err := tx.QueryRow(ctx, "SELECT COALESCE((SELECT id::text FROM avatar WHERE user_id=$1 AND is_current),'')", owner).Scan(&current); err != nil {
		return nil, s.internal(err)
	}
	if r.ExpectedAvatarId != current {
		return nil, status.Error(codes.Aborted, "avatar changed; reload before replacing")
	}
	if _, err := tx.Exec(ctx, "DELETE FROM avatar WHERE user_id=$1", owner); err != nil {
		return nil, s.internal(err)
	}
	a.UserId = owner
	if _, err := tx.Exec(ctx, "INSERT INTO avatar(id,user_id,name,content_type,size,sha256,data) VALUES($1,$2,$3,$4,$5,$6,$7)", a.Id, owner, a.Name, a.ContentType, a.Size, a.Sha256, r.Data); err != nil {
		return nil, s.internal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, s.internal(err)
	}
	return a, nil
}

func (s *Service) GetAvatar(ctx context.Context, r *pb.GetAvatarRequest) (*pb.AvatarContent, error) {
	if _, err := uuid.Parse(r.UserId); err != nil {
		return nil, status.Error(codes.InvalidArgument, "invalid user UUID")
	}
	if _, err := uuid.Parse(r.AvatarId); err != nil {
		return nil, status.Error(codes.InvalidArgument, "invalid avatar UUID")
	}
	var a pb.Avatar
	var updated time.Time
	var data []byte
	// Historical migrated photos are available only to the privileged importer.
	err := s.DB.QueryRow(ctx, "SELECT "+avatarColumns+",data FROM avatar WHERE user_id=$1 AND id=$2 AND (is_current OR $3) AND EXISTS(SELECT 1 FROM users WHERE id=$1 AND active)", r.UserId, r.AvatarId, s.cfg.AvatarImportClients[clientID(ctx)]).Scan(&a.Id, &a.UserId, &a.Name, &a.ContentType, &a.Size, &a.Sha256, &updated, &a.IsCurrent, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "avatar not found")
	}
	if err != nil {
		return nil, s.internal(err)
	}
	a.UpdatedAtUnix = updated.Unix()
	return &pb.AvatarContent{Avatar: &a, Data: data}, nil
}

func (s *Service) DeleteAvatar(ctx context.Context, r *pb.DeleteAvatarRequest) (*pb.Empty, error) {
	u, err := s.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: r.SessionToken})
	if err != nil {
		return nil, err
	}
	if _, err := uuid.Parse(r.AvatarId); err != nil {
		return nil, status.Error(codes.InvalidArgument, "invalid avatar UUID")
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, s.internal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var owner string
	if err := tx.QueryRow(ctx, "SELECT id::text FROM users WHERE id=$1 AND active FOR UPDATE", u.Id).Scan(&owner); err != nil {
		return nil, s.internal(err)
	}
	var current string
	if err := tx.QueryRow(ctx, "SELECT COALESCE((SELECT id::text FROM avatar WHERE user_id=$1 AND is_current),'')", owner).Scan(&current); err != nil {
		return nil, s.internal(err)
	}
	if current != r.AvatarId {
		return nil, status.Error(codes.Aborted, "avatar changed; reload before deleting")
	}
	if _, err := tx.Exec(ctx, "DELETE FROM avatar WHERE user_id=$1", owner); err != nil {
		return nil, s.internal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, s.internal(err)
	}
	return &pb.Empty{}, nil
}

func (s *Service) ImportAvatar(ctx context.Context, r *pb.ImportAvatarRequest) (*pb.Avatar, error) {
	if !s.cfg.AvatarImportClients[clientID(ctx)] {
		return nil, status.Error(codes.PermissionDenied, "avatar import is disabled for this client")
	}
	if _, err := uuid.Parse(r.UserId); err != nil || r.SourceReference == "" || len(r.SourceReference) > 200 {
		return nil, status.Error(codes.InvalidArgument, "user UUID and stable source reference required")
	}
	release, err := s.acquireAvatar()
	if err != nil {
		return nil, err
	}
	defer release()
	a, err := avatarInput(r.Data, r.Name)
	if err != nil {
		return nil, err
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, s.internal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var owner string
	if err := tx.QueryRow(ctx, "SELECT id::text FROM users WHERE id=$1 AND active FOR UPDATE", r.UserId).Scan(&owner); errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "user not found")
	} else if err != nil {
		return nil, s.internal(err)
	}
	existing, err := scanAvatar(tx.QueryRow(ctx, "SELECT "+avatarColumns+" FROM avatar WHERE source_reference=$1", r.SourceReference))
	if err == nil {
		if existing.UserId != owner || existing.Sha256 != a.Sha256 || existing.IsCurrent != r.IsCurrent {
			return nil, status.Error(codes.AlreadyExists, "source reference conflicts with an existing avatar")
		}
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, s.internal(err)
	}
	var hasCurrent bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM avatar WHERE user_id=$1 AND is_current)", owner).Scan(&hasCurrent); err != nil {
		return nil, s.internal(err)
	}
	if r.IsCurrent && hasCurrent {
		return nil, status.Error(codes.AlreadyExists, "user already has an avatar")
	}
	a.UserId, a.IsCurrent = owner, r.IsCurrent
	if _, err := tx.Exec(ctx, "INSERT INTO avatar(id,user_id,name,content_type,size,sha256,data,is_current,source_reference) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", a.Id, owner, a.Name, a.ContentType, a.Size, a.Sha256, r.Data, r.IsCurrent, r.SourceReference); err != nil {
		return nil, s.internal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, s.internal(err)
	}
	return a, nil
}

func (s *Service) acquireAvatar() (func(), error) {
	select {
	case s.avatarSlots <- struct{}{}:
		return func() { <-s.avatarSlots }, nil
	default:
		return nil, status.Error(codes.ResourceExhausted, "avatar processing is busy; retry shortly")
	}
}
