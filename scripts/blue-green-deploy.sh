#!/usr/bin/env bash
# blue-green-deploy.sh — Blue/green traffic switch for aura-vault-protocol.
#
# Usage:
#   blue-green-deploy.sh \
#     --image-tag <tag> \
#     --namespace <ns> \
#     --listener-arn <arn> \
#     --blue-tg-arn <arn> \
#     --green-tg-arn <arn> \
#     [--preview-host <host>] \
#     [--timeout <seconds>] \
#     [--skip-aws] \
#     [--dry-run]
#
# The script:
#   1. Detects which slot (blue/green) is currently live.
#   2. Deploys the new image to the idle slot.
#   3. Runs scripts/smoke-test.sh against the preview host.
#   4. On success: shifts ALB listener weight 100 % to the new slot.
#   5. On failure: rolls back and exits non-zero.

set -euo pipefail

# ---------------------------------------------------------------------------
# Defaults
# ---------------------------------------------------------------------------
IMAGE_TAG=""
NAMESPACE=""
LISTENER_ARN=""
BLUE_TG_ARN=""
GREEN_TG_ARN=""
PREVIEW_HOST=""
TIMEOUT=300
SKIP_AWS=false
DRY_RUN=false

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
while [[ $# -gt 0 ]]; do
  case "$1" in
    --image-tag)    IMAGE_TAG="$2";     shift 2 ;;
    --namespace)    NAMESPACE="$2";     shift 2 ;;
    --listener-arn) LISTENER_ARN="$2";  shift 2 ;;
    --blue-tg-arn)  BLUE_TG_ARN="$2";  shift 2 ;;
    --green-tg-arn) GREEN_TG_ARN="$2"; shift 2 ;;
    --preview-host) PREVIEW_HOST="$2";  shift 2 ;;
    --timeout)      TIMEOUT="$2";       shift 2 ;;
    --skip-aws)     SKIP_AWS=true;      shift ;;
    --dry-run)      DRY_RUN=true;       shift ;;
    *) echo "Unknown flag: $1" >&2; exit 1 ;;
  esac
done

# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------
if [[ -z "$IMAGE_TAG" ]]; then
  echo "ERROR: --image-tag is required" >&2; exit 1
fi
if [[ -z "$NAMESPACE" ]]; then
  echo "ERROR: --namespace is required" >&2; exit 1
fi
if [[ "$SKIP_AWS" == false ]]; then
  for arg in LISTENER_ARN BLUE_TG_ARN GREEN_TG_ARN; do
    if [[ -z "${!arg}" ]]; then
      echo "ERROR: --${arg//_/-} is required (or pass --skip-aws)" >&2; exit 1
    fi
  done
fi

log()  { echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] $*"; }
run()  {
  if [[ "$DRY_RUN" == true ]]; then
    echo "[DRY-RUN] $*"
  else
    "$@"
  fi
}

