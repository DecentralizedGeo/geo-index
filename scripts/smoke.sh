#!/bin/sh
# The container smoke test: builds the image, starts it with PostGIS through
# docker compose, and passes only when GET /health reports the database up and
# the engine answering info, which it can only do with libh3.so loaded beside it,
# and the service then exits cleanly when Docker stops it. It then builds the
# API reference image, starts it on a free port, and passes only when nginx
# answers the reference page as HTML and the Scalar bundle as JavaScript.
# SERVICE_PORT, DB_PORT and COMPOSE_PROJECT_NAME pass through to compose. The
# service and API reference containers are removed afterwards; PostGIS is left
# running, as the test suites leave it.
set -eu
cd "$(dirname "$0")/.."
url="http://127.0.0.1:${SERVICE_PORT:-3000}/health"
expected='{"status":"ok","database":"up","engine":"up"}'

reference=
trap 'docker compose rm --stop --force geo-index >/dev/null; [ -z "$reference" ] || docker rm --force "$reference" >/dev/null' EXIT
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

# Docker stops a container with SIGTERM and kills it once the timeout runs out,
# which shows as exit code 137. A service that shuts down on SIGTERM exits 0.
docker compose stop --timeout 5 geo-index
code=$(docker inspect --format '{{.State.ExitCode}}' "$(docker compose ps --all --quiet geo-index)")
if [ "$code" != 0 ]; then
  echo "smoke: on SIGTERM the service exited $code, expected 0" >&2
  docker compose logs geo-index >&2
  exit 1
fi
echo "smoke: on SIGTERM the service exited 0"

# The API reference: the page and the bundle from its own image. Behind
# Coolify's proxy both are reached under /docs; here nginx is asked directly.
reference=$(docker run --detach --publish 127.0.0.1::80 "$(docker build --quiet --file api-reference.Dockerfile .)")
base="http://$(docker port "$reference" 80/tcp | head -n 1)"
for check in '/ text/html' '/scalar.js application/javascript'; do
  path=${check% *}
  type=${check#* }
  answer=
  for _ in $(seq 10); do
    answer=$(curl --silent --output /dev/null --write-out '%{http_code} %{content_type}' "$base$path") && [ "$answer" = "200 $type" ] && break
    sleep 1
  done
  if [ "$answer" != "200 $type" ]; then
    echo "smoke: GET $path from the API reference answered '$answer', expected '200 $type'" >&2
    docker logs "$reference" >&2
    exit 1
  fi
  echo "smoke: GET $path from the API reference answered $answer"
done
# nginx's own welcome page is HTML too: the page must be the one that starts the reference.
if ! curl --silent "$base/" | grep -q "Scalar.createApiReference('#app'"; then
  echo "smoke: GET / from the API reference is not the reference page" >&2
  exit 1
fi
echo "smoke: GET / from the API reference is the reference page"
