#!/bin/sh
# The container smoke test: builds the image, starts it with PostGIS through
# docker compose, and passes only when GET /health reports the database up and
# the engine answering info, which it can only do with libh3.so loaded beside it.
# SERVICE_PORT, DB_PORT and COMPOSE_PROJECT_NAME pass through to compose. The
# service container is removed afterwards; PostGIS is left running, as the
# test suites leave it.
set -eu
cd "$(dirname "$0")/.."
url="http://127.0.0.1:${SERVICE_PORT:-3000}/health"
expected='{"status":"ok","database":"up","engine":"up"}'

trap 'docker compose rm --stop --force geo-index >/dev/null' EXIT
docker compose up --build --detach --wait geo-index

body=
for _ in $(seq 30); do
  body=$(curl --silent --show-error "$url" 2>/dev/null) && [ "$body" = "$expected" ] && break
  sleep 1
done
if [ "$body" != "$expected" ]; then
  echo "smoke: GET /health answered '$body', expected '$expected'" >&2
  docker compose logs geo-index >&2
  exit 1
fi
echo "smoke: GET /health answered $body"
