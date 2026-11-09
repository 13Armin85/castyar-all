//go:build integration

package integration

import (
	"bytes"
	"context"
	"crypto/rand"
	"image"
	"image/png"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"castyar/backend/internal/config"
	"castyar/backend/internal/identity"
	pb "castyar/backend/internal/identitypb"
)

func avatarPicture(t *testing.T) []byte {
	t.Helper()
	picture := image.NewRGBA(image.Rect(0, 0, 256, 256))
	if _, err := rand.Read(picture.Pix); err != nil {
		t.Fatal(err)
	}
	var data bytes.Buffer
	if err := png.Encode(&data, picture); err != nil {
		t.Fatal(err)
	}
	return data.Bytes()
}

func TestAvatarSharedAcrossServices(t *testing.T) {
	ctx := context.Background()
	f := startIdentity(t, ctx)
	session, err := f.client.API.Register(ctx, &pb.RegisterRequest{Email: "avatar@example.test", Password: "avatar-integration-password", FirstName: "Avatar", LastName: "Owner"})
	if err != nil {
		t.Fatal(err)
	}
	otherConfig := f.clientConfig
	otherConfig.ServiceID, otherConfig.Token = "another-service", config.Secret(otherTestToken)
	other, err := identity.New(otherConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = other.Close() }()
	login, err := other.API.Authenticate(ctx, &pb.AuthenticateRequest{Email: "avatar@example.test", Password: "avatar-integration-password"})
	if err != nil {
		t.Fatal(err)
	}
	picture := avatarPicture(t)
	if len(picture) <= 64*1024 {
		t.Fatal("fixture must exercise image-sized gRPC messages")
	}
	avatar, err := f.client.Avatar.SetAvatar(ctx, &pb.SetAvatarRequest{SessionToken: session.Token, Data: picture, Name: "portrait.png"})
	if err != nil {
		t.Fatal(err)
	}
	lookup, err := other.API.GetUser(ctx, &pb.GetUserRequest{Id: session.User.Id})
	if err != nil || lookup.GetAvatar().GetId() != avatar.Id {
		t.Fatalf("other service cannot see avatar: %v %v", lookup, err)
	}
	batch, err := other.API.BatchGetUsers(ctx, &pb.BatchGetUsersRequest{Ids: []string{session.User.Id}})
	if err != nil || len(batch.Users) != 1 || batch.Users[0].GetAvatar().GetId() != avatar.Id {
		t.Fatalf("batch avatar: %v %v", batch, err)
	}
	validated, err := other.API.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: login.Token})
	if err != nil || validated.GetAvatar().GetId() != avatar.Id {
		t.Fatalf("session avatar: %v %v", validated, err)
	}
	fetched, err := other.Avatar.GetAvatar(ctx, &pb.GetAvatarRequest{UserId: session.User.Id, AvatarId: avatar.Id})
	if err != nil || !bytes.Equal(fetched.GetData(), picture) {
		t.Fatal("avatar bytes changed", err)
	}
	if _, err := other.Avatar.SetAvatar(ctx, &pb.SetAvatarRequest{SessionToken: session.Token, Data: picture}); status.Code(err) != codes.Unauthenticated {
		t.Fatal("foreign audience token accepted", err)
	}
	if _, err := f.client.Avatar.SetAvatar(ctx, &pb.SetAvatarRequest{SessionToken: session.Token, Data: picture}); status.Code(err) != codes.Aborted {
		t.Fatal("concurrent overwrite accepted", err)
	}
	if _, err := f.client.Avatar.SetAvatar(ctx, &pb.SetAvatarRequest{SessionToken: session.Token, ExpectedAvatarId: avatar.Id, Data: []byte("not an image")}); status.Code(err) != codes.InvalidArgument {
		t.Fatal("invalid image accepted", err)
	}
	if _, err := f.client.Avatar.ImportAvatar(ctx, &pb.ImportAvatarRequest{UserId: session.User.Id, Data: picture, SourceReference: "unsafe"}); status.Code(err) != codes.PermissionDenied {
		t.Fatal("ordinary consumer can import", err)
	}
	stranger, err := f.client.API.Register(ctx, &pb.RegisterRequest{Email: "stranger@example.test", Password: "avatar-integration-password", FirstName: "Other", LastName: "User"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.client.Avatar.DeleteAvatar(ctx, &pb.DeleteAvatarRequest{SessionToken: stranger.Token, AvatarId: avatar.Id}); status.Code(err) != codes.Aborted {
		t.Fatal("another user deleted avatar", err)
	}
	if _, err := other.Avatar.GetAvatar(ctx, &pb.GetAvatarRequest{UserId: stranger.User.Id, AvatarId: avatar.Id}); status.Code(err) != codes.NotFound {
		t.Fatal("avatar user binding ignored", err)
	}
	replacement, err := other.Avatar.SetAvatar(ctx, &pb.SetAvatarRequest{SessionToken: login.Token, ExpectedAvatarId: avatar.Id, Data: picture, Name: "replacement.png"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.client.Avatar.GetAvatar(ctx, &pb.GetAvatarRequest{UserId: session.User.Id, AvatarId: avatar.Id}); status.Code(err) != codes.NotFound {
		t.Fatal("replaced image still exposed", err)
	}
	if _, err := f.client.Avatar.DeleteAvatar(ctx, &pb.DeleteAvatarRequest{SessionToken: session.Token, AvatarId: avatar.Id}); status.Code(err) != codes.Aborted {
		t.Fatal("stale deletion accepted", err)
	}
	if _, err := f.client.Avatar.DeleteAvatar(ctx, &pb.DeleteAvatarRequest{SessionToken: session.Token, AvatarId: replacement.Id}); err != nil {
		t.Fatal(err)
	}
	user, err := other.API.GetUser(ctx, &pb.GetUserRequest{Id: session.User.Id})
	if err != nil || user.Avatar != nil {
		t.Fatal("avatar deletion not shared", err)
	}
	var count int
	if err := f.db.QueryRow(ctx, "SELECT count(*) FROM avatar").Scan(&count); err != nil || count != 0 {
		t.Fatal("deleted bytes retained", count, err)
	}
	if _, err := other.API.RevokeSession(ctx, &pb.RevokeSessionRequest{Token: login.Token}); err != nil {
		t.Fatal(err)
	}
	if _, err := other.Avatar.SetAvatar(ctx, &pb.SetAvatarRequest{SessionToken: login.Token, Data: picture}); status.Code(err) != codes.Unauthenticated {
		t.Fatal("revoked session can upload", err)
	}
}
