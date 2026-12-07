#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$ROOT_DIR/.env"
COMPOSE_FILE="$ROOT_DIR/docker-compose.prod.yml"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE. Copy production.env.example to .env and configure it first." >&2
  exit 1
fi

set -a
source "$ENV_FILE"
set +a

for name in \
  POSTGRES_DB \
  POSTGRES_USER \
  POSTGRES_PASSWORD \
  DATABASE_URL \
  JWT_ACCESS_SECRET \
  CORS_ORIGIN \
  CLOUDFLARE_TUNNEL_TOKEN; do
  value="${!name:-}"
  if [[ -z "$value" || "$value" == *REPLACE_WITH* ]]; then
    echo "Set $name in .env; template placeholders cannot be deployed." >&2
    exit 1
  fi
done

expected_database_url="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}"
if [[ "$DATABASE_URL" != "$expected_database_url" ]]; then
  echo "DATABASE_URL must use the configured credentials and internal db:5432 host." >&2
  exit 1
fi

COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")

"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" build api nginx
"${COMPOSE[@]}" up -d db
"${COMPOSE[@]}" run --rm api npm run db:migrate
"${COMPOSE[@]}" up -d --remove-orphans
"${COMPOSE[@]}" ps
