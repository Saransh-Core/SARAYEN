import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getLocalSessionFromRequest, validateSameOrigin } from '../../../../../lib/local-auth/http';
import { getLocalDatabaseEnv } from '../../../../../lib/localdb/env';
import { createPostgresInventoryRepository } from '../../../../../lib/persistence/postgresInventoryRepository';

export const dynamic = 'force-dynamic';
const schema = z.object({
  distributor_id: z.string().uuid(),
  product_id: z.string().uuid(),
  delta: z.number().int().min(-100_000).max(100_000).refine((value) => value !== 0),
  reason: z.string().trim().min(1).max(120),
  request_id: z.string().uuid(),
}).strict();

export async function POST(request: NextRequest) {
  if (!getLocalDatabaseEnv()) return NextResponse.json({ error: 'Local database is not configured.' }, { status: 503 });
  if (!validateSameOrigin(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 });
  const session = await getLocalSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Expected a JSON request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid stock adjustment.', details: parsed.error.flatten() }, { status: 400 });
  const input = parsed.data;
  const membership = session.memberships.find((item) => item.distributor_id === input.distributor_id);
  if (membership?.role !== 'distributor') return NextResponse.json({ error: 'Only a distributor can adjust stock.' }, { status: 403 });
  const result = await createPostgresInventoryRepository(session.user.id).adjustStock({
    distributorId: input.distributor_id, productId: input.product_id, delta: input.delta, reason: input.reason, requestId: input.request_id,
  });
  if (!result.ok) {
    const status = /not found/i.test(result.error) ? 404 : /not authorized|only a distributor/i.test(result.error) ? 403 : /stock|quantity|request id|reason|invalid/i.test(result.error) ? 409 : 500;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ on_hand: result.onHand, reserved: result.reserved, available: result.onHand - result.reserved });
}
