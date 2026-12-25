#!/bin/bash
# Double-click to start Couch Remote on macOS.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js isn't installed. Get the LTS version from https://nodejs.org and run this again."
  read -n 1 -s -r -p "Press any key to close..."; exit 1
fi
[ -d node_modules ] || npm install
[ -f .next/BUILD_ID ] || npx next build
node server.mjs
