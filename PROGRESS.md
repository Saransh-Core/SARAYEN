# Progress

## Frontend quality + visual redesign sprint (2026-11-29)

### Phase 1 — Audit of the previous build
What was found before any change:
* The entire app was **one 43 KB, 102-line `app/page.tsx`** with dense one-line components, `any` types and a 12-line CSS file that loaded Google Fonts at runtime.
* Navigation was component state: no URLs, no deep links, no back button, nothing code-split.
* Demo data were string arrays (`'₹12,480'`); totals and balances were typed by hand and could not be reconciled.
* "Dead" actions all opened one generic "No changes are saved" dialog (Add product, Add retailer, Assign delivery, Create order). Order rows had a non-clickable arrow ("Order details unavailable").
* No real workflow: no order placement, preparation, assignment, delivery actuals or invoice calculation; the delivery form was hard-coded to one order.
* Eight copies of hand-written modal markup, no focus trapping, no tests, no test runner, one icon dependency.
* Voice was already honest (no fake transcripts) but had no amplitude, no product recognition preview, no editable draft and no hand-off to ordering.

Decision: the single-file structure could not be tested or extended, so it was rebuilt as typed modules **keeping the same stack, honesty rules and information architecture**. The previously working behaviours (feature-detected speech, honest previews, role-scoped data, validation) were carried forward and tested.

### Phase 2 — Four complete experiences
Every navigation item now has a working screen, and every row/button leads somewhere.

| Role | Screens |
| --- | --- |
| Distributor | Overview (live pipeline), Voice, Orders (+detail), Deliveries (assign/dispatch board), Inventory (add product, adjust stock, movements), Retailers (add, account), Invoices (+document), Payments (record/verify), Schemes (create/pause/end), Settings |
| Salesman | Overview (route), Voice, Order entry, Orders, Retailers (+book order), Settings |
| Retailer | Overview (tracking, reorder), Voice, Catalogue, Offers, Orders, Invoices, Payments (report), Settings |
| Delivery | Overview (stops), Voice, Deliveries, order detail with actuals recorder, Settings |

Plus landing page, 404, error and loading states.

### Phase 3 — Signature voice experience
* Stage with a lazy-loaded three.js orb (CSS orb fallback) driven by **real microphone level**; states: idle, listening, processing, speaking.
* Live interim transcript, editable text, language selector (Hindi·Hinglish / English India).
* "What Sutr understood": intent, match strength (labelled as a heuristic), read-only vs would-change-records, shop, products heard with editable quantities, scheme free units, estimated total, clarification prompts, add/remove products.
* Read-only questions (balance, orders, offers) are **answered from the demo records**; order requests become a draft handed to the real order screen; stock/delivery requests open the right screen.
* Errors: blocked mic, no speech, no microphone, offline recogniser, unsupported browser — each with a plain message and typing as the fallback. The "microphone on" dot only shows while recognition has actually started.
* Spoken responses (optional auto-speak, manual "Hear response") and "Recent voice activity" (session only).

### Phase 4 — Workflows (all runnable in the demo session)
A retailer places an order ✔ · a salesman books for a route retailer ✔ · the distributor confirms and prepares ✔ · assigns a delivery person and dispatches (stock deducted) ✔ · the delivery person records actual quantities and discrepancy reasons ✔ · the invoice reflects **delivered** quantities, with scheme adjustments explained ✔ · payments are reported/recorded/verified and balances recomputed ✔ · the distributor creates a Buy X Get Y offer and the retailer orders through it (free units appear in cart, order and invoice) ✔.
"No fake transactions" is interpreted as: nothing claims to be persisted or sent anywhere. State changes happen in a **labelled, session-only demo store** (reset in Settings); all rules are pure, tested functions that become the backend spec.

### Phase 5 — Engineering quality
* Typed domain layer (`lib/domain`), pure actions with `Result` types, field-level validation (product, retailer, scheme, payment, delivery).
* Reusable UI kit (Dialog with focus trap, Popover, Toast, Field, Stepper, Tabs…); no `any` in source.
* Real routes with static generation and true 404s for invalid role/page pairs.
* Dependencies: added `motion`, `three`, `@react-three/fiber` (3D is lazy and orb-only), dev: `vitest`, `@types/*`. Nothing paid, nothing removed that was in use.

### Phase 6 — Responsive QA
Every one of 33 routes (all pages for all roles, plus order detail, delivery recorder and invoice) was loaded at **1440, 1280, 1024, 768, 390 and 360 px** and measured for horizontal overflow and off-screen elements outside intentional scroll containers. Issues found and fixed: orders toolbar overflow at ≤390px (grid min-content blow-out), an absolutely positioned table header leaking page scroll at 768px. Final result: **0 overflows**. Tables become stacked cards under 720px. Visually inspected at 1440 (landing, distributor overview, voice, order detail, invoice, delivery overview) and 390 (retailer overview, voice, catalogue with cart bar, tab bar).

### Phase 9 — Visual redesign, motion, 3D
See `DESIGN_SYSTEM.md` (three directions compared, "Maison Emerald" chosen; measured contrast; typography; motion rules; 3D scope and rejected alternatives).

### Final verification (actually run)
| Check | Result |
| --- | --- |
| `npm run typecheck` | passed, 0 errors |
| `npm test` (Vitest) | **3 files, 65 tests, all passed** (domain rules, invoices & ledgers, offers, order lifecycle, stock, validation, role scoping, notifications, voice parsing, formatting, nav config, state serialisation) |
| `npm run build` | passed; 33 static pages; first-load JS 156 KB (landing) – 212 KB (heaviest screen route) |
| 3D chunk | separate lazily loaded chunks (≈190 KB gzip) fetched only on the voice page; not in any first-load total |
| axe-core (WCAG 2 A/AA, 2.1 AA, best-practice) | **22 pages, 0 violations**, 918 passed checks. First pass found 3 heading-order issues (card titles) — fixed and re-run clean. axe was run temporarily (`--no-save`) and is not a project dependency |
| Browser console | no errors on production build (`next start`) overview page |
| Responsive sweep | 33 routes × 6 widths, 0 overflows (after fixes) |
| Browser end-to-end (dev server) | salesman voice draft → order screen → placed (ORD-2484) → distributor confirm / pack / ready / assign / dispatch → delivery person records 9 of 10 + reason → invoice INV-2484 created from delivered quantities; retailer payment report; distributor offer creation → retailer ordered 13 and got 2 free |
| Invalid blocked mic | confirmed: clear error, no recording indicator, typing still works |

