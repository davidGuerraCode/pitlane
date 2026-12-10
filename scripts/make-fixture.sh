#!/usr/bin/env bash
# Synthetic Spanish talking-head clip for tests: speech with 1.5 s silences,
# a filler-led abandoned take ("Eh, este, la ruta de hoy") and its retake.
# Usage: scripts/make-fixture.sh <out.mp4>
set -euo pipefail
out="${1:?usage: make-fixture.sh <out.mp4>}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
say -v "Eddy (Español (México))" -o "$tmp/voice.aiff" \
  "Hola a todos, bienvenidos al canal. [[slnc 1500]] Eh, este, la ruta de hoy. [[slnc 1500]] La ruta de hoy sale desde Madrid hacia la sierra."
ffmpeg -loglevel error -y \
  -f lavfi -i "testsrc2=size=1920x1080:rate=30" \
  -i "$tmp/voice.aiff" \
  -shortest -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -ar 48000 "$out"
