import { NextResponse } from 'next/server';
import { llmConfigFromEnv, ollamaHealth } from '../../../../lib/agent/ollama';
import { voiceServiceUrl } from '../../../../lib/voice/serverConfig';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** What is actually available right now. Reports facts only; never secrets or hostnames. */
export async function GET() {
  const cfg = llmConfigFromEnv();
  const [llm, voice] = await Promise.all([
    ollamaHealth(cfg),
    (async () => {
      try {
        const res = await fetch(`${voiceServiceUrl()}/health`, { signal: AbortSignal.timeout(2000), cache: 'no-store' });
        if (!res.ok) return { ok: false as const, error: `HTTP ${res.status}` };
        return { ok: true as const, ...((await res.json()) as { stt: { loaded: boolean; whisper?: { installed: boolean; running: boolean } }; tts: { voices: Record<string, { present: boolean }> } }) };
      } catch {
        return { ok: false as const, error: 'The local voice service is not running.' };
      }
    })(),
  ]);
  return NextResponse.json({
    llm: { ok: llm.ok && llm.modelPresent, model: cfg.model, running: llm.ok, modelInstalled: llm.modelPresent, error: !llm.ok ? 'Ollama is not running.' : !llm.modelPresent ? `Model ${cfg.model} is not installed.` : undefined },
    stt: { ok: voice.ok, engine: 'Shruti (local)', error: voice.ok ? undefined : voice.error, whisper: voice.ok ? voice.stt?.whisper : undefined },
    tts: { ok: voice.ok && Object.values(voice.tts?.voices ?? {}).some((v) => v.present), engine: 'Piper (local)', error: voice.ok ? undefined : voice.error },
  });
}
