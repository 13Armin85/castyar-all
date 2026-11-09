# castyar backend - developer tasks.
#
# Requires GNU make and a POSIX shell: Linux, macOS, WSL2, or Git Bash on
# Windows (see docs/DEVELOPMENT.md). Every target maps to a real command; run
# `make help` for the list.

SHELL := /bin/sh
.DEFAULT_GOAL := help

GO              ?= go
COMPOSE         ?= docker compose
VERSION         ?= dev
IMAGE           ?= castyar-backend:$(VERSION)
GOLANGCI_LINT   ?= $(GO) run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.15.0
SQLC_IMAGE      ?= sqlc/sqlc:1.31.1
BIN_DIR         := bin
LDFLAGS         := -s -w -X main.version=$(VERSION)

.PHONY: help setup env up down logs ps build run demo doctor dev-bucket \
        test test-race test-integration fmt fmt-check vet lint tidy-check \
        migrate-up migrate-down migrate-status migrate-create sqlc \
        docker-build compose-config check clean

help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "; printf "Usage: make <target>\n\n"} \
	  /^[a-zA-Z0-9_-]+:.*## / {printf "  %-18s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

## ---- Setup & infrastructure ------------------------------------------------

setup: env ## Create .env if missing, download and verify Go modules
	$(GO) mod download
	$(GO) mod verify

env: ## Create .env from .env.example if it does not exist (never overwrites)
	@if [ -f .env ]; then echo ".env already exists - left unchanged"; \
	else cp .env.example .env && echo "created .env from .env.example (development placeholders)"; fi

up: ## Build and start the API, initialize storage/migrations, wait until healthy
	$(COMPOSE) up -d --build --wait

down: ## Stop infrastructure containers (named volumes are kept)
	$(COMPOSE) down

logs: ## Follow infrastructure logs
	$(COMPOSE) logs -f --tail=100

ps: ## Show infrastructure container status
	$(COMPOSE) ps

dev-bucket: ## Create the local MinIO bucket from S3_BUCKET (development/test only)
	$(GO) run ./cmd/app storage init-dev-bucket

## ---- Build & run -----------------------------------------------------------

build: ## Build all binaries into ./bin
	$(GO) build -trimpath -ldflags "$(LDFLAGS)" -o $(BIN_DIR)/ ./cmd/...

run: ## Run the HTTP backend; pass ARGS="migrate status" for CLI commands
	$(GO) run ./cmd/app $(or $(ARGS),serve)

demo: ## Run the in-memory mock demonstration
	$(GO) run ./cmd/demo

doctor: ## Check configuration and real connectivity to all infrastructure
	$(GO) run ./cmd/doctor

## ---- Database --------------------------------------------------------------

migrate-up: ## Apply pending migrations
	$(GO) run ./cmd/app migrate up

migrate-down: ## Roll back the most recent migration
	$(GO) run ./cmd/app migrate down

migrate-status: ## Show migration status
	$(GO) run ./cmd/app migrate status

migrate-create: ## Create a new SQL migration: make migrate-create NAME=add_something
	@if [ -z "$(NAME)" ]; then echo "usage: make migrate-create NAME=<name>"; exit 2; fi
	$(GO) run ./cmd/app migrate create $(NAME)

sqlc: ## Generate Go code from queries/ with sqlc (Docker; requires .sql files in queries/)
	@if ! ls queries/*.sql >/dev/null 2>&1; then \
	  echo "queries/ has no .sql files yet - nothing to generate (see queries/README.md)"; exit 1; fi
	docker run --rm -v "$(CURDIR):/src" -w /src $(SQLC_IMAGE) generate

## ---- Quality ---------------------------------------------------------------

fmt: ## Format all Go code
	$(GO) fmt ./...

fmt-check: ## Fail if any Go file is not gofmt-formatted
	@out="$$(gofmt -l .)"; if [ -n "$$out" ]; then echo "not formatted:"; echo "$$out"; exit 1; fi

vet: ## Run go vet (including integration-tagged files)
	$(GO) vet ./...
	$(GO) vet -tags=integration ./...

lint: ## Run golangci-lint (pinned version)
	$(GOLANGCI_LINT) run ./...

tidy-check: ## Fail if go.mod/go.sum are not tidy
	$(GO) mod tidy -diff

test: ## Run unit tests (no Docker needed)
	$(GO) test -count=1 ./...

test-race: ## Run unit tests with the race detector (needs cgo/gcc)
	CGO_ENABLED=1 $(GO) test -race -count=1 ./...

test-integration: ## Run integration tests with Testcontainers (needs Docker)
	$(GO) test -tags=integration -count=1 -v ./tests/integration/...

check: fmt-check vet tidy-check lint test ## Run all local quality gates except integration tests

## ---- Containers ------------------------------------------------------------

docker-build: ## Build the application image
	docker build --build-arg VERSION=$(VERSION) -t $(IMAGE) .

compose-config: env ## Validate compose.yaml, including the cli profile
	$(COMPOSE) config --quiet
	$(COMPOSE) --profile cli config --quiet
	@echo "compose.yaml is valid"

clean: ## Remove build output
	rm -rf $(BIN_DIR)