### Not verified / honest limitations
* **Live speech recognition and mic-level animation were not exercised**: the browser pane blocks the microphone. Parsing, error handling, the orb states and the fallback were tested; real audio was not. Needs a manual pass on Chrome/Edge/Safari and real phones.
* Reduced-motion and low-power fallbacks are implemented but the OS setting was not toggled in the test browser; the 3D listening/processing visuals were not captured on screen (idle was).
* 60 fps / frame-time was not profiled; no device testing; no screen-reader (VoiceOver/NVDA) pass beyond automated axe.
* The demo store is per browser tab and not durable. Role switching is not authentication.
* No GST/paise, credit limits, returns, partial refunds or multiple simultaneous offers per product.
* The Hindi/Hinglish parser is keyword-based (aliases + number words); phrasing outside the lexicon needs clarification. Units are not cross-checked against the product (“5 bag Maggi” is accepted).
* `npm audit`: PostCSS advisory bundled in Next 15 (see ARCHITECTURE.md); upgrade with the backend milestone.

## Earlier milestones (summary)
* Milestone 0: workspace inspected, planning documents written.
* Milestone 1: first role-based UI, honest voice preview, role-scoped sample data; later polish added settings, offers, review dialogs and a delivery discrepancy form. Those screens were all superseded by this sprint's implementations.

## Continuation — local voice agents (2026-11-29)

### Handoff claims checked

* This folder has **no `.git` directory**, so a Git branch/status or Claude's uncommitted diff could not be inspected. The existing files and tests were treated as the source of truth.
* `package.json` already included Vitest, typecheck and build scripts. Before edits, `npm test` passed **141 tests across 8 files**.
* Ollama is installed and running locally. `ollama list` verified `gemma3:4b`, `qwen3:4b` and `qwen2.5:7b`; `ollama ps` showed Qwen 3 4B had recently been used. The prior “Qwen 2.5 7B download in progress” claim has completed.
* Saved live benchmark output matches the reported Gemma result: held-out n=28, 100% tool selection, 96.4% grounded argument accuracy, 955 ms median / 1,386 ms p90. Qwen 3 saved output: 100% tool selection, 92.9% grounded argument accuracy. The benchmark was not repeated.
* Shruti ONNX, its cached Hindi model, Piper, and both Hindi/English Piper voice assets are installed. The local FastAPI voice service was already running on loopback. The Mac is an M5 with 16 GB memory (system report).

### Issues found

* The shared engine, role agents, Ollama adapter and STT/TTS API routes already existed, but `VoiceDesk` did not call them. It still used the old heuristic preview and browser speech hooks, so the advertised local agents were not reachable from the product UI.
* A real Gemma extraction smoke check selected `draft_add` but returned no order items, retailer or valid quantity fields for a clear request. That incomplete payload would have produced a needless clarification.
* Existing tests covered the four role engines, role permissions, confirmation gates, follow-up context and domain validation, but did not cover the omitted-model-payload recovery.

### Improvements implemented

* Reconnected the Voice Desk to `runTurn` and the shared server-side Ollama API; all four roles now receive their own configured tools in the same UI.
* Connected real local microphone capture, audio-level orb updates, local Shruti transcription, visible listening/transcribing/thinking/clarification/confirmation/execution/speaking/success/error states, spoken Piper responses, and explicit local/demo disclosures. Typed input uses the same engine. Browser Web Speech is no longer the Voice Desk path.
* Preserved Ollama-unavailable behavior: the deterministic parser runs and the UI labels it as a fallback. Tool selection is server-constrained by role; executor permissions and domain functions remain authoritative.
* Added deterministic field completion only when the rule parser independently agrees on the model's tool. Added a regression test for a multi-product salesman order where the model returns an empty argument object.
* Restored the optional auto-speak preference through local Piper, added polished response button styling and responsive agent layout, and documented local voice service startup/setup.
* Updated `VOICE_ARCHITECTURE.md` and `ARCHITECTURE.md` with the actual current pipeline, security boundary and manual startup command.

### Pages and flows inspected

* Opened the live `/salesman/voice` route at desktop and 390 px mobile widths. Checked the service indicators, local model response, order confirmation preview, read-only order query, and Piper “Hear response” control.
* The multi-product example now produces an explicit draft requiring confirmation, with deterministically computed quantities/free units/total. The read-only new-orders query returned a demo order. No business mutation was confirmed from the shared browser session.
* The other three agents were exercised by the existing independent distributor, retailer, delivery and safety test suites. The full navigation/page audit belongs to the prior UI milestone documented above; this continuation focused on voice and the role engines.

### Speech smoke check

* Shruti transcribed bundled English, Hindi and Hinglish WAV samples locally in 78–196 ms. Sample outputs included recognition mistakes (“cartons” as “curtains”, and a Hindi word rendered as “stop”); this is only a runtime smoke check and is not a quality benchmark.
* Piper generated Hindi and English WAV output. The Voice Desk successfully requested and played a spoken response.
* Browser microphone permission was not granted in this check, so live capture through the browser and a complete microphone→confirmed domain action→spoken response were **not** end-to-end verified.

### Verification

| Command/check | Result |
| --- | --- |
| `npm test` before changes | 141 passed |
| `npm test` after changes | **142 passed across 8 files** |
| `npm run typecheck` | passed (rerun sequentially after the build) |
| `npm run build` | passed; 33 static role/page routes plus API routes |
| Local Gemma API extraction | answered; one malformed/omitted argument case found and fixed with regression coverage |
| Browser local-model order flow | order draft + explicit confirmation preview shown; no submission from browser |
| Browser local-model read-only query | answered from demo records |
| Local Shruti samples | 3 language samples transcribed; quality errors noted above |
| Local Piper | Hindi and English generation succeeded; response playback reached speaking state |

### Remaining problems and next milestone

