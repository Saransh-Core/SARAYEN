import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { getLocalDatabaseEnv } from '../localdb/env';
import { LOCAL_SESSION_COOKIE, resolveLocalSession, type LocalSession } from './sessions';

export function validateSameOrigin(request: NextRequest) {
  const env = getLocalDatabaseEnv();
  const expected = env?.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : new URL(request.url).origin;
  return request.headers.get('origin') === expected;
}

export function setLocalSessionCookie(response: NextResponse, token: string, expiresIn: number) {
  response.cookies.set(LOCAL_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: expiresIn,
  });
}

export function clearLocalSessionCookie(response: NextResponse) {
  response.cookies.set(LOCAL_SESSION_COOKIE, '', {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0,
  });
}

export async function getLocalSessionFromRequest(request: NextRequest): Promise<LocalSession | null> {
  return resolveLocalSession(request.cookies.get(LOCAL_SESSION_COOKIE)?.value);
}

export async function getLocalServerSession(): Promise<LocalSession | null> {
  const cookieStore = await cookies();
  return resolveLocalSession(cookieStore.get(LOCAL_SESSION_COOKIE)?.value);
}

