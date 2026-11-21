package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/mail"
	"strconv"
	"strings"
	"time"

	pb "castyar/identity-service/api/identity/v1"
	"castyar/identity-service/migrations"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

type Service struct {
	pb.UnimplementedIdentityServiceServer
	pb.UnimplementedAvatarServiceServer
	DB          *pgxpool.Pool
	Redis       *redis.Client
	cfg         Config
	logger      *slog.Logger
	authSlots   chan struct{}
	avatarSlots chan struct{}
	sms         smsSender
}

func Open(ctx context.Context, cfg Config, logger *slog.Logger) (*Service, error) {
	poolConfig, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return nil, errors.New("invalid identity database configuration")
	}
	poolConfig.MaxConns = 10
	db, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, errors.New("open identity database")
	}
	r := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPassword, DialTimeout: 5 * time.Second, ReadTimeout: 3 * time.Second, WriteTimeout: 3 * time.Second})
	s := &Service{DB: db, Redis: r, cfg: cfg, logger: logger, authSlots: make(chan struct{}, 2), avatarSlots: make(chan struct{}, 2)}
	s.sms = newSMSIR(cfg)
	if err := s.Ready(ctx); err != nil {
		s.Close()
		return nil, err
	}
	if cfg.SkipMigrations {
		if err := checkSchema(ctx, db); err != nil {
			s.Close()
			return nil, err
		}
	} else {
		adapter := stdlib.OpenDBFromPool(db)
		provider, err := goose.NewProvider(goose.DialectPostgres, adapter, migrations.Files)
		if err != nil {
			_ = adapter.Close()
			s.Close()
			return nil, fmt.Errorf("prepare identity schema: %w", err)
		}
		_, err = provider.Up(ctx)
		closeErr := provider.Close()
		if err != nil || closeErr != nil {
			s.Close()
			return nil, errors.Join(err, closeErr)
		}
	}
	for id := range cfg.ClientTokens {
		if _, err := db.Exec(ctx, "INSERT INTO service_clients(id) VALUES($1) ON CONFLICT DO NOTHING", id); err != nil {
			s.Close()
			return nil, err
		}
	}
	return s, nil
}

// Runtime roles only read migration state. Missing/pending schema fails closed;
// applying it requires the separate administrative `identity migrate` command.
func checkSchema(ctx context.Context, db *pgxpool.Pool) error {
	files, err := fs.Glob(migrations.Files, "*.sql")
	if err != nil {
		return err
	}
	for _, file := range files {
		prefix, _, _ := strings.Cut(file, "_")
		version, err := strconv.ParseInt(prefix, 10, 64)
		if err != nil {
			return err
		}
		var applied bool
		if err := db.QueryRow(ctx, "SELECT is_applied FROM goose_db_version WHERE version_id=$1 ORDER BY id DESC LIMIT 1", version).Scan(&applied); err != nil || !applied {
			return errors.New("identity schema is pending; run identity migrate with the administrative database role")
		}
	}
	return nil
}

func (s *Service) Close() { _ = s.Redis.Close(); s.DB.Close() }
func (s *Service) Ready(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if err := s.DB.Ping(ctx); err != nil {
		return errors.New("identity PostgreSQL is unavailable")
	}
	if err := s.Redis.Ping(ctx).Err(); err != nil {
		return errors.New("identity Redis is unavailable")
	}
	return nil
}

type clientKey struct{}

func clientID(ctx context.Context) string { return ctx.Value(clientKey{}).(string) }

func (s *Service) Interceptor(ctx context.Context, request any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	md, _ := metadata.FromIncomingContext(ctx)
	ids, tokens := md.Get("x-service-id"), md.Get("authorization")
	if len(ids) != 1 || len(tokens) != 1 || !strings.HasPrefix(tokens[0], "Bearer ") {
		return nil, status.Error(codes.Unauthenticated, "service credentials required")
	}
	expected, ok := s.cfg.ClientTokens[ids[0]]
	provided := strings.TrimPrefix(tokens[0], "Bearer ")
	if !ok || subtle.ConstantTimeCompare([]byte(expected), []byte(provided)) != 1 {
		return nil, status.Error(codes.Unauthenticated, "invalid service credentials")
	}
	return handler(context.WithValue(ctx, clientKey{}, ids[0]), request)
}

func (s *Service) internal(err error) error {
	s.logger.Error("identity operation failed", "error", err)
	return status.Error(codes.Unavailable, "identity service is unavailable")
}

