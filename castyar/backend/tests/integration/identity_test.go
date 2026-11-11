//go:build integration

package integration

import (
	"context"
	"fmt"
	"net"
	"os"
	"os/exec"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/network"
	"github.com/testcontainers/testcontainers-go/wait"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"castyar/backend/internal/config"
	"castyar/backend/internal/identity"
	pb "castyar/backend/internal/identitypb"
)

func TestIdentityIndependentAuthenticationBudgets(t *testing.T) {
	ctx := context.Background()
	fixture := startIdentity(t, ctx)
	for i := 0; i < 21; i++ {
		_, err := fixture.client.API.Register(ctx, &pb.RegisterRequest{Email: "fixed-target@example.test", ClientIp: fmt.Sprintf("192.0.2.%d", i+1), Password: "short"})
		want := codes.InvalidArgument
		if i == 20 {
			want = codes.ResourceExhausted
		}
		if status.Code(err) != want {
			t.Fatalf("rotating IP bypassed account budget at %d: %v", i, err)
		}
	}
	for i := 0; i < 121; i++ {
		_, err := fixture.client.API.Register(ctx, &pb.RegisterRequest{Email: fmt.Sprintf("rotating-%d@example.test", i), ClientIp: "198.51.100.1", Password: "short"})
		want := codes.InvalidArgument
		if i == 120 {
			want = codes.ResourceExhausted
		}
		if status.Code(err) != want {
			t.Fatalf("rotating email bypassed IP budget at %d: %v", i, err)
		}
	}
}

const identityTestToken = "identity-integration-client-token-long-enough"
const otherTestToken = "identity-integration-other-client-token-long-enough"
const avatarImportToken = "identity-integration-avatar-import-token-long-enough"

var identityBuild struct {
	once   sync.Once
	err    error
	output []byte
}

func buildIdentityImage(t *testing.T, ctx context.Context) string {
	t.Helper()
	image := os.Getenv("IDENTITY_TEST_IMAGE")
	if image == "" {
		image = "castyar-identity:dev"
	}
	identityBuild.once.Do(func() {
		// Source is optional and explicitly supplied; normal consumer tests use a
		// released image and have no filesystem dependency on the identity server.
		if source := os.Getenv("IDENTITY_SOURCE_DIR"); source != "" {
			identityBuild.output, identityBuild.err = exec.CommandContext(ctx, "docker", "build", "-q", "-t", image, source).CombinedOutput()
		}
	})
	if identityBuild.err != nil {
		t.Fatalf("build identity test image: %v\n%s", identityBuild.err, identityBuild.output)
	}
	return image
}

type identityFixture struct {
	client       *identity.Client
	clientConfig config.Identity
	network      *testcontainers.DockerNetwork
	environment  map[string]string
	db           *pgxpool.Pool
}

func startIdentity(t *testing.T, ctx context.Context) identityFixture {
	t.Helper()
	nw, err := network.New(ctx)
	if err != nil {
		t.Fatal(err)
	}
	testcontainers.CleanupNetwork(t, nw)
	dbEnv := startPostgres(t, ctx, network.WithNetwork([]string{"identity-db"}, nw))
	dbConfig := loadConfig(t, merge(baseEnv(), dbEnv))
	pool, err := pgxpool.New(ctx, dbConfig.Database.ConnString())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	r, err := testcontainers.GenericContainer(ctx, testcontainers.GenericContainerRequest{ContainerRequest: testcontainers.ContainerRequest{Image: redisImage, Cmd: []string{"redis-server", "--requirepass", "identity-integration-redis-password"}, Networks: []string{nw.Name}, NetworkAliases: map[string][]string{nw.Name: {"identity-cache"}}, WaitingFor: wait.ForLog("Ready to accept connections")}, Started: true})
	testcontainers.CleanupContainer(t, r)
	if err != nil {
		t.Fatal(err)
	}
	environment := map[string]string{"IDENTITY_ENV": "test", "IDENTITY_DB_HOST": "identity-db", "IDENTITY_DB_PORT": "5432", "IDENTITY_DB_NAME": "itest", "IDENTITY_DB_USER": "itest", "IDENTITY_DB_PASSWORD": "itest-password", "IDENTITY_REDIS_ADDR": "identity-cache:6379", "IDENTITY_REDIS_PASSWORD": "identity-integration-redis-password", "IDENTITY_GRPC_ADDR": "0.0.0.0:50051", "IDENTITY_HTTP_ADDR": "0.0.0.0:8081", "IDENTITY_CLIENT_TOKENS": "castyar=" + identityTestToken + ",another-service=" + otherTestToken + ",avatar-import=" + avatarImportToken, "IDENTITY_AVATAR_IMPORT_CLIENTS": "avatar-import"}
	c, err := testcontainers.GenericContainer(ctx, testcontainers.GenericContainerRequest{ContainerRequest: testcontainers.ContainerRequest{Image: buildIdentityImage(t, ctx), Env: environment, Networks: []string{nw.Name}, ExposedPorts: []string{"50051/tcp", "8081/tcp"}, WaitingFor: wait.ForHTTP("/readyz").WithPort("8081/tcp").WithStartupTimeout(2 * time.Minute)}, Started: true})
	testcontainers.CleanupContainer(t, c)
	if err != nil {
		t.Fatal(err)
	}
	host, err := c.Host(ctx)
	if err != nil {
		t.Fatal(err)
	}
	port, err := c.MappedPort(ctx, "50051/tcp")
	if err != nil {
		t.Fatal(err)
	}
	clientConfig := config.Identity{Address: net.JoinHostPort(host, port.Port()), ServiceID: "castyar", Token: config.Secret(identityTestToken), Timeout: 5 * time.Second}
	client, err := identity.New(clientConfig)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := client.Close(); err != nil {
			t.Error(err)
		}
	})
	if err := client.Check(ctx); err != nil {
		t.Fatal(err)
	}
	return identityFixture{client: client, clientConfig: clientConfig, network: nw, environment: environment, db: pool}
}

