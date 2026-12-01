import { afterEach, describe, expect, it } from 'vitest';
import { getSupabaseEnv } from '../../lib/supabase/env';

const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

afterEach(() => {
  if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
  if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
});

describe('optional Supabase environment', () => {
  it('allows the demo to run with no Supabase variables', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(getSupabaseEnv()).toBeNull();
  });

  it('rejects partial or malformed configuration', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'not-a-url';
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(() => getSupabaseEnv()).toThrow();
  });

  it('accepts a valid project URL and public key placeholder', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://project-ref.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-public-anon-key-is-long-enough';
    expect(getSupabaseEnv()).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: 'https://project-ref.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-public-anon-key-is-long-enough',
    });
  });
});
