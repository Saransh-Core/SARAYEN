# SUTR — Complete Backend & Database Forensic Audit

**Product:** SUTR — Voice-First Distribution Operating System  
**Target Database Architecture:** Local PostgreSQL (`pg` + transactional SQL RPCs + Row-Level Security)  
**Audit Scope:** Read-only forensic inspection of actual source code, Next.js API routes, PostgreSQL migrations, repositories, voice-agent stack, security controls, and automated test suites.  
**Audit Rule Compliance:** Zero application files, migrations, or database records were modified during this audit.

---

## 1. Executive Summary

SUTR is currently a **dual-mode application** where a rich, browser-local **Demo mode** (`NEXT_PUBLIC_DATA_MODE=demo`, persisted only in `sessionStorage`) coexists alongside a **partially wired Local PostgreSQL backend** (`NEXT_PUBLIC_DATA_MODE=postgres`, `NEXT_PUBLIC_AUTH_MODE=local`).

### Core Technical Truths

1. **Strong Database Core, Narrow End-to-End Wiring:** The Local PostgreSQL schema (`local-db/migrations/0001`–`0008`) has strong tenant isolation, composite foreign keys, Row-Level Security (RLS) enforced under a least-privilege `sutr_app` role, row-level `FOR UPDATE` locking, and idempotent transactional RPCs. However, **only 2 business write operations are exposed over HTTP** in `/app/api/local/`:
   - `POST /api/local/orders/confirm` (order creation + immediate confirmation + stock reservation)
   - `POST /api/local/inventory/adjust` (distributor stock adjustment — wired only to the voice desk, with **no 2D inventory UI button**)
2. **Orphaned Database RPCs & Repositories:** Five PostgreSQL mutation RPCs already exist in migrations and TypeScript repositories (`advance_order_stage`, `assign_order_delivery`, `dispatch_order`, `cancel_order`, `initialize_delivery`, `mutate_delivery`) but have **zero `/app/api/local/*` HTTP routes** and **zero UI wiring**. `lib/persistence/postgresDeliveryRepository.ts` is not imported anywhere in `app/`, `components/`, or `tests/`.
3. **Delivery Acceptance Bug Root Cause (Critical):** A delivery person can mark an order delivered without ever accepting the assignment because **neither Demo mode nor PostgreSQL implements an acceptance state or gate**:
   - In **Demo mode** (`lib/domain/actions.ts`, `components/pages/OrderDetail.tsx`, `components/pages/DeliveryRecorder.tsx`), `dispatchOrder()` immediately sets `status = 'out_for_delivery'` and deducts stock, and `OrderDetail.tsx` immediately renders `<DeliveryRecorder />` allowing direct transition to `'delivered'` with zero acceptance, rejection, pickup, or in-transit stages. `recordDelivery()` does not even verify `order.assignedToId === byId`.
   - In **PostgreSQL** (`local-db/migrations/0006_delivery_lifecycle.sql`, `0007_delivery_request_idempotency.sql`), `public.deliveries.status` only permits `('assigned', 'in_progress', 'completed')`, enforces `UNIQUE (order_id)` (preventing reassignment history), never updates `public.orders.status = 'delivered'` upon completion, and has zero HTTP routes or UI screens.
4. **Missing Billing, Payments & Ledger Persistence:** There are **no PostgreSQL tables, APIs, or repositories** for `invoices`, `invoice_items`, `payments`, `payment_allocations`, or `order_events`. Invoicing, payment recording, payment verification, and retailer outstanding balances exist **exclusively in client-side Demo mode**.
5. **Broken/Incomplete Postgres Mode Surfaces & Leakage:**
   - `PostgresOverview` calls `GET /api/local/distribution?resource=inventory` for **all roles including `delivery`**, causing a **403 Forbidden** error that breaks `/delivery/overview` in Postgres mode.
   - Dynamic routes `/[role]/orders/[orderId]` and `/[role]/invoices/[invoiceId]` bypass `PageRouter` and render client-side **Demo components** even when `NEXT_PUBLIC_DATA_MODE=postgres`.
6. **Critical Security & Build Gaps:**
   - `/api/agent/extract`, `/api/voice/health`, `/api/voice/stt`, and `/api/voice/tts` have **no authentication** and **no same-origin/CSRF checks**.
   - Auth routes (`/api/local/auth/sign-in`, `/api/local/auth/sign-up`) have **no rate limiting** or brute-force lockout, and sign-up sets `email_verified_at = now()` unconditionally.
   - `npm run typecheck` **fails** (2 TypeScript errors in 3D components); `npm run test:postgres` **fails** in this audit environment because no local PostgreSQL instance or `DATABASE_URL` is configured; `npm run build` **fails** in this environment during `next/font/google` fetch.

---

## 2. Current Backend Architecture

### 2.1 Mode Switching & Runtime Entry Points

| Layer | File Path | Mechanism | Default |
|---|---|---|---|
| Data mode | `/lib/data/mode.ts` (`getDataMode`) | `process.env.NEXT_PUBLIC_DATA_MODE === 'postgres'` | `'demo'` (in-memory + `sessionStorage`) |
| Auth mode | `/lib/auth/mode.ts` (`getAuthMode`) | `process.env.NEXT_PUBLIC_AUTH_MODE === 'local'` | `'supabase'` (legacy Supabase SSR client) |
| DB pool | `/lib/localdb/pool.ts` (`getLocalPool`) | Singleton `pg.Pool` (`max: 10`) using `process.env.DATABASE_URL` | Unconfigured (returns 503 on local APIs) |
| Request middleware | `/middleware.ts` (`middleware`) | Skips auth completely when `NEXT_PUBLIC_AUTH_MODE === 'local'` (`NextResponse.next()`); runs Supabase session refresh otherwise | Bypassed in local mode |
| Role layout guard | `/app/[role]/layout.tsx` (`RoleLayout`) | When `getDataMode() === 'postgres'`, calls `getLocalServerSession()` -> redirects unauthenticated users to `/sign-in` and mismatched roles to `/workspace` | No auth check in demo mode |
| Page router | `/components/pages/PageRouter.tsx` (`PageRouter`) | Switches between `Postgres*` views and Demo views based on `getDataMode()` | Demo views |

### 2.2 Complete Inventory of Next.js API Routes (13 Routes)

| Endpoint | File Path | Mode | Auth Check | CSRF / Same-Origin | Input Validation | DB Persistence |
|---|---|---|---|---|---|---|
| `POST /api/local/auth/sign-in` | `/app/api/local/auth/sign-in/route.ts` | Local PG | Public (credentials) | `validateSameOrigin` | `zod` (`email`, `password`) | Reads `public.users`, writes `public.sessions` |
| `POST /api/local/auth/sign-up` | `/app/api/local/auth/sign-up/route.ts` | Local PG | Public | `validateSameOrigin` | `zod` (strict; min 12-char password) | Writes `public.users`, `public.sessions` (trigger creates `public.profiles`) |
| `POST /api/local/auth/sign-out` | `/app/api/local/auth/sign-out/route.ts` | Local PG | Cookie token | `validateSameOrigin` | None | Updates `public.sessions.revoked_at` |
| `GET /api/local/session` | `/app/api/local/session/route.ts` | Local PG | `getLocalSessionFromRequest` | N/A (GET) | None | Reads `sessions`, `users`, `memberships` (via `withLocalUser`) |
| `GET /api/local/distribution` | `/app/api/local/distribution/route.ts` | Local PG | `getLocalSessionFromRequest` + membership | N/A (GET) | `zod` (`resource`, `distributor_id` UUID) | RLS-scoped `SELECT` on `products`, `inventory`, `retailers`, `profiles`, `orders`, `order_items`, `schemes` |
| `POST /api/local/orders/confirm` | `/app/api/local/orders/confirm/route.ts` | Local PG | `getLocalSessionFromRequest` + role in `distributor/salesman/retailer` | `validateSameOrigin` | `zod` (strict; UUIDs, positive int qty <= 1M) | Calls `public.confirm_order()` RPC via `postgresOrderRepository` |
| `POST /api/local/inventory/adjust` | `/app/api/local/inventory/adjust/route.ts` | Local PG | `getLocalSessionFromRequest` + role === `distributor` | `validateSameOrigin` | `zod` (strict; non-zero int delta, reason 1–240 chars) | Calls `public.adjust_inventory_stock()` RPC via `postgresInventoryRepository` |
| `GET /api/backend/session` | `/app/api/backend/session/route.ts` | Legacy Supabase | `supabase.auth.getUser()` | N/A (GET) | None | Queries Supabase `profiles`, `memberships` |
| `POST /api/backend/orders/confirm` | `/app/api/backend/orders/confirm/route.ts` | Legacy Supabase | `supabase.auth.getUser()` + membership check | None | `zod` (strict) | Calls Supabase `confirm_order` RPC |
| `POST /api/agent/extract` | `/app/api/agent/extract/route.ts` | Both | **NONE** | **NONE** | `zod` (transcript, role, catalogue, allowedTools) | Stateless proxy to local Ollama (`127.0.0.1:11434`) |
| `GET /api/voice/health` | `/app/api/voice/health/route.ts` | Both | **NONE** | N/A (GET) | None | Probes Ollama + local Python voice service (`127.0.0.1:8765`) |
| `POST /api/voice/stt` | `/app/api/voice/stt/route.ts` | Both | **NONE** | **NONE** | `lang`, `engine` allowlist, 4 MB WAV cap | Proxies audio to local Python voice service (`/stt`) |
| `POST /api/voice/tts` | `/app/api/voice/tts/route.ts` | Both | **NONE** | **NONE** | `zod` (`text` <= 600 chars, `lang` in `hi/en`) | Proxies JSON to local Python voice service (`/tts`) |

### 2.3 Request & Data Flow Diagram

```text
[Browser UI / VoiceDesk]
   │
   ├── (NEXT_PUBLIC_DATA_MODE='demo' — DEFAULT)
   │      └── lib/store/DemoProvider.tsx (React state + browser sessionStorage)
   │            └── lib/domain/actions.ts, pricing.ts, invoice.ts, selectors.ts
   │                  (All 15 workflows run locally in browser memory — NO DB persistence)
   │
   └── (NEXT_PUBLIC_DATA_MODE='postgres')
          ├── Auth: /api/local/auth/* & /api/local/session
          │      └── lib/local-auth/sessions.ts -> pg.Pool (public.users, public.sessions)
          │
          ├── Reads: GET /api/local/distribution?resource={catalog|inventory|retailers|orders|schemes}
          │      └── withLocalUser(userId) -> BEGIN; set_config('sutr.user_id', $1, true); SELECT ...; COMMIT;
          │
          ├── Writes (ONLY 2 endpoints exist):
          │      ├── POST /api/local/orders/confirm -> postgresOrderRepository.confirm() -> public.confirm_order()
          │      └── POST /api/local/inventory/adjust -> postgresInventoryRepository.adjust() -> public.adjust_inventory_stock()
          │
          └── ORPHANED REPOSITORIES (NOT WIRED TO ANY HTTP ROUTE OR UI):
                 ├── postgresOrderRepository.{advance, assignDelivery, dispatch, cancel}
                 └── postgresDeliveryRepository.{list, get, initialize, mutate}
```

