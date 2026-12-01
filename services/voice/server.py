"""
SUTR local voice service — speech-to-text (Shruti) and text-to-speech (Piper).

Runs ONLY on 127.0.0.1. Nothing here makes outbound network calls at request time:
models are loaded from disk (Shruti is downloaded once from Hugging Face the first time
it is loaded; Piper voices are files in ./voices).

Endpoints
  GET  /health                    what is loaded and what is missing
  POST /stt?lang=auto|hi|en       body: 16 kHz mono 16-bit PCM WAV  ->  {text, language, ms}
  POST /tts                       JSON {text, lang: "hi"|"en"}       ->  audio/wav

Start:  ./run.sh   (or: .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765)
"""
from __future__ import annotations

import io
import os
import shutil
import subprocess
import threading
import time
import wave
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

HERE = Path(__file__).parent
VOICES = {
    "hi": HERE / "voices" / f"{os.environ.get('SUTR_TTS_HI', 'hi_IN-priyamvada-medium')}.onnx",
    "en": HERE / "voices" / f"{os.environ.get('SUTR_TTS_EN', 'en_US-lessac-medium')}.onnx",
}
MAX_WAV_BYTES = 4 * 1024 * 1024  # ~2 minutes of 16 kHz mono audio
MAX_TTS_CHARS = 600

WHISPER_MODEL = HERE / "whisper" / os.environ.get("SUTR_WHISPER_MODEL", "ggml-large-v3-turbo-q5_0.bin")
WHISPER_PORT = int(os.environ.get("SUTR_WHISPER_PORT", "8178"))
_whisper_proc: subprocess.Popen | None = None
_whisper_lock = threading.Lock()


def whisper_installed() -> bool:
    return shutil.which("whisper-server") is not None and WHISPER_MODEL.exists()


def ensure_whisper() -> None:
    """Starts whisper.cpp's server (127.0.0.1 only) on first use and keeps the model loaded."""
    global _whisper_proc
    import socket

    with _whisper_lock:
        if _whisper_proc is not None and _whisper_proc.poll() is None:
            return
        if not whisper_installed():
            raise HTTPException(503, "whisper.cpp or its model is not installed. See services/voice/README.md")
        _whisper_proc = subprocess.Popen(
            ["whisper-server", "-m", str(WHISPER_MODEL), "--host", "127.0.0.1", "--port", str(WHISPER_PORT), "-l", "auto", "-nt"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        deadline = time.time() + 45
        while time.time() < deadline:
            with socket.socket() as sock:
                sock.settimeout(0.3)
                if sock.connect_ex(("127.0.0.1", WHISPER_PORT)) == 0:
                    return
            time.sleep(0.4)
        raise HTTPException(503, "whisper.cpp did not start in time")


def whisper_transcribe(wav: bytes, lang: str) -> str:
    import json
    import urllib.request
    import uuid

    ensure_whisper()
    boundary = uuid.uuid4().hex
    # Forcing Hindi on English audio makes Whisper hallucinate, so only English is forced.
    language = "en" if lang == "en" else "auto"
    parts = []
    for name, value in (("response_format", "json"), ("language", language), ("temperature", "0.0")):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode() + wav + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(f"http://127.0.0.1:{WHISPER_PORT}/inference", data=b"".join(parts), headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 - loopback only
        text = json.loads(resp.read()).get("text", "")
    words = text.split()
    # Repetition loops are a known Whisper failure; report nothing instead of nonsense.
    if any(len(set(words[i : i + 5])) == 1 for i in range(max(0, len(words) - 4))):
        return ""
    return text.strip()


app = FastAPI(title="SUTR local voice service", docs_url=None, redoc_url=None, openapi_url=None)

_stt = None
_stt_lock = threading.Lock()
_tts: dict[str, object] = {}
_tts_lock = threading.Lock()


def get_stt():
    global _stt
    with _stt_lock:
        if _stt is None:
            from shruti_onnx import Shruti

            _stt = Shruti.load("hindi")  # Hindi + English + Hinglish, one model
        return _stt


def get_voice(lang: str):
    from piper import PiperVoice

    with _tts_lock:
        if lang not in _tts:
            path = VOICES[lang]
            if not path.exists():
                raise HTTPException(503, f"Piper voice file missing: {path.name}. See services/voice/README.md")
            _tts[lang] = PiperVoice.load(str(path))
        return _tts[lang]


@app.get("/health")
def health():
    return {
        "ok": True,
        "stt": {"engine": "shruti-onnx", "loaded": _stt is not None, "languages": ["hi", "en", "hinglish"], "whisper": {"installed": whisper_installed(), "running": _whisper_proc is not None and _whisper_proc.poll() is None, "model": WHISPER_MODEL.name}},
        "tts": {
            "engine": "piper",
            "voices": {lang: {"file": p.name, "present": p.exists()} for lang, p in VOICES.items()},
        },
    }


def _wav_to_float(data: bytes) -> np.ndarray:
    try:
        with wave.open(io.BytesIO(data)) as w:
            if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != 16000:
                raise HTTPException(415, "Expected 16 kHz mono 16-bit PCM WAV")
            frames = w.readframes(w.getnframes())
    except (wave.Error, EOFError) as e:
        raise HTTPException(415, f"Not a valid WAV file: {e}") from e
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


@app.post("/stt")
async def stt(request: Request, lang: str = "auto", engine: str = "shruti"):
    data = await request.body()
    if not data:
        raise HTTPException(400, "Empty audio")
    if len(data) > MAX_WAV_BYTES:
        raise HTTPException(413, "Audio too long (max ~2 minutes)")
    samples = _wav_to_float(data)
    if samples.size < 1600:  # < 0.1 s
        return {"text": "", "language": None, "ms": 0, "silent": True}
    # Do not feed pure silence to the model: it can invent words.
    rms = float(np.sqrt(np.mean(samples**2)))
    if rms < 0.002:
        return {"text": "", "language": None, "ms": 0, "silent": True}
    if lang not in ("auto", "hi", "en"):
        raise HTTPException(400, "lang must be auto, hi or en")
    if engine not in ("shruti", "whisper"):
        raise HTTPException(400, "engine must be shruti or whisper")
    if engine == "whisper":
        t0 = time.perf_counter()
        text = whisper_transcribe(data, lang)
        return {"text": text, "language": None, "ms": int((time.perf_counter() - t0) * 1000), "silent": False, "engine": "whisper-large-v3-turbo-q5_0"}
    language = None if lang == "auto" else {"hi": "hindi", "en": "english"}.get(lang)
    model = get_stt()
    t0 = time.perf_counter()
    with _stt_lock:
        result = model.transcribe(samples, language=language, loops="cut")
    ms = int((time.perf_counter() - t0) * 1000)
    return {"text": result["text"].strip(), "language": result.get("language"), "ms": ms, "silent": False, "engine": "shruti-onnx"}


class TtsBody(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TTS_CHARS)
    lang: str = Field(pattern="^(hi|en)$")


@app.post("/tts")
def tts(body: TtsBody):
    voice = get_voice(body.lang)
    t0 = time.perf_counter()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        voice.synthesize_wav(body.text, w)
    synth_ms = int((time.perf_counter() - t0) * 1000)
    return Response(content=buf.getvalue(), media_type="audio/wav", headers={"Cache-Control": "no-store", "X-Sutr-TTS-Ms": str(synth_ms)})
