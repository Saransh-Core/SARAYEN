# Voice and agent architecture

SUTR has **one shared conversational engine** and **four agent configurations** (Distributor, Salesman, Retailer, Delivery). Voice and typed text enter the same engine. A language model only *extracts an intent*. Demo actions use validated domain functions after confirmation; the supported PostgreSQL salesman order action goes through the authenticated server endpoint and transactional repository after confirmation.

For installation and start-up see **LOCAL_AI_SETUP.md**.

## 1. Pipeline

```
microphone ─► recorder (AudioWorklet, 16 kHz WAV) ─► /api/voice/stt ─► local speech service
                                                                         (Shruti, or Whisper turbo)
   transcript ─► runTurn() ─┬─ pending confirmation?  yes/no decided DETERMINISTICALLY
                            ├─ pending question?      answer filled DETERMINISTICALLY
                            └─ new request ─► intent extraction
                                  fast path (rules) for safe reads/draft edits  ─┐
                                  else local LLM via /api/agent/extract (Ollama) ─┤  (else labelled fallback)
                                                                                 ▼
                          grounding (numbers & names must match the transcript)
                          → role permission check (executor, not the prompt)
                          → entity resolution (products, retailers, units, orders, stock)
                          → confirmation if the tool changes records
                          → Demo: domain function (lib/domain/actions.ts)
                            PostgreSQL salesman order: authenticated server route → transactional repository
                          → verification
                          → reply composed from verified facts (en / hi / hinglish)
   reply ─► screen + Piper (or system voice), only after the operation has succeeded
```

Files: `lib/agent/{engine,executor,resolve,nlp,rules,prompt,agents,ollama,clientProvider,messages,types}.ts`, `lib/agent/useVoiceAgent.ts` (UI orchestration), `lib/voice/{recorder,wav,engines,useSpeechOutput,useVoiceHealth,serverConfig}.ts`, `app/api/{agent/extract,voice/*}`, `services/voice/server.py`, `components/voice/*`.

## 2. The four agents

Each agent has its own system prompt, example utterances, vocabulary, style, **tool list (enforced by the executor)**, and its own conversation session (never shared between roles; reset on “naya order”).

| Tool | Args (spoken values, never ids) | Distributor | Salesman | Retailer | Delivery | Changes records? |
| --- | --- | :-: | :-: | :-: | :-: | --- |
| `search_products`, `get_stock`, `list_orders`, `get_order`, `list_schemes`, `check_scheme` | product / retailer / order / filter | ✔ | ✔ (no balances) | ✔ own | orders: ✔ assigned | no |
| `list_low_stock`, `search_retailers` | | ✔ | retailers ✔ | – | – | no |
| `get_balance`, `list_invoices`, `list_payments` | retailer?, which, period | ✔ | – | ✔ own | – | no |
| `list_deliveries`, `get_delivery` | order / retailer | – | – | – | ✔ | no |
| `draft_add / remove / set_quantity / set_retailer / repeat_last / show / clear` | items[], product, quantity, retailer | – | ✔ | ✔ | – | draft only |
| `submit_order` | – (uses draft) | – | ✔ | ✔ | – | **yes, after confirm** |
| `adjust_stock` | product, delta, reason | ✔ | – | – | – | **yes, after confirm** |
| `record_payment` (verified) | retailer, amount, method | ✔ | – | – | – | **yes, after confirm** |
| `report_payment` (**awaiting** verification) | amount, method | – | – | ✔ | – | **yes, after confirm** |
| `create_scheme` | product, buy, free, repeating, days | ✔ | – | – | – | **yes, after confirm** |
| `delivery_report`, `delivery_set_note`, `delivery_show` | order, product, ordered, delivered, missing, damaged, refused, note | – | – | – | ✔ | draft only |
| `complete_delivery` | – | – | – | – | ✔ | **yes, after confirm** → invoice from delivered quantities |
| `confirm`, `cancel`, `help`, `none` | | ✔ | ✔ | ✔ | ✔ | no |

Notable rules: a retailer **reports** a payment (status `awaiting`; the balance does not change until the distributor verifies); a salesman only works with retailers on their route; a retailer only sees their own account; the delivery agent cannot touch payments, prices or stock except that goods the shop **refused** return to stock through the existing delivery function; the original order is never edited by a delivery report.

## 3. Conversation memory (bounded, per role)

