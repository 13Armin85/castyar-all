#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
protoc -I . --go_out=. --go_opt=module=castyar/identity-service --go-grpc_out=. --go-grpc_opt=module=castyar/identity-service api/identity/v1/identity.proto
