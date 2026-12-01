import { ModelOutputSchema, ProviderError, type ExtractInput, type ExtractResult, type IntentProvider } from './types';

/** Browser-side provider: calls our own server route, which talks to the local model. */
export function createApiProvider(endpoint = '/api/agent/extract', timeoutMs = 35_000): IntentProvider {
  return {
    id: 'ollama-via-api',
    async extract(input: ExtractInput): Promise<ExtractResult> {
      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: input.role,
            transcript: input.transcript,
            session: {
              draft: input.session.draft ? { lines: input.session.draft.lines } : null,
              delivery: input.session.delivery ? {} : null,
              clarification: input.session.clarification ? { question: input.session.clarification.question } : null,
              confirmation: input.session.confirmation ? { summary: input.session.confirmation.summary } : null,
            },
            catalogue: input.catalogue,
            allowedTools: input.allowedTools,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        throw new ProviderError(e instanceof DOMException && e.name === 'TimeoutError' ? 'The AI model took too long to answer.' : 'Could not reach the app server.', e instanceof DOMException && e.name === 'TimeoutError' ? 'timeout' : 'unavailable');
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string; kind?: 'unavailable' | 'invalid' | 'timeout'; output?: unknown; provider?: string; latencyMs?: number };
      if (!res.ok) throw new ProviderError(data.error ?? 'The AI model is unavailable.', data.kind ?? 'unavailable');
      const parsed = ModelOutputSchema.safeParse(data.output);
      if (!parsed.success) throw new ProviderError('The model returned output that did not match the required schema.', 'invalid');
      return { output: parsed.data, provider: data.provider ?? 'ollama', latencyMs: data.latencyMs };
    },
  };
}
