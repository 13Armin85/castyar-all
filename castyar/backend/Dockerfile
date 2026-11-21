# syntax=docker/dockerfile:1

# ---- Build stage -------------------------------------------------------------
# Runs on the build host's native platform and cross-compiles, so building
# linux/arm64 images on an amd64 machine (and vice versa) is fast.
ARG GO_VERSION=1.27.4
FROM --platform=$BUILDPLATFORM golang:${GO_VERSION}-alpine3.24 AS build

WORKDIR /src

# Override with --build-arg GOPROXY=... on networks where the default proxy
# is unreachable. Checksums are still verified against sum.golang.org.
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=$GOPROXY

# Dependencies first, so this layer is cached until go.mod/go.sum change.
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod \
    go mod download && go mod verify

COPY . .

ARG TARGETOS=linux
ARG TARGETARCH=amd64
ARG VERSION=dev
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -buildvcs=false \
      -ldflags="-s -w -X main.version=${VERSION}" \
      -o /out/ ./cmd/...

# ---- Runtime stage -----------------------------------------------------------
FROM alpine:3.24

RUN apk upgrade --no-cache && apk add --no-cache ca-certificates tzdata 'libcrypto3>=3.5.9-r1' 'libssl3>=3.5.9-r1' \
 && addgroup -S -g 10001 app \
 && adduser -S -D -H -u 10001 -G app -s /sbin/nologin app

COPY --from=build /out/ /usr/local/bin/
COPY --chown=root:root migrations/ /app/migrations/

WORKDIR /app
ENV MIGRATIONS_DIR=/app/migrations

USER 10001:10001

EXPOSE 8080
CMD ["app", "serve"]
