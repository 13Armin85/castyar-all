// Package identity is a gRPC consumer of the independent identity service.
// It never reads that service's database or stores credentials locally.
package identity

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"os"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/metadata"

	"castyar/backend/internal/config"
	pb "castyar/backend/internal/identitypb"
)

type Client struct {
	API    pb.IdentityServiceClient
	Avatar pb.AvatarServiceClient
	conn   *grpc.ClientConn
	cfg    config.Identity
}

func New(cfg config.Identity) (*Client, error) {
	transport := insecure.NewCredentials()
	if cfg.TLS {
		tlsConfig := &tls.Config{MinVersion: tls.VersionTLS13, ServerName: cfg.ServerName}
		if cfg.CAFile != "" {
			data, err := os.ReadFile(cfg.CAFile)
			if err != nil {
				return nil, errors.New("read identity CA certificate")
			}
			roots, err := x509.SystemCertPool()
			if err != nil {
				roots = x509.NewCertPool()
			}
			if !roots.AppendCertsFromPEM(data) {
				return nil, errors.New("invalid identity CA certificate")
			}
			tlsConfig.RootCAs = roots
		}
		transport = credentials.NewTLS(tlsConfig)
	}
	interceptor := func(ctx context.Context, method string, request, response any, connection *grpc.ClientConn, invoke grpc.UnaryInvoker, options ...grpc.CallOption) error {
		ctx, cancel := context.WithTimeout(ctx, cfg.Timeout)
		defer cancel()
		ctx = metadata.AppendToOutgoingContext(ctx, "x-service-id", cfg.ServiceID, "authorization", "Bearer "+cfg.Token.Reveal())
		return invoke(ctx, method, request, response, connection, options...)
	}
	connection, err := grpc.NewClient(cfg.Address, grpc.WithTransportCredentials(transport), grpc.WithUnaryInterceptor(interceptor))
	if err != nil {
		return nil, err
	}
	return &Client{API: pb.NewIdentityServiceClient(connection), Avatar: pb.NewAvatarServiceClient(connection), conn: connection, cfg: cfg}, nil
}

func (c *Client) Close() error { return c.conn.Close() }
func (c *Client) Check(ctx context.Context) error {
	response, err := healthpb.NewHealthClient(c.conn).Check(ctx, &healthpb.HealthCheckRequest{Service: "identity.v1.IdentityService"})
	if err != nil {
		return err
	}
	if response.Status != healthpb.HealthCheckResponse_SERVING {
		return errors.New("identity service is not ready")
	}
	return nil
}
