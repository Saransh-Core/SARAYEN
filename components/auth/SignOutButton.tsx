'use client';

import { useState } from 'react';
import { Button } from '../ui/Button';
import { createSupabaseBrowserClient } from '../../lib/supabase/browser';
import { getAuthMode } from '../../lib/auth/mode';

export function SignOutButton() {
  const [pending, setPending] = useState(false);
  async function signOut() {
    setPending(true);
    try {
      if (getAuthMode() === 'local') {
        const response = await fetch('/api/local/auth/sign-out', { method: 'POST' });
        if (!response.ok) throw new Error('Sign out failed.');
      } else {
        const { error } = await createSupabaseBrowserClient().auth.signOut();
        if (error) throw error;
      }
      window.location.assign('/sign-in');
    } catch {
      setPending(false);
    }
  }
  return <Button type="button" disabled={pending} onClick={signOut}>{pending ? 'Signing out…' : 'Sign out'}</Button>;
}
