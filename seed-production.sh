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
# The production env file is also consumed by Compose and dotenv.
source "$ENV_FILE"
set +a

for name in \
  PROD_INITIAL_ADMIN_ID \
  PROD_INITIAL_ADMIN_NAME \
  PROD_INITIAL_ADMIN_EMAIL \
  PROD_INITIAL_ADMIN_PASSWORD \
  PROD_STUDENT_DEFAULT_PASSWORD; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing required seed setting: $name" >&2
    exit 1
  fi
done

COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")
"${COMPOSE[@]}" run --rm \
  -e PROD_INITIAL_ADMIN_ID \
  -e PROD_INITIAL_ADMIN_NAME \
  -e PROD_INITIAL_ADMIN_EMAIL \
  -e PROD_INITIAL_ADMIN_PASSWORD \
  -e PROD_STUDENT_DEFAULT_PASSWORD \
  api npm run db:seed:prod