# ---------------------------------------------------------------------------
# Determine active/idle slots
# ---------------------------------------------------------------------------
detect_active_slot() {
  if [[ "$SKIP_AWS" == true ]]; then
    echo "blue"
    return
  fi
  local weights
  weights=$(aws elbv2 describe-listeners \
    --listener-arns "$LISTENER_ARN" \
    --query 'Listeners[0].DefaultActions[0].ForwardConfig.TargetGroups' \
    --output json 2>/dev/null || echo "[]")

  local blue_weight
  blue_weight=$(echo "$weights" | python3 -c "
import sys, json
tgs = json.load(sys.stdin)
for t in tgs:
    if t.get('TargetGroupArn') == '$BLUE_TG_ARN':
        print(t.get('Weight', 0))
        sys.exit(0)
print(0)
" 2>/dev/null || echo "0")

  if [[ "$blue_weight" -gt 0 ]]; then
    echo "blue"
  else
    echo "green"
  fi
}

ACTIVE_SLOT=$(detect_active_slot)
if [[ "$ACTIVE_SLOT" == "blue" ]]; then
  IDLE_SLOT="green"
  IDLE_TG_ARN="$GREEN_TG_ARN"
  ACTIVE_TG_ARN="$BLUE_TG_ARN"
else
  IDLE_SLOT="blue"
  IDLE_TG_ARN="$BLUE_TG_ARN"
  ACTIVE_TG_ARN="$GREEN_TG_ARN"
fi

log "Active slot: $ACTIVE_SLOT  |  Deploying to idle slot: $IDLE_SLOT"
log "Image tag  : $IMAGE_TAG"
log "Namespace  : $NAMESPACE"
[[ "$DRY_RUN" == true ]]  && log "Mode       : DRY-RUN"
[[ "$SKIP_AWS" == true ]] && log "AWS        : SKIPPED"

# ---------------------------------------------------------------------------
# Rollback helper (called on EXIT when deployment fails)
# ---------------------------------------------------------------------------
ROLLBACK_NEEDED=false

rollback() {
  if [[ "$ROLLBACK_NEEDED" == true ]]; then
    log "ROLLBACK: restoring traffic to $ACTIVE_SLOT slot"
    if [[ "$SKIP_AWS" == false && "$DRY_RUN" == false ]]; then
      aws elbv2 modify-listener \
        --listener-arn "$LISTENER_ARN" \
        --default-actions "Type=forward,ForwardConfig={TargetGroups=[{TargetGroupArn=$ACTIVE_TG_ARN,Weight=100},{TargetGroupArn=$IDLE_TG_ARN,Weight=0}]}" \
        --output json > /dev/null
    else
      log "[DRY-RUN/SKIP-AWS] Would restore ALB to $ACTIVE_SLOT"
    fi
    log "Rollback complete."
  fi
}
trap rollback EXIT

# ---------------------------------------------------------------------------
# Step 1: Deploy image to idle slot
# ---------------------------------------------------------------------------
log "Step 1/4: Deploying $IMAGE_TAG to $IDLE_SLOT slot in $NAMESPACE"

DEPLOY_NAME="backend-$IDLE_SLOT"

run kubectl set image deployment/"$DEPLOY_NAME" \
  "backend=ghcr.io/soterika/aura-vault-backend:$IMAGE_TAG" \
  -n "$NAMESPACE" 2>/dev/null || \
run kubectl create deployment "$DEPLOY_NAME" \
  --image="ghcr.io/soterika/aura-vault-backend:$IMAGE_TAG" \
  -n "$NAMESPACE"

# ---------------------------------------------------------------------------
# Step 2: Wait for rollout
# ---------------------------------------------------------------------------
log "Step 2/4: Waiting for rollout (timeout: ${TIMEOUT}s)"
run kubectl rollout status deployment/"$DEPLOY_NAME" \
  -n "$NAMESPACE" \
  --timeout="${TIMEOUT}s"

ROLLBACK_NEEDED=true

# ---------------------------------------------------------------------------
# Step 3: Smoke test before traffic switch
# ---------------------------------------------------------------------------
log "Step 3/4: Running smoke test against ${PREVIEW_HOST:-localhost}"

SMOKE_HOST="${PREVIEW_HOST:-localhost}"

if [[ "$DRY_RUN" == true ]]; then
  log "[DRY-RUN] Would run: bash $SCRIPT_DIR/smoke-test.sh --host $SMOKE_HOST"
else
  bash "$SCRIPT_DIR/smoke-test.sh" --host "$SMOKE_HOST"
fi

# ---------------------------------------------------------------------------
# Step 4: Shift ALB traffic to idle slot (now promoted to active)
# ---------------------------------------------------------------------------
log "Step 4/4: Shifting 100% traffic to $IDLE_SLOT slot"

if [[ "$SKIP_AWS" == false && "$DRY_RUN" == false ]]; then
  aws elbv2 modify-listener \
    --listener-arn "$LISTENER_ARN" \
    --default-actions "Type=forward,ForwardConfig={TargetGroups=[{TargetGroupArn=$IDLE_TG_ARN,Weight=100},{TargetGroupArn=$ACTIVE_TG_ARN,Weight=0}]}" \
    --output json > /dev/null
else
  log "[DRY-RUN/SKIP-AWS] Would update ALB listener to route 100% -> $IDLE_SLOT (arn: $IDLE_TG_ARN)"
fi

ROLLBACK_NEEDED=false
log "Deployment complete. Live slot is now: $IDLE_SLOT"
