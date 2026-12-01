# Local AI voice setup — beginner handover

Everything below runs **on your Mac**. No API keys, no accounts, no audio or text sent to any company.

## What is installed on this Mac

| Piece | What it does | Where it lives | Disk | Memory while running |
| --- | --- | --- | --- | --- |
| **Ollama 0.40.19** (Homebrew) | Runs the language model | `/opt/homebrew/opt/ollama` (+ `mlx` 230 MB dependency) | ≈ 300 MB | ≈ 20 MB idle |
| **gemma3:4b** (4-bit) | Understands what you said → picks an action | `~/.ollama` | **3.4 GB** | **≈ 2.8 GB** loaded (GPU, llama.cpp) |
| **Shruti** (Udgam Labs, Apache-2.0) | Speech → text: Hindi, Hinglish, English | Python env `services/voice/.venv` + Hugging Face cache | ≈ 200 MB env + ≈ 30 MB model | small (CPU) |
| **Whisper large-v3-turbo q5_0** via **whisper.cpp 1.9.6** (Homebrew) | Optional, more accurate speech → text (slower) | `services/voice/whisper/` | **574 MB** | **≈ 600 MB** while in use |
| **Piper** + `hi_IN-priyamvada-medium`, `en_US-lessac-medium` | Text → speech, Hindi and English | `services/voice/voices/` | **121 MB** | small (CPU) |

Total new storage ≈ **5 GB**. Typical memory with the model loaded ≈ **3.5 GB** (about 4.1 GB if you also use Whisper) of your 16 GB.

I removed three models I had downloaded only for comparison (`qwen3.5:4b`, `qwen3:4b`, `qwen2.5:7b`, ≈ 10 GB). `ollama pull <name>` brings any of them back.

## Start everything (three Terminal tabs)

```bash
# 1. The language model server (leave running)
ollama serve
# (or keep it always on:  brew services start ollama)

# 2. The speech service: speech-to-text + text-to-speech (leave running)
cd /Users/saransh/Desktop/voice-distribution-os
services/voice/run.sh

# 3. The app
cd /Users/saransh/Desktop/voice-distribution-os
npm run dev
```

Open <http://localhost:3000/retailer/voice> (or any role) in **Chrome**. The Voice Desk shows three lines under the orb: *Hears*, *Understands*, *Speaks*. If one says “unavailable” or “fallback parser”, that service is not running.

> Chrome asks for microphone permission the first time. Click **Allow**. The mic only works on `localhost` or https.

## Try it (real microphone)

1. Pick a role in the top bar, open **Voice assistant**, press the gold microphone.
2. The red dot appears **only** when the microphone is really open. Speak. Recording stops by itself after about a second of silence.
3. Read the transcript and the agent’s reply. If it needs something, it asks (“Kaunsi retailer ke liye?”). Answer by voice or tap an option.
4. To change anything (place an order, add stock, record a payment, complete a delivery) **tap Confirm**. A spoken “haan” is deliberately *not* enough by default — speech recognition can mishear. Turn on *Settings → Voice → Allow spoken “yes” to confirm* if you want hands-free confirmation.

Good phrases per role are shown under **Try saying**. See the scenarios at the end of `VOICE_ARCHITECTURE.md`.

## Settings you may want

*Settings → Voice*: reply speaking (voice-only / always / off), mute, language (auto-detect is best), **speech engine** (Shruti = fast; Whisper = slower but more accurate on our samples; Browser = Chrome/Safari’s cloud service, **may upload your audio to Google/Apple**, only used if you choose it), voice engine (Piper or system voice).

## Environment variables (`.env.local`, optional)

Copy `.env.example`; defaults already work. Placeholders only — never commit a real `.env`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Where Ollama listens (must be this Mac) |
| `SUTR_LLM_MODEL` | `gemma3:4b` | Which installed model to use |
| `SUTR_LLM_TIMEOUT_MS` | `30000` | Give up on the model after this long |
| `SUTR_VOICE_SERVICE_URL` | `http://127.0.0.1:8765` | The speech service |
| `SUTR_ALLOW_REMOTE_AI` | unset | **Leave unset.** `1` would allow sending text/audio to a non-local host |
| `SUTR_TTS_HI`, `SUTR_TTS_EN`, `SUTR_WHISPER_MODEL`, `SUTR_WHISPER_PORT` | see `services/voice/server.py` | Voice file names / Whisper port |

No cloud AI provider is implemented or enabled. If you ever add one: keys go in server-side env vars only, never `NEXT_PUBLIC_`.

## Troubleshooting

| You see | Do this |
| --- | --- |
| “Understands: fallback parser (no AI)” | Ollama isn’t running → `ollama serve`. Model missing → `ollama pull gemma3:4b`. |
| “Hears: unavailable … services/voice/run.sh” | Start the speech service (tab 2). First run only: `brew install uv && services/voice/setup.sh`. |
| “Microphone access is blocked” | Click the padlock in Chrome’s address bar → Microphone → Allow → reload. |
| Nothing is heard / “I did not hear anything” | Speak right after the red dot appears; check the Mac’s input device in *System Settings → Sound*. |
| No sound from replies | Check *Voice on* (not Muted) and the Mac volume; Settings → Voice engine → try *System voice*. |
| Replies are slow (> 5 s) | First request after idle loads the model (3–5 s). `ollama ps` should list `gemma3:4b`. Close other heavy apps. |
| `address already in use` | Something already runs on that port. `lsof -i :8765` (or `:3000`, `:11434`), stop the old process. |
| Whisper option says “not installed” | `brew install whisper-cpp`, then download `ggml-large-v3-turbo-q5_0.bin` into `services/voice/whisper/` (see `services/voice/README.md`). |

## Check that everything is healthy

```bash
curl -s http://127.0.0.1:11434/api/version      # Ollama
curl -s http://127.0.0.1:8765/health             # speech service
npm run typecheck && npm test && npm run build   # code health
npm run test:live                                # real local AI end-to-end (needs services running)
```

## Still manual / not done

* A **real person speaking into a real microphone** has not been tested by me — the tool I use to browse blocks microphone access. Please run the steps above once and report what you see.
* Whisper and Shruti accuracy on real shopkeeper speech is unmeasured (no recordings, no reference transcripts).
* Nothing here is production security: the role switcher and demo store are not authentication.
