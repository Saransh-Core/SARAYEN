#!/bin/sh
# One-time setup for the local SUTR voice service. Needs: uv (https://docs.astral.sh/uv/).
set -e
cd "$(dirname "$0")"
command -v uv >/dev/null || { echo "Install uv first:  brew install uv"; exit 1; }
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
mkdir -p voices && cd voices
B=https://huggingface.co/rhasspy/piper-voices/resolve/main
for f in hi/hi_IN/priyamvada/medium/hi_IN-priyamvada-medium en/en_US/lessac/medium/en_US-lessac-medium; do
  n=$(basename "$f")
  [ -f "$n.onnx" ] || { curl -fL -o "$n.onnx" "$B/$f.onnx"; curl -fL -o "$n.onnx.json" "$B/$f.onnx.json"; }
done
cd ..
# Downloads the 30 MB Shruti speech model into the Hugging Face cache (first run only).
CACTUS_TELEMETRY=0 .venv/bin/python -c "from shruti_onnx import Shruti; Shruti.load('hindi'); print('Shruti ready')"
echo "Done. Start the service with ./run.sh"
