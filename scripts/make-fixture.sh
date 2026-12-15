#!/usr/bin/env bash
# Synthetic Spanish talking-head clip for tests: speech with 1.5 s silences,
# a filler-led abandoned take ("Eh, este, la ruta de hoy") and its retake.
# Usage: scripts/make-fixture.sh <out.mp4>
set -euo pipefail
out="${1:?usage: make-fixture.sh <out.mp4>}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Pick the voice by locale, not by name: voice names are localized ("Español (México)" vs "Spanish (Mexico)").
voice="$(say -v '?' | awk '/ es_MX /{sub(/ +es_MX.*/, ""); print; exit}')"
[ -n "$voice" ] || { echo "make-fixture: no Spanish voice installed for say" >&2; exit 1; }
say -v "$voice" -o "$tmp/voice.aiff" \
  "Hola a todos, bienvenidos al canal. [[slnc 1500]] Eh, este, la ruta de hoy. [[slnc 1500]] La ruta de hoy sale desde Madrid hacia la sierra."
ffmpeg -loglevel error -y \
  -f lavfi -i "testsrc2=size=1920x1080:rate=30" \
  -i "$tmp/voice.aiff" \
  -shortest -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -ar 48000 "$out.$$.mp4"
# Atomic publish: parallel test files may generate the fixture at once and must never read a half-written clip.
mv -f "$out.$$.mp4" "$out"
