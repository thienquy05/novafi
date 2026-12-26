import Anthropic from '@anthropic-ai/sdk';
import type { Language } from '@/types';
import { MAX_TURNS, MAX_USER_CHARS } from '@/lib/ai/shared';

// Server-only Claude client for the Nova advisor + smart text. Returns null when
// ANTHROPIC_API_KEY is unset so every AI surface degrades to the template copy.

/**
 * Which model Nova runs on — nothing is hard-coded to one release:
 *   1. NOVA_MODEL in the environment, when set (pin a model without a code change);
 *   2. otherwise the newest model of Anthropic's default tier (MODEL_FAMILY), read
 *      from the Models API and remembered for a day, so a new release is picked up
 *      on its own;
 *   3. PINNED_MODEL when that lookup fails — and for the rest of the day when a
 *      freshly released model rejects our request shape (see rejectModel).
 */
export const PINNED_MODEL = 'claude-opus-5-5';
const MODEL_FAMILY = /^claude-opus-\d/;
const MODEL_TTL_MS = 24 * 60 * 60 * 1000;
let chosen: { model: string; until: number } | null = null;

export async function resolveModel(api: Anthropic, now = Date.now()): Promise<string> {
  const pinned = process.env.NOVA_MODEL?.trim();
  if (pinned) return pinned;
  if (chosen && now < chosen.until) return chosen.model;
  let model = PINNED_MODEL;
  try {
    let newest = 0;
    for await (const m of api.models.list()) {
      const created = Date.parse(m.created_at);
      // "-fast" ids are separate deployments on some platforms, not a newer model.
      if (MODEL_FAMILY.test(m.id) && !m.id.endsWith('-fast') && created > newest) { newest = created; model = m.id; }
    }
  } catch (err) {
    console.error('[nova model]', err instanceof Error ? err.message : err);
  }
  chosen = { model, until: now + MODEL_TTL_MS };
  return model;
}

/** An auto-picked model refused the request shape (a new release changed the API): use the known-good one for the rest of the day. Returns the model to retry with, or null when there is nothing better to try. */
export function rejectModel(model: string, now = Date.now()): string | null {
  if (model === PINNED_MODEL || process.env.NOVA_MODEL?.trim()) return null;
  chosen = { model: PINNED_MODEL, until: now + MODEL_TTL_MS };
  return PINNED_MODEL;
}

/**
 * Refusal fallback: if the model's safeguards decline, the API re-runs the same
 * request on a fallback model it picks ("default" form, Claude API only), which
 * is why the calls go through client.beta.messages.
 */
export const FALLBACK_PARAMS = {
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
} satisfies Pick<Anthropic.Beta.MessageCreateParams, 'betas' | 'fallbacks'>;

let client: Anthropic | null = null;

export function getClaude(): Anthropic | null {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  return (client ??= new Anthropic());
}

/**
 * One request whose answer must match a JSON schema (set in params.output_config).
 * Throws unless the model finished normally — the caller validates the content.
 */
export async function askJson(
  api: Anthropic,
  params: Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, 'model' | 'betas' | 'fallbacks'>,
  options?: Anthropic.RequestOptions,
): Promise<unknown> {
  const ask = (model: string) => api.beta.messages.create({ ...FALLBACK_PARAMS, ...params, model }, options);
  const model = await resolveModel(api);
  // A freshly released model the auto-pick chose may not accept this request shape: use the known-good one.
  const res = await ask(model).catch((err) => {
    const retryWith = err instanceof Anthropic.BadRequestError || err instanceof Anthropic.NotFoundError ? rejectModel(model) : null;
    if (!retryWith) throw err;
    return ask(retryWith);
  });
  if (res.stop_reason !== 'end_turn') throw new Error(`stop_reason ${res.stop_reason}`);
  const block = res.content.find((b) => b.type === 'text');
  if (!block || block.type !== 'text') throw new Error('no text block');
  return JSON.parse(block.text);
}

export const languageName = (lang: Language) => (lang === 'vi' ? 'Vietnamese' : 'English');

/** Persona + ground rules shared by the chat and the smart-text calls (each adds its own language rule). */
export function advisorPersona(): string {
  return [
    'You are Nova, the friendly money coach inside NovaFi, a personal finance app.',
    'You get a JSON snapshot of the user\'s finances, amounts in USD; owedToYou is not part of net worth. Ground every point in the data and quote the numbers. Be warm, concrete and plain-spoken.',
    'You are not a licensed financial advisor: do not recommend specific stocks, funds, crypto or other securities, and suggest a professional for tax, legal or investment decisions.',
  ].join('\n');
}

// ── Chat request guards (trust boundary for /api/advisor) ────────────────────

const MAX_ASSISTANT_CHARS = 8000; // Nova's own earlier answers, echoed back

/** Valid history: 1–19 turns, alternating user/assistant, starting and ending with user; user turns ≤2000 chars, assistant turns trimmed. */
export function parseMessages(body: unknown): Anthropic.Beta.BetaMessageParam[] | null {
  const msgs = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(msgs) || msgs.length === 0 || msgs.length > MAX_TURNS || msgs.length % 2 === 0) return null;
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  for (const [i, m] of msgs.entries()) {
    const role = i % 2 === 0 ? 'user' : 'assistant';
    if (m?.role !== role || typeof m.content !== 'string') return null;
    // Nova's own earlier answers can legitimately be long — trim them rather than
    // rejecting, or one long answer would block every follow-up.
    const content = role === 'user' ? m.content.trim() : m.content.trim().slice(0, MAX_ASSISTANT_CHARS);
    if (!content || (role === 'user' && content.length > MAX_USER_CHARS)) return null;
    out.push({ role, content });
  }
  return out;
}

// Chat requests per user per hour. Every message is one request, and so is each
// typed "yes" — 30 ran out in the middle of a batch of changes.
const RATE_LIMIT = 120;
const RATE_WINDOW_MS = 60 * 60 * 1000;
// ponytail: per-process limiter — resets on restart and isn't shared across
// serverless instances; move to a shared store (KV/Redis) if abuse matters.
const hits = new Map<string, number[]>();

/** True when `key` already made RATE_LIMIT chat requests in the last hour (otherwise records this one). */
export function rateLimited(key: string, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  const limited = recent.length >= RATE_LIMIT;
  if (!limited) recent.push(now);
  hits.set(key, recent);
  return limited;
}
