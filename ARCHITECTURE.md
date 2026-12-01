# Architecture

## Stack
Next.js 15 (App Router) · React 19 · TypeScript (strict) · plain CSS with design tokens · `motion` (via `LazyMotion`) · lazy `three` voice orb · `lucide-react` · Node `pg` · Supabase SSR compatibility adapter · Vitest. Local Ollama remains the only LLM adapter; no paid AI APIs. The hackathon backend mode is local PostgreSQL (`NEXT_PUBLIC_AUTH_MODE=local`); Supabase code remains available as a separate optional mode.

## Folder map
```
app/
  layout.tsx                 fonts (next/font), <Providers>
  page.tsx                   landing: choose a demo role
  [role]/layout.tsx          validates the role, wraps AppShell
  [role]/template.tsx        page-enter animation
  [role]/[page]/page.tsx     all menu screens (dynamicParams=false → real 404s)
  [role]/orders/[orderId]    order detail (journey, actions, delivery recorder, billing)
  [role]/invoices/[invoiceId] invoice document
  sign-in/ sign-up/            email/password auth pages
  auth/callback/route.ts       email confirmation/session exchange
  workspace/page.tsx           protected server-rendered membership view
  api/backend/                 optional Supabase session and order command scaffold
  api/local/                   local password/session and order command endpoints
components/
  shell/    Sidebar, Topbar, TabBar, AppShell, CursorHalo, RoleContext
  ui/       Button, Dialog, Popover, Toast, Field/Stepper, Tabs, Badge, Skeleton, EmptyState,
            OrderProgress, AnimatedNumber, Magnetic, Logo, Layout (Page/Panel/Metric)
  pages/    Overview (4 roles), OrdersPage, OrderDetail, DeliveryRecorder, DeliveriesPage,
            OrderBuilder, InventoryPage, RetailersPage, BillingPages (invoices+payments),
            SchemesPages (schemes+offers), SettingsPage, LandingPage, DistributionFlow
  voice/    VoiceDesk, VoiceOrb (CSS fallback + lazy 3D), VoiceOrbScene (three.js)
lib/
  domain/   types, pricing, invoice (ledger), actions (state transitions), seed, selectors
  supabase/ typed database schema, env validation, browser/server SSR clients
  localdb/    server-only PostgreSQL pool/config
  local-auth/ scrypt passwords, hashed opaque sessions, trusted request identity
  persistence/ OrderRepository contract, Supabase RPC and local PostgreSQL adapters
  voice/    intent (parser), lexicon, useSpeechRecognition, useMicLevel, useSpeaker
  store/    DemoProvider (session store)
  format.ts, motion.ts, nav.ts, personas.ts
styles/     tokens · base · shell · ui · pages · voice · landing
supabase/   preserved Supabase migrations, pgTAP and concurrency tests
local-db/   native PostgreSQL adaptations, role bootstrap and migration runner
tests/      domain, voice, app, backend migration contract (Vitest)
```

## Data boundary (demo adapter)
All business logic is **pure functions over a typed `DemoState`** in `lib/domain` (`placeOrder`, `advanceOrder`, `assignDelivery`, `dispatchOrder`, `recordDelivery`, `recordPayment`, `verifyPayment`, `adjustStock`, `createScheme`…). Each returns `{ ok: true, state } | { ok: false, error }`; the UI never mutates state directly.

`DemoProvider` remains selectable from the landing page and active for demo workflows: it holds state in React and mirrors it to `sessionStorage` (versioned key). It is **session-only, single-user and not durable**; Settings → Reset restores fictional seed data. Local PostgreSQL mode now reads the authenticated catalogue, inventory, assigned retailers and order book, and supports salesman order entry from both the form and Voice Desk. The Voice Desk uses the shared agent to draft/edit against PostgreSQL-scoped records; a clear user confirmation calls the protected transactional order endpoint. Other voice tools and delivery, invoice, payment and scheme workflows remain unavailable in PostgreSQL mode. `OrderRepository` has both a Supabase RPC adapter and a `pg` adapter; neither performs separate browser-side stock/order writes.

## Local PostgreSQL backend and Supabase compatibility

`local-db/migrations/` contains local PostgreSQL adaptations of the preserved Supabase schema. Nine tenant-owned business tables remain: `distributors`, `profiles`, `memberships`, `retailers`, `products`, `inventory`, `stock_movements`, `orders` and `order_items`; composite FKs enforce tenant consistency. Local `users` and `sessions` tables replace `auth.users`. The initial distributor uses a generated database UUID and stable `sutr-primary` slug; application code never embeds that UUID.

Local email/password uses Node `scrypt`, random opaque session tokens, SHA-256 token hashes in PostgreSQL and HttpOnly/SameSite cookies. `/workspace` and `/api/local/*` resolve the database session on the server. `sutr_app` is a restricted non-superuser database role; it has read access governed by the existing RLS policies, and mutations run through checked transaction functions. The local `auth.uid()` compatibility function reads an identity set transaction-locally by server code after session validation. Role and tenant scope come from `memberships`, never from frontend input. Signup creates no membership; a database administrator provisions business roles.

The Supabase option remains available via `NEXT_PUBLIC_AUTH_MODE=supabase`, `NEXT_PUBLIC_SUPABASE_URL` and the public anon key. Its existing `auth.users` trigger, JWT-backed `auth.uid()`, SSR cookie middleware and `/api/backend/*` routes remain in the original Supabase migrations and adapter. `local-db/migrations/` is a separate adapted migration sequence; do not apply both migration families to one database.

