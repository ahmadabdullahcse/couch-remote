#!/bin/bash
# Start Couch Remote on Linux. Needs playerctl and pactl (pulseaudio-utils / pipewire-pulse).
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Install Node.js 20+ first: https://nodejs.org"; exit 1; }
command -v playerctl >/dev/null || echo "Tip: install playerctl for play/pause and seek."
[ -d node_modules ] || npm install
[ -f .next/BUILD_ID ] || npx next build
node server.mjs
