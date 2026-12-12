#!/usr/bin/env bash
# Start a private demo inside Cloud Shell. No deployment, IAM or billing changes.
set -euo pipefail
cd "$(dirname "$0")"
project="${1:-}"
if [[ ! "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]; then
  echo "Usage: bash vertex.sh YOUR_PROJECT_ID"
  exit 2
fi
echo "Checking Cloud Shell access for $project. Authorize gcloud if prompted."
gcloud projects describe "$project" --format="value(projectId)"
runtime=$(mktemp -d)
trap 'rm -rf -- "$runtime"' EXIT
npm install --prefix "$runtime" --no-audit --no-fund --ignore-scripts --no-save ws@8
export NODE_PATH="$runtime/node_modules"
if node -e 'require("node:sqlite"); if (+process.versions.node.split(".")[0]<22) process.exit(1)' 2>/dev/null; then
  node vertex.mjs "$project"
else
  npx --yes --package=node@24 node vertex.mjs "$project"
fi
