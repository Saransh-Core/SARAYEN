# Database schema and backend boundaries

## Local hackathon database

The primary runtime is local PostgreSQL. Apply `local-db/migrations/` in lexical order with `npm run db:migrate`; never apply the local and Supabase migration sets to the same database.

`0001_core_schema.sql` creates:

- Local identity tables `users` and `sessions`; passwords are stored only as scrypt hashes and session tokens only as SHA-256 hashes.
- Nine tenant-owned business tables: `distributors`, `profiles`, `memberships`, `retailers`, `products`, `inventory`, `stock_movements`, `orders` and `order_items`.
- UUID primary keys, tenant-scoped composite foreign keys, unique/check constraints, timestamps and indexes.
- RLS on all nine business tables and scoped policies for distributor, salesman, retailer and delivery memberships.
- A starter distributor (`slug = 'sutr-primary'`) with a generated UUID.

`0002_inventory_transactions.sql` contains atomic order confirmation, stage, delivery assignment, dispatch and cancellation functions. `0003_order_idempotency.sql` adds retry keys and moves the original confirmation transaction behind a checked wrapper.

`0005_retailer_inventory_read.sql` expands the inventory SELECT policy to retailer memberships. It adds no write permission: the retailer API exposes price and available-to-promise quantity only, and returns physical on-hand, reserved quantity and reorder level as `null`.

The local auth compatibility function `auth.uid()` reads `sutr.user_id` from the current transaction. Only server-side helpers set it, after resolving the opaque cookie token against the `sessions` table. The database is not exposed through a browser API. `sutr_app` is a non-superuser application role; it inherits authenticated read and function permissions, has narrowly scoped auth/session table access, and cannot directly write membership, inventory, order, item or stock-ledger tables. The app connects only through the Node `pg` pool.

## Ownership, roles and scope

- `distributors` is the tenant root. Every business row has an explicit `distributor_id`.
- `profiles.id` references a local `users.id`; a database trigger creates the profile when a local account is registered.
- `memberships` binds a user to one tenant and one role (`distributor`, `salesman`, `retailer`, or `delivery`). Retailer membership has a retailer ID protected by a composite tenant foreign key.
- Distributor members see their tenant. Salesmen see assigned retailers/orders. Retailers see their own retailer/order records. Delivery members see assigned orders and related permitted ledger entries.
- The browser cannot submit a role or membership. Signup makes an account only; trusted admin provisioning is required.
- Foreign keys enforce tenant consistency even if a server command is incorrect. RLS adds row-scoped protection to reads.

## Inventory transaction rules

Confirmation accepts product IDs, positive whole-number quantities and a caller request UUID. The database resolves role, retailer scope, tenant and product prices itself. It locks inventory in stable product-ID order, checks available stock (`on_hand - reserved`), creates the confirmed order and item price snapshots, reserves quantities and writes reservation movements in one transaction. A repeated request key and identical payload returns the original order. Reusing the key with different data fails.

Dispatch is permitted only for a ready order assigned to a same-tenant delivery member. It locks the order and stock, decrements physical `on_hand` and corresponding `reserved`, appends dispatch movements and advances status atomically. Cancellation before dispatch releases reservation while keeping order/items and ledger history. Constraints keep stock and reservation values nonnegative and reservation no higher than on-hand stock.

The persistent voice flow for salesmen and retailers uses the same confirmation transaction as the order form. Intent extraction receives a narrowed tool list; the model cannot call PostgreSQL. Drafts are transient browser memory scoped to the authenticated user and role. Explicit confirmation sends only the distributor, retailer, product IDs, quantities and stable request UUID to the server route, which resolves identity from the HttpOnly session and invokes the repository. Retailer history/status/search is RLS-scoped to the membership's retailer ID. Distributor reads and stock adjustment, plus assigned-delivery reads, are also PostgreSQL-backed. Unsupported finance, retailer maintenance and delivery writes are not connected in PostgreSQL mode.

Migration `0004_distributor_stock_adjustment.sql` adds a distributor-only `adjust_inventory_stock` RPC. The server endpoint accepts a non-zero whole-unit delta, reason and stable request UUID. The function locks the product inventory row, rejects a change that would make `on_hand < reserved`, writes `on_hand` and one adjustment `stock_movements` row atomically, and returns current stock on an identical retry. A request UUID reused with a different payload is rejected. This is a stock correction/receipt ledger entry; it does not dispatch orders or bypass order reservations. Distributor voice reads report physical on-hand separately from reserved and available-to-promise quantities.

## Financial and delivery scope limits

Invoices and payments do not exist in this schema yet. The orders table supports dispatch and assigned-delivery reads, but has no delivered quantity, missing/damaged/refused reason, delivery note, completion timestamp or delivery-completion transaction. Therefore delivery personnel can view assigned deliveries and their item quantities, but cannot start/complete delivery or record actuals in PostgreSQL mode. The demo UI still has session-only invoice/payment and delivery actual records. Those tables and audited RPCs need a later migration before financial or delivery-write workflows can move off the demo provider.

The local MVP does not have email verification, account recovery, membership administration screens, product/retailer setup screens, stock return RPCs, GST/paise or credit notes. Local sign-up marks email verified because there is no email sender; this is not suitable for an internet-facing deployment. Stock adjustments are implemented by migration 0004 as described above, with an append-only stock movement record for each successful operation.

## Preserved Supabase path

The original Supabase migrations remain under `supabase/migrations/`. They retain `auth.users`, Supabase JWT `auth.uid()`, Supabase roles and the same tenant schema/RPC transaction design. The Supabase adapter, SSR clients and `/api/backend/*` routes are preserved and selectable with `NEXT_PUBLIC_AUTH_MODE=supabase`; they are independent of local mode. Do not expose service-role credentials or add the `private` schema to Supabase's API-exposed schemas.

## Verification

- `tests/postgres/local.integration.test.ts` connects through Node `pg` to local PostgreSQL and exercises local registration/session routes, all four roles, row visibility, membership/write denial, order confirmation, idempotency, insufficient/invalid quantity, cancellation/history, dispatch/reconciliation and concurrency.
- `supabase/tests/database/001_inventory_transactions.test.sql` and `supabase/tests/concurrency/confirm-order.sh` validate the preserved Supabase migration family against a local Supabase PostgreSQL instance.
- `npm test` covers unit/domain/static migration checks only. Use `npm run test:postgres` with both `DATABASE_URL` and `LOCAL_ADMIN_DATABASE_URL` pointed at a disposable local DB to run native integration tests.
