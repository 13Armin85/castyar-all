FROM golang:1.27.4-alpine3.24 AS gosu
RUN apk add --no-cache git && git clone --depth 1 --branch 1.20 https://github.com/tianon/gosu.git /src
WORKDIR /src
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
 go get github.com/moby/sys/user@v0.4.1 golang.org/x/sys@v0.49.0 \
 && CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags="-s -w" -o /out/gosu .
FROM postgres:18.6-alpine3.24
RUN apk upgrade --no-cache && apk add --no-cache 'libcrypto3>=3.5.9-r1' 'libssl3>=3.5.9-r1' 'libxml2>=2.13.9-r3'
COPY --from=gosu /out/gosu /usr/local/bin/gosu