func TestIdentityReusableAcrossServices(t *testing.T) {
	ctx := context.Background()
	fixture := startIdentity(t, ctx)
	first, err := fixture.client.API.Register(ctx, &pb.RegisterRequest{Email: "shared@example.test", Password: "shared-password-12345", FirstName: "Shared", LastName: "Artist"})
	if err != nil {
		t.Fatal(err)
	}
	secondConfig := fixture.clientConfig
	secondConfig.ServiceID = "another-service"
	secondConfig.Token = config.Secret(otherTestToken)
	second, err := identity.New(secondConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = second.Close() }()
	login, err := second.API.Authenticate(ctx, &pb.AuthenticateRequest{Email: "shared@example.test", Password: "shared-password-12345"})
	if err != nil {
		t.Fatal(err)
	}
	if login.User.Id != first.User.Id {
		t.Fatal("same account has different IDs across consumers")
	}
	if _, err := second.API.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: first.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("cross-client session accepted: %v", err)
	}
	user, err := second.API.GetUser(ctx, &pb.GetUserRequest{Id: first.User.Id})
	if err != nil || user.Email != "shared@example.test" {
		t.Fatalf("GetUser: %v, %v", user, err)
	}
	batch, err := second.API.BatchGetUsers(ctx, &pb.BatchGetUsersRequest{Ids: []string{first.User.Id}})
	if err != nil || len(batch.Users) != 1 {
		t.Fatalf("BatchGetUsers: %v, %v", batch, err)
	}
	if _, err := fixture.client.API.RevokeSession(ctx, &pb.RevokeSessionRequest{Token: first.Token}); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.client.API.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: first.Token}); status.Code(err) != codes.Unauthenticated {
		t.Fatal("revoked session accepted")
	}
	if _, err := second.API.ValidateSession(ctx, &pb.ValidateSessionRequest{Token: login.Token}); err != nil {
		t.Fatal("revoking one consumer affected another", err)
	}
	badConfig := fixture.clientConfig
	badConfig.Token = config.Secret("incorrect-service-token")
	bad, err := identity.New(badConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = bad.Close() }()
	if _, err := bad.API.GetUser(ctx, &pb.GetUserRequest{Id: first.User.Id}); status.Code(err) != codes.Unauthenticated {
		t.Fatal("invalid service credential accepted", err)
	}
	var users, credentials, sessions int
	if err := fixture.db.QueryRow(ctx, "SELECT (SELECT count(*) FROM users),(SELECT count(*) FROM password_credentials),(SELECT count(*) FROM user_sessions)").Scan(&users, &credentials, &sessions); err != nil {
		t.Fatal(err)
	}
	if users != 1 || credentials != 1 || sessions != 2 {
		t.Fatalf("identity tables: users=%d credentials=%d sessions=%d", users, credentials, sessions)
	}
}
