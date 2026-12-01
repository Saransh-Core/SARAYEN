import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getLocalSessionFromRequest, validateSameOrigin } from '../../../../../lib/local-auth/http';
import { getLocalDatabaseEnv } from '../../../../../lib/localdb/env';
import { createPostgresOrderRepository } from '../../../../../lib/persistence/postgresOrderRepository';

export const dynamic = 'force-dynamic';
const schema = z.object({
  distributor_id: z.string().uuid(),
  retailer_id: z.string().uuid(),
  request_id: z.string().uuid(),
  lines: z.array(z.object({ product_id: z.string().uuid(), quantity: z.number().int().positive().max(1_000_000) }).strict()).min(1).max(100),
}).strict();

export async function POST(request: NextRequest) {
  if (!getLocalDatabaseEnv()) return NextResponse.json({ error: 'Local database is not configured.' }, { status: 503 });
  if (!validateSameOrigin(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 });
  const session = await getLocalSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Expected a JSON request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid order request.', details: parsed.error.flatten() }, { status: 400 });
  const { distributor_id, retailer_id, request_id, lines } = parsed.data;
  const membership = session.memberships.find((item) => item.distributor_id === distributor_id);
  if (!membership || !['distributor', 'salesman', 'retailer'].includes(membership.role)) return NextResponse.json({ error: 'You are not authorized to place orders for this distributor.' }, { status: 403 });
  const result = await createPostgresOrderRepository(session.user.id).confirm({
    distributorId: distributor_id,
    retailerId: retailer_id,
    requestId: request_id,
    lines: lines.map((line) => ({ productId: line.product_id, quantity: line.quantity })),
  });
  if (!result.ok) {
    const status = /insufficient stock|not found|not allowed|not assigned|membership|quantity|invalid|idempotency/i.test(result.error) ? 409 : 500;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ order_id: result.id }, { status: 200 });
}

