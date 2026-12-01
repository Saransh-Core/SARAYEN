import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient } from '../../../../../lib/supabase/server';
import { getSupabaseEnv } from '../../../../../lib/supabase/env';

export const dynamic = 'force-dynamic';

const requestSchema = z.object({
  distributor_id: z.string().uuid(),
  retailer_id: z.string().uuid(),
  request_id: z.string().uuid(),
  lines: z.array(z.object({ product_id: z.string().uuid(), quantity: z.number().int().positive().max(1_000_000) })).min(1).max(100),
}).strict();

export async function POST(request: Request) {
  if (!getSupabaseEnv()) return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  let json: unknown;
  try { json = await request.json(); } catch { return NextResponse.json({ error: 'Expected a JSON request body.' }, { status: 400 }); }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid order request.', details: parsed.error.flatten() }, { status: 400 });
  const { distributor_id, retailer_id, request_id, lines } = parsed.data;
  const { data: membership, error: membershipError } = await supabase.from('memberships').select('role, retailer_id').eq('user_id', user.id).eq('distributor_id', distributor_id).maybeSingle();
  if (membershipError) return NextResponse.json({ error: 'Could not verify business membership.' }, { status: 500 });
  if (!membership || !['distributor', 'salesman', 'retailer'].includes(membership.role)) return NextResponse.json({ error: 'You are not authorized to place orders for this distributor.' }, { status: 403 });
  if (membership.role === 'retailer' && membership.retailer_id !== retailer_id) return NextResponse.json({ error: 'Retailer membership does not match the requested order.' }, { status: 403 });
  const { data: orderId, error } = await supabase.rpc('confirm_order', {
    p_distributor_id: distributor_id,
    p_retailer_id: retailer_id,
    p_request_id: request_id,
    p_lines: lines.map(({ product_id, quantity }) => ({ product_id, quantity })),
  });
  if (error) {
    const status = /insufficient stock|not found|not allowed|quantity|invalid/i.test(error.message) ? 409 : 500;
    return NextResponse.json({ error: error.message }, { status });
  }
  return NextResponse.json({ order_id: orderId }, { status: 200 });
}