* Ask a tester to grant microphone permission for `http://localhost` in Chrome/Safari, speak a short Hindi, Hinglish and English order, inspect/edit the transcript/draft, confirm it, and listen to the Piper reply. Do not use real customer/financial data in the demo.
* Improve Hindi/Hinglish recognition and test with varied speakers, devices, background noise and true shop vocabulary. Current sample output contains material recognition errors.
* Add browser-level automated tests for audio capture/transcription failure, TTS failure and a complete confirmed agent turn.
* Move authorization and all mutations server-side before production. Add authentication, Supabase RLS, audit persistence, concurrency protection, financial/ledger policy, and production monitoring only in the planned backend milestone. The session demo store is not secure or durable.
* The route screen bundle is now 262 KB first-load for the heaviest role/page route (previously 213 KB before the agent integration); revisit code splitting before production.

## Voice experience refinement sprint (2026-11-29)

### Audit findings

* The shared agent path called Ollama even for common requests already understood by the deterministic parser, adding avoidable multi-second waits to ordinary reads and draft follow-ups.
* Existing timing instrumentation did not expose the full voice path in the UI. Shruti returns model inference time, while HTTP/app round-trip and captured-audio duration are separate measurements. The capture value is audio duration, not the user's time waiting to begin recording.
* Shruti ran locally and quickly on the bundled examples, but the sample output contained material errors in product, retailer, unit and quantity phrases. No reference transcripts exist, so these samples cannot support a WER or accuracy score.
* Piper worked. The server response previously did not expose its synthesis duration to the browser. A timing header was added; the already-running voice-service process was not restarted, so in-app TTS model timing has not yet been verified.
* A recognized spoken “yes” could otherwise be interpreted as confirmation. Since ASR can confuse short acknowledgements, recognized voice alone must not execute a pending order.

### Improvements implemented

* Added a deterministic fast path for high-confidence common read-only requests and draft edits. It still checks role-allowed tools. Mutations still go through role validation, existing domain functions and explicit confirmation.
* Added per-turn inference, parser/fallback, tool and engine timing metadata. The Voice Desk now shows capture duration, STT model/round-trip, model inference, rule parser, tool, total reply and available TTS model/round-trip measurements.
* Added stale-turn protection: a delayed extraction is discarded after role/session change, before tool execution.
* A speech-recognized confirmation now asks the user to tap the explicit confirmation action. Typed confirmation behavior remains available. Added retry/interruption, stop-speaking and duplicate-submission protections in the Voice Desk as recorded above.
* Added regression tests covering model-free common reads across all roles, follow-up draft edits, speech confirmation safety and stale role requests.
* Retained Shruti. Six bundled clips are not enough to compare ASR systems, and no alternative local engine was installed. No paid or remote AI service was added, and Supabase remains unconnected.

### Measured results and failures

* Before the read fast path, one live distributor query (“Aaj kitne naye orders aaye hain?”) took 4.03 s total with 3,837 ms Ollama inference. After the fast path, the same visible query reported 5 ms parser time and 10 ms total with no Ollama call. This is one observed request, not a benchmark claim. Other tested pre-optimization model requests measured 1.68–2.34 s inference. A salesman draft follow-up used deterministic resolution and completed in about 4 ms engine time.
* Six bundled WAVs (1.8–5.5 s audio) took 74–200 ms warm Shruti model time in auto mode. Errors included English “ten carton(s)” being rendered as “this carton” / “ten curtains” / “ten cottons”, Hindi words rendered as unrelated terms, and retailer/product name distortions. Forced English mode improved the two English examples, but the coverage is too small to establish an accuracy rate. No uncertain quantity is auto-corrected based on this evidence; ambiguous speech must be clarified/reviewed.
* Five warm local Piper generations per language gave 71 ms Hindi median and 61 ms English median. In-browser audio playback worked with 743 ms app round-trip. That running service process did not include the new generation-time response header, so an in-app Piper model time is still unverified until the service is restarted.
* Mic capture itself and a complete live mic → transcript → reviewed order → explicit confirmation → spoken response flow were not tested: browser mic permission was not granted. The displayed capture value is WAV duration, not a capture-start delay. No user-perceived capture latency or STT WER is claimed.

### Pages, roles and checks

* Browser verified the local Voice Desk for Distributor, Salesman, Retailer and Delivery in the preceding agent checks. The salesman order + “add five Fortune oil” follow-up updated the same pending draft without submission. Distributor, retailer and delivery queries resolved against demo records. This sprint rechecked the distributor fast path in the rendered app (5 ms parser, 10 ms total) and checked the mobile Voice Desk at 390 px in the prior UI pass.
* Existing role-agent tests exercised all four agents; this sprint added explicit tests for the role-scoped fast path and voice confirmation guard. No real order was submitted during the browser checks.

| Check | Result |
| --- | --- |
| `npm test` | **146 passed across 8 files** |
| `npm run typecheck` | passed, no TypeScript errors |
| `npm run build` | passed; 33 static role/page routes plus dynamic detail and API routes; heaviest role/page first load 264 KB |
| Browser distributor fast-path query | 5 ms rule parser; 10 ms total; model skipped |
| Shruti sample timings | 74–200 ms warm inference, six unlabeled WAVs; qualitative errors documented, no WER |
| Piper local sample | 71 ms Hindi / 61 ms English median direct generation; 743 ms app round-trip; service-header timing pending restart |

### Remaining problems and recommended next milestone

* Run a consented mic test in target browsers and real shop conditions. Build a labeled Hindi/Hinglish/English set with product, retailer, quantity, unit and currency ground truth. Compare a local candidate only against the same dataset and hardware before considering replacement.
* Restart the local voice service via `services/voice/run.sh` to make the new TTS model-time header visible in-browser. Do not stop the unknown existing process from automation; restart it from its own terminal.
* Expand live latency sampling over a repeatable set of utterances and separate time-to-first-response from complete TTS playback; present percentile values only after enough controlled runs.
* Add browser-level tests for mic permission denial, recorder retry, STT/TTS failures, interruption and the full explicit-confirmation path.
* The deterministic parser still has limited language coverage. Product/unit ambiguity should result in clarification, and financial/quantity fields must never be “corrected” from language-model confidence alone.
* Next milestone: audio-permission and labeled speech evaluation, then finalize voice pipeline contracts/monitoring before backend work. Keep all business execution in the validated domain functions; Supabase/auth/RLS remain a separate milestone.

## Backend foundation implementation (2026-11-29)

### Repository audit

