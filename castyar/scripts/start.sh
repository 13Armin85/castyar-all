#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
test -f backend/.env || cp backend/.env.example backend/.env
# The independent identity service must already be running.
docker compose up -d --build --wait --wait-timeout 240
