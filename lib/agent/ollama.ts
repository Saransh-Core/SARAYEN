import { buildMessages } from './prompt';
import { ModelOutputSchema, modelOutputJsonSchema, ProviderError, type ExtractInput, type ExtractResult, type ModelOutput } from './types';

/**
 * Server-side adapter for a LOCAL Ollama instance. Used only from the API route, so no
 * address or configuration reaches the browser. Nothing here can execute a business action:
 * it returns a validated intent that the engine resolves and checks.
 */
export interface LlmConfig {
  host: string;
  model: string;
  timeoutMs: number;
}

export function llmConfigFromEnv(env: Record<string, string | undefined> = process.env): LlmConfig {
  return {
    host: (env.OLLAMA_HOST ?? 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    model: env.SUTR_LLM_MODEL ?? 'gemma3:4b',
    timeoutMs: Number(env.SUTR_LLM_TIMEOUT_MS ?? 30000),
  };
}

/** Audio and transcripts must not leave the machine unless the operator opts in explicitly. */
export function assertLocalHost(url: string, env: Record<string, string | undefined> = process.env): void {
  const { hostname } = new URL(url);
  const local = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname);
  if (!local && env.SUTR_ALLOW_REMOTE_AI !== '1') {
    throw new ProviderError(`Refusing to send data to non-local host “${hostname}”. Set SUTR_ALLOW_REMOTE_AI=1 only if you accept that.`, 'unavailable');
  }
}

export async function ollamaHealth(cfg: LlmConfig): Promise<{ ok: boolean; modelPresent: boolean; models: string[]; error?: string }> {
  try {
    assertLocalHost(cfg.host);
    const res = await fetch(`${cfg.host}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { ok: false, modelPresent: false, models: [], error: `Ollama answered HTTP ${res.status}` };
    const data = (await res.json()) as { models?: { name: string }[] };
    const models = (data.models ?? []).map((m) => m.name);
    return { ok: true, modelPresent: models.some((n) => n === cfg.model || n === `${cfg.model}:latest`), models };
  } catch (e) {
    return { ok: false, modelPresent: false, models: [], error: e instanceof Error ? e.message : 'unreachable' };
  }
}

export async function extractWithOllama(input: ExtractInput, cfg: LlmConfig = llmConfigFromEnv()): Promise<ExtractResult> {
  assertLocalHost(cfg.host);
  const { system, user } = buildMessages(input);
  const body = {
    model: cfg.model,
    stream: false,
    think: false,
    keep_alive: '30m',
    format: modelOutputJsonSchema(input.allowedTools),
    options: { temperature: 0, num_ctx: 4096, num_predict: 320 },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetch(`${cfg.host}/api/chat`, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs), headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'TimeoutError') throw new ProviderError(`The model did not answer within ${cfg.timeoutMs / 1000}s.`, 'timeout');
    throw new ProviderError(`Ollama is not reachable at ${cfg.host}. Is it running?`, 'unavailable');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 404) throw new ProviderError(`Model “${cfg.model}” is not installed. Run: ollama pull ${cfg.model}`, 'unavailable');
    throw new ProviderError(`Ollama error ${res.status}: ${text.slice(0, 160)}`, 'unavailable');
  }
  const data = (await res.json()) as { message?: { content?: string }; error?: string };
  if (data.error) throw new ProviderError(`Ollama: ${data.error}`, 'unavailable');
  let output: ModelOutput;
  try {
    output = ModelOutputSchema.parse(JSON.parse(data.message?.content ?? ''));
  } catch {
    throw new ProviderError('The model returned output that did not match the required schema.', 'invalid');
  }
  // Belt and braces: constrained decoding already limits the enum, but never trust it.
  if (!input.allowedTools.includes(output.tool)) output = { ...output, tool: 'none', args: {} };
  return { output, provider: `ollama:${cfg.model}`, latencyMs: Date.now() - t0 };
}
