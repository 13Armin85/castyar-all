package service

import (
	"context"
	"crypto/tls"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
)

type healthService struct {
	healthpb.UnimplementedHealthServer
	s *Service
}

func (h *healthService) Check(ctx context.Context, _ *healthpb.HealthCheckRequest) (*healthpb.HealthCheckResponse, error) {
	state := healthpb.HealthCheckResponse_SERVING
	if h.s.Ready(ctx) != nil {
		state = healthpb.HealthCheckResponse_NOT_SERVING
	}
	return &healthpb.HealthCheckResponse{Status: state}, nil
}

func Run(ctx context.Context, cfg Config, logger *slog.Logger) error {
	s, err := Open(ctx, cfg, logger)
	if err != nil {
		return err
	}
	defer s.Close()
	go s.cleanPhoneChallenges(ctx)
	options := []grpc.ServerOption{grpc.UnaryInterceptor(s.Interceptor), grpc.MaxRecvMsgSize(3 * 1024 * 1024), grpc.MaxSendMsgSize(3 * 1024 * 1024), grpc.MaxConcurrentStreams(16), grpc.MaxHeaderListSize(16 << 10)}
	if cfg.Certificate != "" {
		pair, err := tls.LoadX509KeyPair(cfg.Certificate, cfg.PrivateKey)
		if err != nil {
			return errors.New("load identity TLS certificate")
		}
		options = append(options, grpc.Creds(credentials.NewTLS(&tls.Config{Certificates: []tls.Certificate{pair}, MinVersion: tls.VersionTLS13})))
	}
	server := grpc.NewServer(options...)
	pb.RegisterIdentityServiceServer(server, s)
	pb.RegisterAvatarServiceServer(server, s)
	healthpb.RegisterHealthServer(server, &healthService{s: s})
	var lc net.ListenConfig
	listener, err := lc.Listen(ctx, "tcp", cfg.GRPCAddr)
	if err != nil {
		return err
	}
	defer listener.Close()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if err := s.Ready(r.Context()); err != nil {
			w.WriteHeader(503)
			return
		}
		w.WriteHeader(200)
	})
	httpServer := &http.Server{Addr: cfg.HTTPAddr, Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	httpListener, err := lc.Listen(ctx, "tcp", cfg.HTTPAddr)
	if err != nil {
		return err
	}
	defer httpListener.Close()
	failures := make(chan error, 2)
	go func() { failures <- server.Serve(listener) }()
	go func() { failures <- httpServer.Serve(httpListener) }()
	logger.Info("identity ready", "grpc", listener.Addr().String(), "health", httpListener.Addr().String())
	select {
	case err = <-failures:
	case <-ctx.Done():
		err = nil
	}
	stopped := make(chan struct{})
	go func() { server.GracefulStop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(8 * time.Second):
		server.Stop()
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	shutdownErr := httpServer.Shutdown(shutdownCtx)
	if errors.Is(err, http.ErrServerClosed) || errors.Is(err, grpc.ErrServerStopped) {
		err = nil
	}
	return errors.Join(err, shutdownErr)
}
