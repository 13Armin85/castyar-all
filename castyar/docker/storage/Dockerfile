# Same S3 and on-disk format as the retired pgsty/minio image; maintained source.
FROM golang:1.27.4-alpine3.24 AS build
RUN apk add --no-cache git
WORKDIR /src
ARG SILO_COMMIT=d998292387ccf1d2907749e0fb1575ef5fb93fda
RUN git init && git remote add origin https://github.com/pgsty/silo.git \
 && git fetch --depth 1 origin ${SILO_COMMIT} && git checkout --detach FETCH_HEAD \
 && test "$(git rev-parse HEAD)" = "${SILO_COMMIT}"
RUN --mount=type=cache,target=/go/pkg/mod \
 go get golang.org/x/net@v0.62.0 golang.org/x/crypto@v0.58.1-0.20261009181718-2f1f834330b2
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
 CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags="-s -w" -o /out/silo .
FROM alpine:3.24
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates tzdata curl 'libcrypto3>=3.5.9-r1' 'libssl3>=3.5.9-r1' \
 && addgroup -S -g 10001 storage && adduser -S -D -H -u 10001 -G storage storage \
 && mkdir /data && chown storage:storage /data
COPY --from=build /out/silo /usr/local/bin/silo
COPY --from=build /src/LICENSE /src/NOTICE /usr/share/doc/silo/
USER 10001:10001
EXPOSE 9000 9001
VOLUME ["/data"]
ENTRYPOINT ["silo"]
CMD ["server","/data","--console-address",":9001"]
