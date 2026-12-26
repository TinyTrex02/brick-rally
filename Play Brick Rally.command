#!/bin/bash
# Double-click to play. Keep this window open while you play; close it to stop.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm install
if ! curl -s -o /dev/null http://localhost:5173/; then (for i in $(seq 40); do sleep 0.5; curl -s -o /dev/null http://localhost:5173/ && break; done; open -a "Google Chrome" http://localhost:5173/) & npm run dev
else open -a "Google Chrome" http://localhost:5173/; fi