func (s *Service) limit(ctx context.Context, email, ip string) error {
	// Independent dimensions stop password spraying and distributed attacks on
	// one account. Rotating both email and IP no longer resets the same budget.
	keys := []string{}
	for _, value := range []string{"email:" + email, "ip:" + ip} {
		hash := sha256.Sum256([]byte(clientID(ctx) + ":" + value))
		keys = append(keys, "identity:auth:"+hex.EncodeToString(hash[:]))
	}
	n, err := s.Redis.Eval(ctx, `local denied=0; for i,key in ipairs(KEYS) do local n=redis.call('INCR',key); if n==1 then redis.call('EXPIRE',key,300) end; if n>tonumber(ARGV[i]) then denied=1 end end; return denied`, keys, 20, 120).Int()
	if err != nil {
		return s.internal(err)
	}
	if n != 0 {
		return status.Error(codes.ResourceExhausted, "too many authentication attempts")
	}
	return nil
}

func (s *Service) acquireAuth() (func(), error) {
	select {
	case s.authSlots <- struct{}{}:
		return func() { <-s.authSlots }, nil
	default:
		return nil, status.Error(codes.ResourceExhausted, "authentication is busy; retry shortly")
	}
}

type executor interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func (s *Service) session(ctx context.Context, q executor, user *pb.User) (*pb.Session, error) {
	var random [32]byte
	if _, err := rand.Read(random[:]); err != nil {
		return nil, s.internal(err)
	}
	token := hex.EncodeToString(random[:])
	hash := sha256.Sum256([]byte(token))
	expires := time.Now().UTC().Add(s.cfg.SessionTTL)
	_, err := q.Exec(ctx, "INSERT INTO user_sessions(id,user_id,client_id,token_hash,expires_at) VALUES($1,$2,$3,$4,$5)", uuid.NewString(), user.Id, clientID(ctx), hex.EncodeToString(hash[:]), expires)
	if err != nil {
		return nil, s.internal(err)
	}
	return &pb.Session{User: user, Token: token, ExpiresAtUnix: expires.Unix()}, nil
}

func (s *Service) Register(ctx context.Context, request *pb.RegisterRequest) (*pb.Session, error) {
	if s.cfg.PhoneOnly {
		return nil, status.Error(codes.PermissionDenied, "password authentication is disabled; use phone verification")
	}
	if len(request.Email) > 254 || len(request.ClientIp) > 200 {
		return nil, status.Error(codes.InvalidArgument, "invalid authentication input")
	}
	email := strings.ToLower(strings.TrimSpace(request.Email))
	if err := s.limit(ctx, email, request.ClientIp); err != nil {
		return nil, err
	}
	address, err := mail.ParseAddress(email)
	first, last := strings.TrimSpace(request.FirstName), strings.TrimSpace(request.LastName)
	if err != nil || address.Address != email || len(email) > 254 || len(request.Password) < 10 || len(request.Password) > 72 || len(first) > 200 || len(last) > 200 {
		return nil, status.Error(codes.InvalidArgument, "valid email and a 10-72 byte password are required")
	}
	release, err := s.acquireAuth()
	if err != nil {
		return nil, err
	}
	defer release()
	hash, err := bcrypt.GenerateFromPassword([]byte(request.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, s.internal(err)
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return nil, s.internal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	user := &pb.User{Id: uuid.NewString(), Email: email, FirstName: first, LastName: last, CreatedAtUnix: time.Now().UTC().Unix()}
	_, err = tx.Exec(ctx, "INSERT INTO users(id,email,first_name,last_name,created_at) VALUES($1,$2,$3,$4,to_timestamp($5))", user.Id, email, first, last, user.CreatedAtUnix)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return nil, status.Error(codes.AlreadyExists, "email is already registered")
	}
	if err != nil {
		return nil, s.internal(err)
	}
	if _, err := tx.Exec(ctx, "INSERT INTO password_credentials(user_id,password_hash) VALUES($1,$2)", user.Id, string(hash)); err != nil {
		return nil, s.internal(err)
	}
	session, err := s.session(ctx, tx, user)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, s.internal(err)
	}
	return session, nil
}

func scanUser(row pgx.Row) (*pb.User, error) {
	var user pb.User
	var created time.Time
	err := row.Scan(&user.Id, &user.Email, &user.FirstName, &user.LastName, &created, &user.Phone)
	user.CreatedAtUnix = created.Unix()
	return &user, err
}

