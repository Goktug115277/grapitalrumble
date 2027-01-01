#!/usr/bin/env bash
# Unified Dual-Release Script: Updates BOTH the Native Fedora .rpm App AND Web (GitHub + Vercel)!
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-1.0.0}"
RELEASE="${2:-1}"

echo "=== 1. Syncing static OST manifest for Web/Vercel ==="
python3 -c '
import os, json
mdir = "assets/music"
tracks = {}
if os.path.isdir(mdir):
    for fn in sorted(os.listdir(mdir)):
        low = fn.lower()
        if not low.endswith((".mp3", ".ogg", ".wav", ".m4a", ".flac")):
            continue
        stem = os.path.splitext(low)[0]
        for slot in ("lobby", "barge", "battle", "final"):
            if stem == slot or stem.startswith(slot):
                tracks[slot] = f"./assets/music/{fn}"
with open(os.path.join(mdir, "manifest.json"), "w") as fp:
    json.dump(tracks, fp, indent=2)
print("Manifest:", tracks)
'

echo "=== 2. Building Native Fedora .rpm Package (${VERSION}-${RELEASE}) ==="
python3 packaging/build_rpm.py "$VERSION" "$RELEASE"

echo "=== 3. Checking Git Remote for Web / Vercel Sync ==="
if git remote get-url origin >/dev/null 2>&1; then
  git add -A
  if ! git diff --cached --quiet; then
    git commit -m "Release v${VERSION}-${RELEASE}"
  fi
  git push origin main
  echo "Pushed to GitHub origin/main (triggers Vercel auto-deploy!)."
else
  echo "Note: Git remote 'origin' not set yet — ready to push once GitHub is connected."
fi
