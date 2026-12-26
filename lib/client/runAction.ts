import type { ActionCard, ActionStatus, UndoRef } from '@/lib/ai/shared';

type Saved = { status: Extract<ActionStatus, 'done' | 'changed' | 'unsaved' | 'failed'>; undo?: UndoRef };

async function send(path: string, body: unknown): Promise<Saved> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => null)) as { error?: string; undo?: UndoRef } | null;
    if (res.ok) return { status: 'done', undo: data?.undo };
    if (res.status === 409) return { status: 'changed' };
    return { status: data?.error === 'not_saved' ? 'unsaved' : 'failed' };
  } catch {
    return { status: 'failed' }; // network error: outcome unknown → "check the page"
  }
}

/** Save one card. It is planned again server-side and refused ('changed') when the data moved since it was shown. */
export const runAction = (card: Pick<ActionCard, 'tool' | 'input' | 'fp'>) => send('/api/advisor/execute', { tool: card.tool, input: card.input, fp: card.fp });

/** Take back a saved card, all or nothing. 'changed' = something it touched was edited since. */
export const undoAction = async (undo: UndoRef) => (await send('/api/undo', undo)).status;
