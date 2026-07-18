#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/../apps/web"
export VITE_API_BASE=https://seswo-api.vbuildlanka.workers.dev
npx vite build
CLOUDFLARE_API_TOKEN="$1" npx wrangler pages deploy dist --project-name=seswo --branch=main
