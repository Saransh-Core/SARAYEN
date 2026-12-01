export type AuthMode = 'local' | 'supabase';

/** This exposes only the selected provider name, never a database credential. */
export function getAuthMode(): AuthMode {
  return process.env.NEXT_PUBLIC_AUTH_MODE === 'local' ? 'local' : 'supabase';
}

