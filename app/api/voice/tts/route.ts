import { NextResponse } from 'next/server';
import { voiceServiceUrl } from '../../../../lib/voice/serverConfig';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Text → speech through the LOCAL Piper service. */
export async function POST(req: Request) {
  let body: { text?: unknown; lang?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const lang = body.lang === 'hi' || body.lang === 'en' ? body.lang : null;
  if (!text || text.length > 600 || !lang) return NextResponse.json({ error: 'text (1–600 chars) and lang (hi|en) are required' }, { status: 400 });
  try {
    const started = performance.now();
    const res = await fetch(`${voiceServiceUrl()}/tts`, { method: 'POST', body: JSON.stringify({ text, lang }), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return NextResponse.json({ error: 'Text-to-speech failed' }, { status: 502 });
    const audio = await res.arrayBuffer();
    const headers = new Headers({ 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store', 'X-Sutr-TTS-RoundTrip-Ms': String(Math.round(performance.now() - started)) });
    const synthMs = res.headers.get('X-Sutr-TTS-Ms');
    if (synthMs !== null) headers.set('X-Sutr-TTS-Ms', synthMs);
    return new Response(audio, { headers });
  } catch {
    return NextResponse.json({ error: 'The local speech service is not running.' }, { status: 503 });
  }
}
