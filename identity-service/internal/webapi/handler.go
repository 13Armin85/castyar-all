// Package webapi exposes a JSON explorer gateway to the existing gRPC contract.
// It never connects to the identity database or substitutes its own authorization.
package webapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/dynamicpb"
)

type Config struct {
	ConsumerID, HealthToken, ArchivePath, CAPath string
}
type Handler struct {
	conn  grpc.ClientConnInterface
	cfg   Config
	slots chan struct{}
}

func New(conn grpc.ClientConnInterface, cfg Config) http.Handler {
	h := &Handler{conn: conn, cfg: cfg, slots: make(chan struct{}, 2)}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /readyz", h.ready)
	mux.HandleFunc("GET /contract", h.describe)
	mux.HandleFunc("GET /downloads/identity.proto", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("Content-Disposition", "attachment; filename=identity.proto")
		data := pb.Contract
		_, _ = w.Write(data)
	})
	mux.HandleFunc("GET /downloads/ca.crt", func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, cfg.CAPath) })
	mux.HandleFunc("GET /downloads/client.zip", h.archive)
	mux.HandleFunc("POST /rpc/{service}/{method}", h.call)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		// Only the configured origin or a backend client may call the gateway.
		// No permissive CORS and no cookies carrying service credentials.
		if origin := r.Header.Get("Origin"); origin != "" {
			allowed := os.Getenv("IDENTITY_WEB_ORIGIN")
			if origin != allowed {
				writeError(w, codes.PermissionDenied, "origin is not allowed")
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}
func (h *Handler) credentials(r *http.Request) (context.Context, error) {
	ids, auth := r.Header.Values("X-Service-Id"), r.Header.Values("Authorization")
	if len(ids) != 1 || len(auth) != 1 || ids[0] != h.cfg.ConsumerID || !strings.HasPrefix(auth[0], "Bearer ") || len(strings.TrimPrefix(auth[0], "Bearer ")) < 20 {
		return nil, status.Error(codes.Unauthenticated, "service ID and Bearer token required")
	}
	return metadata.NewOutgoingContext(r.Context(), metadata.Pairs("x-service-id", ids[0], "authorization", auth[0])), nil
}
func health(ctx context.Context, conn grpc.ClientConnInterface) error {
	state, err := healthpb.NewHealthClient(conn).Check(ctx, &healthpb.HealthCheckRequest{})
	if err != nil {
		return err
	}
	if state.Status != healthpb.HealthCheckResponse_SERVING {
		return status.Error(codes.Unavailable, "identity dependencies are not ready")
	}
	return nil
}
func (h *Handler) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	ctx = metadata.NewOutgoingContext(ctx, metadata.Pairs("x-service-id", h.cfg.ConsumerID, "authorization", "Bearer "+h.cfg.HealthToken))
	if err := health(ctx, h.conn); err != nil {
		writeError(w, codes.Unavailable, "identity service is not ready")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "SERVING", "transport": "gRPC", "dependencies": "PostgreSQL + Redis"})
}
func (h *Handler) archive(w http.ResponseWriter, r *http.Request) {
	ctx, err := h.credentials(r)
	if err != nil {
		writeRPCError(w, err)
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err = health(ctx, h.conn); err != nil {
		writeRPCError(w, err)
		return
	}
	w.Header().Set("Content-Disposition", "attachment; filename=identity-grpc-client.zip")
	w.Header().Set("Content-Type", "application/zip")
	http.ServeFile(w, r, h.cfg.ArchivePath)
}
func method(service, name string) protoreflect.MethodDescriptor {
	if service == "grpc.health.v1.Health" && name == "Check" {
		return healthpb.File_grpc_health_v1_health_proto.Services().ByName("Health").Methods().ByName("Check")
	}
	if service != "identity.v1.IdentityService" && service != "identity.v1.AvatarService" {
		return nil
	}
	if name == "ImportAvatar" {
		return nil
	}
	services := pb.File_api_identity_v1_identity_proto.Services()
	d := services.ByName(protoreflect.Name(strings.TrimPrefix(service, "identity.v1.")))
	if d == nil {
		return nil
	}
	return d.Methods().ByName(protoreflect.Name(name))
}
func (h *Handler) call(w http.ResponseWriter, r *http.Request) {
	select {
	case h.slots <- struct{}{}:
		defer func() { <-h.slots }()
	default:
		writeError(w, codes.ResourceExhausted, "gateway is busy; retry shortly")
		return
	}
	ctx, err := h.credentials(r)
	if err != nil {
		writeRPCError(w, err)
		return
	}
	d := method(r.PathValue("service"), r.PathValue("method"))
	if d == nil {
		writeError(w, codes.NotFound, "unknown or restricted method")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 3*1024*1024))
	if err != nil {
		writeError(w, codes.ResourceExhausted, "request exceeds 3 MiB")
		return
	}
	input := dynamicpb.NewMessage(d.Input())
	if err = protojson.Unmarshal(body, input); err != nil {
		writeError(w, codes.InvalidArgument, "invalid protobuf JSON request")
		return
	}
	// A backend cannot evade authentication throttling by inventing client_ip.
	if f := d.Input().Fields().ByName("client_ip"); f != nil {
		input.Set(f, protoreflect.ValueOfString(r.Header.Get("X-Real-IP")))
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	output := dynamicpb.NewMessage(d.Output())
	path := "/" + r.PathValue("service") + "/" + r.PathValue("method")
	if err = h.conn.Invoke(ctx, path, input, output); err != nil {
		writeRPCError(w, err)
		return
	}
	data, err := protojson.MarshalOptions{EmitUnpopulated: true}.Marshal(output)
	if err != nil {
		writeError(w, codes.Internal, "response serialization failed")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Grpc-Code", "OK")
	_, _ = w.Write(data)
}
func writeRPCError(w http.ResponseWriter, err error) {
	s := status.Convert(err)
	writeError(w, s.Code(), s.Message())
}
func writeError(w http.ResponseWriter, code codes.Code, message string) {
	httpCode := http.StatusInternalServerError
	switch code {
	case codes.InvalidArgument, codes.FailedPrecondition, codes.OutOfRange:
		httpCode = 400
	case codes.Unauthenticated:
		httpCode = 401
	case codes.PermissionDenied:
		httpCode = 403
	case codes.NotFound:
		httpCode = 404
	case codes.AlreadyExists, codes.Aborted:
		httpCode = 409
	case codes.ResourceExhausted:
		httpCode = 429
	case codes.Unavailable:
		httpCode = 503
	case codes.DeadlineExceeded:
		httpCode = 504
	}
	w.Header().Set("X-Grpc-Code", code.String())
	writeJSON(w, httpCode, map[string]any{"code": code.String(), "message": message})
}
func writeJSON(w http.ResponseWriter, code int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(value)
}

type Field struct {
	Name     string `json:"name"`
	Type     string `json:"type"`
	Repeated bool   `json:"repeated"`
}
type Method struct {
	Service string          `json:"service"`
	Name    string          `json:"name"`
	Input   string          `json:"input"`
	Output  string          `json:"output"`
	Fields  []Field         `json:"fields"`
	Example json.RawMessage `json:"example"`
}

func (h *Handler) describe(w http.ResponseWriter, r *http.Request) {
	var result []Method
	add := func(d protoreflect.MethodDescriptor) {
		m := Method{Service: string(d.Parent().FullName()), Name: string(d.Name()), Input: string(d.Input().Name()), Output: string(d.Output().Name()), Fields: []Field{}}
		input := dynamicpb.NewMessage(d.Input())
		for i := 0; i < d.Input().Fields().Len(); i++ {
			f := d.Input().Fields().Get(i)
			m.Fields = append(m.Fields, Field{f.JSONName(), f.Kind().String(), f.IsList()})
			if f.IsList() {
				continue
			}
			if f.Kind() == protoreflect.StringKind {
				sample := map[string]string{"email": "person@example.com", "password": "Use-a-strong-password", "first_name": "نام", "last_name": "خانوادگی", "name": "avatar.png", "id": "USER_UUID", "user_id": "USER_UUID", "token": "SESSION_TOKEN", "session_token": "SESSION_TOKEN"}[string(f.Name())]
				input.Set(f, protoreflect.ValueOfString(sample))
			}
		}
		data, _ := protojson.MarshalOptions{EmitUnpopulated: true}.Marshal(input)
		m.Example = data
		result = append(result, m)
	}
	add(method("grpc.health.v1.Health", "Check"))
	for i := 0; i < pb.File_api_identity_v1_identity_proto.Services().Len(); i++ {
		s := pb.File_api_identity_v1_identity_proto.Services().Get(i)
		for j := 0; j < s.Methods().Len(); j++ {
			d := s.Methods().Get(j)
			if d.Name() != "ImportAvatar" {
				add(d)
			}
		}
	}
	writeJSON(w, 200, map[string]any{"methods": result, "consumer": h.cfg.ConsumerID, "grpcAddress": "185.26.32.132:15051", "jsonBase": "/identity/api/rpc", "bytesEncoding": "base64", "int64Encoding": "string"})
}
