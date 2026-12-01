import { assertLocalHost } from '../agent/ollama';

/** Server-only configuration for the local voice service (speech-to-text and text-to-speech). */
export function voiceServiceUrl(env: Record<string, string | undefined> = process.env): string {
  const url = (env.SUTR_VOICE_SERVICE_URL ?? 'http://127.0.0.1:8765').replace(/\/+$/, '');
  assertLocalHost(url, env); // audio never leaves this machine unless SUTR_ALLOW_REMOTE_AI=1
  return url;
}