All nine business tables enable RLS; the local database has no PostgREST or browser database connection. The server's `DATABASE_URL` is never prefixed with `NEXT_PUBLIC_`. Security-definer RPCs retain fixed search paths and validate session user, role, tenant and retailer scope. The `private` policy helper schema remains unexposed. The local account flow does not send verification email and is for private laptop development only. See [LOCAL_DATABASE_SETUP.md](LOCAL_DATABASE_SETUP.md) for roles, migrations, local account provisioning, voice service and integration tests; [SUPABASE_SETUP.md](SUPABASE_SETUP.md) documents the preserved Supabase option.

Order confirmation locks inventory rows in stable product-ID order, checks `on_hand - reserved`, snapshots database prices, creates order/items, increments reservations and records reservation movements atomically. A request UUID makes retry submissions idempotent. Dispatch requires ready status and a same-tenant delivery assignee, deducts physical stock and releases reservations atomically. Cancellation before dispatch releases reservations while retaining order history. The demo action functions still use their in-memory/session adapter.

The demo seed (`seed.ts`) is generated relative to "today" and every invoice total/balance is **derived**, so ledgers reconcile by construction (tested).

## Business rules implemented in the demo
* **Pricing & schemes.** Price is snapshotted onto each order line. A *Buy X Get Y free* scheme applies if it is `active` and today is inside its dates; `repeating` multiplies Y for every full multiple of X. Free units are added to the order automatically.
* **Order lifecycle.** `placed → confirmed → packing → ready → out_for_delivery → delivered` (+ `cancelled` before dispatch). Skipping steps is rejected.
* **Delivery.** Assign a delivery person while packing/ready; dispatch needs an assignee **and** enough stock for paid + free units; stock is deducted **at dispatch**.
* **Actuals.** The delivery person records delivered paid and free units per line. Every shortfall requires a reason: *missing*/*damaged* are written off, *refused* returns to stock.
* **Invoice = delivered quantities.** Paid units are billed as delivered. Free units remain free only if the scheme is still earned on the *delivered* paid quantity; otherwise they are billed at the regular price and the invoice says so.
* **Payments & balances.** Payments are `verified` (recorded by the distributor) or `awaiting` (reported by a retailer). Only verified payments reduce the balance and are applied to the oldest invoices first. Outstanding = invoiced − verified payments.

Money is whole rupees (integers). GST, paise, credit limits, returns/credit notes and partial-pack invoices are not modelled.

## Voice and agents
One shared engine, four role configurations. Details, tool contracts, permissions, model/STT/TTS evaluations and limits are in [VOICE_ARCHITECTURE.md](VOICE_ARCHITECTURE.md); installation and start-up are in [LOCAL_AI_SETUP.md](LOCAL_AI_SETUP.md).

* **Engine** (`lib/agent/`): `runTurn` → deterministic yes/no and clarification answers → intent extraction (rule fast path for safe reads/draft edits, else the local LLM through `/api/agent/extract`, else a *labelled* rule-parser fallback) → grounding against the transcript → executor permission check → entity resolution → confirmation for mutating tools → existing domain functions → verification → reply composed in English / Hindi / Hinglish from verified facts.
* **Provider interface**: `IntentProvider.extract()` returns zod-validated `{tool, args, language, confidence}`; `lib/agent/ollama.ts` (server-side, loopback-only) is the only model adapter. Optional cloud providers are not implemented and stay disabled; secrets would live in server-side env vars only.
* **Speech services** (`services/voice`, loopback FastAPI): Shruti (default) or Whisper turbo via whisper.cpp for speech-to-text; Piper for Hindi/English text-to-speech. Next.js API routes (`/api/voice/{health,stt,tts}`, `/api/agent/extract`) are thin server-side adapters that validate input, enforce the local-only guard and never log audio.
* **Browser** (`lib/voice/`, `lib/agent/useVoiceAgent.ts`, `components/voice/`): AudioWorklet recorder (real level, silence auto-stop), engine selection that never silently uploads audio, interruptible speech output, per-role sessions in `AgentProvider`, orb phases mirroring real engine state.
* In PostgreSQL mode the Salesman Voice Desk hydrates only scoped catalogue/retailer data from `/api/local/*`, narrows the shared engine's allowed tools, and clears conversation state on entry or user-scope change. Order confirmation sends the draft IDs/quantities, tenant ID and stable retry UUID to `/api/local/orders/confirm`; the server derives identity from the HttpOnly session, validates role/retailer scope and invokes the existing transaction. The LLM cannot write to PostgreSQL. Voice-only confirmation is disabled; the user must type confirmation or tap Confirm. No demo voice activity or records are shown in this mode.
* The client-side store and role selector remain a **demonstration boundary**, not production security. PostgreSQL reads and writes stay behind authenticated server routes; the persistent voice integration currently covers the salesman order workflow only.

## Rendering & performance
* Static pages for every role/page pair; per-route client state is hydrated from `sessionStorage` after mount, with skeletons until then (no hydration mismatch).
* Latest production build: the heaviest role/page route reports 264 KB first-load JS (55.6 KB route module); the three.js orb remains lazy. Sign-in/sign-up report 250 KB first load; workspace 249 KB. Middleware bundle reports 119 KB and warrants edge latency/size review before production.
* Animations use transform/opacity; `LazyMotion` keeps the library small.

## Verification boundaries and known dependency note

`npm test`, typecheck and build do not apply or execute PostgreSQL migrations. The pgTAP and concurrency tests require a disposable Supabase test database and are not claimed as passed until run there. No Supabase credentials are present, so no live connection is claimed. See `DATABASE_SCHEMA.md` and `PROGRESS.md` for implemented scope and outstanding backend work.
`npm audit` reports a moderate/high advisory against PostCSS bundled inside Next 15 (CSS stringify / source-map handling). It affects build-time processing of untrusted CSS, which this project does not do. The suggested fix is a major upgrade of Next; schedule it with the backend milestone.
