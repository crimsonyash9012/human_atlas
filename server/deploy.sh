#!/usr/bin/env bash
# Deploys the Human Atlas API and its compiled ontology artifacts to the
# Azure VM and restarts the container via Docker Compose.
#
# Usage:
#   bash server/deploy.sh
#
# Configuration (override as environment variables; defaults match
# implementation_plan.md and server/.env's TEMPORAL_ADDRESS host):
#   VM_HOST      VM public IP or hostname   (default: 172.190.9.136)
#   VM_USER      SSH user                  (default: azureuser)
#   VM_KEY       path to the SSH private key (default: <repo root>/vm_key.pem)
#   VM_DIR       remote deployment directory (default: ~/human-atlas)
#   SKIP_CHECK   set to "true" to skip the local `npm run check` gate
#
# IMPORTANT: confirm SSH access once before relying on this script:
#   ssh -i vm_key.pem azureuser@172.190.9.136 "whoami"
# If the username differs, set VM_USER accordingly (see implementation_plan.md Q1).
#
# What it does:
#   1. Confirms SSH access to the VM.
#   2. Locally: `npm run check` (typecheck + tests) as a fail-fast gate.
#   3. Locally: stages ontology/compiled/ into server/ontology/compiled/ so the
#      Docker build (context intentionally scoped to server/, see
#      server/README.md) can bake the artifacts into the image.
#   4. rsyncs server/ (minus node_modules/dist/.env) to the VM.
#   5. SSHes in and runs `docker compose -f docker-compose.vm.yml up -d --build`.
#   6. Curls the VM's /health endpoint to confirm the new container is serving.
#
# The VM's server/.env is managed on the VM itself (see implementation_plan.md
# §3d) and is never overwritten by this script.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVER_DIR="$REPO_ROOT/server"

VM_HOST="${VM_HOST:-172.190.9.136}"
VM_USER="${VM_USER:-azureuser}"
VM_KEY="${VM_KEY:-$REPO_ROOT/vm_key.pem}"
VM_DIR="${VM_DIR:-~/human-atlas}"
SKIP_CHECK="${SKIP_CHECK:-false}"

ssh_opts=(-i "$VM_KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10)

echo "==> Confirming SSH access to ${VM_USER}@${VM_HOST}"
if ! ssh "${ssh_opts[@]}" "${VM_USER}@${VM_HOST}" "whoami"; then
  echo "SSH check failed. Confirm VM_USER/VM_HOST/VM_KEY (see implementation_plan.md Q1)." >&2
  exit 1
fi

if [[ "$SKIP_CHECK" != "true" ]]; then
  echo "==> Running local typecheck + tests"
  (cd "$SERVER_DIR" && npm run check)
fi

echo "==> Staging compiled ontology artifacts into server/ontology/compiled"
mkdir -p "$SERVER_DIR/ontology/compiled"
if [[ -f "$REPO_ROOT/ontology/compiled/ontology.json" && -f "$REPO_ROOT/ontology/compiled/distance_table.json" ]]; then
  cp "$REPO_ROOT/ontology/compiled/ontology.json" "$REPO_ROOT/ontology/compiled/distance_table.json" "$SERVER_DIR/ontology/compiled/"
else
  echo "WARNING: ontology/compiled/{ontology.json,distance_table.json} not found." >&2
  echo "          Run ontology/scripts/build_embeddings.py first, or the deployed" >&2
  echo "          API will start with ontology_concept_ids always []." >&2
fi

echo "==> Syncing server/ to ${VM_USER}@${VM_HOST}:${VM_DIR}/server"
ssh "${ssh_opts[@]}" "${VM_USER}@${VM_HOST}" "mkdir -p ${VM_DIR}/server"
rsync -az --delete \
  --exclude node_modules --exclude dist --exclude .env --exclude '*.log' \
  -e "ssh -i \"${VM_KEY}\" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10" \
  "$SERVER_DIR"/ "${VM_USER}@${VM_HOST}:${VM_DIR}/server/"

echo "==> Building and restarting the container on the VM"
ssh "${ssh_opts[@]}" "${VM_USER}@${VM_HOST}" "cd ${VM_DIR}/server && sudo docker compose -f docker-compose.vm.yml up -d --build"

echo "==> Verifying health"
sleep 3
if curl -fsS "http://${VM_HOST}:4000/health"; then
  echo
  echo "==> Deploy complete"
else
  echo "Health check failed; inspect with:" >&2
  echo "  ssh -i ${VM_KEY} ${VM_USER}@${VM_HOST} 'docker logs human-atlas-api'" >&2
  exit 1
fi
