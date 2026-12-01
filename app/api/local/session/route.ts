import { NextResponse, type NextRequest } from 'next/server';
import { getLocalSessionFromRequest } from '../../../../lib/local-auth/http';
import { getLocalDatabaseEnv } from '../../../../lib/localdb/env';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!getLocalDatabaseEnv()) return NextResponse.json({ error: 'Local database is not configured.' }, { status: 503 });
  const session = await getLocalSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  return NextResponse.json(session);
}

