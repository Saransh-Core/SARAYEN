import { describe, expect, it } from 'vitest';
import { chooseStt, chooseTts, ttsLanguage, type VoiceHealth } from '../lib/voice/engines';
import { assertLocalHost } from '../lib/agent/ollama';

const up: VoiceHealth = { llm: { ok: true, model: 'gemma3:4b', running: true, modelInstalled: true }, stt: { ok: true, engine: 'Shruti (local)' }, tts: { ok: true, engine: 'Piper (local)' } };
const down: VoiceHealth = { llm: { ok: false, model: 'gemma3:4b', running: false, modelInstalled: false, error: 'Ollama is not running.' }, stt: { ok: false, engine: 'Shruti (local)', error: 'down' }, tts: { ok: false, engine: 'Piper (local)', error: 'down' } };

describe('Speech recognition engine choice', () => {
  it('prefers the local engine, and says audio stays on the Mac', () => {
    const c = chooseStt('auto', up, true, true);
    expect(c.engine).toBe('local');
    if (c.engine === 'local') expect(c.disclosure).toMatch(/Nothing is uploaded/);
  });
  it('NEVER silently falls back to a browser service that can upload audio', () => {
    const c = chooseStt('auto', down, true, true);
    expect(c.engine).toBe('none');
    if (c.engine === 'none') expect(c.reason).toMatch(/services\/voice\/run\.sh/);
  });
  it('uses the browser service only when explicitly chosen, with its disclosure', () => {
    const c = chooseStt('browser', down, true, true);
    expect(c.engine).toBe('browser');
    if (c.engine === 'browser') expect(c.disclosure).toMatch(/Google or Apple/);
  });
  it('handles unsupported browsers and unknown health', () => {
    expect(chooseStt('auto', up, false, false).engine).toBe('none');
    expect(chooseStt('browser', up, false, true).engine).toBe('none');
    expect(chooseStt('local', null, true, true).engine).toBe('none');
    expect(chooseStt('local', down, true, true).engine).toBe('none');
  });
});

describe('Speech output engine choice', () => {
  it('prefers Piper, falls back to the system voice, then to text', () => {
    expect(chooseTts('auto', up, true).engine).toBe('piper');
    expect(chooseTts('auto', down, true).engine).toBe('browser');
    expect(chooseTts('auto', down, false).engine).toBe('none');
  });
  it('respects an explicit choice and reports why it is unavailable', () => {
    expect(chooseTts('piper', down, true).engine).toBe('none');
    expect(chooseTts('browser', up, false).engine).toBe('none');
  });
  it('speaks Hinglish with the Hindi voice', () => {
    expect(ttsLanguage('hl')).toBe('hi');
    expect(ttsLanguage('hi')).toBe('hi');
    expect(ttsLanguage('en')).toBe('en');
  });
});

describe('Local-only guard', () => {
  it('allows loopback and refuses remote hosts unless explicitly overridden', () => {
    expect(() => assertLocalHost('http://127.0.0.1:11434', {})).not.toThrow();
    expect(() => assertLocalHost('http://localhost:8765', {})).not.toThrow();
    expect(() => assertLocalHost('https://api.example.com', {})).toThrow(/non-local/);
    expect(() => assertLocalHost('https://api.example.com', { SUTR_ALLOW_REMOTE_AI: '1' })).not.toThrow();
  });
});

describe('Whisper (accuracy-first local engine)', () => {
  const withWhisper: VoiceHealth = { ...up, stt: { ...up.stt, whisper: { installed: true, running: false } } };
  it('is chosen only when asked for and installed', () => {
    const c = chooseStt('whisper', withWhisper, true, true);
    expect(c.engine === 'local' && c.model).toBe('whisper');
    expect(chooseStt('whisper', up, true, true).engine).toBe('none'); // service up, whisper not installed
    expect(chooseStt('whisper', down, true, true).engine).toBe('none');
    const auto = chooseStt('auto', withWhisper, true, true);
    expect(auto.engine === 'local' && auto.model).toBe('shruti');
  });
});
