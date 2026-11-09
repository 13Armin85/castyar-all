package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/png"
	"testing"

	pb "castyar/identity-service/api/identity/v1"
	"github.com/google/uuid"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestAvatarImageValidation(t *testing.T) {
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 3, 3))); err != nil {
		t.Fatal(err)
	}
	data := picture.Bytes()
	a, err := avatarInput(data, `C:\private\portrait.png`)
	if err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256(data)
	if a.Name != "portrait.png" || a.ContentType != "image/png" || a.Size != int64(len(data)) || a.Sha256 != hex.EncodeToString(hash[:]) {
		t.Fatalf("incorrect metadata: %v", a)
	}
	if _, err := uuid.Parse(a.Id); err != nil {
		t.Fatal(err)
	}
	for name, input := range map[string][]byte{"empty": nil, "oversized": make([]byte, maxAvatarSize+1), "html": []byte("<script>alert(1)</script>"), "truncated": data[:len(data)-15]} {
		t.Run(name, func(t *testing.T) {
			if _, err := avatarInput(input, "bad.png"); status.Code(err) != codes.InvalidArgument {
				t.Fatalf("invalid avatar accepted: %v", err)
			}
		})
	}
}

func TestAvatarImportPermissionDefaultsToDisabled(t *testing.T) {
	setTestConfig(t)
	t.Setenv("IDENTITY_AVATAR_IMPORT_CLIENTS", "")
	cfg, err := LoadConfig()
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{cfg: cfg}
	ctx := context.WithValue(context.Background(), clientKey{}, "consumer")
	if _, err := s.ImportAvatar(ctx, &pb.ImportAvatarRequest{}); status.Code(err) != codes.PermissionDenied {
		t.Fatal("ordinary consumer reached import", err)
	}
	t.Setenv("IDENTITY_AVATAR_IMPORT_CLIENTS", "missing-consumer")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("unregistered import client accepted")
	}
	t.Setenv("IDENTITY_AVATAR_IMPORT_CLIENTS", "consumer")
	cfg, err = LoadConfig()
	if err != nil || !cfg.AvatarImportClients["consumer"] {
		t.Fatal("explicit import client missing", err)
	}
}

func TestAvatarRPCsRequireServiceCredentials(t *testing.T) {
	s := &Service{cfg: Config{ClientTokens: map[string]string{"consumer": "a-unique-client-token-long-enough"}}}
	for _, method := range []string{"SetAvatar", "GetAvatar", "DeleteAvatar", "ImportAvatar"} {
		_, err := s.Interceptor(context.Background(), nil, &grpc.UnaryServerInfo{FullMethod: "/identity.v1.AvatarService/" + method}, func(context.Context, any) (any, error) {
			t.Fatal("unauthorized avatar RPC reached handler")
			return nil, nil
		})
		if status.Code(err) != codes.Unauthenticated {
			t.Fatalf("%s: %v", method, err)
		}
	}
}