* `ARCHITECTURE.md` described a pure `lib/domain/actions.ts` state-transition layer and a browser `DemoProvider`. The demo provider hydrates and persists `DemoState` in `sessionStorage`; a role URL/context is selected by the visitor. This is not authentication, persistent storage or an authorization boundary.
* There was no Supabase client, email/password auth, membership model, server-side protected business route or SQL migration. The existing agent engine obtains a client-side demo role and uses existing validated demo actions. It must not be treated as the source of tenant/role truth.
* `placeOrder` only creates a `placed` in-memory order after checking demo stock. Demo `dispatchOrder` checks stock and deducts it at dispatch. The demo has no stock reservations and cannot protect concurrent requests; it remains unchanged and isolated from the new database design.
* Existing Vitest coverage was retained. `package.json` had no Supabase dependencies; the official `@supabase/ssr` and `@supabase/supabase-js` packages were added. No project URL, anon key, service-role key or live database credentials were present.

### Foundation added

* Added optional, validated `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` configuration in `.env.example`; no service-role variable or privileged client exists. Browser and server clients use Supabase SSR cookie handling and typed `Database` definitions.
* Added `/sign-in`, `/sign-up`, `/auth/callback`, protected `/workspace`, a protected `GET /api/backend/session`, and a protected `POST /api/backend/orders/confirm`. Email signup creates an Auth profile only; the browser cannot choose a tenant or role. Server endpoints call `auth.getUser()` and load membership from PostgreSQL. Supabase memberships are read-only to clients and manually provisioned in a trusted admin context.
* Added `OrderRepository` contract and an RPC adapter without replacing `DemoProvider` or wiring existing order screens to Supabase. The current public UI is still explicitly a demo; protected backend routes are a separate scaffold.
* Added two versioned migrations for all nine requested core tables, composite tenant foreign keys, check constraints, indexes, UUID defaults, timestamps, one database-generated starter distributor, deny-by-default table RLS, role-scoped reads, and private policy helpers.
* Added atomic PostgreSQL RPCs for order confirmation, stage advancement, delivery assignment, dispatch and cancellation. Confirmation accepts only product IDs and whole quantities, reads the server product price, locks inventory in stable order, checks available stock, then creates confirmed order/items, reserves units and records a movement in one transaction. Dispatch deducts physical stock and releases reservations; cancellation releases reservations and preserves history. Direct client writes are revoked.
* Added pgTAP transaction/security tests and a two-session concurrency script. These are committed as runnable tests but have **not** passed against a database.
* Added `SUPABASE_SETUP.md`, updated `ARCHITECTURE.md` and replaced the planned-only `DATABASE_SCHEMA.md` with implemented boundaries and explicit out-of-scope work.

### Verification performed

| Check | Result |
| --- | --- |
| `npm test` | **154 passed across 10 files**; includes env-validation and static migration-contract assertions, not live PostgreSQL execution |
| `npm run typecheck` | passed |
| `npm run build` | passed; 36 static routes/pages and API routes built; role route 264 KB reported first load; auth routes 250 KB; middleware bundle 119 KB |
| `bash -n supabase/tests/concurrency/confirm-order.sh` | passed |
| `supabase test db` | **not run**: local PostgreSQL at `127.0.0.1:54322` refused connection; Supabase CLI says Docker must be running |
| Browser | rendered `/sign-in` and `/workspace` unconfigured fallback inspected; no signup/login was attempted because no Supabase credentials are configured |

The final automated rerun passed. No migration was applied. No live Supabase connection or successful database integration test is claimed.

### Remaining problems and recommended next milestone

* Start Docker, run `supabase start`, apply migrations, then run `supabase test db` and `supabase/tests/concurrency/confirm-order.sh` against a disposable local database. Review and fix any PostgreSQL/runtime findings before applying to a real project.
* Configure a real Supabase project, email provider/confirmation settings and redirect URLs; provision the first distributor membership using trusted SQL. No credentials are stored here.
* There is no membership invite/admin UI, stock adjustment RPC, delivery actuals, invoice/payment/scheme schema, or automated product/retailer provisioning. The protected order endpoint is not yet called by the existing workflows.
* Existing demo routes remain public and use the fictional session store. Before production business use, migrate each workflow to server-side repository commands and protect it with `auth.getUser`, membership-derived roles, and RLS.
* The latest build reports a 119 KB middleware bundle. Measure auth refresh latency and bundle impact before production deployment.
* Recommended next milestone: execute and harden the PostgreSQL/RLS transaction tests locally, then configure credentials and integrate one narrow authenticated order-confirmation vertical slice while the remaining UI stays on the demo adapter.

## Local PostgreSQL hackathon backend (2026-11-29)

### Audit and reuse decisions

* Kept `DemoProvider`, current domain actions, UI pages, four-role voice engine and every existing Supabase client, route, migration and adapter.
* Reused the tenant-scoped PostgreSQL tables, composite foreign keys, checks/indexes, role-scoped RLS predicates, transactional order functions and `OrderRepository` contract. The Supabase migration family remains in `supabase/migrations/`; the local database has its own adapted migration directory so the two identity providers never share one database.
* Supabase-specific parts were Auth `auth.users`, JWT-backed `auth.uid()`, Supabase SSR cookies/middleware and PostgREST RPC calls. Local mode substitutes database `users`/`sessions`, server-side scrypt verification, random opaque HttpOnly sessions, a Node `pg` pool and a transaction-local `auth.uid()` compatibility function. RLS remains as defense in depth, while the server-validated session is the authority.
* Prisma was not added: the existing SQL migrations, checked PostgreSQL functions and repository abstraction already provide typed server boundaries without a second schema/model system.

### Implemented

* Added `local-db/migrations/0001_core_schema.sql` through `0003_order_idempotency.sql`, a role bootstrap file and transactional, repeatable migration runner. The adapted core replaces `auth.users` with local `users`/`sessions`, but retains the nine tenant-scoped business tables and core inventory/order transactions.
* Added `pg` with server-only environment/pool modules. Added local account registration, scrypt password hashing, generic sign-in failure, hashed 14-day opaque sessions, session revocation, same-origin checks, and HttpOnly/SameSite cookies. Signup never accepts a role and creates no membership.
* Added a local PostgreSQL `OrderRepository` adapter, protected local order-confirmation route and local session/auth endpoints. The local `sutr_app` role is a non-superuser and cannot directly write memberships or inventory/order/ledger tables; mutation functions validate role, tenant and retailer scope.
* Made the existing sign-in/sign-up/workspace/sign-out flow provider-selectable with `NEXT_PUBLIC_AUTH_MODE=local|supabase`. The role-demo landing page and `DemoProvider` stay functional. The local backend is not connected to existing order, inventory, delivery, billing, payment or scheme workflows.
* Added [LOCAL_DATABASE_SETUP.md](LOCAL_DATABASE_SETUP.md), expanded schema/architecture/setup documentation, and `.env.example`. Added `.gitignore` rules for local secrets and generated output.

