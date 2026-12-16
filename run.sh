#!/usr/bin/env bash

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

if ! command -v gcc >/dev/null 2>&1; then
    echo "Error: gcc is not installed. Install it with: sudo apt install build-essential" >&2
    exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
    echo "Error: python3 is not installed. Install it with: sudo apt install python3 python3-venv" >&2
    exit 1
fi

mkdir -p backend/data
gcc -std=c11 -Wall -Wextra -Wpedantic -O2 \
    backend/main.c backend/allocation.c \
    -o backend/allocation_engine

if [ -x ".venv/bin/python" ]; then
    PYTHON=".venv/bin/python"
elif python3 -c "import flask" >/dev/null 2>&1; then
    PYTHON="python3"
else
    echo "Error: Flask is not installed. Run: python3 -m pip install -r requirements.txt" >&2
    exit 1
fi

APP_PORT="${PORT:-5000}"
exec "$PYTHON" -m flask --app backend.server run --host 0.0.0.0 --port "$APP_PORT"