`AgentSession`: active order draft, delivery draft, focus (last retailer / product / order), pending clarification, pending confirmation (2-minute expiry), last 8 turns. In demo mode it lives in the browser session by role. PostgreSQL voice context is transient and scoped/cleared by authenticated user and role; it is not stored in DemoProvider or the database. It supports: “Aur 5 Fortune oil add kar do” (same draft), “Maggi ke 10 carton order karo” → “Kaunsi retailer ke liye?” → “Sharma Store” (continues the request), “Jo 5 carton missing the, unko delivery se hata do” (demo delivery draft), “naya order” (reset). Old statements are never treated as financial records.

## 4. Safety model

* **Role enforcement in the executor.** The model’s JSON schema is limited to the role’s tools *and* `runTool` re-checks `isToolAllowed`; a forbidden tool (even if a model is talked into it) returns “refused” and changes nothing. PostgreSQL mode can narrow that role list further; the engine refuses tools outside the subset. Tested for all 4 demo roles × every forbidden tool and for the PostgreSQL subset.
* **The model cannot**: run SQL, read secrets, call the store, invent ids/payments/prices/totals/free quantities, or execute code. It returns validated JSON (zod) of spoken names and numbers.
* **Grounding.** A number or name the user did not say is replaced by the deterministic reading or dropped, so the agent asks instead of guessing (this fixed the model reading “das” as 1).
* **Confirmation** is decided by deterministic yes/no lists in Hindi, Hinglish, English and Devanagari — never by the model. A sentence containing a product, shop or number (“Maggi 20 kar do”) is an instruction, not a “yes”.
* **A spoken “yes” does not confirm by default**: the user taps Confirm (or types it). Reason: speech recognition mishears short words. *Settings → Voice → Allow spoken “yes”* can enable hands-free confirmation in demo mode. PostgreSQL order confirmation always requires a tap or typed confirmation. A spoken **no** always works.
* **Stale results**: if the role changes while a request is running, the result is discarded before any tool runs.
* **Honesty**: replies are composed from verified results with fixed templates, so “done” can only be spoken after the domain function succeeded and the store was re-read to confirm. The UI labels where each intent came from: *local AI (model name)*, *rules · no model call*, *Fallback parser — AI model unavailable* (with the reason), *follow-up (no model call)*, *confirmed action*.
* **No upload by default.** Audio and text go only to loopback addresses (`assertLocalHost`). The browser’s own speech service (which may upload audio to Google/Apple) is used only if the user chooses it in Settings. `SUTR_ALLOW_REMOTE_AI=1` is the only way to allow a non-local host.
* **The role switcher and demo store are a demonstration boundary**, not authentication. Local PostgreSQL authentication and server-side authorization now protect the salesman order path; other role voice operations still use demo mode only. See `PROGRESS.md` and `LOCAL_DATABASE_SETUP.md`.

## 5. Entity resolution

Products: names, configured `aliases` (Roman + Devanagari) and spelling/pronunciation variants by exact, Roman-equivalent, edit-distance and sound-alike (phonetic key) matching; ties become a clarification; unknown names are never invented. Retailers: distinctive name tokens (generic words like “store/general/किराना” ignored), Hindi names, ambiguity → clarification, out-of-scope → refusal. Quantities: digits, Devanagari digits, Hindi/English number words, “5,000”, “paanch hazaar”, “2 lakh”; the verb “do/दो” is not mistaken for the number two. Units: carton/peti, bag/bori, tin/dabba, case…; a *specific* wrong unit (“5 bag Maggi”) asks; a generic pack word (“5 carton Fortune oil”, sold by the tin) is adopted with a spoken note. Stock is checked at draft time and again at placement; schemes and totals come from `lib/domain/pricing.ts`.

## 6. AI model evaluation (Ollama, M5 / 16 GB)

All runs: same prompt, same JSON schema, `temperature 0`, `think:false`, real Hindi/Hinglish/English commands. “Held-out” = 28 differently worded commands **not** in the prompt’s examples; “seen” = 30 commands that overlap the prompt’s few-shot examples (optimistic, shown only for completeness). Benchmark: `tests/live/llm.live.ts`; raw results `tests/live/results/*.json`.

