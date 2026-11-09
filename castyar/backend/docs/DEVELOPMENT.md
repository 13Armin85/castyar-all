# Development

## Daily workflow

The identity server is outside this repository. Build/start its standalone Docker
project independently; Castyar contains only the contract in `contracts/` and the
generated gRPC client. Consumer integration tests use `IDENTITY_TEST_IMAGE`
(locally `castyar-identity:dev`); see [test setup](../tests/README.md).

For Go commands running on the host, first enable infrastructure client ports
from `backend/`: `docker compose -f compose.yaml -f compose.host-ports.yaml up -d --wait`.
The default stack publishes browser endpoints only; containers continue using
internal PostgreSQL, Redis and S3 addresses.

```bash
docker compose -f compose.yaml -f compose.host-ports.yaml up -d --build --wait
make doctor      # verify connectivity
# ... edit code ...
make check       # fmt-check, vet, tidy-check, lint, unit tests
make test-integration
make down
```

## Make targets and their underlying commands

`make` is a convenience; each target is a single command you can run directly.

| Target | Command |
|---|---|
| `help` | list targets |
| `env` | `cp .env.example .env` (only if `.env` is missing) |
| `setup` | `env` + `go mod download` + `go mod verify` |
| `up` / `down` | `docker compose up -d --build --wait` / `docker compose down` |
| `logs` / `ps` | `docker compose logs -f --tail=100` / `docker compose ps` |
| `dev-bucket` | `go run ./cmd/app storage init-dev-bucket` |
| `build` | `go build -trimpath -ldflags "-s -w -X main.version=$(VERSION)" -o bin/ ./cmd/...` |
| `run` | `go run ./cmd/app $(ARGS)` (default `serve`; stop Compose api first) |
| `demo` | `go run ./cmd/demo` |
| `doctor` | `go run ./cmd/doctor` |
| `migrate-up` / `migrate-down` / `migrate-status` | `go run ./cmd/app migrate up\|down\|status` |
| `migrate-create NAME=x` | `go run ./cmd/app migrate create x` |
| `sqlc` | `docker run --rm -v "$PWD:/src" -w /src sqlc/sqlc:1.31.1 generate` (refuses while `queries/` is empty) |
| `fmt` / `fmt-check` | `go fmt ./...` / `gofmt -l .` must be empty |
| `vet` | `go vet ./...` and `go vet -tags=integration ./...` |
| `lint` | `go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.15.0 run ./...` |
| `tidy-check` | `go mod tidy -diff` |
| `test` | `go test -count=1 ./...` |
| `test-race` | `CGO_ENABLED=1 go test -race -count=1 ./...` |
| `test-integration` | `go test -tags=integration -count=1 -v ./tests/integration/...` |
| `check` | `fmt-check vet tidy-check lint test` |
| `docker-build` | `docker build --build-arg VERSION=$(VERSION) -t castyar-backend:$(VERSION) .` |
| `compose-config` | `docker compose config --quiet` (with and without the `cli` profile) |
| `clean` | `rm -rf bin` |

## Platforms

**Linux / Ubuntu:** install Go, Docker Engine + Compose plugin, `make`, and
`build-essential` (gcc, for `-race`). Everything works as documented.

**Windows:** install Docker Desktop with the WSL2 backend.

- *Recommended:* develop inside WSL2 (Ubuntu): clone the repository into the
  Linux filesystem (`~/src/...`), install Go and make there, and use Docker
  Desktop's WSL integration. Behaviour is then identical to Linux.
- *Native Windows:* Go and Docker work from PowerShell or Git Bash. `make` is
  not bundled: install it (`choco install make`) and run it from Git Bash, or
  run the underlying commands from the table above. The race detector needs
  gcc, which native Windows usually lacks; run `-race` in WSL2 or rely on CI.
- *Integration tests on native Windows:* Testcontainers mounts a wrong Docker
  socket path for its cleanup container. Set
  `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock` before running
  them (in Git Bash also `MSYS_NO_PATHCONV=1`, otherwise the path is rewritten).
- Line endings: Go tooling and the Dockerfile are fine with CRLF, but shell
  snippets in containers are not; configure `git config core.autocrlf input`.

## Testing

- **Unit tests** need no Docker or network. They cover configuration parsing
  and validation (table-driven), `.env` parsing, secret redaction, logging
  format/levels/redaction, retry/backoff and cancellation, bootstrap wiring
  (partial-failure cleanup, close order, close timeout) using fakes, doctor
  reporting, the mock service, CLI argument handling, live HTTP readiness,
  dependency failures, readiness timeouts and graceful request draining.
- **Integration tests** (`tests/integration`, build tag `integration`) start
  real PostgreSQL, Redis and MinIO containers with Testcontainers and verify:
  connection and pool settings, authentication failure classification without
  leaking the password, goose migrations on an empty directory *and* a
  test-only up/down migration in a temp directory, Redis ping/close/timeouts,
  bucket not-found/create/idempotence/access-denied, committed SQL data across
  reconnects, Redis reads/writes, S3 upload/download/delete, and full
  `bootstrap.Connect` + `Close`.
- Run `go test -v` to see per-test `PASS`/`FAIL`/`SKIP`. Integration tests
  never skip silently: without Docker they fail.
- Tests never read `.env` and never connect to configured endpoints.

## Formatting and linting

- `gofmt` formatting is mandatory (CI fails otherwise); imports are grouped
  std / third-party / `castyar/backend` (`goimports` with local prefix).
- golangci-lint v2 config is in `.golangci.yml`: the standard set plus
  `errorlint`, `gosec`, `bodyclose`, `noctx`, `sqlclosecheck`, `rowserrcheck`,
  `misspell`, `unconvert`, `usestdlibvars`, `nolintlint` (every `//nolint`
  needs a specific linter and a reason).

## Adding a new package

1. Decide where it belongs:
   - feature/business code → `internal/<module>/` (only once requirements exist; see FUTURE_INTEGRATION.md),
   - a new infrastructure client → `internal/platform/<name>/`,
   - a new executable → `cmd/<name>/` (thin `main`, logic in `internal`).
2. Add a settings struct and parse function to `internal/config` if it needs
   configuration; document every variable in `.env.example`; mark secrets with
   `config.Secret`.
3. Take dependencies through the constructor; declare interfaces in the
   consuming package only when there are two implementations or a test needs a
   fake.
4. If it holds resources, register its close function in `bootstrap` so it
   participates in ordered shutdown.
5. Add unit tests; add integration tests under `tests/integration` for
   anything that talks to real infrastructure.
6. Run `make check` and `make test-integration`.

## Dependencies

- Add with `go get module@vX.Y.Z` (exact version), then `go mod tidy`.
- `go mod tidy -diff` runs in CI; commit `go.mod` and `go.sum` together.
- On networks where `proxy.golang.org` or source hosts return 403, use a
  fallback chain such as
  `GOPROXY='https://proxy.golang.org|https://goproxy.io'`. Keep `GOSUMDB`
  enabled (the default) so every module is verified against `sum.golang.org`.
