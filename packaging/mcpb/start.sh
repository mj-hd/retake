#!/bin/sh
set -eu

# MCPB's platform constraint does not distinguish Intel from Apple Silicon.
# Fail clearly instead of falling back to an unrelated executable on PATH.
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
  echo "Retake's bundled Claude plugin requires macOS on Apple Silicon (arm64)." >&2
  exit 1
fi

server_dir="$(CDPATH= cd -P -- "$(dirname -- "$0")" && pwd)"
exec "$server_dir/Retake.app/Contents/MacOS/retake-desktop" mcp
