import { NextResponse, type NextRequest } from 'next/server';
import { clearLocalSessionCookie, validateSameOrigin } from '../../../../../lib/local-auth/http';
import { LOCAL_SESSION_COOKIE, revokeLocalSession } from '../../../../../lib/local-auth/sessions';
import { getLocalDatabaseEnv } from '../../../../../lib/localdb/env';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!getLocalDatabaseEnv()) return NextResponse.json({ error: 'Local database is not configured.' }, { status: 503 });
  if (!validateSameOrigin(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 });
  await revokeLocalSession(request.cookies.get(LOCAL_SESSION_COOKIE)?.value);
  const response = NextResponse.json({ ok: true });
  clearLocalSessionCookie(response);
  return response;
}

