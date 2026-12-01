#!/bin/sh
# Starts the local SUTR voice service (speech-to-text + text-to-speech) on 127.0.0.1:8765.
cd "$(dirname "$0")" || exit 1
if [ ! -x .venv/bin/uvicorn ]; then
  echo "First-time setup: run ./setup.sh"; exit 1
fi
export CACTUS_TELEMETRY=0
exec .venv/bin/uvicorn server:app --host 127.0.0.1 --port "${SUTR_VOICE_PORT:-8765}"
