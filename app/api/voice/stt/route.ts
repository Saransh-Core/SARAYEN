import { NextResponse } from 'next/server';
import { voiceServiceUrl } from '../../../../lib/voice/serverConfig';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BYTES = 4 * 1024 * 1024;

/** Forwards 16 kHz mono WAV audio to the LOCAL speech service. Audio is never stored or logged. */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const lang = url.searchParams.get('lang') ?? 'auto';
  if (!['auto', 'hi', 'en'].includes(lang)) return NextResponse.json({ error: 'lang must be auto, hi or en' }, { status: 400 });
  const engine = url.searchParams.get('engine') ?? 'shruti';
  if (!['shruti', 'whisper'].includes(engine)) return NextResponse.json({ error: 'engine must be shruti or whisper' }, { status: 400 });
  const body = await req.arrayBuffer();
  if (body.byteLength === 0) return NextResponse.json({ error: 'Empty audio' }, { status: 400 });
  if (body.byteLength > MAX_BYTES) return NextResponse.json({ error: 'Audio is too long (max about two minutes).' }, { status: 413 });
  try {
    const res = await fetch(`${voiceServiceUrl()}/stt?lang=${lang}&engine=${engine}`, { method: 'POST', body, headers: { 'Content-Type': 'audio/wav' }, signal: AbortSignal.timeout(60_000) });
    const data = (await res.json()) as unknown;
    return NextResponse.json(data, { status: res.status });
  } catch (e) {
    const msg = e instanceof Error && e.message.includes('non-local') ? e.message : 'The local speech service is not running. Start it with services/voice/run.sh.';
    return NextResponse.json({ error: msg }, { status: 503 });
  }
}