| Model | Download | RAM loaded | Held-out tool | Held-out args (after grounding / raw) | Median / p90 | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **gemma3:4b** | 3.4 GB | ≈ 2.8 GB | **100 %** | **96.4 %** / 92.9 % | **0.96–1.07 s** / 1.4–2.3 s | **Selected** |
| qwen3:4b | 2.5 GB | – | 100 % | 92.9 % / 92.9 % | 1.2 s / 1.9 s | good, slightly less accurate |
| qwen2.5:7b | 4.7 GB | – | 96.4 % | 96.4 % / 89.3 % | 1.4 s / 2.5 s | slower, not better |
| qwen3.5:4b | 4.0 GB | 4.5 GB | not measurable | – | – | **Rejected**: Ollama 0.40.19 runs it on its MLX runner, which answers “structured output is unavailable”, so JSON cannot be constrained; without `think:false` a request exceeded 200 s |

Caveats: the historical comparison above used n = 28 held-out commands; it is small and model scores are prompt-dependent. The model previously misread “das peti” as 1 before grounding existed. Other local options (e.g. larger Gemma/Qwen) were not tried: memory and latency on 16 GB make 4B the sensible tier. **Cloud providers are not implemented** and stay disabled.

### Previous 103-command extraction benchmark (2026-11-29)

`tests/live/llm.live.ts` now includes 30 prompt-seen commands and 73 held-out commands spanning all roles, English/Hinglish/Devanagari, draft follow-ups, ambiguity, zero quantity, cancellation/confirmation context, and a role-permission request. The latest run used the installed local `gemma3:4b` model with the current constrained prompt and transcript grounding:

| Slice | n | Tool selection | Tool + expected field match after grounding |
| --- | ---: | ---: | ---: |
| Prompt-seen | 30 | 100% | 100% |
| Held-out | 73 | 93.2% | 90.4% (raw fields: 89.0%) |

Held-out model-call latency was **1,022 ms median / 1,500 ms p90** in this run. The benchmark checks exact tool selection and only the expected labeled argument fields; it is not a full schema/argument accuracy score. There were seven held-out failures, including “new orders today” filter ambiguity, a retailer's last-order lookup classified as an order list, Devanagari past-order detail classified as repeat-order intent, delivery-detail/list confusion, and a delivery-role balance request misread as a delivery lookup. The deterministic parser and role capability checks may correct or refuse some of these in `runTurn`; these extraction scores are not end-to-end task-success or business-rule scores. Results are saved in `tests/live/results/gemma3_4b.json`.

If Ollama is stopped or the model is missing, the engine says so (“Ollama is not running”) and uses the **rule parser**, labelled as a fallback — it never presents rule output as a model result.

## 7. Speech recognition evaluation

| Option | Status | Notes |
| --- | --- | --- |
| **Shruti** (Udgam Labs, 55 M params, Apache-2.0, ONNX) | **Installed, default** | Hindi + English + Hinglish in one ~30 MB model; writes Hindi in Devanagari and English words in Latin script. Warm inference **74–220 ms** on our clips. Maker-reported WER (Hindi ≈ 20 %, MUCS Hinglish ≈ 35 %) is self-reported and **not verified by us**. |
| **Whisper large-v3-turbo q5_0** (whisper.cpp 1.9.6, MIT) | **Installed, selectable** (*Settings → Speech recognition engine*) | 574 MB, ≈ 600 MB RAM, **≈ 1.2–1.7 s** per clip on this Mac via a persistent `whisper-server`. Forcing Hindi on English audio caused a repetition loop, so only English is forced; loops are discarded. Hindi output transliterates English words into Devanagari (“कार्तन”, “मिसिंग”), which the parser now accepts. |
| Browser Web Speech (Chrome/Safari) | Available **only if the user chooses it** | May send audio to Google/Apple; shown with that disclosure. Never an automatic fallback. |
| “Maya Transcribe” | **Not found** | No model by that name exists in my search. The closest is Microsoft **MAI-Transcribe** (Azure cloud API, paid) — excluded because it uploads audio. |

Measured on six synthetic clips made with macOS voices (not human speakers):

| Clip | Shruti | Whisper turbo |
| --- | --- | --- |
| EN: “book ten cartons of Maggi and five cartons of Fortune oil for Sharma General Store” | “ten **curtains** of maggie … fortune **while fortuner** general store” | “10 cartons of Maggie and 5 cartons of Fortune Oil for Sharma General Store.” ✔ |
| EN: “Gupta Store paid five thousand rupees, record the payment” | “गुप्ता store **पेड** five thousand rupees record the payment” | “Gupta Store paid 5,000 rupees. Record the payment.” ✔ |
| HI: “मैगी के पचास कार्टन स्टॉक में जोड़ो” | “maggi के पचास carton **stop** में जोड़ो” | “मैगी के 50 कार्तन स्थॉप में जोडो।” |
| Hinglish delivery | “…नौ डिलीवर हुए एक **मेसिंग** है” | “…9 डिलिवर हुए, एक **मिसिंग** है.” ✔ |

