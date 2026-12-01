# Voice capability matrix

Updated 2026-11-30. “PostgreSQL” means the operation reads authenticated local PostgreSQL data or submits a validated server operation. Demo mode remains the default and uses the in-memory DemoProvider. The app does not fall back between these sources.

## Operations by role and persistence mode

| Business operation / example | Role | Existing tool | Demo mode | Local PostgreSQL mode | Guard / limitation |
| --- | --- | --- | --- | --- | --- |
| Find products, prices and stock; list low stock | Distributor | `search_products`, `get_stock`, `list_low_stock` | Supported | **Read supported** | Stock answer distinguishes physical on-hand, reserved and available quantities. |
| Add or remove received/corrected stock | Distributor | `adjust_stock` | Supported | **Write supported** | Explicit review + confirmation; atomic RPC, same-request retry is idempotent, append-only adjustment movement. Cannot reduce physical stock below reserved stock. |
| List/search retailers and see assigned salesperson | Distributor | `search_retailers` | Supported | **Read supported** | Current route returns tenant-scoped retailer rows. No retailer create/edit action. |
| List today/pending/open orders; search by retailer; inspect order | Distributor | `list_orders`, `get_order` | Supported | **Read supported** | Loads at most the newest 200 orders. “Pending/open” means non-delivered, non-cancelled. Historical cancellation from voice is not connected. |
| Check assigned retailer, catalogue and availability | Salesman | `search_retailers`, `search_products`, `get_stock` | Supported | **Read supported** | Server session and assignment scope; stock is available-to-promise. |
| Draft multi-product orders, follow-up add/remove, quantity correction, retailer switch, repeat last, show/clear | Salesman | `draft_add`, `draft_remove`, `draft_set_quantity`, `draft_set_retailer`, `draft_repeat_last`, `draft_show`, `draft_clear` | Supported | **Transient draft supported** | Draft stays in the authenticated browser conversation; no record is saved until confirmation. Changing retailer starts a fresh draft for the new retailer. |
| Confirm a salesman order and reserve stock | Salesman | `submit_order` → existing local order endpoint/repository | Supported | **Write supported** | Tap or typed explicit confirmation; transactional PostgreSQL confirmation and stable idempotency request key. No voice-only “yes” submission. |
| Find products, see price and available-to-promise quantity | Retailer | `search_products`, `get_stock` | Supported | **Read supported** | Retailer reads are scoped to its authenticated retailer and distributor; physical on-hand, reserved stock and reorder level are hidden. |
| Draft, edit, repeat and confirm own orders | Retailer | `draft_add`, `draft_remove`, `draft_set_quantity`, `draft_repeat_last`, `draft_show`, `draft_clear`, `submit_order`, `confirm`, `cancel` | Supported | **Write supported** | Drafts are transient. Explicit tap/typed confirmation uses the existing atomic order transaction and idempotency key; server validates the membership retailer and stock. |
| View own order history, search previous orders and ask order status | Retailer | `list_orders`, `get_order` | Supported | **Read supported** | RLS and authenticated scope restrict rows to the retailer membership; order search is limited to the latest 200 visible rows. |
| View assigned deliveries and inspect delivery/order contents | Delivery person | `list_deliveries`, `get_delivery`, `delivery_show` | Supported | **Read supported** | Only assigned orders are returned; delivery API hides subtotal and line prices. |
| Start delivery; record delivered quantities, missing/damaged goods; complete delivery | Delivery person | `delivery_report`, `delivery_set_note`, `complete_delivery` | Supported | **Not supported in PostgreSQL mode** | Schema has assignment and dispatch status, but no delivery actuals, discrepancy reasons/notes, completion transaction or invoice reconciliation. These writes are refused; no demo records are used. |
| Balances, invoices, payments, schemes | Distributor / retailer | `get_balance`, invoice/payment/scheme tools | Supported against demo state | **Not connected** | Local schema has no financial or scheme records. PostgreSQL mode must not report demo values. |

## Conversation and validation coverage

The shared engine supports follow-up additions, corrections, removal, repeat-last, clarification, cancel/clear and role-specific tool authorization. The LLM extracts a candidate tool and raw values; deterministic grounding and entity resolution run before the executor. Executor permissions are checked again. A change to business records still requires explicit confirmation, and server-side routes/repositories validate the authoritative user, tenant, product, retailer and stock state.

The 161-case live benchmark covers Hindi, Hinglish and English commands for all four agents, including follow-ups, corrections, ambiguity, invalid quantities, unknown entities, cancellation and role-boundary requests. It measures extraction/grounding and a separate deterministic executor probe score. It is not a PostgreSQL transaction benchmark. Real persistence, isolation, reservation, duplicate retry and transaction behavior are covered by `npm run test:postgres`.

## Known scope limits

- The database-backed distributor reads the latest 200 orders, and the voice engine uses the existing in-memory read model for filtering and summaries. It does not run arbitrary reports or financial totals.
- Product/retailer maintenance screens, route assignment management, invoice/payment/scheme records and delivery actuals/completion are not persistent workflows.
- “Total order value” comes from the selected order rows and price snapshots; do not infer credit balance or payment status.
- A database command must never silently fall back to DemoProvider. Unsupported operations remain unavailable in PostgreSQL mode.
