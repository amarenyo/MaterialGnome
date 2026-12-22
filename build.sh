#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
gjs -m tests/check.js
python3 -B tests/touchpad.py
mkdir -p dist
file=material-gnome@amarenyo.shell-extension.zip
tmp=$(mktemp -d)
trap 'rm -f "$tmp/$file"; rmdir "$tmp"' EXIT
zip -q -X "$tmp/$file" metadata.json stylesheet.css extension.js touchpad-switch.js capsule/*.js motion/*.js touchpad/edges.py touchpad/setup.sh
unzip -tq "$tmp/$file"
mv "$tmp/$file" "dist/$file"
