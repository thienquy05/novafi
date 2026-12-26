import type { ActionCard, ActionStatus } from '@/lib/ai/shared';

/** Save one confirmed card. It is planned again server-side and refused ('changed') when the data moved since it was shown. */
export async function runAction(card: Pick<ActionCard, 'tool' | 'input' | 'fp'>): Promise<Extract<ActionStatus, 'done' | 'changed' | 'unsaved' | 'failed'>> {
  try {
    const res = await fetch('/api/advisor/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: card.tool, input: card.input, fp: card.fp }),
    });
    if (res.ok) return 'done';
    if (res.status === 409) return 'changed';
    const error = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    return error === 'not_saved' ? 'unsaved' : 'failed';
  } catch {
    return 'failed'; // network error: outcome unknown → "check the page"
  }
}
