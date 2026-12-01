import { encodeWav, resample, rms } from './wav';

export type RecorderErrorKind = 'denied' | 'no-device' | 'unsupported' | 'insecure' | 'failed';

export class RecorderError extends Error {
  constructor(message: string, readonly kind: RecorderErrorKind) {
    super(message);
    this.name = 'RecorderError';
  }
}

export interface RecorderOptions {
  /** Called ~60×/s with the real input level, 0–1. */
  onLevel?: (level: number) => void;
  /** Called when speech was heard and then silence followed — time to stop. */
  onSilence?: (reason: 'end-of-speech' | 'no-speech' | 'max-length') => void;
  silenceMs?: number;
  noSpeechMs?: number;
  maxMs?: number;
}

export interface ActiveRecording {
  /** Stops capture, releases the microphone and returns 16 kHz mono WAV. */
  stop(): Promise<{ wav: ArrayBuffer; durationMs: number; heardSpeech: boolean }>;
  /** Releases the microphone and discards the audio. */
  cancel(): void;
}

const SPEECH_LEVEL = 0.06;

export function recorderSupported(): { ok: boolean; reason?: string; kind?: RecorderErrorKind } {
  if (typeof window === 'undefined') return { ok: false, reason: 'Not in a browser.', kind: 'unsupported' };
  if (!window.isSecureContext) return { ok: false, reason: 'The microphone only works on https:// or localhost.', kind: 'insecure' };
  if (!navigator.mediaDevices?.getUserMedia) return { ok: false, reason: 'This browser cannot access the microphone.', kind: 'unsupported' };
  if (typeof AudioWorkletNode === 'undefined') return { ok: false, reason: 'This browser does not support AudioWorklet (needed to record).', kind: 'unsupported' };
  return { ok: true };
}

/**
 * Real audio capture. Resolves ONLY after the microphone stream is open and samples are
 * flowing, so callers can truthfully show "recording" from that moment and not before.
 */
export async function startRecording(opts: RecorderOptions = {}): Promise<ActiveRecording> {
  const support = recorderSupported();
  if (!support.ok) throw new RecorderError(support.reason ?? 'Recording is not supported.', support.kind ?? 'unsupported');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new RecorderError('Microphone access is blocked. Allow it in your browser’s site settings.', 'denied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new RecorderError('No microphone was found.', 'no-device');
    throw new RecorderError('The microphone could not be started.', 'failed');
  }

  const ctx = new AudioContext();
  const chunks: Float32Array[] = [];
  let released = false;
  let heardSpeech = false;
  let lastSpeechAt = 0;
  const startedAt = performance.now();
  let notified = false;

  const release = () => {
    if (released) return;
    released = true;
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };

  try {
    await ctx.audioWorklet.addModule('/pcm-worklet.js');
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'pcm-capture');
    const mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(ctx.destination);
    const silenceMs = opts.silenceMs ?? 1300;
    const noSpeechMs = opts.noSpeechMs ?? 7000;
    const maxMs = opts.maxMs ?? 20000;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (released) return;
      const frame = e.data;
      chunks.push(frame);
      const level = Math.min(1, rms(frame) * 5);
      opts.onLevel?.(level);
      const now = performance.now();
      if (level > SPEECH_LEVEL) {
        heardSpeech = true;
        lastSpeechAt = now;
      }
      if (notified) return;
      const elapsed = now - startedAt;
      if (heardSpeech && now - lastSpeechAt > silenceMs) notified = true, opts.onSilence?.('end-of-speech');
      else if (!heardSpeech && elapsed > noSpeechMs) notified = true, opts.onSilence?.('no-speech');
      else if (elapsed > maxMs) notified = true, opts.onSilence?.('max-length');
    };
  } catch {
    release();
    throw new RecorderError('The recorder could not be started in this browser.', 'unsupported');
  }

  return {
    async stop() {
      const rate = ctx.sampleRate;
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const all = new Float32Array(total);
      let off = 0;
      for (const c of chunks) {
        all.set(c, off);
        off += c.length;
      }
      release();
      opts.onLevel?.(0);
      const wav = encodeWav(resample(all, rate, 16000), 16000);
      return { wav, durationMs: (total / rate) * 1000, heardSpeech };
    },
    cancel() {
      release();
      opts.onLevel?.(0);
    },
  };
}
