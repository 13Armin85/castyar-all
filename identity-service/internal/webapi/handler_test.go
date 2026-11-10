package webapi

import (
	pb "castyar/identity-service/api/identity/v1"
	"context"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeIdentity struct {
	pb.UnimplementedIdentityServiceServer
}

func (fakeIdentity) GetUser(ctx context.Context, r *pb.GetUserRequest) (*pb.User, error) {
	md, _ := metadata.FromIncomingContext(ctx)
	if md.Get("authorization")[0] != "Bearer "+strings.Repeat("t", 32) {
		return nil, status.Error(codes.Unauthenticated, "bad token")
	}
	if r.Id == "missing" {
		return nil, status.Error(codes.NotFound, "user not found")
	}
	return &pb.User{Id: r.Id, Email: "person@example.test"}, nil
}
func setup(t *testing.T) http.Handler {
	t.Helper()
	listener := bufconn.Listen(1024 * 1024)
	server := grpc.NewServer()
	pb.RegisterIdentityServiceServer(server, fakeIdentity{})
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(server.Stop)
	conn, err := grpc.NewClient("passthrough:///test", grpc.WithTransportCredentials(insecure.NewCredentials()), grpc.WithContextDialer(func(context.Context, string) (net.Conn, error) { return listener.Dial() }))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return New(conn, Config{ConsumerID: "partner-app", HealthToken: strings.Repeat("t", 32)})
}
func TestGatewayAuthorizationAndJSONContract(t *testing.T) {
	h := setup(t)
	cases := []struct {
		name, path, body, token, origin string
		want                            int
	}{
		{"no credentials", "IdentityService/GetUser", `{"id":"123"}`, "", "", 401},
		{"upstream rejects token", "IdentityService/GetUser", `{"id":"123"}`, strings.Repeat("x", 32), "", 401},
		{"protobuf JSON", "IdentityService/GetUser", `{"id":"123"}`, strings.Repeat("t", 32), "", 200},
		{"missing user", "IdentityService/GetUser", `{"id":"missing"}`, strings.Repeat("t", 32), "", 404},
		{"invalid JSON", "IdentityService/GetUser", `{"id":1}`, strings.Repeat("t", 32), "", 400},
		{"unknown fields", "IdentityService/GetUser", `{"id":"123","admin":true}`, strings.Repeat("t", 32), "", 400},
		{"restricted import", "AvatarService/ImportAvatar", `{}`, strings.Repeat("t", 32), "", 404},
		{"cross origin", "IdentityService/GetUser", `{"id":"123"}`, strings.Repeat("t", 32), "https://evil.example", 403},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := httptest.NewRequest("POST", "/rpc/identity.v1."+c.path, strings.NewReader(c.body))
			if c.token != "" {
				r.Header.Set("X-Service-Id", "partner-app")
				r.Header.Set("Authorization", "Bearer "+c.token)
			}
			if c.origin != "" {
				r.Header.Set("Origin", c.origin)
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != c.want {
				t.Fatalf("got %d %s", w.Code, w.Body.String())
			}
			if c.want == 200 && !strings.Contains(w.Body.String(), `"email":"person@example.test"`) {
				t.Fatal(w.Body.String())
			}
		})
	}
}
func TestPublicContractDoesNotExposeSecrets(t *testing.T) {
	h := setup(t)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/contract", nil))
	if w.Code != 200 || strings.Contains(w.Body.String(), "ImportAvatar") || strings.Contains(w.Body.String(), strings.Repeat("t", 32)) {
		t.Fatal(w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "expectedAvatarId") {
		t.Fatal("missing avatar contract")
	}
}
