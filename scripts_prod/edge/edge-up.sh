#!/usr/bin/env bash
# Starts or updates the shared edge stack (Traefik, socket proxy, pgAdmin) of this server.
# Run as the deploy user:  sudo -u deploy /opt/edge/edge-up.sh
# Re-run after editing /opt/edge/.env, after add-project.sh, or to pick up image patches.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

[ -f .env ] || { echo "❌ /opt/edge/.env missing: cp .env.example .env and fill it in" >&2; exit 1; }
docker network inspect edge >/dev/null 2>&1 || docker network create edge >/dev/null

FILES=(-f docker-compose.yml)
[ -s networks.override.yml ] && FILES+=(-f networks.override.yml)

docker compose "${FILES[@]}" --env-file .env pull --quiet
docker compose "${FILES[@]}" --env-file .env up -d --remove-orphans --wait --wait-timeout 120
docker compose "${FILES[@]}" --env-file .env ps