func (s *Service) Authenticate(ctx context.Context, request *pb.AuthenticateRequest) (*pb.Session, error) {
	if s.cfg.PhoneOnly {
		return nil, status.Error(codes.PermissionDenied, "password authentication is disabled; use phone verification")
	}
	email := strings.ToLower(strings.TrimSpace(request.Email))
	if len(email) > 254 || len(request.Password) > 72 || len(request.ClientIp) > 200 {
		return nil, status.Error(codes.Unauthenticated, "invalid email or password")
	}
	if err := s.limit(ctx, email, request.ClientIp); err != nil {
		return nil, err
	}
	if len(request.Password) > 72 {
		return nil, status.Error(codes.Unauthenticated, "invalid email or password")
	}
	release, err := s.acquireAuth()
	if err != nil {
		return nil, err
	}
	defer release()
	var hash string
	var active bool
	var user pb.User
	var created time.Time
	err = s.DB.QueryRow(ctx, "SELECT u.id::text,u.email,u.first_name,u.last_name,u.created_at,u.active,p.password_hash FROM users u JOIN password_credentials p ON p.user_id=u.id WHERE u.email=$1", email).Scan(&user.Id, &user.Email, &user.FirstName, &user.LastName, &created, &active, &hash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, s.internal(err)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		hash = "$2a$10$7EqJtq98hPqEX7fNZaFWoO5TQ0RBBwhLSPQZcDTJTJHTVH0m7UYoW"
	}
	passwordErr := bcrypt.CompareHashAndPassword([]byte(hash), []byte(request.Password))
	if err != nil || passwordErr != nil || !active {
		return nil, status.Error(codes.Unauthenticated, "invalid email or password")
	}
	user.CreatedAtUnix = created.Unix()
	if err := s.attachAvatar(ctx, &user); err != nil {
		return nil, err
	}
	return s.session(ctx, s.DB, &user)
}

func tokenHash(token string) (string, error) {
	if len(token) != 64 {
		return "", status.Error(codes.Unauthenticated, "invalid session")
	}
	if _, err := hex.DecodeString(token); err != nil {
		return "", status.Error(codes.Unauthenticated, "invalid session")
	}
	hash := sha256.Sum256([]byte(token))
	return hex.EncodeToString(hash[:]), nil
}

func (s *Service) ValidateSession(ctx context.Context, request *pb.ValidateSessionRequest) (*pb.User, error) {
	hash, err := tokenHash(request.Token)
	if err != nil {
		return nil, err
	}
	user, err := scanUser(s.DB.QueryRow(ctx, `SELECT u.id::text,COALESCE(u.email,''),u.first_name,u.last_name,u.created_at,COALESCE(u.phone,'') FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.client_id=$2 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.active`, hash, clientID(ctx)))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.Unauthenticated, "session expired or revoked")
	}
	if err != nil {
		return nil, s.internal(err)
	}
	if err := s.attachAvatar(ctx, user); err != nil {
		return nil, err
	}
	return user, nil
}

func (s *Service) RevokeSession(ctx context.Context, request *pb.RevokeSessionRequest) (*pb.Empty, error) {
	hash, err := tokenHash(request.Token)
	if err != nil {
		return nil, err
	}
	if _, err := s.DB.Exec(ctx, "UPDATE user_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE token_hash=$1 AND client_id=$2", hash, clientID(ctx)); err != nil {
		return nil, s.internal(err)
	}
	return &pb.Empty{}, nil
}

func (s *Service) GetUser(ctx context.Context, request *pb.GetUserRequest) (*pb.User, error) {
	if _, err := uuid.Parse(request.Id); err != nil {
		return nil, status.Error(codes.InvalidArgument, "invalid user UUID")
	}
	user, err := scanUser(s.DB.QueryRow(ctx, "SELECT id::text,COALESCE(email,''),first_name,last_name,created_at,COALESCE(phone,'') FROM users WHERE id=$1 AND active", request.Id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "user not found")
	}
	if err != nil {
		return nil, s.internal(err)
	}
	if err := s.attachAvatar(ctx, user); err != nil {
		return nil, err
	}
	return user, nil
}

func (s *Service) BatchGetUsers(ctx context.Context, request *pb.BatchGetUsersRequest) (*pb.BatchGetUsersResponse, error) {
	if len(request.Ids) > 100 {
		return nil, status.Error(codes.InvalidArgument, "at most 100 IDs per request")
	}
	for _, id := range request.Ids {
		if _, err := uuid.Parse(id); err != nil {
			return nil, status.Error(codes.InvalidArgument, "invalid user UUID")
		}
	}
	rows, err := s.DB.Query(ctx, "SELECT id::text,COALESCE(email,''),first_name,last_name,created_at,COALESCE(phone,'') FROM users WHERE id=ANY($1::uuid[]) AND active ORDER BY id", request.Ids)
	if err != nil {
		return nil, s.internal(err)
	}
	defer rows.Close()
	result := &pb.BatchGetUsersResponse{Users: []*pb.User{}}
	for rows.Next() {
		user, err := scanUser(rows)
		if err != nil {
			return nil, s.internal(err)
		}
		result.Users = append(result.Users, user)
	}
	if err := rows.Err(); err != nil {
		return nil, s.internal(err)
	}
	rows.Close()
	if err := s.attachAvatars(ctx, result.Users); err != nil {
		return nil, err
	}
	return result, nil
}
