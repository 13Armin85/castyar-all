#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
identity_directory="${IDENTITY_SOURCE_DIR:?set IDENTITY_SOURCE_DIR to the standalone identity-service checkout}"
identity_directory="$(cd "$identity_directory" && pwd)"
for directory in backend "$identity_directory"; do
  test -f "$directory/.env" || cp "$directory/.env.example" "$directory/.env"
done
docker compose --env-file "$identity_directory/.env" -f "$identity_directory/compose.yaml" build
docker compose build
docker compose --env-file "$identity_directory/.env" -f "$identity_directory/compose.yaml" up -d --wait --wait-timeout 240
docker compose stop frontend api
docker compose up -d --wait postgres redis minio
mkdir -p artifacts/backups
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/castyar-before-identity.dump'
docker compose cp postgres:/tmp/castyar-before-identity.dump "artifacts/backups/castyar-$(date -u +%Y%m%d-%H%M%S).dump"
docker compose exec -T postgres rm -f /tmp/castyar-before-identity.dump
docker compose run --rm --no-deps init
IDENTITY_ENV_FILE="$identity_directory/.env" docker compose --env-file backend/.env -f backend/compose.yaml -f backend/compose.identity-migration.yaml run --rm --no-deps identity-import
docker compose run --rm --no-deps cli app identity-finalize
docker compose up -d --wait --wait-timeout 240
printf '%s\n' 'Independent identity and Castyar projects are healthy. Frontend: http://localhost:13000'