**Recommendation:** Shruti as the default (≈ 10× faster, tiny, Hinglish-trained); Whisper turbo as the local accuracy-first alternative (and the better choice if you accept ~1 s extra). **No WER is claimed**: there are no human recordings or reference transcripts. Real shopkeeper accents, noise and speakers remain untested.

## 8. Text to speech

Piper (MIT) with `hi_IN-priyamvada-medium` (Hindi) and `en_US-lessac-medium` (English), 63 MB each, loopback only. Warm synthesis ≈ 60–110 ms per sentence; ≈ 0.7 s browser round trip. Hinglish replies are spoken from their Devanagari form: numbers become Hindi words (`12480 → बारह हज़ार चार सौ अस्सी`), `ORD-2484 → ऑर्डर नंबर …`, product/shop names use their Hindi names, common English terms are replaced (UPI, Cash, free, missing…). Playback is interruptible (Stop, or pressing the microphone), mutable, shows a *Speaking* state only while audio is playing, and falls back to an **on-device** system voice (Lekha hi-IN; Rishi/Aman/Tara en-IN exist on this Mac — cloud voices are filtered out) if Piper is down. **I cannot listen to audio**, so naturalness is unjudged; please listen and tell me if the Hindi voice mispronounces anything.

## 9. Orb states

The orb mirrors the real engine phase: `idle`, `listening` (only while the microphone stream is open; the real input level drives it; the red dot appears only then), `transcribing`, `thinking`, `awaiting` (question or confirmation — a calm pulse, clearly not “recording”), `executing`, `speaking` (only while audio plays), `success`, `error`. The lazy 3D orb, CSS fallback and reduced-motion behaviour from the design system are unchanged.

## 10. Tests

`npm test` — **207 tests passed, 7 PostgreSQL integration tests skipped** (the latter run separately). It includes four role agents (Hindi, Hinglish, English, Devanagari), aliases, quantity/unit/ambiguity, retailer resolution, contextual follow-ups and isolation, draft edits, confirmation/expiry/cancellation, stock constraints, unauthorized/adversarial inputs, payment verification rules, delivery discrepancies, model fallback, ASR spelling variants, engine selection, PostgreSQL voice restrictions and demo scenarios. `npm run test:postgres` runs the real local database suite. `npm run test:live` runs against local Ollama and the voice service: a 161-command LLM benchmark plus the audio → Shruti → Gemma → agent → confirmation/domain → Piper pipeline (6 synthetic clips, not human speech).

## 11. Demonstration scenarios (all run as tests and in the browser UI)

1. **Distributor** — “Maggi ke 50 carton stock mein add karo” → Confirm → “Aaj kitne naye orders aaye hain?” → “Sharma General Store ka total udhaar batao.”
2. **Salesman** — “Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo” → “Aur 5 Tata salt add kar do” → “Order padh ke sunao” → Confirm (the order exists immediately; there is no extra approval step).
3. **Retailer** — “Maggi par koi offer chal rahi hai?” → “Mujhe 10 carton Maggi order karna hai” (1 free from the live scheme) → Confirm → “Mera kitna udhaar baaki hai?”
4. **Delivery** — “Meri deliveries kaun si hain?” → “Gupta Store ke 10 carton mein se 9 deliver hue, ek missing hai” → Confirm → the invoice is built from 9 delivered cartons; the original order is unchanged.

## 12. What was verified, and what was not

Verified here: Ollama + Gemma running and benchmarked; Shruti, Whisper and Piper running and called through the app; live audio→agent pipeline on synthetic audio; the Voice Desk in a real browser (typed turn → local model → Confirm tap → order created → spoken Piper reply; delivery scenario on a 390 px viewport); axe-core clean on the voice and settings pages of all four roles; no horizontal overflow at 360–1440 px.

