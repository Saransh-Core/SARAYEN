import { advanceOrder, assignDelivery, dispatchOrder, placeOrder, type Result } from '../../lib/domain/actions';
import { createSeedState } from '../../lib/domain/seed';
import type { DemoState, Role } from '../../lib/domain/types';
import { runTurn, type EngineDeps, type TurnSource } from '../../lib/agent/engine';
import { createRuleProvider } from '../../lib/agent/rules';
import { emptySession, ProviderError, type AgentReply, type AgentSession, type ExtractInput, type IntentProvider, type ModelOutput } from '../../lib/agent/types';

export const NOW = new Date(2026, 10, 29, 12, 0, 0);

export interface Harness {
  role: Role;
  state: () => DemoState;
  session: () => AgentSession;
  say: (text: string, source?: TurnSource) => Promise<AgentReply>;
  setNow: (d: Date) => void;
  mutateState: (fn: (s: DemoState) => DemoState) => void;
}

/** In-memory stand-in for the DemoProvider store: same pure domain actions, same Result contract. */
export function createHarness(role: Role, opts: { provider?: IntentProvider | null; state?: DemoState; isCurrent?: () => boolean; allowVoiceConfirm?: boolean; allowedTools?: EngineDeps['allowedTools'] } = {}): Harness {
  let state = opts.state ?? createSeedState(NOW);
  let session = emptySession(role);
  let now = NOW;
  const deps: EngineDeps = {
    getState: () => state,
    run: (fn: (s: DemoState) => Result) => {
      const r = fn(state);
      if (r.ok) state = r.state;
      return r;
    },
    now: () => now,
    provider: opts.provider === undefined ? null : opts.provider,
    fallback: createRuleProvider(() => state),
    isCurrent: opts.isCurrent,
    allowVoiceConfirm: opts.allowVoiceConfirm,
    allowedTools: opts.allowedTools,
  };
  return {
    role,
    state: () => state,
    session: () => session,
    async say(text: string, source: TurnSource = 'typed') {
      const r = await runTurn(role, text, session, deps, source);
      session = r.session;
      return r;
    },
    setNow: (d) => {
      now = d;
    },
    mutateState: (fn) => {
      state = fn(state);
    },
  };
}

/** A provider that returns scripted intents — stands in for the LLM in deterministic tests. */
export function scriptedProvider(map: Record<string, Partial<ModelOutput> & Pick<ModelOutput, 'tool'>> | ((input: ExtractInput) => ModelOutput)): IntentProvider {
  return {
    id: 'scripted',
    async extract(input) {
      const raw = typeof map === 'function' ? map(input) : map[input.transcript];
      if (!raw) throw new ProviderError('No script for: ' + input.transcript, 'invalid');
      const output: ModelOutput = { args: {}, language: 'hl', confidence: 0.9, ...raw } as ModelOutput;
      return { output, provider: 'scripted' };
    },
  };
}

export const unavailableProvider: IntentProvider = {
  id: 'down',
  async extract() {
    throw new ProviderError('Ollama is not reachable at http://127.0.0.1:11434. Is it running?', 'unavailable');
  },
};

/** Puts an order for `retailerId` on the road with the delivery persona (d1). Schemes off for plain maths. */
export function withDispatchedOrder(base: DemoState, retailerId: string, cart: { productId: string; qty: number }[]): { state: DemoState; orderId: string } {
  let s: DemoState = { ...base, schemes: [] };
  const placed = placeOrder(s, { retailerId, cart, channel: 'retailer', placedBy: 'Test' }, NOW);
  if (!placed.ok) throw new Error(placed.error);
  s = placed.state;
  const id = placed.id!;
  for (const to of ['confirmed', 'packing', 'ready'] as const) {
    const r = advanceOrder(s, id, to, 'T', NOW);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  const a = assignDelivery(s, id, 'd1', 'T', NOW);
  if (!a.ok) throw new Error(a.error);
  const d = dispatchOrder(a.state, id, 'T', NOW);
  if (!d.ok) throw new Error(d.error);
  return { state: d.state, orderId: id };
}
