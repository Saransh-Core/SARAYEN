import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AGENTS } from '../../../../lib/agent/agents';
import { extractWithOllama } from '../../../../lib/agent/ollama';
import { ProviderError, TOOL_NAMES, type ExtractInput } from '../../../../lib/agent/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BodySchema = z.object({
  role: z.enum(['distributor', 'salesman', 'retailer', 'delivery']),
  transcript: z.string().min(1).max(600),
  session: z.object({
    draft: z.object({ lines: z.array(z.unknown()) }).nullable().optional(),
    delivery: z.unknown().nullable().optional(),
    clarification: z.object({ question: z.string() }).nullable().optional(),
    confirmation: z.object({ summary: z.string() }).nullable().optional(),
  }),
  catalogue: z.object({
    products: z.array(z.object({ name: z.string().max(80), unit: z.string().max(20), aliases: z.array(z.string().max(40)).max(8) })).max(200),
    retailers: z.array(z.string().max(80)).max(300),
  }),
  allowedTools: z.array(z.enum(TOOL_NAMES)).max(TOOL_NAMES.length).optional(),
});

/**
 * Intent extraction through the local model. The tool list comes from the SERVER's agent
 * configuration (not from the request), so a client cannot widen what the model may choose.
 */
export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { role, transcript, session, catalogue } = parsed.data;
  const roleTools = AGENTS[role].allowedTools.filter((t) => (TOOL_NAMES as readonly string[]).includes(t));
  // A persistence mode may narrow the available commands, never widen the role policy.
  const allowedTools = parsed.data.allowedTools
    ? roleTools.filter((tool) => parsed.data.allowedTools!.includes(tool))
    : roleTools;
  const input = { role, transcript, session, catalogue, allowedTools } as unknown as ExtractInput;
  try {
    const result = await extractWithOllama(input);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof ProviderError) return NextResponse.json({ error: e.message, kind: e.kind }, { status: e.kind === 'invalid' ? 502 : 503 });
    return NextResponse.json({ error: 'The AI model failed.', kind: 'unavailable' }, { status: 503 });
  }
}