**Not verified:** a real human speaking into a real microphone (the browser tool used for testing blocks the microphone) — so live capture, silence auto-stop and mic-level animation in a browser are untested beyond code and unit tests; accuracy on real accents/noise; whether the Hindi voice sounds natural; behaviour on Safari/iOS; load with several users. The deterministic parser’s coverage is limited to the lexicon; anything else relies on the model or asks.

## 13. PostgreSQL voice workflow

PostgreSQL mode exposes Voice Desk operations to distributor and salesman roles. Both load authenticated tenant-scoped catalogue, inventory, retailer and latest-order rows through `/api/local/distribution`; the read adapter maps only those rows into the shared agent's domain shape. It never loads DemoProvider data. The supported tool lists are narrowed before local LLM extraction and checked again by the engine.

Salesman order drafts support the shared multi-line add/remove/correct/repeat/show/clear flow and remain transient in the authenticated conversation. After tap confirmation or explicit typed confirmation, the browser sends the tenant, retailer, product IDs, whole quantities and stable request UUID to `/api/local/orders/confirm`. The server validates the HttpOnly session and membership and calls the existing transactional repository. Voice-recognized “yes” alone cannot submit. A successful response is spoken only after PostgreSQL returns the saved order ID.

Distributors can search products and retailers, inspect stock, low-stock products and recent orders, and adjust physical stock after explicit confirmation. `/api/local/inventory/adjust` is distributor-only and uses the atomic `adjust_inventory_stock` RPC, with request idempotency, a stock movement ledger, and protection against reducing stock below reservations. Stock responses distinguish physical on-hand, reserved and available quantities.

Retailer Voice Desk operations now use authenticated PostgreSQL catalogue, available stock, own-order history/status, transient drafts and the existing confirmed order transaction. Retailer history is constrained by the authenticated membership and RLS. Delivery Voice Desk supports assigned-delivery list/detail reads only and suppresses prices. Delivery actual quantities, discrepancy notes, start/completion and invoice reconciliation remain disconnected because there is no persistent schema or transaction for them. Unsupported operations refuse without reading demo records. Exact coverage is maintained in `VOICE_CAPABILITY_MATRIX.md`. The full browser microphone-to-PostgreSQL workflow has not been manually verified in this run; PostgreSQL APIs and synthetic voice pipeline are covered separately.

## 14. Known limitations

* The demo store remains the default and supports the broadest feature set. PostgreSQL voice supports distributor reads/stock adjustments, salesman confirmed orders, retailer own-order reads and confirmed orders, and assigned-delivery reads. Delivery writes and invoice/payment/scheme records remain incomplete.
* The 161-command benchmark result and its classification are appended in `PROGRESS.md` after a successful live run; held-out failures remain possible. Grounding/fast-path/clarification catch some model omissions, but a wrong-but-plausible speech reading can still reach review; sensitive actions still require human confirmation.
* First request after idle takes 3–5 s (model load). Whisper first use starts a 600 MB process.
* `whisper-server` and the speech service have no authentication; keep them on loopback.

### Current live measurement (2026-11-30)

The same 161-command benchmark was rerun with local `gemma3:4b` and the production extraction schema. Of 131 held-out commands, intent/tool selection was 88.55%, and the strict tool plus labeled expected-field match after grounding was 84.73% (raw before grounding 83.21%). The separate single-line schema-shape-adjusted metric is also 84.73%; no score was substituted or expectation loosened. The 30 prompt-seen cases scored 100%. Model-call latency was 1,053 ms median and 1,689 ms p90 versus the previous 1,090/1,685 ms; no material speed improvement was measured. Direct executor probes passed 9/12, including 9/10 clarification probes. The three misses are: a 100,000-unit stock reduction correctly rejected because available stock is 42 (the fixture expected confirmation rather than an error); opening a draft routed to clear by raw model output (the deterministic fast path and regression test now clarify); and 999,999 Maggi cartons lacked a product field in raw model output (the production deterministic path grounds product/quantity and rejects the over-stock request). These direct executor probes are not database write success rates. Output: `tests/live/results/gemma3_4b.json`; detailed triage: `VOICE_BENCHMARK_TRIAGE.md`.

The same live command passed 8/8 test cases. Its six speech pipeline cases used bundled synthetic recordings; these include Shruti transcription and Piper response generation, not live human microphone audio. The latest rerun's stock clip measured STT at 600 ms and TTS at 677 ms. Do not treat this as a whole-workflow latency or speech-recognition accuracy/WER measurement.
