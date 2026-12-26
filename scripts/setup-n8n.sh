#!/bin/sh
# Imports the HMAC credentials and the workflows into the running n8n container,
# then publishes the workflows. Safe to run again after changing either.
set -eu
cd "$(dirname "$0")/.."
ENV_FILE="${ENV_FILE:-.env.local}"
set -a; . "./$ENV_FILE"; set +a

for name in CONVEX_TO_N8N_SECRET N8N_TO_CONVEX_SECRET; do
  eval "value=\${$name:-}"
  case "$value" in
    *[!0-9a-f]* | "") echo "$name must be a hex string (openssl rand -hex 32)" >&2; exit 1 ;;
  esac
done

in_n8n() { docker compose --env-file "$ENV_FILE" exec -T n8n "$@"; }

# Secrets travel over stdin, so they appear in no command line. n8n encrypts them on import.
in_n8n sh -c 'umask 077; f=$(mktemp); cat > "$f"; n8n import:credentials --input="$f"; rm -f "$f"' <<JSON
[
  { "id": "lendloopConvexToN8n", "name": "LendLoop: Convex to n8n", "type": "crypto",
    "data": { "hmacSecret": "$CONVEX_TO_N8N_SECRET" } },
  { "id": "lendloopN8nToConvex", "name": "LendLoop: n8n to Convex", "type": "crypto",
    "data": { "hmacSecret": "$N8N_TO_CONVEX_SECRET" } }
]
JSON

in_n8n n8n import:workflow --separate --input=/workflows

# Sub-workflows and the error handler first, because the others refer to them.
for id in lendloopCallConvex lendloopSendMock lendloopErrors lendloopRequests lendloopOverdue; do
  in_n8n n8n publish:workflow --id="$id"
done
echo "Done. n8n picks up the published workflows within about 15 seconds."
