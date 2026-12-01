/**
 * Pure engine-selection logic for speech input and output, so every "what if it is missing"
 * case is testable without a browser.
 */
export type SttPref = 'auto' | 'local' | 'whisper' | 'browser';
export type TtsPref = 'auto' | 'piper' | 'browser';

export interface VoiceHealth {
  llm: { ok: boolean; model: string; running: boolean; modelInstalled: boolean; error?: string };
  stt: { ok: boolean; engine: string; error?: string; whisper?: { installed: boolean; running: boolean } };
  tts: { ok: boolean; engine: string; error?: string };
}

export type SttChoice =
  | { engine: 'local'; model: 'shruti' | 'whisper'; label: string; disclosure: string }
  | { engine: 'browser'; label: string; disclosure: string; fallback: false }
  | { engine: 'none'; reason: string };

export function chooseStt(pref: SttPref, health: VoiceHealth | null, browserSpeech: boolean | null, micSupported: boolean): SttChoice {
  if (!micSupported && !browserSpeech) return { engine: 'none', reason: 'This browser cannot record audio. Type your request instead.' };
  const local = Boolean(health?.stt.ok) && micSupported;
  const local_ = { engine: 'local' as const, model: 'shruti' as const, label: 'Shruti · local', disclosure: 'Audio is transcribed on this Mac. Nothing is uploaded.' };
  const whisperOk = local && Boolean(health?.stt.whisper?.installed);
  const whisper_ = { engine: 'local' as const, model: 'whisper' as const, label: 'Whisper turbo · local', disclosure: 'Audio is transcribed on this Mac. Nothing is uploaded.' };
  if (pref === 'whisper') return whisperOk ? whisper_ : { engine: 'none', reason: local ? 'whisper.cpp or its model is not installed. See services/voice/README.md.' : 'The local speech service is not running. Start it with services/voice/run.sh.' };
  const browser = () => ({
    engine: 'browser' as const,
    label: 'Browser speech service',
    disclosure: 'Your browser may send audio to its speech provider (Google or Apple) to transcribe it.',
    fallback: false as const,
  });
  if (pref === 'local') return local ? local_ : { engine: 'none', reason: health ? 'The local speech service is not running. Start it with services/voice/run.sh.' : 'Checking the local speech service…' };
  if (pref === 'browser') return browserSpeech ? browser() : { engine: 'none', reason: 'This browser has no built-in speech recognition. Use the local engine or type.' };
  // 'auto' NEVER falls back to a browser speech service: that can upload audio to Google or Apple.
  // Using it is an explicit choice in Settings, shown with its disclosure.
  if (local) return local_;
  return { engine: 'none', reason: browserSpeech ? 'The local speech service is not running (start services/voice/run.sh). To use your browser’s own speech service instead — which may upload audio to Google or Apple — choose it in Settings → Voice.' : 'The local speech service is not running (start services/voice/run.sh). You can still type.' };
}

export type TtsChoice = { engine: 'piper'; label: string } | { engine: 'browser'; label: string; fallback: boolean } | { engine: 'none'; reason: string };

export function chooseTts(pref: TtsPref, health: VoiceHealth | null, synth: boolean): TtsChoice {
  const piper = Boolean(health?.tts.ok);
  if (pref === 'piper') return piper ? { engine: 'piper', label: 'Piper · local voice' } : { engine: 'none', reason: 'The local voice service is not running.' };
  if (pref === 'browser') return synth ? { engine: 'browser', label: 'System voice', fallback: false } : { engine: 'none', reason: 'This browser cannot speak.' };
  if (piper) return { engine: 'piper', label: 'Piper · local voice' };
  if (synth) return { engine: 'browser', label: 'System voice', fallback: true };
  return { engine: 'none', reason: 'No speech output is available; replies are shown as text.' };
}

/** Which Piper voice reads a reply. Hinglish is spoken from its Devanagari form. */
export function ttsLanguage(lang: 'en' | 'hi' | 'hl'): 'hi' | 'en' {
  return lang === 'en' ? 'en' : 'hi';
}
