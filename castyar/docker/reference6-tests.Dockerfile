FROM golang:1.27.4-alpine3.24
WORKDIR /src/castyar/backend
ARG GOPROXY=https://proxy.golang.org|https://goproxy.cn
ENV GOPROXY=$GOPROXY GOMAXPROCS=2 GOFLAGS=-p=2 CGO_ENABLED=0
COPY castyar/backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go test ./... && go vet ./... && \
    go test -tags=integration -c -o /usr/local/bin/integration ./tests/integration
ENTRYPOINT ["integration"]
