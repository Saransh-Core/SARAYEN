import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { getLocalPool } from '../localdb/pool';
import { hashPassword, verifyPassword } from './password';

export const LOCAL_SESSION_COOKIE = 'sutr_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;

export type LocalSession = {
  user: { id: string; email: string; display_name: string | null };
  memberships: Array<{ distributor_id: string; role: 'distributor' | 'salesman' | 'retailer' | 'delivery'; retailer_id: string | null }>;
};

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function registerLocalUser(input: { email: string; password: string; displayName?: string }, pool = getLocalPool()) {
  const passwordHash = await hashPassword(input.password);
  const { rows } = await pool.query<{ id: string; email: string; display_name: string | null }>(
    `insert into public.users (email, password_hash, display_name, email_verified_at)
     values (lower($1), $2, nullif(btrim($3), ''), now()) returning id, email, display_name`,
    [input.email.trim(), passwordHash, input.displayName ?? null],
  );
  return rows[0];
}

export async function authenticateLocalUser(input: { email: string; password: string }, pool = getLocalPool()) {
  const { rows } = await pool.query<{ id: string; email: string; display_name: string | null; password_hash: string }>(
    `select id, email, display_name, password_hash from public.users where lower(email) = lower($1)`, [input.email.trim()],
  );
  const user = rows[0];
  if (!user || !(await verifyPassword(input.password, user.password_hash))) return null;
  const { password_hash: _passwordHash, ...safeUser } = user;
  return safeUser;
}

export async function createLocalSession(userId: string, pool = getLocalPool()) {
  const token = randomBytes(32).toString('base64url');
  const hash = tokenHash(token);
  await pool.query(
    `insert into public.sessions (user_id, token_hash, expires_at)
     values ($1, $2, now() + ($3::text || ' seconds')::interval)`,
    [userId, hash, SESSION_TTL_SECONDS],
  );
  return { token, expiresIn: SESSION_TTL_SECONDS };
}

export async function resolveLocalSession(token: string | undefined, pool = getLocalPool()): Promise<LocalSession | null> {
  if (!token || token.length > 256) return null;
  const client = await pool.connect();
  try {
    await client.query('begin read only');
    const session = await client.query<{ id: string; email: string; display_name: string | null }>(
      `select u.id, u.email, u.display_name from public.sessions s
       join public.users u on u.id = s.user_id
       where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()`, [tokenHash(token)],
    );
    const user = session.rows[0];
    if (!user) {
      await client.query('commit');
      return null;
    }
    await client.query("select set_config('sutr.user_id', $1, true)", [user.id]);
    const memberships = await client.query<LocalSession['memberships'][number]>(
      'select distributor_id, role, retailer_id from public.memberships where user_id = $1 order by created_at', [user.id],
    );
    await client.query('commit');
    return { user, memberships: memberships.rows };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export async function revokeLocalSession(token: string | undefined, pool = getLocalPool()) {
  if (!token || token.length > 256) return;
  await pool.query('update public.sessions set revoked_at = now() where token_hash = $1 and revoked_at is null', [tokenHash(token)]);
}

export async function withLocalUser<T>(userId: string, work: (client: PoolClient) => Promise<T>, pool = getLocalPool()): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("select set_config('sutr.user_id', $1, true)", [userId]);
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
