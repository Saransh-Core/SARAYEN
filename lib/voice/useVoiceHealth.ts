'use client';

import { useCallback, useEffect, useState } from 'react';
import type { VoiceHealth } from './engines';

/** Polls what is actually running (Ollama, local speech service). Never assumes. */
export function useVoiceHealth(intervalMs = 20000) {
  const [health, setHealth] = useState<VoiceHealth | null>(null);
  const [checking, setChecking] = useState(true);
  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/voice/health', { cache: 'no-store' });
      setHealth(res.ok ? ((await res.json()) as VoiceHealth) : null);
    } catch {
      setHealth(null);
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), intervalMs);
    return () => window.clearInterval(t);
  }, [refresh, intervalMs]);
  return { health, checking, refresh };
}
