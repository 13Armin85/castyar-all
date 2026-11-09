// A standalone consumer example. The token is read from environment, never args.
package main

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	id := flag.String("user", "", "global user UUID to look up")
	avatarOutput := flag.String("avatar-output", "", "optional destination for current avatar bytes")
	flag.Parse()
	if *id == "" {
		return fmt.Errorf("pass -user <UUID>")
	}
	token := os.Getenv("IDENTITY_SERVICE_TOKEN")
	if token == "" {
		return fmt.Errorf("set IDENTITY_SERVICE_TOKEN in the environment")
	}
	address := os.Getenv("IDENTITY_ADDR")
	if address == "" {
		address = "127.0.0.1:15051"
	}
	consumer := os.Getenv("IDENTITY_SERVICE_ID")
	if consumer == "" {
		consumer = "another-service"
	}
	transport := insecure.NewCredentials()
	if os.Getenv("IDENTITY_TLS") == "true" {
		transport = credentials.NewTLS(&tls.Config{MinVersion: tls.VersionTLS13})
	}
	connection, err := grpc.NewClient(address, grpc.WithTransportCredentials(transport))
	if err != nil {
		return err
	}
	defer func() { _ = connection.Close() }()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ctx = metadata.AppendToOutgoingContext(ctx, "x-service-id", consumer, "authorization", "Bearer "+token)
	user, err := pb.NewIdentityServiceClient(connection).GetUser(ctx, &pb.GetUserRequest{Id: *id})
	if err != nil {
		return err
	}

	if *avatarOutput != "" {
		if user.Avatar == nil {
			return fmt.Errorf("user has no avatar")
		}
		content, err := pb.NewAvatarServiceClient(connection).GetAvatar(ctx, &pb.GetAvatarRequest{UserId: user.Id, AvatarId: user.Avatar.Id})
		if err != nil {
			return err
		}
		hash := sha256.Sum256(content.Data)
		if hex.EncodeToString(hash[:]) != content.Avatar.Sha256 {
			return fmt.Errorf("avatar checksum mismatch")
		}
		if err := os.WriteFile(*avatarOutput, content.Data, 0600); err != nil {
			return err
		}
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"id": user.Id, "email": user.Email, "first_name": user.FirstName, "last_name": user.LastName, "avatar": user.Avatar})
}
