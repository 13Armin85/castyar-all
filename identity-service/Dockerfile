# syntax=docker/dockerfile:1
FROM golang:1.27.4-alpine3.24 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -o /out/identity ./cmd/identity
FROM alpine:3.24
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates tzdata 'libcrypto3>=3.5.9-r1' 'libssl3>=3.5.9-r1' && addgroup -S -g 10001 identity && adduser -S -D -H -u 10001 -G identity identity
COPY --from=build /out/identity /usr/local/bin/identity
WORKDIR /app
USER 10001:10001
EXPOSE 50051 8081
ENTRYPOINT ["identity"]
CMD ["serve"]
