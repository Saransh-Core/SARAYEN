import { Pool, type PoolConfig } from 'pg';
import { getLocalDatabaseEnv } from './env';

let pool: Pool | null = null;

export function getLocalPool(config?: PoolConfig): Pool {
  if (config) return new Pool(config);
  if (pool) return pool;
  const env = getLocalDatabaseEnv();
  if (!env) throw new Error('DATABASE_URL is not configured.');
  pool = new Pool({ connectionString: env.DATABASE_URL, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  return pool;
}