### 2.4 Real Database vs. Demo/In-Memory Data Split

| Category | Backed by Local PostgreSQL (Runtime E2E) | Backed by DB RPC Only (No HTTP Route / UI) | Demo / Browser `sessionStorage` Only |
|---|---|---|---|
| **Authentication & Sessions** | Yes (`users`, `sessions`, `profiles`, `memberships`) | — | Demo persona switcher (`lib/personas.ts`) |
| **Products & Inventory Read** | Yes (`GET /api/local/distribution`) | — | `DemoProvider` seed data |
| **Stock Adjustment** | Voice-only (`POST /api/local/inventory/adjust` via `useVoiceAgent.ts`) | No 2D UI in `PostgresInventoryPage` | `InventoryPage.tsx` (`adjustStock`) |
| **Order Creation + Confirm + Reserve** | Yes (`PostgresOrderBuilder` + `PostgresVoiceDesk` -> `POST /api/local/orders/confirm`) | — | `OrderBuilder.tsx` (`placeOrder`) |
| **Order Stage / Assign / Dispatch / Cancel** | **No** | `advance_order_stage`, `assign_order_delivery`, `dispatch_order`, `cancel_order` | `OrderDetail.tsx`, `DeliveriesPage.tsx` |
| **Delivery Lifecycle** | **No** (Read-only voice `list_deliveries` reads `orders` only) | `initialize_delivery`, `mutate_delivery` (incomplete schema) | `DeliveriesPage.tsx`, `DeliveryRecorder.tsx` |
| **Schemes / Offers** | Retailer read-only (`GET /api/local/distribution?resource=schemes`, hidden from `POSTGRES_NAV`) | No write RPCs; `confirm_order` ignores `schemes` | `SchemesPages.tsx`, `lib/domain/pricing.ts` |
| **Invoices, Payments, Ledger** | **No** | **Not in PostgreSQL schema** | `BillingPages.tsx`, `lib/domain/invoice.ts` |

---

## 3. Database Schema (Local PostgreSQL Audit)

Inspected files: `/local-db/bootstrap.sql`, `/local-db/migrate.mjs`, and `/local-db/migrations/0001_core_schema.sql` through `/local-db/migrations/0008_persistent_schemes.sql`.

### 3.1 Bootstrap, Roles & Migration Runner
- **`/local-db/bootstrap.sql`**: Creates NOLOGIN role `authenticated` and LOGIN least-privilege role `sutr_app` (`nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit`) granted `authenticated`. Grants schema `public` usage to `authenticated` and `sutr_app`.
- **`/local-db/migrate.mjs`**: Runs migrations in lexical order inside individual `BEGIN ... COMMIT` transactions, recording applied filenames in `public.local_schema_migrations (version text primary key, applied_at timestamptz)`.
- **Schema Drift vs. `supabase/migrations/`**: `supabase/migrations/` only contains 3 migrations (`202611290001`–`0003`), and `202611290001_core_schema.sql` differs from `local-db/migrations/0001_core_schema.sql` (which adds local `public.users`, `public.sessions`, and `auth.uid()` shim reading `current_setting('sutr.user_id', true)`). Local migrations `0004`–`0008` do not exist in `supabase/migrations/`.

### 3.2 Complete Table Inventory (15 Tables in `public`)

