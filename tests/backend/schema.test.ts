import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const core = readFileSync(resolve(root, 'supabase/migrations/202611290001_core_schema.sql'), 'utf8');
const transactions = readFileSync(resolve(root, 'supabase/migrations/202611290002_inventory_transactions.sql'), 'utf8');
const idempotency = readFileSync(resolve(root, 'supabase/migrations/202611290003_order_idempotency.sql'), 'utf8');
const confirmRoute = readFileSync(resolve(root, 'app/api/backend/orders/confirm/route.ts'), 'utf8');
const setup = readFileSync(resolve(root, 'SUPABASE_SETUP.md'), 'utf8');
const concurrency = readFileSync(resolve(root, 'supabase/tests/concurrency/confirm-order.sh'), 'utf8');

describe('Supabase schema contract', () => {
  it('defines all nine tenant-owned core tables and enables RLS for each', () => {
    const tables = ['distributors', 'profiles', 'memberships', 'retailers', 'products', 'inventory', 'stock_movements', 'orders', 'order_items'];
    for (const table of tables) {
      expect(core).toMatch(new RegExp(`create table public\\.${table}\\s*\\(`, 'i'));
      expect(core).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
    }
    expect(core.match(/distributor_id uuid not null/g)).not.toBeNull();
    expect(core).toContain('foreign key (product_id, distributor_id)');
    expect(core).toContain('foreign key (retailer_id, distributor_id)');
    expect(core).toContain('create schema private');
    expect(core).toContain("array['distributor', 'salesman']");
  });

  it('grants no membership writes and leaves direct inventory/order writes behind RPCs', () => {
    expect(core).toContain('revoke all on public.distributors, public.profiles, public.memberships');
    expect(core).not.toMatch(/create policy .* on public\\.(memberships|inventory|orders|order_items) for (insert|update|delete)/i);
    expect(idempotency).toContain('grant execute on function public.confirm_order(uuid, uuid, uuid, jsonb) to authenticated');
    expect(idempotency).toContain('revoke all on function private.confirm_order(uuid, uuid, jsonb)');
    expect(transactions).toContain('grant execute on function public.dispatch_order');
  });

  it('serializes inventory mutations and keeps confirmation price/role server-authoritative', () => {
    expect(transactions).toContain('for update of i');
    expect(transactions).toContain('i.on_hand - i.reserved < l.quantity');
    expect(transactions).toContain('select m.role into v_role');
    expect(transactions).toContain('public.memberships');
    expect(transactions).toContain('p.price_per_unit');
    expect(transactions).toContain('movement_type, reserved_delta');
    expect(transactions).toContain('movement_type, on_hand_delta, reserved_delta');
  });

  it('makes confirmation idempotent and rejects changed data on request-key reuse', () => {
    expect(idempotency).toContain('pg_advisory_xact_lock');
    expect(idempotency).toContain('orders_idempotency_unique');
    expect(idempotency).toContain('Idempotency key was already used for a different request.');
    expect(confirmRoute).toContain('request_id: z.string().uuid()');
  });

  it('validates the signed-in user and database membership instead of accepting a browser role', () => {
    expect(confirmRoute).toContain('supabase.auth.getUser()');
    expect(confirmRoute).toContain(".from('memberships')");
    expect(confirmRoute).not.toContain('role: z.enum');
    expect(setup).toContain('service_role');
    expect(setup).toContain('Membership changes are intentionally unavailable');
  });

  it('provides a two-session oversell integration check for independent request keys', () => {
    expect(concurrency).toContain('PSQL_CMD=(docker exec -i');
    expect(concurrency).toContain('PSQL_CMD=(psql)');
    expect(concurrency).toContain('for update');
    expect(concurrency).toContain('expected exactly one successful confirmation');
    expect(concurrency).toContain('REQUEST_ID_A');
    expect(concurrency).toContain('REQUEST_ID_B');
  });
});
