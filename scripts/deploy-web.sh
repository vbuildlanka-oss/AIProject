#!/usr/bin/env bash
# Builds the SPA against the deployed Worker and publishes it to Cloudflare Pages.
#   bash scripts/deploy-web.sh <CLOUDFLARE_API_TOKEN> [API_BASE_URL] [PAGES_PROJECT]
set -euo pipefail

TOKEN="${1:?Cloudflare API token required}"
API_BASE="${2:-https://deepscope-api.vbuildlanka.workers.dev}"
PROJECT="${3:-deepscope}"

cd "$(dirname "$0")/.."
npm run build -w @deepscope/shared
cd apps/web
VITE_API_BASE="$API_BASE" npx vite build
CLOUDFLARE_API_TOKEN="$TOKEN" npx wrangler pages deploy dist \
  --project-name="$PROJECT" --branch=main --commit-dirty=true