| # | Table (Migration) | Primary Key | Foreign Keys | Key Constraints & Check Rules | Indexes | RLS Enabled? |
|---|---|---|---|---|---|---|
| 1 | `local_schema_migrations` (`migrate.mjs`) | `version text` | None | `applied_at timestamptz not null` | PK | No |
| 2 | `users` (`0001`) | `id uuid` | None | `email` non-empty, `password_hash` non-empty | Unique `lower(email)` (`users_email_lower_idx`) | **No** (`sutr_app`: `SELECT, INSERT`) |
| 3 | `sessions` (`0001`) | `id uuid` | `user_id -> users(id) ON DELETE CASCADE` | `token_hash` unique & `char_length = 64`; `expires_at > created_at` | `sessions_user_id_idx (user_id)` | **No** (`sutr_app`: `SELECT, INSERT, UPDATE(revoked_at)`) |
| 4 | `distributors` (`0001`) | `id uuid` | None | `name` non-empty; `slug` unique & `^[a-z0-9-]+$` | PK, unique `slug` | **Yes** (`SELECT` for members) |
| 5 | `profiles` (`0001`) | `id uuid` | `id -> users(id) ON DELETE CASCADE` | `email` non-empty | PK | **Yes** (`SELECT` only `id = auth.uid()`) |
| 6 | `memberships` (`0001`) | `id uuid` | `user_id -> profiles(id) CASCADE`; `distributor_id -> distributors(id) CASCADE`; `(retailer_id, distributor_id) -> retailers(id, distributor_id)` | `role in ('distributor','salesman','retailer','delivery')`; unique `(user_id, distributor_id)`; `(role='retailer' and retailer_id is not null) or (role<>'retailer' and retailer_id is null)` | `memberships_distributor_role_idx`, `memberships_user_idx` | **Yes** (`SELECT`: self or distributor in tenant) |
| 7 | `retailers` (`0001`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `salesman_user_id -> profiles(id) SET NULL` | `name` non-empty; unique `(id, distributor_id)`; unique `(distributor_id, name)` | `retailers_distributor_salesman_idx` | **Yes** (role-scoped `SELECT`; distributor `INSERT/UPDATE`) |
| 8 | `products` (`0001`) | `id uuid` | `distributor_id -> distributors(id) CASCADE` | `price_per_unit >= 1`; unique `(id, distributor_id)`; unique `(distributor_id, sku)` | `products_distributor_idx` | **Yes** (member `SELECT`; distributor `INSERT/UPDATE`) |
| 9 | `inventory` (`0001`, `0005`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `(product_id, distributor_id) -> products(id, distributor_id) CASCADE` | `on_hand >= 0`; `reserved >= 0 and reserved <= on_hand`; `reorder_level >= 0`; unique `(distributor_id, product_id)` | `inventory_distributor_idx` | **Yes** (`SELECT` for distributor, salesman, retailer [widened in `0005`]; no direct writes) |
| 10 | `orders` (`0001`, `0003`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `(retailer_id, distributor_id) -> retailers(id, distributor_id)`; `created_by -> profiles(id)`; `assigned_delivery_user_id -> profiles(id)` | `order_number bigint identity unique`; `status in ('confirmed','packing','ready','out_for_delivery','delivered','cancelled')`; `channel in ('distributor','salesman','retailer')`; `subtotal >= 0`; unique `(id, distributor_id)`; `(idempotency_key is null) = (request_fingerprint is null)` | `orders_distributor_status_idx`, `orders_retailer_idx`, `orders_delivery_idx`, `orders_idempotency_unique (distributor_id, created_by, idempotency_key) where not null` | **Yes** (role-scoped `SELECT`; no direct writes) |
| 11 | `order_items` (`0001`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `(order_id, distributor_id) -> orders(id, distributor_id) CASCADE`; `(product_id, distributor_id) -> products(id, distributor_id)` | `quantity > 0`; `free_quantity >= 0`; `unit_price >= 1`; `line_total numeric(14,0) generated always as (quantity * unit_price) stored`; unique `(order_id, product_id)` | `order_items_order_idx` | **Yes** (`SELECT` inherits `orders` visibility; no direct writes) |
| 12 | `stock_movements` (`0001`, `0004`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `(product_id, distributor_id) -> products(id, distributor_id)`; `(order_id, distributor_id) -> orders(id, distributor_id)` | `movement_type in ('adjustment','reservation','release','dispatch','return')`; `on_hand_delta <> 0 or reserved_delta <> 0`; `(idempotency_key is null) = (request_fingerprint is null)` | `stock_movements_product_idx`, `stock_movements_adjustment_idempotency_idx` | **Yes** (`SELECT` for distributor/salesman; no direct writes) |
| 13 | `deliveries` (`0006`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `(order_id, distributor_id) -> orders(id, distributor_id) CASCADE`; `assigned_user_id -> profiles(id)`; `completed_by -> profiles(id)` | `status in ('assigned','in_progress','completed')`; **`unique (order_id)`**; unique `(id, distributor_id)` | `deliveries_assigned_idx` | **Yes** (`SELECT`: distributor or `assigned_user_id = auth.uid()` ONLY) |
| 14 | `delivery_items` (`0006`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `(delivery_id, distributor_id) -> deliveries(id, distributor_id) CASCADE`; `order_item_id -> order_items(id) CASCADE`; `(product_id, distributor_id) -> products(id, distributor_id)` | `ordered_quantity > 0`; `delivered_quantity/missing_quantity/damaged_quantity >= 0`; `delivered + missing + damaged <= ordered_quantity`; unique `(delivery_id, order_item_id)` | PK, unique | **Yes** (`SELECT` via `deliveries`) |
| 15 | `delivery_notes` & `delivery_events` (`0006`, `0007`) | `id uuid` | FKs to `deliveries(id, distributor_id)`, `profiles(id)` | `delivery_notes.body` 1–500 chars; `delivery_events.event_type in ('initialized','started','quantity_updated','note_added','completed')`; unique `(actor_id, request_id)` | `delivery_notes_delivery_idx`, `delivery_events_delivery_idx`, unique `(actor_id, request_id)` | **Yes** (`SELECT` via `deliveries`) |
| 16 | `schemes` (`0008`) | `id uuid` | `distributor_id -> distributors(id) CASCADE`; `(product_id, distributor_id) -> products(id, distributor_id) CASCADE`; `(retailer_id, distributor_id) -> retailers(id, distributor_id) CASCADE` | `offer_type in ('BUY_X_GET_Y_FREE','PERCENTAGE_DISCOUNT')`; `ends_at >= starts_at`; valid offer-type field checks | `schemes_lookup_idx` | **Yes** (`SELECT` for distributor or eligible retailer; **no INSERT/UPDATE policies**) |

*(Total: 16 tables counting `delivery_notes` and `delivery_events` separately, plus `local_schema_migrations` = 17 tables; 14 tenant-scoped business tables with RLS enabled.)*

### 3.3 Database Functions, Triggers & Transactions

| Function / Trigger | Migration | Security | Purpose & Notes |
|---|---|---|---|
| `auth.uid()` | `0001` | `STABLE` | Returns `nullif(current_setting('sutr.user_id', true), '')::uuid`. Foundation of all RLS policies. |
| `private.has_role(uuid, text[])` / `private.is_retailer_member(uuid, uuid)` / `private.is_assigned_salesman(uuid, uuid)` | `0001` | `SECURITY DEFINER` (`search_path = ''`) | Used inside RLS policies to check membership without recursive RLS evaluation. |
| `private.handle_new_auth_user()` + trigger `on_local_user_created` | `0001` | `SECURITY DEFINER` | Automatically inserts a `public.profiles` row whenever a row is inserted into `public.users`. |
| `private.touch_updated_at()` + triggers | `0001`, `0006`, `0008` | Standard | Auto-updates `updated_at = now()` on `users`, `distributors`, `profiles`, `retailers`, `products`, `inventory`, `orders`, `deliveries`, `schemes`. |
| `private.confirm_order(...)` + `public.confirm_order(uuid, uuid, uuid, jsonb)` | `0002`, `0003` | `SECURITY DEFINER` | Acquires `pg_advisory_xact_lock(hashtextextended(...))`, validates idempotency key + SHA-256 fingerprint, verifies membership/retailer scope, locks `inventory` rows `FOR UPDATE`, creates `orders` (status `'confirmed'`) + `order_items` (`free_quantity = 0` hardcoded!), increments `inventory.reserved`, logs `'reservation'` in `stock_movements`. |
| `public.advance_order_stage(uuid, text)` | `0002` | `SECURITY DEFINER` | Distributor-only. Transitions `confirmed -> packing` or `packing -> ready`. **Not exposed via HTTP.** |
| `public.assign_order_delivery(uuid, uuid)` | `0002` | `SECURITY DEFINER` | Distributor-only. Verifies target user has `delivery` role in tenant; sets `orders.assigned_delivery_user_id` when status is `packing` or `ready`. **Does NOT create a `deliveries` row or trigger acceptance. Not exposed via HTTP.** |
| `public.dispatch_order(uuid)` | `0002` | `SECURITY DEFINER` | Distributor-only. Requires `status = 'ready'` and `assigned_delivery_user_id IS NOT NULL`. Deducts `on_hand` and `reserved`, logs `'dispatch'` in `stock_movements`, sets `orders.status = 'out_for_delivery'`. **No delivery acceptance prerequisite. Not exposed via HTTP.** |
| `public.cancel_order(uuid)` | `0002` | `SECURITY DEFINER` | Distributor-only. Cancels `confirmed/packing/ready` orders, releases `reserved`, logs `'release'` movement. **Not exposed via HTTP.** |
| `public.adjust_inventory_stock(uuid, uuid, integer, text, uuid)` | `0004` | `SECURITY DEFINER` | Distributor-only. Idempotent (`hashtext` 32-bit advisory lock + fingerprint). Enforces `on_hand + delta >= reserved`. Logs `'adjustment'` movement. **Exposed via `POST /api/local/inventory/adjust`.** |
| `public.initialize_delivery(uuid, uuid)` | `0006`, `0007` | `SECURITY DEFINER` | Assigned delivery user or distributor. Requires `orders.status = 'out_for_delivery'`. Inserts `deliveries` row in `'assigned'` status + `delivery_items` + `'initialized'` event. **Not exposed via HTTP.** |
| `public.mutate_delivery(uuid, uuid, text, uuid, integer, text)` | `0006`, `0007` | `SECURITY DEFINER` | Assigned delivery user only. Actions: `'start'`, `'delivered'`, `'missing'`, `'damaged'`, `'note'`, `'complete'`. **No accept/reject/fail actions; `'complete'` never updates `public.orders.status`. Not exposed via HTTP.** |

### 3.4 Missing Tables (Not Present in PostgreSQL)
- `public.invoices` & `public.invoice_items`
- `public.payments` & `public.payment_allocations`
- `public.order_events` (audit trail of order lifecycle transitions)
- `public.delivery_assignments` (history of assigned/rejected/reassigned delivery offers)

---

## 4. PostgreSQL Persistence Status

### 4.1 Live Connectivity & Environment Verification
During this audit, read-only environment checks were executed inside the workspace container:
- **`.env` / `.env.local`:** Not present (only `.env.example` exists).
- **Environment variables:** `DATABASE_URL` and `LOCAL_ADMIN_DATABASE_URL` are unset.
- **PostgreSQL binaries/service:** `psql`, `pg_isready`, and `postgres` are not installed or running in this container.
- **Persistence verification result:** Live PostgreSQL query/transaction verification **could not be executed in this container** due to absence of a running PostgreSQL server. All schema, RLS, RPC, and integration assertions were verified via static forensic analysis of `local-db/migrations/0001`–`0008`, `local-db/bootstrap.sql`, `lib/localdb/*`, `lib/persistence/*`, `app/api/local/*`, and `tests/postgres/local.integration.test.ts`.

### 4.2 Persistence Coverage Summary
- **End-to-End Persisted (UI/Voice -> API -> Local PG):** User registration, login, session revocation, read-only views of catalog/inventory/retailers/orders/schemes, order confirmation + stock reservation, and voice-driven stock adjustment.
- **Database-Only (Implemented in SQL + Repo, Missing API + UI):** `advance_order_stage`, `assign_order_delivery`, `dispatch_order`, `cancel_order`, `initialize_delivery`, `mutate_delivery`.
- **Not Persisted (Demo-Only / Missing Schema):** Distributor CRUD, product CRUD, retailer CRUD, scheme creation/lifecycle, scheme discount/free-unit application during order confirmation, delivery acceptance/rejection/reassignment, delivery-to-order status sync, refused-stock return to inventory, invoicing, payments, payment verification, and retailer outstanding ledger.

---

## 5. Authentication Architecture

| Component | File Path | Implementation Details | Forensic Assessment |
|---|---|---|---|
| Password hashing | `/lib/local-auth/password.ts` | Node `crypto.scrypt` (`N=16384, r=8, p=1`, 16-byte random salt, 64-byte key, format `scrypt$N$r$p$salt$key`), verified with `crypto.timingSafeEqual`. | **Strong** cryptographic parameters; however, `authenticateLocalUser` skips `verifyPassword` when email is not found, creating a timing side-channel for email enumeration. |
| Session storage | `/lib/local-auth/sessions.ts` | 32-byte random hex token; stored as SHA-256 `token_hash` in `public.sessions` with 7-day TTL (`SESSION_TTL_MS`) and explicit `revoked_at`. | **Strong** — raw session tokens are never stored in the database; revocation is immediate server-side. |
| Cookie flags | `/lib/local-auth/http.ts` | Cookie `sutr_session`: `httpOnly: true`, `sameSite: 'lax'`, `secure: process.env.NODE_ENV === 'production'`, `path: '/'`, `maxAge: 7d`. | **Good** baseline; ensure production deployment sets `NODE_ENV=production` behind HTTPS. |
| CSRF protection | `/lib/local-auth/http.ts` (`validateSameOrigin`) | Compares `Origin` header against `request.nextUrl.origin`; rejects missing or mismatched `Origin` with `403`. | **Good** on `/api/local/*` POST routes, but **absent** on `/api/agent/extract`, `/api/voice/stt`, `/api/voice/tts`, and `/api/backend/orders/confirm`. |
| RLS user binding | `/lib/local-auth/sessions.ts` (`withLocalUser`) | Opens transaction (`BEGIN`), executes `select set_config('sutr.user_id', $1, true)` (transaction-local), runs callback, commits/rolls back. | **Strong** — prevents connection-pool context leakage across concurrent requests. |
| Middleware | `/middleware.ts` | When `NEXT_PUBLIC_AUTH_MODE === 'local'`, immediately returns `NextResponse.next()` with **no session check**. | **Weak** defense-in-depth — route protection depends solely on `app/[role]/layout.tsx` (which only checks auth if `NEXT_PUBLIC_DATA_MODE === 'postgres'`) and per-route API guards. |
| Sign-up & roles | `/app/api/local/auth/sign-up/route.ts` | Strict `zod` schema rejects smuggled `role`/`distributor_id` fields (`400`). New users receive zero memberships (`403` on business endpoints until admin provisions membership). | **Good** anti-escalation design. **Gap:** sets `email_verified_at = now()` unconditionally without verifying email ownership. |
| Rate limiting | `/app/api/local/auth/sign-in/route.ts`, `sign-up/route.ts` | **None implemented.** | **High Risk** — vulnerable to online credential stuffing and account-creation spam. |

---

## 6. Role & Tenant Security Audit

### 6.1 Multi-Tenant & RBAC Architecture
- Every business table carries `distributor_id uuid not null` with composite foreign keys `(retailer_id, distributor_id)` and `(product_id, distributor_id)` preventing cross-tenant references even at the constraint level.
- `sutr_app` is verified non-superuser and `NOBYPASSRLS`, so PostgreSQL enforces RLS on all 14 tenant-scoped tables automatically.
- `public.memberships`, `public.inventory`, `public.orders`, `public.order_items`, `public.stock_movements`, and `public.deliveries` grant **zero direct `INSERT/UPDATE/DELETE` privileges** to `authenticated`; all mutations must flow through `SECURITY DEFINER` RPCs that re-verify `auth.uid()` and `public.memberships`.

### 6.2 Security Findings (Across All 10 Audited Domains)

| Severity | Domain | File Path & Function | Evidence | Recommended Correction |
|---|---|---|---|---|
| **Critical** | API Authorization / CSRF | `/app/api/agent/extract/route.ts` (`POST`), `/app/api/voice/stt/route.ts` (`POST`), `/app/api/voice/tts/route.ts` (`POST`), `/app/api/voice/health/route.ts` (`GET`) | None of these 4 routes call `getLocalSessionFromRequest()` or `validateSameOrigin()`. Any unauthenticated caller or cross-origin page can invoke local Ollama inference, STT transcription, and TTS synthesis (CPU/GPU DoS + info disclosure of local AI config). | Require authenticated session (`getLocalSessionFromRequest`) when `getDataMode() === 'postgres'` (or `getAuthMode() === 'local'`), enforce `validateSameOrigin` on POST routes, and apply per-IP/user rate limits. |
| **High** | Auth / Brute-Force Protection | `/app/api/local/auth/sign-in/route.ts`, `/app/api/local/auth/sign-up/route.ts` | Zero rate limiting, lockout, or backoff on login/signup. Furthermore, `authenticateLocalUser` (`lib/local-auth/sessions.ts:33`) skips `scrypt` when email is absent (user-enumeration timing delta). | Add sliding-window rate limiting per IP + normalized email, and run a dummy `scrypt` verification on missing users to equalize latency. |
| **High** | Auth / Mode Isolation | `/app/[role]/orders/[orderId]/page.tsx`, `/app/[role]/invoices/[invoiceId]/page.tsx` | Neither page checks `getDataMode() === 'postgres'`. Direct navigation renders Demo `OrderDetail` and `InvoiceDetail` populated from client `DemoProvider` inside an authenticated Postgres session. | Guard both pages with `getDataMode() === 'postgres'` and render PostgreSQL-backed views (or `PostgresNotConnected` until implemented). |
| **Medium** | Auth / Email Verification | `/lib/local-auth/sessions.ts:22` (`registerLocalUser`) | Inserts `email_verified_at = now()` immediately on sign-up without sending or verifying a token. | Leave `email_verified_at` as `NULL` until verified via an admin-approval or signed verification flow. |
| **Medium** | Middleware Defense-in-Depth | `/middleware.ts:8` (`middleware`) | Local auth mode returns `NextResponse.next()` unconditionally, bypassing centralized route protection. | Enforce cookie-presence redirect on protected routes (`/workspace`, `/(distributor|salesman|retailer|delivery)/*`) when `NEXT_PUBLIC_DATA_MODE === 'postgres'` (keeping DB validation in server layouts/routes). |
| **Medium** | API Authorization Consistency | `/app/api/local/orders/confirm/route.ts:26` | Allows `retailer` role without checking `membership.retailer_id === parsed.data.retailer_id` at the HTTP layer (relies solely on DB RPC `confirm_order` raising an error -> returns `409` instead of `403`). | Explicitly verify `membership.role !== 'retailer' || membership.retailer_id === parsed.data.retailer_id` in the route handler and return `403`. |
| **Medium** | RLS Defect (Data Visibility Bug) | `/local-db/migrations/0001_core_schema.sql:259` + `/app/api/local/distribution/route.ts:63-66` | `profiles` RLS policy only permits `id = auth.uid()`. Consequently, `GET /api/local/distribution?resource=retailers` joining `left join public.profiles sp on sp.id = r.salesman_user_id` silently returns `salesman_name = null` for distributors and retailers. | Add a scoped `SELECT` policy on `public.profiles` (or a dedicated tenant-member view exposing only `id, display_name` for users sharing a `distributor_id`). |
| **Low** | Role Data Leakage (Demo) | `/components/pages/DeliveriesPage.tsx:237` | Displays order monetary amount (`formatINR(bill.amount)`) to the `delivery` role, contradicting `OrderDetail.tsx:56` (`hideMoney = role === 'delivery'`) and `distribution/route.ts:71` (`canSeeOrderPrices = membership.role !== 'delivery'`). | Hide monetary totals from `delivery` role in `MyDeliveries`. |
| **Low** | SQL Injection Assessment | `/app/api/local/distribution/route.ts:74-80` | Dynamic template interpolation `${canSeeOrderPrices ? ... : ...}` uses a strictly server-derived boolean literal (not user input); all user parameters use parameterized `$1`/`$2` placeholders. No SQL injection vulnerabilities found. | Keep parameterized queries; consider splitting static query variants to avoid template interpolation in SQL strings. |
| **Low** | SSRF / Local AI Guard | `/lib/agent/ollama.ts:24-30`, `/lib/voice/serverConfig.ts:4-8` | `assertLocalHost()` strictly enforces `127.0.0.1 / localhost / ::1` unless `SUTR_ALLOW_REMOTE_AI=1`. | Good protection; preserve as-is. |

---

## 7. Business Workflow Implementation Matrix (All 15 Workflows)

Classification legend:
- **Fully implemented and verified** — Real Local PostgreSQL schema, API, UI, and passing integration tests.
- **Implemented but not fully verified** — Real Local PostgreSQL schema, API, and UI exist, but live PostgreSQL integration tests could not execute in this environment.
- **Partially implemented** — Exists in PostgreSQL schema/RPC or API only, or only partial operations are connected end-to-end.
- **Demo-only** — Exists only in browser `DemoProvider` (`sessionStorage`), with no PostgreSQL persistence.
- **Not implemented** — Missing across both PostgreSQL and Demo layers (or completely absent in required behavior).

| # | Business Workflow | Classification | File Paths & Functions / Endpoints | Database Tables | Evidence & Gaps | Recommended Correction |
|---|---|---|---|---|---|---|
| 1 | **Distributor management** | **Partially implemented** | `/local-db/migrations/0001_core_schema.sql`, `/app/api/local/session/route.ts` | `public.distributors`, `public.memberships` | Schema seeds 1 default distributor (`SUTR Primary Distributor`) and resolves memberships, but there are **no APIs or UI** to create/update distributors or manage user memberships/roles (must be done via raw SQL as admin). | Add distributor admin APIs (`/api/local/admin/memberships`, `/api/local/distributors`) with strict `distributor` owner RBAC and audit logging. |
| 2 | **Product catalogue** | **Partially implemented** | `/app/api/local/distribution/route.ts` (`resource=catalog`), `/components/pages/PostgresWorkflow.tsx`, `/components/pages/InventoryPage.tsx` (`addProduct` demo-only) | `public.products` | Read-only catalog works in Local PG (`GET /api/local/distribution?resource=catalog`). Creating/editing products is **Demo-only** (`lib/domain/actions.ts:addProduct`). No `POST/PATCH /api/local/products` route exists. | Add `POST/PATCH /api/local/products` (distributor-only) that creates the product and opening `inventory` row transactionally. |
| 3 | **Inventory management** | **Partially implemented** | `/local-db/migrations/0004_distributor_stock_adjustment.sql` (`adjust_inventory_stock`), `/app/api/local/inventory/adjust/route.ts`, `/lib/persistence/postgresInventoryRepository.ts`, `/components/pages/PostgresWorkflow.tsx` (`PostgresInventoryPage`), `/lib/agent/useVoiceAgent.ts:222-243` | `public.inventory`, `public.stock_movements` | Idempotent stock adjustment API exists and is wired to **Voice Desk only** (`useVoiceAgent.ts`). `PostgresInventoryPage` is **100% read-only** with no adjustment form or movement history view. Uses 32-bit `hashtext` lock instead of 64-bit `hashtextextended`. | Add stock adjustment UI + stock-movement audit log endpoint (`GET /api/local/distribution?resource=movements`), and upgrade lock to `hashtextextended`. |
| 4 | **Retailer management** | **Partially implemented** | `/app/api/local/distribution/route.ts` (`resource=retailers`), `/components/pages/PostgresWorkflow.tsx` (`PostgresRetailersPage`), `/components/pages/RetailersPage.tsx` (`addRetailer` demo-only) | `public.retailers`, `public.profiles` | Role-scoped read works in Local PG, but `salesman_name` returns `null` due to `profiles` RLS. Creating/editing retailers and assigning salesmen is **Demo-only**. No `POST/PATCH /api/local/retailers` route exists. | Add distributor-only `POST/PATCH /api/local/retailers` routes and fix `profiles` tenant-member display-name visibility. |
| 5 | **Salesman order creation** | **Implemented but not fully verified** | `/components/pages/PostgresWorkflow.tsx` (`PostgresOrderBuilder`), `/components/pages/PostgresVoiceDesk.tsx`, `/app/api/local/orders/confirm/route.ts`, `/lib/persistence/postgresOrderRepository.ts`, `/local-db/migrations/0002` & `0003` (`confirm_order`) | `public.orders`, `public.order_items`, `public.inventory`, `public.stock_movements` | Salesman can browse catalog, select assigned retailer, and create an order via UI or voice -> `POST /api/local/orders/confirm` (with idempotency key). **Gap:** Skips `'placed'` draft/review stage (immediately enters `'confirmed'`), ignores `schemes`, and live PG integration tests were skipped here due to no running DB. | Verify with live `npm run test:postgres`; optionally support `'placed'` status if distributor approval before confirmation is required, and compute scheme free units inside `confirm_order`. |
| 6 | **Order confirmation** | **Implemented but not fully verified** | `/app/api/local/orders/confirm/route.ts`, `/local-db/migrations/0002_inventory_transactions.sql` & `0003_order_idempotency.sql` (`confirm_order`), `/lib/domain/actions.ts` (`advanceOrder` demo-only) | `public.orders`, `public.order_items`, `public.inventory`, `public.stock_movements` | In PostgreSQL, order creation and confirmation are fused into a single atomic `confirm_order` RPC (orders start at `'confirmed'`; `'placed'` does not exist in `orders.status` CHECK constraint). Live PG test could not run in this container. | Either document fused confirmation explicitly or add `'placed'` status + `POST /api/local/orders/[orderId]/confirm` for distributor approval workflows. |
| 7 | **Stock reservation** | **Implemented but not fully verified** | `/local-db/migrations/0002_inventory_transactions.sql` (`confirm_order`, `cancel_order`, `dispatch_order`), `0003_order_idempotency.sql` | `public.inventory` (`reserved`), `public.stock_movements` (`reservation`, `release`) | Atomic row-locked (`FOR UPDATE`) stock reservation is implemented in `confirm_order`, and `inventory` enforces `reserved <= on_hand`. **Gap:** `cancel_order` (releasing reservations) has **no HTTP route or UI**, so reservations cannot be released via the app! Also Demo mode has **no stock reservation** at all (deducts only at dispatch). | Expose `POST /api/local/orders/[orderId]/cancel` + UI action so distributors can release reserved stock; verify concurrency tests against live Local PG. |
| 8 | **Dispatch and stock deduction** | **Partially implemented** | `/local-db/migrations/0002_inventory_transactions.sql` (`advance_order_stage`, `dispatch_order`), `/lib/persistence/postgresOrderRepository.ts`, `/lib/domain/actions.ts` (`dispatchOrder` demo-only) | `public.orders`, `public.inventory`, `public.stock_movements` (`dispatch`) | `advance_order_stage` and `dispatch_order` RPCs exist in PostgreSQL and `postgresOrderRepository.ts`, deducting `on_hand` and `reserved` atomically. However, **zero HTTP routes and zero Postgres UI controls exist** to pack, ready, or dispatch orders. Also lacks delivery acceptance check before dispatch/pickup. | Create `POST /api/local/orders/[orderId]/stage` and `POST /api/local/orders/[orderId]/dispatch` routes, wire into `PostgresOrdersPage` / order detail, and enforce delivery acceptance rules. |
| 9 | **Delivery assignment** | **Partially implemented** | `/local-db/migrations/0002_inventory_transactions.sql` (`assign_order_delivery`), `/lib/persistence/postgresOrderRepository.ts`, `/lib/domain/actions.ts` (`assignDelivery` demo-only) | `public.orders` (`assigned_delivery_user_id`), `public.deliveries` | `assign_order_delivery` RPC exists in PG + repo, but has **zero HTTP routes and zero UI** in Postgres mode. Furthermore, it only sets `orders.assigned_delivery_user_id` without creating a `deliveries` assignment record in `AWAITING_ACCEPTANCE` or supporting rejection/reassignment history (`deliveries` has `unique(order_id)`). | Add `POST /api/local/orders/[orderId]/assign-delivery`, create a `delivery_assignments` or multi-attempt `deliveries` record in `AWAITING_ACCEPTANCE`, and expose active delivery personnel lookup for distributors. |
| 10 | **Delivery acceptance** | **Not implemented** | `/local-db/migrations/0006_delivery_lifecycle.sql`, `0007_delivery_request_idempotency.sql`, `/lib/domain/actions.ts`, `/components/pages/OrderDetail.tsx`, `/components/pages/DeliveryRecorder.tsx` | `public.deliveries`, `public.delivery_events` | **Completely absent in BOTH Demo mode and Local PostgreSQL.** No `AWAITING_ACCEPTANCE`, `ACCEPTED`, or `REJECTED` state exists in DB constraints, RPCs, repositories, API routes, voice tools, or UI. Delivery personnel bypass acceptance completely. | Implement full state machine (`UNASSIGNED -> ASSIGNED -> AWAITING_ACCEPTANCE -> ACCEPTED / REJECTED -> PICKED_UP -> IN_TRANSIT -> DELIVERED / FAILED`) in PostgreSQL, APIs, UI, and voice tools. (See Section 9.) |
| 11 | **Delivery completion** | **Partially implemented** | `/local-db/migrations/0006_delivery_lifecycle.sql`, `0007_delivery_request_idempotency.sql` (`initialize_delivery`, `mutate_delivery`), `/lib/persistence/postgresDeliveryRepository.ts`, `/components/pages/DeliveryRecorder.tsx` (demo-only) | `public.deliveries`, `public.delivery_items`, `public.delivery_notes`, `public.delivery_events`, `public.orders` | DB RPCs `initialize_delivery` and `mutate_delivery` exist, plus `postgresDeliveryRepository.ts`, **but**: (1) **zero HTTP routes or UI** connect to them; (2) `mutate_delivery(..., 'complete')` **never updates `public.orders.status = 'delivered'`**; (3) no `refused_quantity` column or stock-return movement (`return`); (4) no `FAILED` delivery state; (5) no acceptance prerequisite. | Add `/api/local/deliveries/*` routes + Postgres delivery UI, enforce `IN_TRANSIT -> DELIVERED` transition, atomically update `orders.status = 'delivered'`, handle `refused_quantity` stock returns, and trigger invoice generation. |
| 12 | **Invoice generation** | **Demo-only** | `/lib/domain/invoice.ts` (`buildInvoice`, `allInvoices`), `/components/pages/BillingPages.tsx`, `/app/[role]/invoices/[invoiceId]/page.tsx` | **None (missing from PostgreSQL)** | Invoices are dynamically computed in browser memory from Demo orders (`buildInvoice`). Zero PostgreSQL tables, RPCs, or API routes exist. Direct URL `/[role]/invoices/[id]` leaks Demo UI even in Postgres mode. | Add migration creating `public.invoices` and `public.invoice_items` with RLS; generate immutable invoices atomically inside delivery completion RPC based on delivered quantities and earned scheme entitlements. |
| 13 | **Payment recording** | **Demo-only** | `/lib/domain/actions.ts` (`recordPayment`, `verifyPayment`), `/components/pages/BillingPages.tsx` (`PaymentsPage`), `/lib/agent/executor.ts` (`toolPayment`) | **None (missing from PostgreSQL)** | Distributor verified payments and retailer reported (`awaiting`) payments exist only in `DemoProvider`. `POSTGRES_DISTRIBUTOR_VOICE_TOOLS` and `POSTGRES_RETAILER_VOICE_TOOLS` explicitly omit payment tools. | Add `public.payments` and `public.payment_allocations` tables with idempotent RPCs (`record_payment`, `report_payment`, `verify_payment`), `/api/local/payments/*` routes, Postgres UI, and voice tools. |
| 14 | **Retailer outstanding balance** | **Demo-only** | `/lib/domain/invoice.ts` (`allocatePayments`, `retailerLedger`), `/components/pages/BillingPages.tsx`, `/lib/agent/executor.ts` (`toolBalance`) | **None (missing from PostgreSQL)** | FIFO oldest-first payment allocation and outstanding/advance balance calculation exist only in client-side `lib/domain/invoice.ts`. No PostgreSQL ledger view, table, or endpoint exists. | Add deterministic PostgreSQL ledger query/function backed by `invoices`, `payments`, and `payment_allocations` (counting only verified payments) and expose via `/api/local/ledger`. |
| 15 | **Schemes and offers** | **Partially implemented** | `/local-db/migrations/0008_persistent_schemes.sql`, `/app/api/local/distribution/route.ts` (`resource=schemes`), `/components/pages/SchemesPages.tsx` (`OffersPage postgres`), `/lib/domain/pricing.ts` (demo-only) | `public.schemes` | `public.schemes` table exists and retailers can read active offers via `GET /api/local/distribution?resource=schemes` (though `/retailer/offers` is omitted from `POSTGRES_NAV`!). **Critical gaps:** (1) Distributors & salesmen get `403` reading `resource=schemes`; (2) zero APIs/RLS policies to create/pause/end schemes; (3) `confirm_order` hardcodes `free_quantity = 0` and **never applies schemes** to PostgreSQL orders! | Allow distributors/salesmen to read schemes, add distributor CRUD RPCs/routes for `schemes`, include `'offers'`/`'schemes'` in `POSTGRES_NAV`, and evaluate eligible schemes server-side inside `confirm_order` (recording `scheme_id`, `free_quantity`, and discount). |

---

## 8. Voice-Agent Architecture Audit

### 8.1 Pipeline & Local Model Stack

| Component | File Path | Configuration / Implementation | Live Status (Audit Container) |
|---|---|---|---|
| **LLM Intent Extractor** | `/lib/agent/ollama.ts`, `/app/api/agent/extract/route.ts` | Local Ollama (`OLLAMA_HOST` default `http://127.0.0.1:11434`), default model **`gemma3:4b`** (`SUTR_LLM_MODEL`), `temperature: 0`, `think: false`, JSON-Schema constrained decoding (`modelOutputJsonSchema(allowedTools)`), 30s timeout. Localhost-only via `assertLocalHost()`. | **UNREACHABLE** (no Ollama server running in container) |
| **Deterministic Fast-Path & Fallback** | `/lib/agent/engine.ts`, `/lib/agent/rules.ts`, `/lib/agent/nlp.ts` | Hindi/Hinglish/English deterministic rule parser handles high-confidence (`>= 0.7`) fast-path reads/drafts without LLM calls, acts as automatic fallback when Ollama is down, and grounds LLM numbers/directions/entities (`groundOutput`, `completeWithRuleArgs`). | **Verified via 218 unit tests** |
| **Speech-to-Text (STT)** | `/services/voice/server.py`, `/app/api/voice/stt/route.ts` | Local FastAPI service (`127.0.0.1:8765`) running **`shruti-onnx`** (`Shruti.load("hindi")` for Hindi/Hinglish/English) with optional **`whisper.cpp`** (`ggml-large-v3-turbo-q5_0.bin` on loopback port `8178`), 16 kHz mono 16-bit PCM WAV, 4 MB max, RMS silence filter + repetition loop detector. Falls back to browser `SpeechRecognition`. | **UNREACHABLE** (Python service not running) |
| **Text-to-Speech (TTS)** | `/services/voice/server.py`, `/app/api/voice/tts/route.ts` | Local **Piper TTS** ONNX voices (`hi_IN-priyamvada-medium.onnx`, `en_US-lessac-medium.onnx`), 600-char cap. Falls back to browser `speechSynthesis`. | **UNREACHABLE** (Python service not running) |
| **Role-Specific Agents** | `/lib/agent/agents.ts`, `/lib/agent/executor.ts` | 4 distinct agents (`distributor`, `salesman`, `retailer`, `delivery`) with per-role `allowedTools` enforced at three layers: constrained JSON schema, `engine.ts` deterministic role guard, and `executor.ts:runTool` / `executeConfirmed`. | **Verified** |
| **Confirmation Safety Gate** | `/lib/agent/engine.ts:315-339`, `/lib/agent/useVoiceAgent.ts:198` | All mutating tools produce a `confirmation` object with a TTL (`CONFIRMATION_TTL_MS`). In PostgreSQL mode (`allowVoiceConfirm: false` forced at `useVoiceAgent.ts:254` and `source !== 'voice'` checked at line 198), a spoken "yes" **cannot** commit mutations — explicit tap/typed confirmation is required. | **Strong safety gate** |

### 8.2 Voice Agent PostgreSQL Persistence Matrix (`lib/agent/postgresTools.ts`, `lib/agent/useVoiceAgent.ts`, `components/pages/PostgresVoiceDesk.tsx`)

| Operation | Demo Mode Voice | PostgreSQL Mode Voice | Exact Code Evidence & Gaps |
|---|---|---|---|
| **Order Creation** | Yes (`placeOrder` in `DemoProvider`) | **Yes (Salesman & Retailer)** | `useVoiceAgent.ts:199-221` intercepts confirmed `submit_order` and posts idempotent payload to `POST /api/local/orders/confirm`. **Gap:** `/retailer/voice` is hidden from `POSTGRES_NAV` (`lib/data/mode.ts:11`), though reachable by direct URL. |
| **Inventory Changes** | Yes (`adjustStock` in `DemoProvider`) | **Yes (Distributor)** | `useVoiceAgent.ts:222-243` intercepts confirmed `adjust_stock` and posts idempotent payload to `POST /api/local/inventory/adjust`. **Gap:** `/distributor/voice` is hidden from `POSTGRES_NAV` (`lib/data/mode.ts:9`). |
| **Delivery Updates** | Yes (`delivery_report`, `delivery_set_note`, `complete_delivery` in Demo) | **READ-ONLY (`list_deliveries`, `get_delivery` only)** | `POSTGRES_DELIVERY_VOICE_TOOLS` (`lib/agent/postgresTools.ts:17-19`) excludes ALL mutating delivery tools. Delivery voice agent **cannot** accept, reject, start, report discrepancies, add notes, or complete deliveries in PostgreSQL. Also `/delivery/voice` is hidden from `POSTGRES_NAV`. |
| **Payments** | Yes (`record_payment`, `report_payment`, `list_payments`, `get_balance`) | **NOT CONNECTED (Refused)** | Excluded from `POSTGRES_*_VOICE_TOOLS` because no payment/invoice tables or APIs exist in PostgreSQL. |
| **Schemes** | Yes (`create_scheme`, `list_schemes`, `check_scheme`) | **Retailer read-only (`list_schemes`)** | Only `POSTGRES_RETAILER_VOICE_TOOLS` includes `list_schemes`. Distributors/salesmen cannot query or create schemes via Postgres voice. |
| **Voice Audit Trail** | In-memory `voiceActivity` (8 entries) | **Not persisted** | `useVoiceAgent.ts:280` skips `logVoice` when `persistence` is active; no `voice_audit_logs` table exists. |

### 8.3 Recorded Offline Benchmark Artifact (`tests/live/results/gemma3_4b.json`)
The repository contains a previously recorded benchmark for `gemma3:4b` (161 commands across 4 roles):
- **Seen-in-prompt (30 commands):** 100% tool & grounded-args accuracy.
- **Held-out (131 commands):** 88.5% tool accuracy, 84.7% grounded-args accuracy, 83.2% raw-args accuracy.
- **Outcome / clarification probes (12 cases):** 75.0% accuracy (9/12 passed).
- **Latency:** 1,053 ms median, 1,689 ms p90.  
*(Note: Could not be re-executed live in this container because Ollama is not running.)*

---

## 9. Delivery Acceptance Bug — Forensic Root Cause Analysis (High Priority)

### 9.1 Why a Delivery Person Can Mark an Order Delivered Without Accepting the Assignment

The bug is **architectural across all three layers** (Demo UI/domain, PostgreSQL schema/RPCs, and missing API/UI integration):

#### Layer 1 — Demo Mode Execution Path (Active Default Runtime)
1. **No acceptance status exists in the domain model** (`/lib/domain/types.ts` & `/lib/domain/actions.ts:25-33`):
   - `OrderStatus` only defines: `placed -> confirmed -> packing -> ready -> out_for_delivery -> delivered` (plus `cancelled`).
   - There is no delivery-assignment entity or acceptance status (`AWAITING_ACCEPTANCE`, `ACCEPTED`, `REJECTED`, `PICKED_UP`, `IN_TRANSIT`, `FAILED`).
2. **Silent assignment without consent** (`/lib/domain/actions.ts:100-114`, `assignDelivery`):
   - Sets `order.assignedToId = person.id` directly when `order.status` is `'packing'` or `'ready'`. No pending-acceptance state is created.
3. **Unconditional dispatch & premature stock deduction** (`/lib/domain/actions.ts:116-154`, `dispatchOrder`):
   - Checks only `if (order.status !== 'ready')` and `if (!order.assignedToId)` — **never checks whether the delivery person accepted the assignment**. Immediately sets `status = 'out_for_delivery'` and deducts stock.
4. **Direct delivery completion without acceptance or assignee check** (`/components/pages/OrderDetail.tsx:124`, `/components/pages/DeliveryRecorder.tsx:61-72`, `/lib/domain/actions.ts:191-249`):
   - `OrderDetail.tsx:124` immediately mounts `<DeliveryRecorder order={order} />` whenever `role === 'delivery' && order.status === 'out_for_delivery' && order.assignedToId === persona.scopeId`.
   - `DeliveryRecorder.tsx:147-161` presents `"Review and complete"` -> `"Confirm delivery"`, calling `recordDelivery()`.
   - `recordDelivery()` (`lib/domain/actions.ts:202`) checks **only** `if (order.status !== 'out_for_delivery')` — it checks **zero acceptance flags** and does **not even verify `order.assignedToId === byId`**!
   - The voice agent (`lib/agent/executor.ts:204-209`, `348-361`) follows the exact same shortcut: `complete_delivery` calls `recordDelivery()` directly on any `out_for_delivery` order.

#### Layer 2 — Local PostgreSQL Schema & RPC Layer (`0002`, `0006`, `0007`)
1. **Incompatible `deliveries.status` constraint** (`/local-db/migrations/0006_delivery_lifecycle.sql:9`):
   - `status text not null check (status in ('assigned', 'in_progress', 'completed'))` — **completely omits** `unassigned`, `awaiting_acceptance`, `accepted`, `rejected`, `picked_up`, `in_transit`, and `failed`.
2. **Broken reassignment constraint** (`/local-db/migrations/0006_delivery_lifecycle.sql:15`):
   - `unique (order_id)` allows only **one `deliveries` row per order ever**, making it impossible to retain an audit trail of rejected assignments and subsequent reassignments.
3. **Assignment & Dispatch skip acceptance** (`/local-db/migrations/0002_inventory_transactions.sql:134-196`):
   - `assign_order_delivery` only sets `orders.assigned_delivery_user_id`; it does not create a delivery offer or set `AWAITING_ACCEPTANCE`.
   - `dispatch_order` deducts `on_hand` and transitions `orders.status = 'out_for_delivery'` with **no requirement that the delivery person accepted**.
4. **Mutation RPC allows completion without acceptance & breaks order sync** (`/local-db/migrations/0007_delivery_request_idempotency.sql:16-100`):
   - `initialize_delivery` creates a `deliveries` row directly in `'assigned'` once `orders.status = 'out_for_delivery'`.
   - `mutate_delivery` supports only `'start'` (`assigned -> in_progress`), `'delivered'`, `'missing'`, `'damaged'`, `'note'`, and `'complete'` (`in_progress -> completed`). There is **no `'accept'`, `'reject'`, `'pickup'`, `'in_transit'`, or `'fail'` action**.
   - **Critical data-integrity bug:** `mutate_delivery(..., 'complete')` sets `deliveries.status = 'completed'` (`0007:73`) **without updating `public.orders.status` to `'delivered'`**! In fact, **no SQL function in migrations 0001–0008 ever sets `public.orders.status = 'delivered'`**!
   - **Missing refused-stock return:** `delivery_items` has `delivered_quantity`, `missing_quantity`, `damaged_quantity` — no `refused_quantity` and no `stock_movements` `'return'` insertion.

#### Layer 3 — Missing API & UI Integration in PostgreSQL Mode
- Zero `/app/api/local/deliveries/*` routes exist.
- `lib/persistence/postgresDeliveryRepository.ts` is unused dead code at runtime.
- `POSTGRES_NAV.delivery` (`lib/data/mode.ts:12`) only lists `['overview']`, and `PostgresOverview` crashes with HTTP 403 for delivery users because it requests `resource=inventory`.

### 9.2 Compatibility Audit Against Required Delivery State Machine & 9 Business Rules

**Required State Machine:**
```text
UNASSIGNED -> ASSIGNED -> AWAITING_ACCEPTANCE ->
   ├── REJECTED -> (returns to UNASSIGNED / REASSIGNMENT)
   └── ACCEPTED -> PICKED_UP -> IN_TRANSIT ->
         ├── DELIVERED
         └── FAILED
```

| # | Required Business Rule | Demo Mode Status | PostgreSQL Status | Exact Gap |
|---|---|---|---|---|
| 1 | Distributor assigns order to a delivery person | Implemented (silent) | DB RPC only (`assign_order_delivery`), no HTTP/UI | Does not enter `AWAITING_ACCEPTANCE` or create assignment record. |
| 2 | Order enters `AWAITING_ACCEPTANCE` | **Not implemented** | **Not implemented** | Status does not exist in `OrderStatus` or `deliveries.status`. |
| 3 | Delivery person must explicitly accept or reject | **Not implemented** | **Not implemented** | No accept/reject UI, API, voice tool, or SQL action. |
| 4 | Rejected assignments return order to distributor for reassignment | **Not implemented** | **Not implemented** | `deliveries.unique(order_id)` actively blocks storing rejected + reassigned attempts; `orders.assigned_delivery_user_id` cannot be cleared on rejection. |
| 5 | Delivery cannot be started before acceptance | **Violated** | **Violated** | Demo allows direct `recordDelivery` on `out_for_delivery`; PG `mutate_delivery('start')` runs directly from `'assigned'`. |
| 6 | Delivery cannot be marked delivered before acceptance and in-transit status | **Violated (Core Bug)** | **Violated (Core Bug)** | Neither `ACCEPTED`, `PICKED_UP`, nor `IN_TRANSIT` exists or is checked prior to completion. |
| 7 | Only the assigned delivery person can accept, reject, start, or complete | Partially enforced (UI only; `recordDelivery` lacks `assignedToId === byId` check) | Partially enforced (`mutate_delivery` checks `assigned_user_id = auth.uid()`, but `initialize_delivery` also allows distributor; no HTTP route) | Must enforce `assigned_user_id = auth.uid()` strictly for accept/reject/pickup/in_transit/complete/fail. |
| 8 | Delivery status transitions must be enforced in backend & PostgreSQL | **Not implemented** | **Incomplete** | PG enforces only `assigned -> in_progress -> completed` with no link back to `orders.status` and no HTTP routes. |
| 9 | Every state transition must be logged in database with timestamp and actor | Demo-only (`order.events` array in `sessionStorage`) | Partial (`delivery_events` logs 5 legacy events only; no `order_events` table; no rejection/reassignment/acceptance events) | Expand `delivery_events` (and add `order_events`) to log every transition with `actor_id`, `from_status`, `to_status`, `reason`, `created_at`. |

---

## 10. Database Integrity Assessment

### 10.1 Strengths
- **Atomic concurrency control:** `confirm_order`, `dispatch_order`, `cancel_order`, and `adjust_inventory_stock` lock `public.inventory` rows with `FOR UPDATE` (ordered by `product_id` in `confirm_order` to avoid deadlocks!).
- **Invariant constraints:** `inventory` enforces `on_hand >= 0` and `reserved >= 0 and reserved <= on_hand`; `order_items` computes `line_total` via a stored generated column; composite tenant FKs prevent cross-tenant linking.
- **Idempotency:** `confirm_order`, `adjust_inventory_stock`, `initialize_delivery`, and `mutate_delivery` enforce request-key deduplication with SHA-256 payload fingerprints, rejecting conflicting payload retries with `409`.
- **Least-privilege DB role:** `sutr_app` has no superuser/bypassrls rights and zero direct write privileges on ledger/inventory/order tables.

### 10.2 Integrity Defects & Risks
1. **Orphaned Order Status on Delivery Completion (`0007_delivery_request_idempotency.sql:70-75`):** Completing a delivery updates `public.deliveries.status = 'completed'` while leaving `public.orders.status = 'out_for_delivery'` permanently out of sync.
2. **Broken Reassignment Cardinality (`0006_delivery_lifecycle.sql:15`):** `unique (order_id)` on `public.deliveries` prevents preserving rejected/reassigned delivery history. Must be replaced with a partial unique index on active non-rejected deliveries (e.g., `WHERE status NOT IN ('rejected', 'failed')`) or a separate `public.delivery_assignments` table.
3. **Schemes Disconnected from Order Pricing & Stock (`0002:77`, `0008`):** `confirm_order` hardcodes `free_quantity = 0` and never queries `public.schemes`. Even when active Buy-X-Get-Y schemes exist in PostgreSQL, orders reserve/deduct zero free units and grant zero discounts.
4. **32-Bit Advisory Lock Collision Risk (`0004_distributor_stock_adjustment.sql:39`):** `adjust_inventory_stock` uses 32-bit `pg_advisory_xact_lock(hashtext(...))` instead of 64-bit `hashtextextended(..., 0)` used in `0003` and `0007`.
5. **Missing Refused-Goods Return Logic (`0006`, `0007`):** `stock_movements.movement_type` defines `'return'`, but no SQL function inserts `'return'` movements or increments `inventory.on_hand` when a retailer refuses goods at delivery.
6. **Delivery RLS Excludes Retailer & Salesman (`0006:56-66`):** Only `distributor` and `assigned_user_id` can read `deliveries`, `delivery_items`, `delivery_notes`, and `delivery_events`. Retailers and salesmen cannot view delivery discrepancies or delivery notes for their own orders.
7. **Missing `public.orders` `order_events` & Billing Tables:** No relational persistence for invoices, payments, allocations, or order lifecycle audit trail.
8. **Deadlock Ordering in `dispatch_order` & `cancel_order` (`0002:184`, `222`):** Unlike `confirm_order` (which sorts product IDs before locking), `dispatch_order` and `cancel_order` execute `update public.inventory ... from public.order_items` without explicit `ORDER BY product_id` locking first, creating a minor deadlock risk under concurrent multi-SKU order mutations.

---

## 11. Test Results (Actual Execution Output)

All commands were executed directly in `/app/applet` without altering any code.

| Command | Result | Exit Code | Exact Evidence |
|---|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | **FAILED** | `2` | 2 TypeScript errors in 3D UI wrappers (0 errors in backend/DB/agent files):<br>1. `components/three/DeliveryRouteTopology.tsx(67,15): error TS2769: Property 'onReady' does not exist on type 'IntrinsicAttributes & Props'`<br>2. `components/three/WarehouseDigitalTwin.tsx(107,15): error TS2769: Property 'onReady' does not exist on type 'IntrinsicAttributes & Props'` |
| `npm test` (`vitest run`) | **PASSED (with 1 skipped suite)** | `0` | **Test Files:** 17 passed \| 1 skipped (18 total)<br>**Tests:** 218 passed \| 7 skipped (225 total) in 5.80s.<br>Passed: `domain.test.ts` (32), `agent/nlp.test.ts` (25), `agent/safety.test.ts` (27), `voice.test.ts` (19), `agent/salesman.test.ts` (16), `agent/retailer.test.ts` (15), `app.test.ts` (14), `agent/distributor.test.ts` (13), `agent/delivery.test.ts` (12), `agent/persistent-scope.test.ts` (10), `voice.engines.test.ts` (9), `agent/asr-variants.test.ts` (7), `backend/schema.test.ts` (6), `agent/postgres-state.test.ts` (5), `agent/scenarios.test.ts` (4), `backend/env.test.ts` (3), `agent/postgres-voice-tools.test.ts` (1).<br>**Skipped:** `tests/postgres/local.integration.test.ts` (7 tests skipped because `DATABASE_URL` and `LOCAL_ADMIN_DATABASE_URL` are unset). |
| `npm run test:postgres` (`LOCAL_POSTGRES_REQUIRED=1 vitest run tests/postgres`) | **FAILED** | `1` | `FAIL tests/postgres/local.integration.test.ts`: `Error: Set DATABASE_URL and LOCAL_ADMIN_DATABASE_URL to run local PostgreSQL integration tests.` (No PostgreSQL server or `.env.local` in audit container.) |
| `npm run build` (`next build`) | **FAILED** | `1` | Failed during webpack compilation of `app/layout.tsx` (`next/font/google` loading `Plus_Jakarta_Sans`): `TypeError: Cannot read properties of null (reading '1') at next/dist/compiled/@next/font/dist/google/loader.js:122:78` (no Google Fonts network access in container; would also hit the 2 `TS2769` errors during Next.js typecheck). |
| Live service probes | **UNREACHABLE** | — | Local PostgreSQL: not installed/running; Ollama (`127.0.0.1:11434`): UNREACHABLE; Python Voice Service (`127.0.0.1:8765`): UNREACHABLE. |

**Notable Test Coverage Gap:** Even when `tests/postgres/local.integration.test.ts` runs against a live PostgreSQL instance, it has **zero tests** covering `0006_delivery_lifecycle.sql`, `0007_delivery_request_idempotency.sql`, `0008_persistent_schemes.sql`, or `postgresDeliveryRepository.ts`!

---

## 12. Known Bugs and Risks (Detailed Register)

1. **Bug: Delivery completion without acceptance (Critical)**
   - **File paths:** `/lib/domain/actions.ts` (`assignDelivery`, `dispatchOrder`, `recordDelivery`), `/components/pages/OrderDetail.tsx:124`, `/components/pages/DeliveryRecorder.tsx:61-72`, `/local-db/migrations/0006_delivery_lifecycle.sql:9`, `/local-db/migrations/0007_delivery_request_idempotency.sql:45-100`
   - **Database tables:** `public.deliveries`, `public.orders`, `public.delivery_events`
   - **Status:** Broken in both Demo and PostgreSQL layers.
   - **Evidence:** No `AWAITING_ACCEPTANCE`, `ACCEPTED`, `REJECTED`, `PICKED_UP`, `IN_TRANSIT`, or `FAILED` states exist; completion executes directly from `out_for_delivery` (Demo) or `in_progress` without acceptance (PG).
   - **Recommended correction:** Implement full delivery state machine in PostgreSQL migration `0009+`, enforce server-side RPC guards + API routes, and update delivery UI and voice tools.

2. **Bug: PostgreSQL delivery completion never updates `orders.status` (Critical)**
   - **File path:** `/local-db/migrations/0007_delivery_request_idempotency.sql:70-75` (`mutate_delivery`)
   - **Database tables:** `public.deliveries`, `public.orders`
   - **Status:** Partially implemented / broken sync.
   - **Evidence:** `mutate_delivery` updates `public.deliveries.status = 'completed'` and never updates `public.orders.status = 'delivered'`. No SQL function in migrations 0001–0008 ever sets `orders.status = 'delivered'`.
   - **Recommended correction:** Atomically update `public.orders set status = 'delivered'` (and create invoice + handle refused-stock returns) inside the delivery completion transaction.

3. **Bug: Delivery Overview crashes with HTTP 403 in PostgreSQL mode (High)**
   - **File path:** `/components/pages/PostgresWorkflow.tsx:180-190` (`PostgresOverview`) & `/app/api/local/distribution/route.ts:21-23` (`GET`)
   - **Database tables:** `public.inventory`
   - **Status:** Broken for `delivery` role.
   - **Evidence:** `PostgresOverview` unconditionally invokes `useLocalRows('inventory')` even when `role === 'delivery'`. The API returns `403` (`"Inventory access is not available for this role."`), triggering `orders.error || inventory.error` and blocking the overview screen.
   - **Recommended correction:** Skip fetching `inventory` when `role === 'delivery'` (and replace the `/delivery/orders` link with `/delivery/deliveries`).

4. **Bug: Demo data leakage on detail routes in PostgreSQL mode (High)**
   - **File paths:** `/app/[role]/orders/[orderId]/page.tsx`, `/app/[role]/invoices/[invoiceId]/page.tsx`
   - **Database tables:** `public.orders`, `public.order_items` (bypassed)
   - **Status:** Mode-isolation violation.
   - **Evidence:** Both routes render Demo `OrderDetail` / `InvoiceDetail` directly without checking `getDataMode() === 'postgres'`.
   - **Recommended correction:** Branch on `getDataMode() === 'postgres'` to render PostgreSQL-backed detail pages (or `PostgresNotConnected`).

5. **Bug: Unauthenticated & CSRF-unprotected Voice & LLM API routes (Critical Security)**
   - **File paths:** `/app/api/agent/extract/route.ts`, `/app/api/voice/stt/route.ts`, `/app/api/voice/tts/route.ts`, `/app/api/voice/health/route.ts`
   - **Database tables:** None (invokes Ollama / Shruti / Whisper / Piper)
   - **Status:** Missing auth & CSRF protection.
   - **Evidence:** Zero calls to `getLocalSessionFromRequest` or `validateSameOrigin`.
   - **Recommended correction:** Require local session + same-origin check when in local/postgres mode and enforce rate limiting.

6. **Bug: `salesman_name` always returns `null` for distributors/retailers in PostgreSQL (Medium)**
   - **File paths:** `/local-db/migrations/0001_core_schema.sql:259` (`profiles` RLS), `/app/api/local/distribution/route.ts:63-66`
   - **Database tables:** `public.profiles`, `public.retailers`
   - **Status:** Silent data loss in query join.
   - **Evidence:** `profiles` RLS only permits `id = auth.uid()`, filtering out other users' rows in the `LEFT JOIN`.
   - **Recommended correction:** Add a tenant-scoped `SELECT` RLS policy on `public.profiles` (or a secure `SECURITY DEFINER` tenant-directory view returning `id, display_name` only).

7. **Bug: `schemes` table is ignored during order confirmation & inaccessible to distributors (High)**
   - **File paths:** `/local-db/migrations/0002_inventory_transactions.sql:77`, `/local-db/migrations/0008_persistent_schemes.sql`, `/app/api/local/distribution/route.ts:20`
   - **Database tables:** `public.schemes`, `public.order_items`, `public.inventory`
   - **Status:** Disconnected / retailer read-only.
   - **Evidence:** `distribution/route.ts:20` rejects `distributor` and `salesman` with `403` for `resource=schemes`; `confirm_order` hardcodes `free_quantity = 0`.
   - **Recommended correction:** Permit `distributor`/`salesman` reads, add scheme write APIs, and evaluate active schemes inside `confirm_order` (including reserving `quantity + free_quantity`).

8. **Bug: Navigation mismatch hides working PostgreSQL pages (`voice`, `offers`) (Medium)**
   - **File paths:** `/lib/data/mode.ts:8-13` (`POSTGRES_NAV`), `/components/pages/PageRouter.tsx:20-31`, `/components/pages/PostgresVoiceDesk.tsx`
   - **Database tables:** N/A
   - **Status:** Reachable only via direct URL.
   - **Evidence:** `PostgresVoiceDesk` supports `distributor`, `retailer`, `salesman`, `delivery`, and `OffersPage` supports `postgres` mode for `retailer`, yet `POSTGRES_NAV` omits `'voice'` for 3 roles and omits `'offers'` for `retailer`.
   - **Recommended correction:** Align `POSTGRES_NAV` with every connected PostgreSQL page once delivery/voice gaps are resolved.

9. **Bug: TypeScript compilation errors in 3D visualization wrappers (High)**
   - **File paths:** `/components/three/DeliveryRouteTopology.tsx:67`, `/components/three/WarehouseDigitalTwin.tsx:107`
   - **Database tables:** N/A
   - **Status:** Breaks `npm run typecheck` (`exit 2`).
   - **Evidence:** Passing `onReady` prop to child 3D scene components whose `Props` interface omits `onReady`.
   - **Recommended correction:** Add optional `onReady?: () => void` to `DeliveryRouteScene` and `WarehouseStockScene` props (or remove the unused prop).

10. **Bug: Delivery role sees monetary totals on Demo `MyDeliveries` cards (Low)**
    - **File path:** `/components/pages/DeliveriesPage.tsx:236-238`
    - **Database tables:** N/A (Demo)
    - **Status:** Role-privacy inconsistency.
    - **Evidence:** Renders `formatINR(bill.amount)` despite `OrderDetail.tsx:56` and `distribution/route.ts:71` hiding prices from delivery personnel.
    - **Recommended correction:** Remove monetary total badge from `MyDeliveries`.

---

## 13. Missing Functionality (Local PostgreSQL Parity Gaps)

### Missing Database Schema
- `public.delivery_assignments` (or redesigned `public.deliveries` without `unique(order_id)` + full state machine enum/check)
- `public.order_events` (immutable audit trail of every order status change)
- `public.invoices` & `public.invoice_items`
- `public.payments` & `public.payment_allocations`
- `public.voice_audit_logs` (optional server-side audit of confirmed voice actions)

### Missing Next.js Local PostgreSQL API Endpoints
- `POST/PATCH /api/local/products` (create/edit product + opening stock)
- `POST/PATCH /api/local/retailers` (create/edit retailer + salesman assignment)
- `GET /api/local/distribution?resource=movements` & `resource=delivery-staff`
- `POST /api/local/orders/[orderId]/stage` (`packing`, `ready`)
- `POST /api/local/orders/[orderId]/assign-delivery`
- `POST /api/local/orders/[orderId]/dispatch`
- `POST /api/local/orders/[orderId]/cancel`
- `GET /api/local/deliveries` & `GET /api/local/deliveries/[deliveryId]`
- `POST /api/local/deliveries/[deliveryId]/accept` & `/reject`
- `POST /api/local/deliveries/[deliveryId]/pickup` & `/in-transit`
- `POST /api/local/deliveries/[deliveryId]/report-items`, `/note`, `/complete`, `/fail`
- `GET /api/local/invoices` & `GET /api/local/invoices/[invoiceId]`
- `GET /api/local/payments`, `POST /api/local/payments` (record/report), `POST /api/local/payments/[paymentId]/verify`
- `GET /api/local/ledger` (retailer outstanding balance & FIFO invoice allocation)
- `POST/PATCH /api/local/schemes` (create/pause/resume/end schemes)

### Missing PostgreSQL UI & Voice Integrations
- PostgreSQL Order Detail page with stage progression, delivery assignment, dispatch, and cancel controls
- PostgreSQL Delivery Board (distributor) and Delivery Partner acceptance/execution screen (with accept/reject/pickup/in-transit/complete/fail actions)
- PostgreSQL Inventory adjustment form + product creation + stock movement log
- PostgreSQL Retailer creation/edit & salesman route assignment UI
- PostgreSQL Invoices, Payments, and Retailer Ledger pages
- PostgreSQL Scheme management UI
- PostgreSQL Voice mutations for delivery acceptance/discrepancy/completion, payments, and schemes

---

## 14. Recommended Architecture Improvements (Preserving Local PostgreSQL)

1. **Preserve the Existing Local PostgreSQL Core:** Keep `pg.Pool`, `withLocalUser` (`set_config('sutr.user_id', $1, true)`), `sutr_app` non-bypassrls least-privilege role, composite tenant foreign keys, and `SECURITY DEFINER` transactional RPCs. Do **not** migrate to Supabase; retire or quarantine legacy `/app/api/backend/*` and `/supabase/*` paths once local PostgreSQL reaches parity.
2. **Adopt a Strict Delivery State Machine Migration (`0009_delivery_acceptance_workflow.sql`):**
   - Replace `deliveries.status` check with:
     `'awaiting_acceptance' | 'accepted' | 'rejected' | 'picked_up' | 'in_transit' | 'delivered' | 'failed'` (with `UNASSIGNED` represented by an order having no active non-rejected delivery assignment).
   - Drop `unique (order_id)` and replace with a partial unique index `create unique index deliveries_one_active_per_order on public.deliveries (order_id) where status not in ('rejected', 'failed')`.
   - Enforce legal transitions inside PostgreSQL RPCs (`assign_delivery_offer`, `accept_delivery`, `reject_delivery`, `mark_delivery_picked_up`, `mark_delivery_in_transit`, `record_delivery_quantities`, `complete_delivery`, `fail_delivery`):
     - `assign_delivery_offer`: distributor-only, order in `packing`/`ready`, inserts `deliveries` in `'awaiting_acceptance'`, sets `orders.assigned_delivery_user_id`.
     - `accept_delivery`: assigned delivery user only, requires `status = 'awaiting_acceptance' -> 'accepted'`.
     - `reject_delivery`: assigned delivery user only, requires `status = 'awaiting_acceptance' -> 'rejected'` with reason, clears `orders.assigned_delivery_user_id` so distributor can reassign.
     - `dispatch_order` / `mark_delivery_picked_up`: requires active delivery in `'accepted'` (never before acceptance!), deducts `on_hand` & `reserved`, moves delivery to `'picked_up'` and order to `'out_for_delivery'`.
     - `mark_delivery_in_transit`: assigned delivery user only, `'picked_up' -> 'in_transit'`.
     - `complete_delivery`: assigned delivery user only, requires `status = 'in_transit'`, validates delivered + missing + damaged + refused == ordered (plus free units), returns `refused_quantity` to `inventory.on_hand` with `movement_type = 'return'`, sets `deliveries.status = 'completed'`, **atomically sets `orders.status = 'delivered'`**, and generates the immutable invoice.
     - `fail_delivery`: assigned delivery user only, requires `status = 'in_transit'`, logs reason, returns undelivered truck stock to `inventory.on_hand` (`movement_type = 'return'`), and allows distributor re-dispatch/reassignment.
   - Add `public.order_events` and expand `public.delivery_events` to capture `from_status`, `to_status`, `actor_id`, `reason`, and `created_at` on every transition.
   - Update `deliveries` RLS to allow read access for the order's retailer and assigned salesman (while continuing to hide pricing from delivery personnel).
3. **Move Billing, Payments & Schemes into Transactional SQL (`0010_billing_and_payments.sql`):**
   - Create `public.invoices`, `public.invoice_items`, `public.payments`, and `public.payment_allocations` with tenant FKs, RLS, and idempotency keys.
   - Evaluate active `public.schemes` inside `confirm_order` (reserving `quantity + free_quantity`) and re-verify scheme eligibility on delivered quantities during `complete_delivery` invoice generation.
4. **Harden API Security & Middleware:**
   - Wrap `/api/agent/extract`, `/api/voice/stt`, `/api/voice/tts`, `/api/voice/health` with session authentication + `validateSameOrigin` + rate limiting.
   - Add IP + email rate limiting and constant-time login verification on `/api/local/auth/sign-in` and `sign-up`.
   - Fix `PostgresOverview` (skip `inventory` for delivery), guard `/[role]/orders/[orderId]` and `/[role]/invoices/[invoiceId]` in Postgres mode, and fix `profiles` tenant-member display-name visibility.
5. **Expand Automated Local PostgreSQL CI Tests:**
   - Extend `tests/postgres/local.integration.test.ts` to cover the entire delivery acceptance/rejection/reassignment/pickup/in-transit/completion/failure state machine, cross-user delivery spoofing attempts, refused-stock returns, scheme calculation, invoicing, payment verification, and FIFO ledger balances.

---

## 15. Prioritised Development Roadmap

### Phase P0 — Critical Bug Fixes & Security Hardening (Immediate)
1. **Fix Delivery Acceptance State Machine in PostgreSQL (`0009` migration) & Demo Mode:** Implement `AWAITING_ACCEPTANCE -> ACCEPTED / REJECTED -> PICKED_UP -> IN_TRANSIT -> DELIVERED / FAILED`, drop `unique(order_id)` for partial active index, sync `orders.status = 'delivered'` on completion, and handle refused-stock returns.
2. **Expose Missing Order & Delivery HTTP Routes:** Add `/api/local/orders/[orderId]/{stage,assign-delivery,dispatch,cancel}` and `/api/local/deliveries/*` (`list`, `get`, `accept`, `reject`, `pickup`, `in-transit`, `report-items`, `note`, `complete`, `fail`).
3. **Close Security & Mode-Leakage Gaps:** Authenticate & CSRF-protect `/api/agent/extract` and `/api/voice/*`; add rate limiting + constant-time check on `/api/local/auth/*`; fix `PostgresOverview` 403 for `delivery`; guard `/[role]/orders/[orderId]` and `/[role]/invoices/[invoiceId]` against Demo leakage; fix `DeliveryRouteTopology.tsx` & `WarehouseDigitalTwin.tsx` TS2769 build errors.

### Phase P1 — End-to-End Operational UI & Delivery/Order Persistence
1. **Build Postgres Order Detail & Dispatch Board UI:** Connect stage advancement, delivery assignment, rejection visibility, reassignment, dispatch, and cancellation to the new `/api/local/orders/*` routes.
2. **Build Postgres Delivery Partner Workspace:** Deliveries list, explicit Accept/Reject cards, Pickup/In-Transit controls, quantity/discrepancy recorder, and Complete/Fail actions.
3. **Complete Inventory, Product & Retailer Management:** Add `POST/PATCH /api/local/products`, `POST/PATCH /api/local/retailers`, stock-adjustment UI in `PostgresInventoryPage`, stock movement log, and `profiles` RLS fix for `salesman_name`.
4. **Upgrade Lock & Concurrency Safety:** Switch `adjust_inventory_stock` to 64-bit `hashtextextended` and enforce ordered inventory row locking in `dispatch_order` / `cancel_order`.

### Phase P2 — Billing, Payments, Ledger & Schemes Persistence
1. **Add Billing & Payment Schema (`0010` migration):** `invoices`, `invoice_items`, `payments`, `payment_allocations`, plus idempotent RPCs (`record_payment`, `report_payment`, `verify_payment`) and FIFO ledger queries.
2. **Wire Schemes into Order Confirmation & Invoicing:** Allow distributor/salesman scheme reads & distributor scheme CRUD; compute `free_quantity` / discounts inside `confirm_order` and recalculate earned entitlements on delivery completion.
3. **Build Postgres Billing & Schemes UI:** Connect `InvoicesPage`, `InvoiceDetail`, `PaymentsPage`, and `SchemesPage` to `/api/local/invoices`, `/api/local/payments`, `/api/local/ledger`, and `/api/local/schemes`.

### Phase P3 — Voice Agent Full Persistence & Verification Suite
1. **Connect Delivery, Payment & Scheme Voice Tools to Local PostgreSQL:** Expand `lib/agent/postgresTools.ts` and `useVoiceAgent.ts` with confirmation-gated delivery acceptance/rejection/completion, payment recording/reporting, and scheme management; enable `'voice'` and `'offers'` in `POSTGRES_NAV`.
2. **Run Full Local PostgreSQL & Live AI Verification Suite:** Execute `npm run typecheck`, `npm run build`, `npm test`, `npm run test:postgres` (with new delivery acceptance, billing, and scheme integration tests), and live Ollama (`gemma3:4b`) + Shruti/Piper pipeline benchmarks against a real local PostgreSQL instance.
