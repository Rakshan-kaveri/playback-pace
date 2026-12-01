#!/usr/bin/env bash
# Generates the mock-player media + a throwaway TLS cert, then installs puppeteer-core.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p site/media
ff() { ffmpeg -loglevel error -y -f lavfi -i "$1" -f lavfi -i "sine=frequency=$2" -t "$3" -c:v libvpx-vp9 -b:v 200k -deadline realtime -c:a libopus -shortest "site/media/$4"; }
ff "testsrc=size=640x360:rate=25" 440 40 a.webm
ff "smptebars=size=640x360:rate=25" 660 40 b.webm
ff "color=c=red:size=640x360:rate=25" 880 8 ad.webm
openssl req -x509 -newkey rsa:2048 -nodes -keyout site/key.pem -out site/cert.pem -days 30 -subj "/CN=localhost" 2>/dev/null
npm install --no-save puppeteer-core >/dev/null
echo "Ready. Run: node site/server.js & node e2e.test.js"
