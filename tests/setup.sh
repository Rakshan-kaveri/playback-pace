#!/usr/bin/env bash
# Generates the mock-player media + a throwaway TLS cert, then installs puppeteer-core.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p site/media
ff() { ffmpeg -loglevel error -y -f lavfi -i "$1" -f lavfi -i "sine=frequency=$2" -t "$3" -c:v libvpx-vp9 -b:v 200k -deadline realtime -c:a libopus -shortest "site/media/$4"; }
ff "testsrc=size=640x360:rate=25" 440 40 a.webm
ff "smptebars=size=640x360:rate=25" 660 40 b.webm
ff "color=c=red:size=640x360:rate=25" 880 8 ad.webm
ffmpeg -loglevel error -y -f lavfi -i "gradients=size=1280x720:rate=25:c0=0x0f2027:c1=0x2c5364:c2=0x203a43:speed=0.005:duration=40" -f lavfi -i "sine=frequency=440" -t 40 -c:v libvpx-vp9 -b:v 400k -deadline realtime -c:a libopus -shortest site/media/shot.webm  # calm background for screenshots.js
openssl req -x509 -newkey rsa:2048 -nodes -keyout site/key.pem -out site/cert.pem -days 30 -subj "/CN=localhost" 2>/dev/null
npm install --no-save puppeteer-core >/dev/null
echo "Ready. Run: node site/server.js & node e2e.test.js"