### PostgreSQL verification

* The machine had Docker Desktop and Supabase CLI but no native `psql`/Homebrew PostgreSQL service. Used the already-running local Postgres 15 container for testing; created a separate disposable `sutr_native` database, preserving the existing local Supabase test database and the unrelated project on its own ports. No Homebrew service or hosted Supabase project was installed/configured.
* Applied all three native migrations with the new Node `pg` migration runner; reran it and confirmed it was a no-op. Live catalog inspection reported 9/9 business tables with RLS, 21 foreign keys, 29 check constraints, 39 indexes, and 3 recorded migrations. `sutr_app` connected as a non-superuser.
* `npm run test:postgres` against `sutr_native`: **5 integration tests passed**. They exercise local HTTP signup/signin/session/signout and role-smuggling rejection; scrypt-only password storage; all four role row scopes; retailer and foreign-tenant boundaries; membership/business-table write denial; schema catalog expectations and cross-tenant FK rejection; order confirmation and idempotency (including concurrent identical submissions); invalid/insufficient quantities; cancellation with order history retained; dispatch and inventory reconciliation; and two different concurrent requests competing for one remaining unit.
* Preserved Supabase database path: `supabase test db` passed **41 pgTAP assertions** against the isolated local Supabase PostgreSQL database; `supabase db lint` reported no schema errors; the separate two-session oversell script passed. These results are local PostgreSQL results, not a hosted-project or production validation.

### Application verification

| Check | Result |
| --- | --- |
| `npm test` | **155 passed, 5 PostgreSQL integration tests skipped** unless their required database URLs are provided |
| `npm run test:postgres` | **5 passed** against the disposable local `sutr_native` PostgreSQL database |
| `npm run typecheck` | passed |
| `npm run build` | passed; 36 static role/page routes plus local and preserved Supabase API routes built |
| `npm run db:migrate` rerun | passed; no migrations reapplied |

The PostgreSQL route and auth handlers were exercised directly in the integration suite. A manual browser sign-up/sign-in pass and a native Homebrew PostgreSQL run were not performed. The voice engine and speech integrations were not changed.

### Remaining limitations and risks

* Email verification/recovery, login throttling, administrator membership screens, deployment HTTPS/secrets/monitoring and an internet-facing security review remain absent. Local signup marks email verified because the private MVP has no mail server; keep this mode bound to the laptop.
* Invoices and payments are not part of the SQL schema. Therefore verified-payment authorization, invoice privacy and delivery payment/invoice write denial cannot be proven or represented in PostgreSQL. The demo versions of those workflows remain in `DemoProvider`.
* Retailer/product/inventory setup, delivery actual quantities, stock adjustments/returns and remaining frontend mutations are not connected to PostgreSQL. Local order confirmation is a narrow server endpoint only.
* The local `auth.uid()` bridge trusts the application server's transaction-local user ID. Keep `DATABASE_URL` private, use only the restricted application role, and never expose raw database access to browser code. Database/admin provisioning credentials remain manual.
* The Homebrew PostgreSQL install/start instructions in [LOCAL_DATABASE_SETUP.md](LOCAL_DATABASE_SETUP.md) are documented but unverified on this Mac; the actual integration runtime used PostgreSQL 15 in the existing local Docker stack.

### Recommended next milestone

Finish the missing delivery actuals, invoice and payment schema/functions, then integrate one authenticated workflow at a time behind the existing repository boundary. Start with catalog/provisioning and role-scoped order reads; keep demo workflows selectable until each PostgreSQL path has real integration and browser coverage.

## Persistent order workflow completion (2026-11-29)

### Implemented and verified

* Added an opt-in PostgreSQL data mode (`NEXT_PUBLIC_DATA_MODE=postgres`); demo remains the default. PostgreSQL mode uses only authenticated database records and shows explicit disconnected states for unsupported workflows rather than falling back to demo data.
* Connected the salesman order-entry screen to the authenticated local PostgreSQL catalogue and assigned retailer list. The review step confirms through the existing `OrderRepository`/transactional PostgreSQL function; server pricing, retailer assignment, availability, and stock reservation remain validated by that function. A stable request UUID is retained on failed retries, and successful confirmation is shown only after the server returns an order ID.
* Added role-scoped PostgreSQL order, retailer, inventory, and catalogue reads. Distributor order book reads the same persisted orders. DemoProvider, the original Supabase implementation, and unsupported demo workflows remain present.
* Extended the live PostgreSQL integration test to sign in the salesman through `/api/local/auth/sign-in`, carry the returned session cookie into the catalogue/retailer requests and confirmation, retry the same request key, then read the order through the distributor endpoint. It asserts the retailer, product, confirmed status, server-priced line, total, one idempotency row, and the exact reserved quantity. Existing live cases also assert role/tenant/retailer isolation, cancellation/history, dispatch/reconciliation, insufficient stock and concurrency.

### Verification for this completion

| Check | Result |
| --- | --- |
| `npm run test:postgres` | **6 passed against the existing Docker PostgreSQL `sutr_native` database on port 54332**; temporary fixtures are cleaned up. No database reset was performed. |
| `npm test` | **200 passed, 6 PostgreSQL integration tests skipped** (the live suite is separate and was run above). |
| `npm run typecheck` | passed when run after build completed. An initial parallel run raced Next's generated `.next/types`; rerunning sequentially passed. |
| `npm run build` | passed; Next generated all 36 static pages plus the protected local API routes. |
| Browser walkthrough | Not performed. The actual auth/data/confirmation/distributor handlers were exercised against PostgreSQL; no browser session with provisioned persistent demo credentials was set up. |

### Environment and remaining limitations

