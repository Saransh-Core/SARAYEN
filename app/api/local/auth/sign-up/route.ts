import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createLocalSession, registerLocalUser } from '../../../../../lib/local-auth/sessions';
import { setLocalSessionCookie, validateSameOrigin } from '../../../../../lib/local-auth/http';
import { getLocalDatabaseEnv } from '../../../../../lib/localdb/env';

export const dynamic = 'force-dynamic';
const schema = z.object({ email: z.string().email().max(254), password: z.string().min(12).max(256), display_name: z.string().trim().max(100).optional() }).strict();

export async function POST(request: NextRequest) {
  if (!getLocalDatabaseEnv()) return NextResponse.json({ error: 'Local database is not configured.' }, { status: 503 });
  if (!validateSameOrigin(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Expected a JSON request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid account details.', details: parsed.error.flatten() }, { status: 400 });
  try {
    const user = await registerLocalUser({ email: parsed.data.email, password: parsed.data.password, displayName: parsed.data.display_name });
    const session = await createLocalSession(user.id);
    const response = NextResponse.json({ user: { id: user.id, email: user.email }, message: 'Account created. A distributor administrator must assign your role.' }, { status: 201 });
    setLocalSessionCookie(response, session.token, session.expiresIn);
    return response;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    return NextResponse.json({ error: 'Could not create the account.' }, { status: 500 });
  }
}

