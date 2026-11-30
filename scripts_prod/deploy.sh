#!/usr/bin/env bash
# =============================================================================
# Rutamigo – deploy one build on this server (PRE or PRO).
#
# Runs in /opt/rutamigo as the `deploy` user. Normally started by the server's deploy gate
# (GitHub Actions → `ssh deploy@host deploy <sha>`), which first unpacks this file, the
# compose files and nginx/ from rutamigo-deploy:<env>-<sha>, logs in to GHCR and sets
# DEPLOY_ENV from /etc/deploy-gate/rutamigo.conf.
#
#   DEPLOY_ENV=pro → docker-compose.prod.yml
#   DEPLOY_ENV=pre → docker-compose.prod.yml + docker-compose.pre.yml
#
# By hand (from your admin user), e.g. to redeploy after editing .env:
#   sudo -iu deploy
#   cd /opt/rutamigo
#   echo <PAT with read:packages> | docker login ghcr.io -u <github-user> --password-stdin
#   ./deploy.sh              # redeploys the tag in .deployed
#   ./deploy.sh <sha>        # or a commit already built for this environment
#   docker logout ghcr.io
# =============================================================================
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

PROJECT=rutamigo
die() { echo "❌ $*" >&2; exit 1; }

# Environment: from the gate, or from the server's gate config when run by hand.
if [ -z "${DEPLOY_ENV:-}" ] && [ -r "/etc/deploy-gate/$PROJECT.conf" ]; then
  DEPLOY_ENV="$(sed -n 's/^DEPLOY_ENV=//p' "/etc/deploy-gate/$PROJECT.conf")"
fi
[[ "${DEPLOY_ENV:-}" =~ ^(pre|pro)$ ]] || die "DEPLOY_ENV must be pre or pro"

ARG="${1:-$(cat .deployed 2>/dev/null || true)}"
case "$ARG" in
  pre-*|pro-*) TAG="$ARG" ;;
  *) TAG="$DEPLOY_ENV-$ARG" ;;
esac
[[ "$TAG" =~ ^(pre|pro)-[0-9a-f]{7,40}$ ]] || die "Usage: $0 <commit-sha>"
[ "${TAG%%-*}" = "$DEPLOY_ENV" ] || die "Tag $TAG is not a $DEPLOY_ENV build"

case "$DEPLOY_ENV" in
  pro) FILES=(-f docker-compose.prod.yml) ;;
  pre) FILES=(-f docker-compose.prod.yml -f docker-compose.pre.yml) ;;
esac

[ -f .env ] || die ".env missing in $(pwd). Create it from .env.prod.example."
if [ "$(stat -c %a .env)" != "600" ]; then
  chmod 600 .env && echo "⚠️  .env permissions fixed to 600"
fi
docker network inspect edge >/dev/null 2>&1 \
  || die "Network 'edge' missing: run install-server.sh and /opt/edge/edge-up.sh first"
docker network inspect "$PROJECT-internal" >/dev/null 2>&1 \
  || docker network create --internal "$PROJECT-internal" >/dev/null

export IMAGE_TAG="$TAG"
compose() { docker compose "${FILES[@]}" --env-file .env "$@"; }

echo "▶ Deploying $TAG ($DEPLOY_ENV)"
compose config --quiet # fails early on a missing required variable

echo "▶ Pulling images"
compose --profile migrate pull --quiet

echo "▶ Database"
compose up -d --wait --wait-timeout 120 postgres

echo "▶ Migrations"
compose --profile migrate run --rm migrate

echo "▶ Starting services"
if ! compose up -d --remove-orphans --wait --wait-timeout 240; then
  echo "❌ Some services did not become healthy. Recent logs:" >&2
  compose ps >&2
  compose logs --tail=60 backend web webadmin static-files worker realtime >&2 || true
  exit 1
fi

compose ps
echo "$TAG" > .deployed
echo "$(date -Is) $TAG" >> logs/deploy-history.log
docker image prune -f >/dev/null || true
echo "✅ $TAG deployed"
