# Local voice service

The SUTR Voice Desk uses this loopback-only service for speech recognition (Shruti, or optionally Whisper turbo) and speech output (Piper). Audio goes from the browser to this app's local API route, then to `127.0.0.1:8765`; it is not saved or logged.

## Start

```sh
services/voice/run.sh
```

Keep the terminal open. Check **Voice assistant** (the *Hears / Understands / Speaks* line) or `curl http://127.0.0.1:8765/health`.

## First-time setup

Only if `services/voice/.venv` or the files under `voices/` are missing:

```sh
brew install uv
services/voice/setup.sh
```

This installs the Python packages, downloads the two Piper voices (`hi_IN-priyamvada-medium`, `en_US-lessac-medium`, ≈ 121 MB) and loads Shruti once into the Hugging Face cache (≈ 30 MB). It needs internet the first time.

## Optional: Whisper large-v3-turbo (more accurate, slower)

```sh
brew install whisper-cpp
mkdir -p services/voice/whisper
curl -L -o services/voice/whisper/ggml-large-v3-turbo-q5_0.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin   # 574 MB
```

Then choose *Settings → Voice → Speech recognition engine → Local — Whisper*. The service starts `whisper-server` on `127.0.0.1:8178` the first time it is used (≈ 600 MB RAM) and keeps the model loaded until the service stops.

## API (loopback only, no authentication — keep it that way)

| Endpoint | Body | Returns |
| --- | --- | --- |
| `GET /health` | – | which engines/voices are present |
| `POST /stt?lang=auto\|hi\|en&engine=shruti\|whisper` | 16 kHz mono 16-bit WAV, ≤ 2 min | `{text, language, ms, engine}` |
| `POST /tts` | `{text (≤ 600 chars), lang: "hi"\|"en"}` | `audio/wav`, header `X-Sutr-TTS-Ms` |

Silence is never sent to a model (it can invent words); Whisper repetition loops are discarded.
