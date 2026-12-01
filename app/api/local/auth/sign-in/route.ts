import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { authenticateLocalUser, createLocalSession } from '../../../../../lib/local-auth/sessions';
import { setLocalSessionCookie, validateSameOrigin } from '../../../../../lib/local-auth/http';
import { getLocalDatabaseEnv } from '../../../../../lib/localdb/env';

export const dynamic = 'force-dynamic';
const schema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) }).strict();

export async function POST(request: NextRequest) {
  if (!getLocalDatabaseEnv()) return NextResponse.json({ error: 'Local database is not configured.' }, { status: 503 });
  if (!validateSameOrigin(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Expected a JSON request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid sign-in request.' }, { status: 400 });
  const user = await authenticateLocalUser(parsed.data);
  if (!user) return NextResponse.json({ error: 'Email or password is incorrect.' }, { status: 401 });
  const session = await createLocalSession(user.id);
  const response = NextResponse.json({ user: { id: user.id, email: user.email } });
  setLocalSessionCookie(response, session.token, session.expiresIn);
  return response;
}

