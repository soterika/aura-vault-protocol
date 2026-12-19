#!/usr/bin/env bash
# smoke-test.sh — Basic liveness and readiness check for aura-vault-protocol backend.
#
# Usage:
#   smoke-test.sh [--host <hostname>] [--port <port>] [--retries <n>] [--interval <seconds>]
#
# Exits 0 when the health endpoint returns HTTP 200; exits 1 after all retries exhausted.

set -euo pipefail

HOST="localhost"
PORT="3000"
RETRIES=10
INTERVAL=5

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host)     HOST="$2";     shift 2 ;;
    --port)     PORT="$2";     shift 2 ;;
    --retries)  RETRIES="$2";  shift 2 ;;
    --interval) INTERVAL="$2"; shift 2 ;;
    *) echo "Unknown flag: $1" >&2; exit 1 ;;
  esac
done

HEALTH_URL="http://${HOST}:${PORT}/health"

log() { echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] $*"; }

log "Smoke test: GET $HEALTH_URL (retries=$RETRIES, interval=${INTERVAL}s)"

for i in $(seq 1 "$RETRIES"); do
  HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$HEALTH_URL" || echo "000")
  if [[ "$HTTP_CODE" == "200" ]]; then
    log "Smoke test passed (attempt $i, HTTP $HTTP_CODE)"
    exit 0
  fi
  log "Attempt $i/$RETRIES failed (HTTP $HTTP_CODE) — retrying in ${INTERVAL}s"
  sleep "$INTERVAL"
done

log "ERROR: smoke test failed after $RETRIES attempts" >&2
exit 1
