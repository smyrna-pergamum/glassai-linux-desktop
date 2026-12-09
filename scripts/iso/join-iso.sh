#!/bin/sh
# Joins GlassAI-Desktop-*.iso.part0, part1, ... (in this folder) into the ISO
# and checks it against the .sha256 file:  sh join-iso.sh
set -e
cd "$(dirname "$0")"
first=$(ls GlassAI-Desktop-*.iso.part0 2>/dev/null | head -n1)
[ -n "$first" ] || { echo "No GlassAI-Desktop-*.iso.part* files here." >&2; exit 1; }
iso=${first%.part0}
echo "Joining into $iso ..."
cat "$iso".part* > "$iso"
if command -v sha256sum >/dev/null; then sha256sum -c "$iso.sha256"; else shasum -a 256 -c "$iso.sha256"; fi
echo "OK. The .part files can be deleted."
