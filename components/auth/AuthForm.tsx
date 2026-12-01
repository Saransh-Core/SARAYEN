'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Field';
import { createSupabaseBrowserClient } from '../../lib/supabase/browser';
import { getAuthMode } from '../../lib/auth/mode';

export function AuthForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const isSignUp = mode === 'sign-up';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage('');
    setError('');
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const displayName = String(form.get('displayName') ?? '').trim();
    try {
      if (getAuthMode() === 'local') {
        const response = await fetch(`/api/local/auth/${isSignUp ? 'sign-up' : 'sign-in'}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(isSignUp ? { email, password, display_name: displayName } : { email, password }),
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Authentication failed. Try again.');
        window.location.assign('/workspace');
      } else {
        const supabase = createSupabaseBrowserClient();
        if (isSignUp) {
          const { data, error: authError } = await supabase.auth.signUp({
            email,
            password,
            options: { data: { display_name: displayName }, emailRedirectTo: `${window.location.origin}/auth/callback?next=/workspace` },
          });
          if (authError) throw authError;
          if (data.session) window.location.assign('/workspace');
          else setMessage('Account created. Check your email to confirm it, then sign in. A distributor administrator must assign your business role before you can access business data.');
        } else {
          const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
          if (authError) throw authError;
          window.location.assign('/workspace');
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Authentication failed. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      {isSignUp && <TextField label="Your name" name="displayName" autoComplete="name" required maxLength={100} />}
      <TextField label="Email address" name="email" type="email" autoComplete="email" required maxLength={254} />
      <TextField label="Password" name="password" type="password" autoComplete={isSignUp ? 'new-password' : 'current-password'} required minLength={12} />
      {error && <p className="auth-message auth-error" role="alert">{error}</p>}
      {message && <p className="auth-message" role="status">{message}</p>}
      <Button type="submit" disabled={pending} variant="primary">{pending ? 'Please wait…' : isSignUp ? 'Create account' : 'Sign in'}</Button>
      <p className="auth-switch">{isSignUp ? 'Already have an account?' : 'New to Sutr?'}{' '}
        <Link href={isSignUp ? '/sign-in' : '/sign-up'}>{isSignUp ? 'Sign in' : 'Create an account'}</Link>
      </p>
      <p className="auth-note">Account creation does not grant a business role. Distributor membership is provisioned separately by an administrator.</p>
    </form>
  );
}