* The existing `supabase_db_sutr-local` container was running and exposed port 54332. The separate `creator-clash` database on 54322 was left untouched. Homebrew is installed, but native PostgreSQL availability/service setup was not verified and is not needed for this Docker-backed integration run.
* This workspace has no `.git` directory. `git status` and `git diff` therefore cannot report the prior session's changes; the core workflow files and docs were reviewed directly without resetting or overwriting them.
* A local database still needs administrator-provisioned memberships, retailers, products and inventory before a person can use the UI. There is no product/retailer seed or admin screen. The integration test creates and removes isolated fixtures; it does not leave login credentials or business records behind.
* The full set of delivery, voice business mutations, invoices, payments, schemes and other existing screens still use DemoProvider only in demo mode; they are explicitly disconnected in PostgreSQL mode. No automatic source mixing occurs.

### Run commands

For a local Homebrew database, follow [LOCAL_DATABASE_SETUP.md](LOCAL_DATABASE_SETUP.md), configure `DATABASE_URL` in `.env.local`, apply migrations with `npm run db:migrate`, provision a distributor membership and initial catalogue/inventory, then run `npm run dev`. Leave `NEXT_PUBLIC_DATA_MODE=demo` for the default demo or set it to `postgres` and restart Next.js for the persistent workflow. Run `npm test`, `npm run typecheck`, `npm run build`, and the live suite with both `DATABASE_URL` and `LOCAL_ADMIN_DATABASE_URL` set before `npm run test:postgres`.

## Voice Agent 2.0 — persistent salesman order slice (2026-11-29)

### Audit assessment

* Existing shared agent engine already supports all four demo roles, Hindi/Hinglish/English intent extraction, entity grounding, retailer/product clarification, draft follow-ups, edit/cancel, explicit confirmation, local Ollama, Shruti/Whisper STT, Piper TTS and per-stage timing.
* The core break was the data boundary: `useVoiceAgent` read and mutated `DemoProvider`; PostgreSQL mode showed the voice route as disconnected. Reusing the old voice component unchanged would have made a successful message refer to a demo order.
* The existing Postgres API has an authenticated, role/tenant/retailer-checked order confirmation route and an atomic, idempotent transaction. It was reused; no LLM-to-DB path or duplicate order business logic was added.
* The previous live model benchmark covered only 28 held-out intents. Live microphone capture and human-speaker speech quality had not been measured.

### Implemented

* Added a PostgreSQL-backed Salesman Voice Desk path. It loads only the signed-in user's server-scoped catalogue and assigned retailers, and reuses the shared agent for grounded order draft creation, clarification, and edits. Draft state is kept in memory and is scoped/cleared by role and authenticated user; it is not persisted as a database order.
* Narrowed tool selection for this mode and enforced that subset again in the engine. Unsupported order-history, finance, inventory mutation, delivery, and scheme tools do not read demo data or claim completion.
* A tap or typed confirmation sends only retailer/product IDs, quantities, distributor ID and a stable request UUID to `/api/local/orders/confirm`. The endpoint validates the actual HttpOnly session and delegates to the existing transactional repository. Speech-recognized “yes” never confirms. A successful response is reported/spoken only after PostgreSQL returns the order ID; a retry after an ambiguous network response reuses the same idempotency key.
* Added regressions for supported draft follow-ups and explicit refusal of a role-allowed but PostgreSQL-unconnected tool. Preserved the demo VoiceDesk and data mode.

### Verification actually run

| Check | Result |
| --- | --- |
| `npm test` | **202 passed, 6 PostgreSQL tests skipped** in the normal offline suite |
| `npm run typecheck` | passed |
| `npm run build` | passed; all 36 static pages plus protected local API routes built (role/page first-load JS 276 KB) |
| `npm run test:postgres` | **6 passed** against the existing Docker `sutr_native` DB on port 54332; exercised sign-in, scoped reads, order confirmation, same-key retry, distributor visibility, reservation, and four-role/tenant isolation. No reset performed. |
| `npm run test:live` | **8 tests passed** using running local Gemma 3 4B, Shruti/Whisper and Piper. The audio pipeline used six bundled synthetic macOS-voice WAVs, not human speakers. |
| Live intent benchmark | **103 transcript commands**: 30 prompt-seen (100% tool/expected-field match), 73 held-out (93.2% tool selection, 90.4% tool+expected labeled fields after grounding; 89.0% before grounding); Gemma model call median 1,022 ms, p90 1,500 ms. This is not full argument accuracy or end-to-end task success. Raw output is `tests/live/results/gemma3_4b.json`. |

Seven held-out failures remain: ambiguous “new orders today” filters; retailer last-order vs order-list intent; Devanagari previous-order detail vs repeat-order intent; delivery-detail/list confusion; and a delivery-role balance request mapped to a delivery tool. The overall benchmark covers intent extraction, not transaction correctness or end-to-end success. Those rules are separately covered by domain and live PostgreSQL integration tests.

### Not verified / next milestone

* The persistent Voice Desk was not manually walked through in a browser with provisioned database fixtures. The actual auth/catalogue/order/distributor API handlers pass the live PostgreSQL integration suite, but this is not evidence of a browser click-through.
* Real microphone-to-PostgreSQL operation was not tested. The browser automation microphone is unavailable here; the live pipeline test transcribed synthetic audio and confirmed only against the demo domain. Human speech recognition accuracy/WER remains unknown.
* Distributor, retailer and delivery voice operations, plus PostgreSQL invoices/payments/schemes and delivery writes, remain unsupported. Unsupported operations are labeled and cannot fall back to demo records.
* Recommended next: manually walk the PostgreSQL Salesman Voice Desk with a provisioned fixture account, then fix the identified extraction cases and test a human-approved microphone → transcript review → database confirmation → distributor order book path. Do not claim all-role persistent voice until each role has its own server-backed tools and tests.

# Voice Agent 3.5 — reliability and retailer/delivery expansion (2026-11-30)

### Audit and failure findings

