'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { requireSupabaseEnv } from './env';

let client: SupabaseClient<Database> | undefined;

export function createSupabaseBrowserClient(): SupabaseClient<Database> {
  if (client) return client;
  const { url, anonKey } = requireSupabaseEnv();
  client = createBrowserClient<Database>(url, anonKey);
  return client;
}
