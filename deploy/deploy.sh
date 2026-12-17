#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

: "${DOCKERHUB_USERNAME:?DOCKERHUB_USERNAME is required}"
: "${IMAGE_TAG:?IMAGE_TAG is required}"
[[ -f .env ]] || { echo "Missing .env in $(pwd)" >&2; exit 1; }

NODE_ENV="$(grep -E '^NODE_ENV=' .env | tail -n1 | cut -d= -f2- | tr -d '"' || true)"
[[ "$NODE_ENV" == "production" ]] || { echo "NODE_ENV must be production in .env" >&2; exit 1; }

export DOCKERHUB_USERNAME IMAGE_TAG

docker compose --profile "$NODE_ENV" pull
docker compose --profile "$NODE_ENV" up -d --no-build --remove-orphans
docker compose --profile "$NODE_ENV" ps
docker image prune -f > /dev/null