* Reviewed `VoiceDesk.tsx`, the shared engine/rules/executor, Ollama adapter, Shruti/Piper service endpoints, PostgreSQL distribution/order routes, migrations, current voice capability docs, unit tests, PostgreSQL integration tests and the 161-case `gemma3_4b.json` baseline. The workspace has no `.git` directory, so a Git diff/status comparison was unavailable; existing project files were inspected directly.
* Reran the same 161 model commands. Held-out tool selection stayed at **88.55%** and expected-field accuracy after grounding stayed at **84.73%** (raw **83.21%**). Latest median/p90 model latency measured **1,053/1,689 ms**, compared with **1,090/1,685 ms** before. No material speedup or score improvement is claimed.
* Saved each benchmark row's role, expected tool/fields, raw/grounded arguments, executor message and status. Added the separate schema-shape metric without replacing the strict expected-field metric. Wrote the per-case classification and executor-probe analysis in [VOICE_BENCHMARK_TRIAGE.md](VOICE_BENCHMARK_TRIAGE.md).
* Root causes include raw model misrouting of previous-order detail into repeat-order drafting, “open order” to draft-clear, Hindi delivery list phrasing to a detail lookup, missing/sign-shifted fields, and role-forbidden requests being mislabeled as otherwise allowed operations. Some benchmark expectations are semantically invalid/outdated: `100000` stock removal must error against the fixture; `get_delivery` and `delivery_show` return equivalent detail; “new orders today” cannot fit the existing one-filter field; draft-specific “cancel” expectations conflict with the explicit draft context; and retailer new-order intent is now a supported action.

### Improvements implemented

* Reordered deterministic intent resolution so a question about the previous order's contents reads order detail rather than creating a repeat-order draft. Added coverage for Hindi previous-order questions, Hindi daily delivery list phrasing, and over-stock order quantities.
* Retailer PostgreSQL Voice Desk uses authenticated catalogue and available-to-promise reads, price search, own order history/status, transient order drafts and the existing confirmation transaction. Scope comes from authenticated retailer membership; RLS limits retailer/inventory/order reads. Physical on-hand, reserved stock and reorder levels are hidden from retailers.
* Delivery PostgreSQL Voice Desk exposes assigned-delivery list/detail reads only and suppresses subtotal/line prices. No delivery actuals/discrepancies/notes/completion were added: current schema lacks the corresponding persistent records and transactional function. Those operations remain refused in PostgreSQL mode.
* Applied additive `0005_retailer_inventory_read.sql` against the existing local database without resetting it. Demo mode remains the default; PostgreSQL mode does not merge DemoProvider data.

### Pages and services inspected

* Reviewed the PostgreSQL Voice Desk component, role-specific tool sets, distribution API query/RLS boundaries and shared order executor. No full browser click-through was performed during this sprint.
* Confirmed local Ollama exposes `gemma3:4b`; voice health reported Shruti ONNX, Whisper turbo and Piper voices available.

### Verification executed

| Check | Result |
| --- | --- |
| `npm test` | **217 passed, 7 skipped** (the 7 PostgreSQL tests skip in the ordinary suite). |
| `npm run test:postgres` | **7/7 passed** against the existing local PostgreSQL on port 54332 after migration 0005. No reset performed. |
| `npm run test:live` | **8/8 passed** against installed local Gemma/Shruti/Piper services. Includes the same 161-command model benchmark and six bundled synthetic-audio clips, not human microphone speech. |
| `npm run typecheck` | passed. |
| `npm run build` | passed; 36 static role/page routes and protected API routes compiled. |

### Remaining limitations and next milestone

* The raw model score remains 88.55% tool / 84.73% strict grounded expected fields on held-out text commands. Several false or underspecified benchmark expectations remain documented rather than altered to improve score.
* Direct executor probes are **9/12** and clarification probes **9/10**; one status expectation is wrong due to stock bounds. Production `runTurn` includes deterministic grounding/role checks and is separately covered by regression tests; the direct probe score is not end-to-end task success.
* No human microphone-to-PostgreSQL walkthrough occurred. The live speech suite uses synthetic clips. Accuracy/WER on human Hindi/Hinglish/English speech remains unmeasured.
* Delivery assignments/details work in PostgreSQL mode, but start/complete, delivered quantity, missing/damaged/refused records and invoice reconciliation need a dedicated schema migration and atomic functions before enabling writes. Invoices, payments and schemes remain absent.
* Recommended next milestone: build delivery execution schema/RPCs with discrepancy stock and invoice rules, then browser-test retailer and delivery workflows with provisioned local users; retain explicit confirmation and idempotency for order writes.

## Voice Agent 3.0 capability expansion (2026-11-30)

### Audit and capability coverage

* Audited the shared agent tools, role configurations, executor/schema, prompt, PostgreSQL read route and repositories, migrations, and existing live benchmark. Existing names such as `get_stock`, `list_orders`, `search_retailers`, `adjust_stock` and the salesman draft tools were reusable; no duplicate LLM tool names were added.
* Added [VOICE_CAPABILITY_MATRIX.md](VOICE_CAPABILITY_MATRIX.md), separating demo-only features, database-backed reads/writes, role access and known limits. PostgreSQL voice now offers distributor catalogue/inventory/retailer/order reads and confirmed stock adjustments; salesman catalogue/order reads and transient draft editing; and confirmed, idempotent salesman order persistence with transactional reservation. Retailer and delivery voice operations, invoices, payments and schemes remain disconnected from PostgreSQL.
* Added local PostgreSQL migration `0004_distributor_stock_adjustment.sql`, a distributor-only `adjust_inventory_stock` RPC, `InventoryRepository`/PostgreSQL adapter and `/api/local/inventory/adjust`. The operation validates tenant, role, delta and reason; serializes concurrent adjustments; rejects changes below reservations; writes one audit movement; and makes same-request retries idempotent. The migration was applied without resetting the existing database.
* Added DB-scoped distributor voice workspace support. Product/retailer/order rows are loaded using the signed-in user's tenant context, and unsupported operations do not fall back to demo state. Distributor stock answers now say physical on-hand, reserved and available quantities separately.
* Improved deterministic sales conversation handling: “Isme 5 aur add karo” resolves only for a single-line draft and asks which product when multiple lines make the reference ambiguous; “Nahi, 10 ki jagah 15” corrects a single-line draft; “Total kitna hua?” reads back the current draft total. Added regression tests.

### Benchmark and verification

