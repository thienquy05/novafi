import { NextRequest, NextResponse } from 'next/server';
import { withSession } from '@/lib/apiRoute';
import { loadAdvisorInputs } from '@/lib/ai/load';
import { isActionTool, planAction, type ActionPath } from '@/lib/ai/actions';
import * as transactions from '@/app/api/transactions/route';
import * as funding from '@/app/api/funding/route';
import * as loans from '@/app/api/loans/route';
import * as splits from '@/app/api/splits/route';
import * as settle from '@/app/api/settle/route';
import * as bills from '@/app/api/bills/route';
import * as budgets from '@/app/api/budgets/route';
import * as goals from '@/app/api/goals/route';
import * as accounts from '@/app/api/accounts/route';
import * as contacts from '@/app/api/contacts/route';
import * as subscriptions from '@/app/api/subscriptions/route';
import * as paychecks from '@/app/api/paychecks/route';
import * as categories from '@/app/api/categories/route';
import * as recategorize from '@/app/api/recategorize/route';
import * as undo from '@/app/api/undo/route';
import { loadUndoSource, saveHistory, snapshotFor } from '@/lib/ai/historyStore';
import type { RawTabs } from '@/lib/ai/history';

// Runs one action Nova planned (lib/ai/actions.ts) after the user's OK — the
// Confirm button, or a typed yes to the reply that proposed it — or at once for a
// single clear everyday entry (lib/ai/autoSave.ts), which the user can undo. The client sends back only the tool name,
// its input and the fingerprint it was shown; the plan is rebuilt here from fresh
// data and refused with 409 if what it would change differs from what the card showed
// (another card saved on the same group tab in between is fine). The write itself goes through the SAME route handler the manual UI uses
// (balances, linked records, cache invalidation), and withSession stamps the
// write-version cookie so every page refetches. A plan with several requests runs
// them in order and stops at the first failure; the whole action holds the user's
// write lock (withSession), so nothing else can write in between.
//
// What the action changed is kept (lib/ai/historyStore.ts) so undo_action can reverse
// it, also when it was only partly saved. That bookkeeping never fails the action.

export const maxDuration = 60;

type Handler = (req: NextRequest) => Promise<NextResponse>;
const ROUTES: Record<ActionPath, Partial<Record<'POST' | 'PUT' | 'DELETE', Handler>>> = {
  '/api/transactions': transactions,
  '/api/funding': funding,
  '/api/loans': loans,
  '/api/splits': splits,
  '/api/settle': settle,
  '/api/bills': bills,
  '/api/budgets': budgets,
  '/api/goals': goals,
  '/api/accounts': accounts,
  '/api/contacts': contacts,
  '/api/subscriptions': subscriptions,
  '/api/paychecks': paychecks,
  '/api/categories': categories,
  '/api/recategorize': recategorize,
  '/api/undo': undo,
};

export const POST = withSession(async ({ accessToken, spreadsheetId, req }) => {
  const body = (await req.json().catch(() => null)) as { tool?: unknown; input?: unknown; fp?: unknown } | null;
  if (!body || !isActionTool(body.tool) || typeof body.fp !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  let inputs: Awaited<ReturnType<typeof loadAdvisorInputs>>;
  try {
    inputs = await loadAdvisorInputs({ accessToken, spreadsheetId, req });
  } catch {
    return NextResponse.json({ error: 'data_unavailable' }, { status: 502 });
  }
  const undoing = body.tool === 'undo_action';
  const undoSource = undoing
    ? await loadUndoSource(accessToken, spreadsheetId, String((body.input as { action_id?: unknown } | null)?.action_id ?? '').trim()).catch(() => null)
    : undefined;
  if (undoSource === null) return NextResponse.json({ error: 'not_saved' }, { status: 503 });
  const res = planAction(body.tool, body.input, { ...inputs.toolEnv, lang: inputs.lang, undo: undoSource });
  if (!res.ok || res.plan.fp !== body.fp) return NextResponse.json({ error: 'changed' }, { status: 409 });

  const steps = res.plan.requests.map((r) => ({ ...r, handler: ROUTES[r.path]?.[r.method] }));
  if (steps.some((x) => !x.handler)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  // A failure may be partial (the handlers write the ledger row first, and earlier steps
  // are already saved), so the client says "check the page" rather than offering a blind
  // retry that could double it.
  let step = 0;
  const { plan } = res;
  const before: RawTabs | null = undoing ? null : await snapshotFor(accessToken, spreadsheetId, plan.requests).catch((err) => { console.error('[nova history]', err); return null; });
  const keepHistory = async () => (before
    ? saveHistory(accessToken, spreadsheetId, before, { id: plan.fp, tool: plan.tool, title: plan.title }).catch((err) => { console.error('[nova history]', err); return null; })
    : null);
  try {
    for (const { method, path, body: payload, handler } of steps) {
      const inner = await handler!(new NextRequest(new URL(path, req.url), {
        method,
        headers: { 'content-type': 'application/json', cookie: req.headers.get('cookie') ?? '' },
        body: JSON.stringify(payload),
      }));
      if (!inner.ok) {
        console.error('[nova execute]', body.tool, `step ${step + 1}/${steps.length}`, path, inner.status);
        // These routes write all or nothing and say so: nothing was saved by them.
        const error = ((await inner.json().catch(() => null)) as { error?: string } | null)?.error;
        if (step === 0 && inner.status === 409 && error === 'changed') return NextResponse.json({ error }, { status: 409 });
        if (step === 0 && inner.status === 503 && error === 'not_saved') return NextResponse.json({ error }, { status: 503 });
        await keepHistory();
        return NextResponse.json({ error: 'failed', savedSteps: step }, { status: 502 });
      }
      step += 1;
    }
  } catch (err) {
    console.error('[nova execute]', body.tool, `step ${step + 1}/${steps.length}`, err);
    await keepHistory();
    return NextResponse.json({ error: 'failed', savedSteps: step }, { status: 502 });
  }
  const at = await keepHistory();
  return NextResponse.json({ ok: true, ...(at ? { undo: { id: plan.fp, at } } : {}) });
});
