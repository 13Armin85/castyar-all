package main

import (
	"bytes"
	pb "castyar/identity-service/api/identity/v1"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"image"
	"image/png"
	"net/http"
	"net/http/cookiejar"
	"os"
	"strings"
	"time"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run() error {
	address, consumer, token := os.Getenv("IDENTITY_ADDR"), os.Getenv("IDENTITY_SERVICE_ID"), os.Getenv("IDENTITY_SERVICE_TOKEN")
	certificate, err := os.ReadFile(os.Getenv("IDENTITY_TLS_CA_FILE"))
	if err != nil {
		return err
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(certificate) {
		return fmt.Errorf("invalid CA")
	}
	connection, err := grpc.NewClient(address, grpc.WithTransportCredentials(credentials.NewTLS(&tls.Config{MinVersion: tls.VersionTLS13, RootCAs: pool})))
	if err != nil {
		return err
	}
	defer connection.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	ctx = metadata.AppendToOutgoingContext(ctx, "x-service-id", consumer, "authorization", "Bearer "+token)
	health := healthpb.NewHealthClient(connection)
	state, err := health.Check(ctx, &healthpb.HealthCheckRequest{})
	if err != nil {
		return err
	}
	if state.Status != healthpb.HealthCheckResponse_SERVING {
		return fmt.Errorf("not serving")
	}
	bad := metadata.NewOutgoingContext(ctx, metadata.Pairs("x-service-id", consumer, "authorization", "Bearer incorrect-token"))
	_, err = health.Check(bad, &healthpb.HealthCheckRequest{})
	if status.Code(err) != codes.Unauthenticated {
		return fmt.Errorf("bad credential accepted: %v", err)
	}
	fmt.Println("PASS: external TLS with verified IP/CA and rejected invalid service credential")
	email := fmt.Sprintf("grpc-smoke-%d@example.test", time.Now().UnixMilli())
	defer fmt.Println("Test account: " + email)
	password := "Grpc-smoke-password-2026"
	identity := pb.NewIdentityServiceClient(connection)
	session, err := identity.Register(ctx, &pb.RegisterRequest{Email: email, Password: password, FirstName: "Grpc", LastName: "Consumer"})
	if err != nil {
		return err
	}
	authenticated, err := identity.Authenticate(ctx, &pb.AuthenticateRequest{Email: email, Password: password})
	if err != nil {
		return err
	}
	if authenticated.User.Id != session.User.Id {
		return fmt.Errorf("UUID changed during login")
	}
	user, err := identity.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token})
	if err != nil {
		return err
	}
	if user.Id != session.User.Id {
		return fmt.Errorf("session identity mismatch")
	}
	user, err = identity.GetUser(ctx, &pb.GetUserRequest{Id: session.User.Id})
	if err != nil {
		return err
	}
	if user.Email != email {
		return fmt.Errorf("user email mismatch")
	}
	batch, err := identity.BatchGetUsers(ctx, &pb.BatchGetUsersRequest{Ids: []string{user.Id}})
	if err != nil {
		return err
	}
	if len(batch.Users) != 1 {
		return fmt.Errorf("batch lookup failed")
	}
	fmt.Println("PASS: Register, Authenticate, ValidateSession, GetUser and BatchGetUsers")
	var imageBytes bytes.Buffer
	if err = png.Encode(&imageBytes, image.NewRGBA(image.Rect(0, 0, 32, 32))); err != nil {
		return err
	}
	avatars := pb.NewAvatarServiceClient(connection)
	avatar, err := avatars.SetAvatar(ctx, &pb.SetAvatarRequest{SessionToken: session.Token, Data: imageBytes.Bytes(), Name: "consumer.png"})
	if err != nil {
		return err
	}
	photo, err := avatars.GetAvatar(ctx, &pb.GetAvatarRequest{UserId: user.Id, AvatarId: avatar.Id})
	if err != nil {
		return err
	}
	sum := sha256.Sum256(photo.Data)
	if hex.EncodeToString(sum[:]) != avatar.Sha256 || !bytes.Equal(photo.Data, imageBytes.Bytes()) {
		return fmt.Errorf("avatar content mismatch")
	}
	_, err = avatars.ImportAvatar(ctx, &pb.ImportAvatarRequest{UserId: user.Id, SourceReference: "unauthorized-test", Data: imageBytes.Bytes(), Name: "import.png"})
	if status.Code(err) != codes.PermissionDenied {
		return fmt.Errorf("privileged avatar import was not rejected: %v", err)
	}
	fmt.Println("PASS: global avatar upload/read and blocked privileged ImportAvatar")
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar, Timeout: 15 * time.Second}
	base := "http://185.26.32.132/api/v1"
	call := func(path, method, body string) (map[string]any, error) {
		request, err := http.NewRequestWithContext(ctx, method, base+path, strings.NewReader(body))
		if err != nil {
			return nil, err
		}
		request.Header.Set("X-Requested-With", "Castyar")
		request.Header.Set("Content-Type", "application/json")
		response, err := client.Do(request)
		if err != nil {
			return nil, err
		}
		defer response.Body.Close()
		if response.StatusCode >= 300 {
			return nil, fmt.Errorf("application %s: %d", path, response.StatusCode)
		}
		data := map[string]any{}
		_ = json.NewDecoder(response.Body).Decode(&data)
		return data, nil
	}
	payload, _ := json.Marshal(map[string]string{"email": email, "password": password})
	if _, err = call("/auth/login", "POST", string(payload)); err != nil {
		return err
	}
	me, err := call("/me", "GET", "")
	if err != nil {
		return err
	}
	if me["userId"] != user.Id {
		return fmt.Errorf("the application and external consumer use different users")
	}
	if _, err = call("/auth/logout", "POST", "{}"); err != nil {
		return err
	}
	if _, err = identity.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token}); err != nil {
		return fmt.Errorf("application logout revoked external session: %w", err)
	}
	fmt.Println("PASS: existing application reuses the same UUID and keeps consumer sessions isolated")
	if _, err = avatars.DeleteAvatar(ctx, &pb.DeleteAvatarRequest{SessionToken: session.Token, AvatarId: avatar.Id}); err != nil {
		return err
	}
	if _, err = identity.RevokeSession(ctx, &pb.RevokeSessionRequest{Token: session.Token}); err != nil {
		return err
	}
	_, err = identity.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: session.Token})
	if status.Code(err) != codes.Unauthenticated {
		return fmt.Errorf("revoked session was accepted: %v", err)
	}
	if _, err = identity.RevokeSession(ctx, &pb.RevokeSessionRequest{Token: authenticated.Token}); err != nil {
		return err
	}
	fmt.Println("PASS: DeleteAvatar and RevokeSession")
	return nil
}
