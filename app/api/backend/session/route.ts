import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '../../../../lib/supabase/server';
import { getSupabaseEnv } from '../../../../lib/supabase/env';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!getSupabaseEnv()) return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  const { data: memberships, error } = await supabase.from('memberships').select('distributor_id, role, retailer_id').eq('user_id', user.id);
  if (error) return NextResponse.json({ error: 'Could not load memberships.' }, { status: 500 });
  return NextResponse.json({ user: { id: user.id, email: user.email }, memberships });
}
