import { NextResponse } from 'next/server';
import { withSession } from '@/lib/apiRoute';
import { planAction } from '@/lib/ai/actions';
import { loadAdvisorInputs } from '@/lib/ai/load';

// The confirm card for a one-tap suggestion (lib/suggestions.ts): the same planners Nova
// uses, without any AI call. Saves nothing: the card is saved by /api/advisor/execute,
// which plans it again and refuses when the data moved.
const SUGGESTED = new Set(['bulk_edit_category', 'pay_bill']);

export const POST = withSession(async (ctx) => {
  const body = (await ctx.req.json().catch(() => null)) as { tool?: unknown; input?: unknown } | null;
  if (typeof body?.tool !== 'string' || !SUGGESTED.has(body.tool)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  let inputs: Awaited<ReturnType<typeof loadAdvisorInputs>>;
  try {
    inputs = await loadAdvisorInputs(ctx);
  } catch {
    return NextResponse.json({ error: 'data_unavailable' }, { status: 502 });
  }
  const res = planAction(body.tool, body.input, { ...inputs.toolEnv, lang: inputs.lang });
  if (!res.ok) return NextResponse.json({ error: 'not_possible' }, { status: 422 });
  const { fp, title, lines } = res.plan;
  return NextResponse.json({ card: { fp, tool: body.tool, input: body.input, title, lines } });
}, { readOnly: true });