* Expanded `tests/live/llm.live.ts` from 103 to **161** multilingual commands spanning all four roles, with held-out follow-ups, corrections, ambiguity, invalid quantities, unknown entities, cancellation and role-boundary requests. The benchmark now reports held-out/prompt-seen tool and labeled-argument accuracy, clarification probes, executor outcome probes and model-call latency.
* `npm run test:live` — **8/8 tests passed** against the local live stack. Local Gemma 3 4B: 131 held-out commands, **88.5% tool selection**, **84.7% tool plus expected-field match after grounding** (83.2% raw), and 30 prompt-seen commands at 100%. Model-call latency: **1,090 ms median / 1,685 ms p90**. Executor outcome probes: **9/12 passed**, including **9/10 clarification probes**. Results and failures are in `tests/live/results/gemma3_4b.json`.
* The six speech-pipeline cases passed using synthetic macOS-voice audio (not a human speaker). One measured sample reported 661 ms STT and 570 ms TTS; these are component timings, not total voice-to-database latency or accuracy/WER. No human microphone-to-PostgreSQL walkthrough was performed in this task.
* `npm test` — **207 passed, 7 skipped** (PostgreSQL tests skip in the normal offline suite). `npm run typecheck` passed.
* `npm run test:postgres` — **7/7 passed** against the existing local PostgreSQL on port 54332, without reset. Covered migration/catalogue assertions, password/session and same-origin auth, four-role and tenant-scoped visibility, salesman catalogue → retailer order → distributor order book, transactional reservation/idempotence/concurrency, and distributor-only audited adjustment including retry and reservation bounds.
* `npm run build` — **passed** in an isolated temporary copy after allowing the existing `next/font` Google Fonts fetch. The active dev server caches were not touched. All 36 static pages and API routes compiled, including `/api/local/inventory/adjust`.

### Remaining issues and next milestone

* Held-out extraction still misses examples such as “new orders today,” retailer previous-order detail versus repeat intent, delivery detail/list confusion, and some role-boundary commands. All held-out failure cases are saved in the JSON result; the model score is a measured limitation, not hidden behind the 100% few-shot set.
* PostgreSQL distributor order reads load at most 200 recent orders. Persistent retailer/delivery operations and financial records remain absent. Drafts remain transient until submit; retailer/delivery accounts do not have PostgreSQL Voice Desk access.
* The synthetic voice suite does not establish human speech accuracy, WER, real-microphone reliability or model/audio-to-PostgreSQL end-to-end success. The database API workflow passed in integration tests, but it does not call the live microphone or Ollama. A person should run the provided live mic workflow with provisioned accounts before presenting that claim.
* Recommended next milestone: improve held-out intent/clarification results with targeted regression cases, then add a browser walkthrough for distributor inventory adjustment and salesman draft → confirmation → persisted order, without widening unsupported roles or financial features until their database models and authorization tests exist.

## Multilingual voice agents — environment, evaluation and integration (2026-11-29, this session)

### What I found first
* The Mac (M5, 16 GB, macOS 27.0.1, 296 GB free, Homebrew present) had **no** Ollama, speech model or TTS. Apple system voices (Lekha hi-IN; Rishi/Aman/Tara en-IN) exist.
* While my session was paused, **another session worked in this repository** on the same voice stack (engine hardening: deterministic fast path, per-turn timings, stale-role guard, “speech yes cannot confirm”; a Voice Desk wired to the engine; Piper timing header; tests; docs). On resuming I wrote a new `VoiceDesk.tsx`/`useVoiceAgent.ts` **without noticing and replaced that session’s Voice Desk file**; there is no git history to restore it. I rebuilt its documented behaviours on top of the engine hooks it had left (timings line, tap-to-confirm, role guard, stop-speaking, engine status, disclosures). Any other UI details that session added (for example its retry affordance and button styling) may be missing and should be checked.

### Installed and evaluated (all local, no API keys)
Ollama 0.40.19 (Homebrew) with **gemma3:4b** (selected); Shruti ONNX; Piper with `hi_IN-priyamvada-medium` and `en_US-lessac-medium`; whisper.cpp 1.9.6 with `ggml-large-v3-turbo-q5_0`. Comparison models (qwen3.5:4b, qwen3:4b, qwen2.5:7b) were downloaded, benchmarked and then **removed**. Numbers, sizes and memory are in VOICE_ARCHITECTURE.md and LOCAL_AI_SETUP.md. “Maya Transcribe” could not be found (closest: Microsoft’s paid cloud MAI-Transcribe, excluded).

### Built in this session
* Shared engine pieces: Devanagari/Roman transliteration and phonetic matching, Hindi/English number & amount parsing, unit synonyms, entity resolution with aliases and ambiguity handling, the tool executor with per-role permissions, verification after every write, trilingual reply templates and Hindi number-to-words for speech, the rule parser (labelled fallback and grounding source), the Ollama adapter and prompt, the API routes, `useVoiceAgent`, recorder/WAV, engine selection, `AgentProvider` (per-role sessions), the Voice Desk, orb phases, Settings (engines, mute, voice-confirm, language).
* Voice service: Shruti + Piper (+ optional Whisper turbo through `whisper-server`), loopback-only, health endpoint, timing headers.
* Policy decisions: browser speech is **opt-in only** (it can upload audio); a spoken “yes” does not confirm unless enabled in Settings; unknown pack words (“carton” for a tin) are adopted with a spoken note, specific contradictions (“bag” Maggi) ask.

### Verification (actually run)
| Check | Result |
| --- | --- |
| `npm run typecheck` | passed |
| `npm test` | **200 tests passed**, 6 skipped (the Postgres integration file from the backend track, which needs a database) |
| `npm run build` | passed (36 static pages + API routes) |
| `npm run test:live` (real Ollama + speech service) | LLM benchmark and audio pipeline passed: gemma3:4b held-out **tool 100 %, args 96 % (grounded)**, median ≈ 1.0 s; 6 synthetic-audio clips → Shruti → Gemma/rules → agent → confirm → domain all behaved correctly (3 asked clarifying questions caused by ASR errors, as designed) |
| Browser (dev server) | retailer typed turn → local model/rules → Confirm tap → real demo order ORD-2484 → Piper spoken reply; delivery scenario on 390 px (9 of 10 delivered, invoice ₹9,380 from delivered quantities); orb/“Speaking”/Stop verified |
| axe-core | 0 violations on the voice and settings pages of all four roles (one earlier finding was a mid-animation capture, clean when re-run after the page settled); no horizontal overflow at 360/390/768/1440 px |

### Not verified / still manual
* **No human has spoken into a microphone.** The testing browser blocks the microphone, so live capture, silence auto-stop and the mic-level animation are untested in a browser. Please follow LOCAL_AI_SETUP.md (“Try it”).
* Accuracy of Shruti vs Whisper on real shopkeeper speech is unmeasured (six synthetic clips, no reference transcripts). Piper’s Hindi voice quality is unjudged (I cannot listen).
* Safari/iOS, many-user load and production security are untested.
