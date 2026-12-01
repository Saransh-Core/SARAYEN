import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractWithOllama, llmConfigFromEnv, ollamaHealth } from '../../lib/agent/ollama';
import { createSeedState } from '../../lib/domain/seed';
import type { IntentProvider } from '../../lib/agent/types';
import { createHarness, NOW, withDispatchedOrder } from '../agent/harness';

/**
 * END-TO-END (synthetic audio): WAV → local Shruti → local Ollama → agent → domain → Piper.
 * The WAVs are produced by macOS "say" voices, NOT human speakers, so this proves the
 * plumbing and the agent's tolerance to ASR errors — it is not an accuracy claim about real users.
 */
const VOICE = 'http://127.0.0.1:8765';
const cfg = llmConfigFromEnv();
const health = await ollamaHealth(cfg);
const voiceUp = await fetch(`${VOICE}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false);
const live = health.ok && health.modelPresent && voiceUp;

const provider: IntentProvider = { id: 'ollama', extract: (i) => extractWithOllama(i, cfg) };

async function stt(file: string, lang = 'auto'): Promise<{ text: string; ms: number }> {
  const wav = readFileSync(`services/voice/samples/${file}.wav`);
  const res = await fetch(`${VOICE}/stt?lang=${lang}`, { method: 'POST', body: wav, headers: { 'Content-Type': 'audio/wav' } });
  const j = (await res.json()) as { text: string; ms: number };
  return { text: j.text, ms: j.ms };
}

async function tts(text: string, lang: 'hi' | 'en'): Promise<{ bytes: number; ms: number }> {
  const res = await fetch(`${VOICE}/tts`, { method: 'POST', body: JSON.stringify({ text, lang }), headers: { 'Content-Type': 'application/json' } });
  const buf = new Int16Array((await res.arrayBuffer()).slice(44));
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  expect(peak).toBeGreaterThan(500); // not silence
  return { bytes: buf.length * 2, ms: Number(res.headers.get('X-Sutr-TTS-Ms') ?? 0) };
}

const log: Record<string, unknown>[] = [];

describe.skipIf(!live)('Live pipeline: audio → STT → LLM → agent → TTS (synthetic speech)', () => {
  it('distributor: Hinglish stock addition', async () => {
    const heard = await stt('hi_stock');
    const h = createHarness('distributor', { provider });
    const r = await h.say(heard.text, 'voice');
    const spoken = await tts(r.speech, 'hi');
    log.push({ file: 'hi_stock', heard: heard.text, sttMs: heard.ms, tool: r.tool, status: r.status, provider: r.provider, reply: r.text, ttsMs: spoken.ms });
    expect(r.tool).toBe('adjust_stock');
    expect(r.status).toBe('confirm');
    // Confirm by tap and verify the domain changed.
    const done = await h.say('confirm', 'tap');
    expect(done.status).toBe('success');
    expect(h.state().products.find((p) => p.id === 'p1')!.stock).toBe(92);
  });

  it('retailer: Devanagari balance question', async () => {
    const heard = await stt('hi_balance');
    const h = createHarness('retailer', { provider });
    const r = await h.say(heard.text, 'voice');
    await tts(r.speech, 'hi');
    log.push({ file: 'hi_balance', heard: heard.text, tool: r.tool, status: r.status, provider: r.provider, reply: r.text });
    expect(r.tool).toBe('get_balance');
    expect(r.text).toMatch(/₹|उधार/);
  });

  it('retailer: a misheard quantity ("this carton Maggie") makes the agent ASK, not guess', async () => {
    const heard = await stt('hinglish_order');
    const h = createHarness('retailer', { provider });
    const r = await h.say(heard.text, 'voice');
    log.push({ file: 'hinglish_order', heard: heard.text, tool: r.tool, status: r.status, reply: r.text });
    expect(['clarify', 'confirm']).toContain(r.status);
    if (r.status === 'confirm') expect(h.session().draft?.lines.every((l) => l.qty > 0)).toBe(true);
    expect(h.state().orders.length).toBe(createSeedState(NOW).orders.length); // nothing was placed
  });

  it('salesman: English multi-product order with ASR errors keeps the products it can ground', async () => {
    const heard = await stt('en_order', 'en');
    const h = createHarness('salesman', { provider });
    const r = await h.say(heard.text, 'voice');
    log.push({ file: 'en_order', heard: heard.text, tool: r.tool, status: r.status, reply: r.text });
    expect(['clarify', 'confirm']).toContain(r.status);
    expect(h.state().orders.length).toBe(createSeedState(NOW).orders.length);
  });

  it('distributor: English payment — needs confirmation, then records a VERIFIED payment', async () => {
    const heard = await stt('en_pay', 'auto');
    const h = createHarness('distributor', { provider });
    const r = await h.say(heard.text, 'voice');
    log.push({ file: 'en_pay', heard: heard.text, tool: r.tool, status: r.status, reply: r.text });
    expect(r.tool).toBe('record_payment');
    expect(r.status).toBe('confirm');
    expect(h.state().payments.some((p) => p.amount === 5000)).toBe(false);
    await h.say('confirm', 'tap');
    expect(h.state().payments[0]).toMatchObject({ retailerId: 'r2', amount: 5000, status: 'verified' });
  });

  it('delivery: Hinglish discrepancy for an assigned order', async () => {
    const heard = await stt('hinglish_deliv');
    const { state } = withDispatchedOrder(createSeedState(NOW), 'r1', [{ productId: 'p1', qty: 10 }]);
    const h = createHarness('delivery', { provider, state: { ...state, orders: state.orders.filter((o) => o.id !== 'ORD-2480') } });
    const r = await h.say(heard.text, 'voice');
    log.push({ file: 'hinglish_deliv', heard: heard.text, tool: r.tool, status: r.status, provider: r.provider, reply: r.text });
    expect(r.tool).toBe('delivery_report');
    expect(['confirm', 'clarify']).toContain(r.status);
  });

  it('writes a small report', () => {
    writeFileSync('tests/live/results/pipeline.json', JSON.stringify({ model: cfg.model, note: 'Synthetic macOS-voice audio, not human speech', cases: log }, null, 2));
    expect(log.length).toBeGreaterThan(0);
  });
});
