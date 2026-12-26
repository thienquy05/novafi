'use client';
import { useEffect, useState } from 'react';
import { ensureResources, peekCache } from '@/lib/client/store';
import { useTranslation } from '@/lib/i18n/context';
import { useToast } from '@/lib/toast';

async function patch(change: { add?: string[]; remove?: string[] }) {
  const res = await fetch('/api/settings', { method: 'PATCH', body: JSON.stringify({ list: 'dismissedSuggestions', ...change }), headers: { 'Content-Type': 'application/json' } });
  if (!res.ok) throw new Error();
}

/** Suggestions the user dismissed (kept in their Google Sheet, so on every device). null until known: show none before that. */
export function useSuggestionDismissals() {
  const { t } = useTranslation();
  const toast = useToast();
  const [dismissed, setDismissed] = useState<string[] | null>(() => peekCache(['settings'])?.settings?.dismissedSuggestions ?? null);

  useEffect(() => {
    let gone = false;
    ensureResources(['settings']).then(({ settings }) => { if (!gone) setDismissed((now) => [...new Set([...(now ?? []), ...(settings?.dismissedSuggestions ?? [])])]); }).catch(() => {});
    return () => { gone = true; };
  }, []);

  const add = (key: string) => setDismissed((now) => [...new Set([...(now ?? []), key])]);
  const drop = (key: string) => setDismissed((now) => (now ?? []).filter((k) => k !== key));

  async function dismiss(key: string) {
    add(key);
    try {
      await patch({ add: [key] });
      toast(t('suggest.hidden'), 'success', { label: t('common.undo'), onClick: () => { drop(key); patch({ remove: [key] }).catch(() => { add(key); toast(t('suggest.hideFailed'), 'error'); }); } });
    } catch {
      drop(key);
      toast(t('suggest.hideFailed'), 'error');
    }
  }
  return { dismissed, dismiss };
}
