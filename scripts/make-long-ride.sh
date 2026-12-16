#!/usr/bin/env bash
# Synthetic 20-minute 1080p30 ride for the Fase 2 exit test: quiet road elsewhere, three "events" at
# 3:00–3:40, 9:10–9:45 and 15:30–16:10, each a scene change to a fast-spinning picture with a loud
# engine-like sawtooth (80–160 Hz, about −6 dBFS) over −40 dBFS pink noise.
# Usage: scripts/make-long-ride.sh <out.mp4>
set -euo pipefail
out="${1:?usage: make-long-ride.sh <out.mp4>}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
enc=(-c:v libx264 -preset ultrafast -crf 32 -pix_fmt yuv420p -g 60 -an)
# Video in segments: the spinning picture is only rendered where it is shown.
segments=("q 0 180" "e 180 40" "q 220 330" "e 550 35" "q 585 345" "e 930 40" "q 970 230")
: >"$tmp/list.txt"
for i in "${!segments[@]}"; do
  read -r kind start dur <<<"${segments[$i]}"
  if [ "$kind" = q ]; then
    src="testsrc2=size=1920x1080:rate=30:duration=$dur,setpts=PTS+$start/TB,setpts=PTS-STARTPTS"
  else
    src="testsrc=size=1920x1080:rate=30:duration=$dur,hue=h=t*90,rotate=a=t*3:fillcolor=0x802010"
  fi
  ffmpeg -loglevel error -y -f lavfi -i "$src" "${enc[@]}" "$tmp/$i.mp4"
  echo "file '$tmp/$i.mp4'" >>"$tmp/list.txt"
done
events="between(t,180,220)+between(t,550,585)+between(t,930,970)"
ffmpeg -loglevel error -y \
  -f concat -safe 0 -i "$tmp/list.txt" \
  -f lavfi -i "anoisesrc=color=pink:amplitude=0.01:sample_rate=48000:duration=1200" \
  -f lavfi -i "aevalsrc=exprs='0.5*(2*mod(t*(120+40*sin(t*1.3)),1)-1)*(${events})':sample_rate=48000:duration=1200" \
  -filter_complex "[1:a][2:a]amix=inputs=2:normalize=0[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -ar 48000 -movflags +faststart "$out.$$.mp4"
# Atomic publish: parallel test files may generate the fixture at once and must never read a half-written clip.
mv -f "$out.$$.mp4" "$out"
