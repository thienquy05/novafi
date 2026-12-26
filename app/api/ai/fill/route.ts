import { NextResponse } from 'next/server';
import { withSession } from '@/lib/apiRoute';
import { askJson, getClaude, rateLimited } from '@/lib/ai/claude';
import { cleanDraft, fillParams, readAnswer, resolveDraft, resolveReading } from '@/lib/ai/fill';
import { billParams, readBill } from '@/lib/ai/fillBill';
import { formParams, hideNumbers, parseForm, readForm } from '@/lib/ai/fillForm';
import { loadAdvisorInputs } from '@/lib/ai/load';
import { FORMS, type FormFillResponse } from '@/lib/formFill';
import { MAX_FILL_ITEMS, MAX_FILL_TEXT, MAX_PHOTO_CHARS, PHOTO_TYPES, type BillFillResponse, type FillDraft, type FillResponse } from '@/lib/smartFill';

// Smart Fill: reads a sentence and/or a photo into a filled form or confirm cards.
//   { text?, photo?: { type, data } }  → asks the AI once, then matches in code.
//   { drafts }                         → matches again (an answered question, or data that
//                                        changed after another card was saved). No AI call.
//   { text?, photo?, tab: id }         → reads ONE bill for that open group tab's spending
//                                        form instead (items, people, tax, tip).
//   { text?, photo?, form }            → reads into ONE page form (loan, bill, budget…), or into
//                                        changes to the record it holds.
//   { …, auto: true }                  → one clear everyday entry may come back marked `auto`:
//                                        the browser saves it at once and offers Undo.
// Saves nothing itself: cards go one by one through /api/advisor/execute. The text and
// the photo are never stored or logged — errors log only their type.
export const maxDuration = 60;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

type Photo = { type: (typeof PHOTO_TYPES)[number]; data: string };
/** A real JPEG, PNG or WebP by its first bytes, whatever it claims to be. null = not acceptable. */
function parsePhoto(v: unknown): Photo | null {
  const { type, data } = (v ?? {}) as { type?: unknown; data?: unknown };
  const known = PHOTO_TYPES.find((x) => x === type);
  if (!known || typeof data !== 'string' || !data || data.length > MAX_PHOTO_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  const head = Buffer.from(data.slice(0, 32), 'base64').toString('latin1');
  const real = head.startsWith('\xff\xd8\xff') ? 'image/jpeg' : head.startsWith('\x89PNG\r\n') ? 'image/png' : head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP' ? 'image/webp' : null;
  return real === known ? { type: known, data } : null;
}

export const POST = withSession(async (ctx) => {
  const body = (await ctx.req.json().catch(() => null)) as { text?: unknown; photo?: unknown; drafts?: unknown; tab?: unknown; form?: unknown; auto?: unknown } | null;
  if (!body || typeof body !== 'object') return fail('bad_request', 400);
  const again = body.drafts !== undefined;

  let drafts: FillDraft[] = [];
  let photo: Photo | null = null;
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (again) {
    if (!Array.isArray(body.drafts) || !body.drafts.length || body.drafts.length > MAX_FILL_ITEMS) return fail('bad_request', 400);
    drafts = body.drafts.map(cleanDraft).filter((d) => d !== null);
    if (drafts.length !== body.drafts.length) return fail('bad_request', 400);
  } else {
    if (body.photo != null && !(photo = parsePhoto(body.photo))) return fail('bad_photo', 400);
    if ((!text && !photo) || text.length > MAX_FILL_TEXT) return fail('bad_request', 400);
  }

  const form = body.form === undefined ? null : parseForm(body.form);
  if (body.form !== undefined && (!form || (photo && FORMS[form.kind].noPhoto))) return fail('bad_request', 400);

  const client = again ? null : getClaude();
  if (!again && !client) return fail('not_configured', 503);
  if (!again && rateLimited(ctx.spreadsheetId)) return fail('rate_limited', 429);

  let inputs: Awaited<ReturnType<typeof loadAdvisorInputs>>;
  try {
    inputs = await loadAdvisorInputs(ctx);
  } catch {
    return fail('data_unavailable', 502);
  }
  const env = { ...inputs.toolEnv, lang: inputs.lang };
  if (!client) return NextResponse.json({ items: drafts.map((d) => resolveDraft(d, env)) } satisfies FillResponse);

  if (body.tab !== undefined) {
    if (env.unavailable?.includes('group tabs')) return fail('data_unavailable', 502);
    const tab = env.fundings.find((f) => f.id === body.tab && f.autoSplit && !f.closed);
    if (!tab) return fail('bad_request', 400);
    try {
      const answer = await askJson(client, billParams(env, tab, text, photo), { timeout: 40_000, maxRetries: 0 });
      return NextResponse.json(readBill(answer, text, !!photo, tab, env) satisfies BillFillResponse);
    } catch (err) {
      console.error('[smart fill]', err instanceof Error ? err.name : 'error', (err as { status?: unknown } | null)?.status ?? '');
      return fail('ai_failed', 502);
    }
  }

  if (form) {
    const { note, last4 } = hideNumbers(form.kind, text);
    try {
      const answer = await askJson(client, formParams(form, env, note, photo), { timeout: 40_000, maxRetries: 0 });
      return NextResponse.json(readForm(answer, note, !!photo, form, env, last4) satisfies FormFillResponse);
    } catch (err) {
      console.error('[smart fill]', err instanceof Error ? err.name : 'error', (err as { status?: unknown } | null)?.status ?? '');
      return fail('ai_failed', 502);
    }
  }

  try {
    const answer = await askJson(client, fillParams(env, text, photo), { timeout: 25_000, maxRetries: 1 });
    const reading = readAnswer(answer, text, !!photo);
    return NextResponse.json({ items: resolveReading(reading, env, body.auto === true && !photo ? text : undefined), ...(reading.more ? { more: true } : {}) } satisfies FillResponse);
  } catch (err) {
    console.error('[smart fill]', err instanceof Error ? err.name : 'error', (err as { status?: unknown } | null)?.status ?? '');
    return fail('ai_failed', 502);
  }
}, { readOnly: true });
