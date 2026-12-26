#!/bin/sh
# Copies the backend's variables from .env.local to the Convex deployment.
# Convex functions do not read .env files.
set -eu
cd "$(dirname "$0")/.."
set -a; . ./.env.local; set +a

for name in CLERK_JWT_ISSUER_DOMAIN N8N_WEBHOOK_URL CONVEX_TO_N8N_SECRET N8N_TO_CONVEX_SECRET APP_TIMEZONE; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then echo "$name is missing in .env.local" >&2; exit 1; fi
  printf '%s=%s\n' "$name" "$value"
done | npx convex env set --force
