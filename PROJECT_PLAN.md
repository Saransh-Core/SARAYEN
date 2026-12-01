# Project plan

## Milestones
0. ✅ Inspect workspace, choose stack, write architecture.
1. ✅ Role-based UI foundation (Distributor, Salesman, Retailer, Delivery).
2. ✅ **Frontend quality sprint** — typed domain layer, real routes, complete order→delivery→invoice→payment workflow in a clearly-labelled demo session, schemes (Buy X Get Y), Maison Emerald visual identity, motion system, 3D voice orb, accessibility and responsive QA, automated tests.
3. ✅ Local PostgreSQL foundation: schema, email/password sessions, RLS, tenant scoping, and transactional order operations; integrate workflows incrementally.
4. ⏭ Append-only financial records (ledger entries, immutable invoices), idempotent dispatch/delivery, audit log.
5. ✅ **Voice agents (local)** — shared multilingual engine, four role agents, structured tool execution, Ollama + Gemma3-4B, Shruti / Whisper speech-to-text, Piper text-to-speech, tested end to end on synthetic audio. ⏭ Still to do: real-microphone and real-speaker evaluation, telemetry on misunderstandings.
6. ⏭ Operational depth: GST/paise, credit limits, returns & credit notes, multiple schemes per product, delivery routes, push/WhatsApp notifications.
7. ⏭ Pilot hardening: real-device testing, offline tolerance for delivery partners, load and security review.

## Current scope
SUTR has two explicit modes: a broad fictional DemoProvider experience and an opt-in local PostgreSQL workflow. PostgreSQL currently supports authenticated catalogue/inventory/retailer/order reads, salesman form orders, and the salesman voice order draft/confirmation path. Voice order confirmation is persistent and transactional; other voice and business workflows remain demo-only or explicitly disconnected in PostgreSQL mode. Data from the two modes is never mixed.

## Persistent voice milestone (2026-11-29)
* ✅ Connected the shared voice engine to the authenticated PostgreSQL salesman order path: scoped catalogue and assigned retailers, draft/follow-up edits, explicit confirmation, transaction-backed reservation, and idempotent retries.
* ✅ Added a narrowed PostgreSQL voice tool set; unsupported tools are refused and never read demo records.
* ⏭ Remaining: browser walkthrough with provisioned PostgreSQL fixtures, a real microphone-to-database test, benchmark failure fixes, and server-backed voice workflows for the other roles.

## Next engineering tasks (highest value first)
1. Extend the local PostgreSQL repository for the next supported workflow; keep DemoProvider as the default selectable adapter.
2. Add invoice/payment/delivery schema and transaction rules only when those workflows are ready to integrate.
3. Component/interaction tests (Playwright) for the five workflows and the voice draft hand-off.
4. Real-microphone QA on iOS Safari, Android Chrome and low-end phones; tune the 3D fallback threshold with real data.
5. Replace the heuristic parser with a provider behind the same contract; build an evaluation set of real Hinglish orders.
6. Upgrade Next (PostCSS advisory) and add CI (typecheck, tests, build, axe).

## Voice agents — next steps
1. **Real-microphone test** on Chrome and Safari by a person (see LOCAL_AI_SETUP.md); record 30–50 real Hindi/Hinglish/English shop commands with reference transcripts and measure WER and intent accuracy for Shruti vs Whisper turbo on the same set.
2. Decide the default speech engine from that evidence; consider streaming/VAD-chunked transcription to cut Whisper latency.
3. Browser-level tests (Playwright) for permission denial, recorder retry, STT/TTS failure, interruption and the confirmed-action path.
4. Expand authenticated server-side agent execution one workflow at a time; keep the tool contracts and tests as the specification.
5. Grow the product/retailer alias lists from real usage; add per-product pack-size units; evaluate a larger local model only if the evaluation set shows 4B is the bottleneck.
