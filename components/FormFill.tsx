'use client';
import { useState } from 'react';
import { SmartFill } from '@/components/SmartFill';
import { FORMS, mergeForm, type FormFill as Reading, type FormKind, type Values } from '@/lib/formFill';

import { useTranslation } from '@/lib/i18n/context';
import { dateLocale, formatCurrency } from '@/lib/utils';
import type { Account } from '@/types';

/** A list with an empty choice while nothing is chosen, so an unknown category can't look like a chosen one. */
export const orBlank = (value: string, options: { value: string; label: string }[], label: string) => (value ? options : [{ value: '', label }, ...options]);

/**
 * The Smart Fill line on top of a page's own form. It only fills that form in: the user
 * looks it over and presses the form's Save. Mount it fresh for each record (`key`): the
 * values at that moment are the ones it goes back to.
 */
export function FormFill({ kind, editing, values, accounts = [], locked, onFill }: {
  kind: FormKind;
  /** The form holds something already, so the text is a change to it. */
  editing: boolean;
  /** The form as text, by its field names in FORMS. */
  values: Values;
  accounts?: Account[];
  /** Fields that can't be changed on this record. */
  locked?: readonly string[];
  /** Put in the changed fields; `reading` also has the people and lines. */
  onFill: (patch: Values, reading: Reading) => void;
}) {
  const { t, lang } = useTranslation();
  const [base] = useState(values);
  const [filled, setFilled] = useState<Values>({});
  const { fields } = FORMS[kind];

  function show(key: string, v: string): string {
    const type = fields[key]?.type;
    if (!v) return t('formFill.empty');
    if (type === 'money') return formatCurrency(Number(v.replace(/,/g, '')) || 0);
    if (type === 'percent') return `${v}%`;
    if (type === 'date') return new Date(`${v}T12:00:00`).toLocaleDateString(dateLocale(lang), { weekday: 'short', month: 'short', day: 'numeric' });
    if (type === 'account') return accounts.find((a) => a.id === v)?.name ?? v;
    if (type === 'choice' || type === 'flag') return t(`formFill.v.${v}`);
    return v;
  }

  function apply(reading: Reading) {
    const r = mergeForm(kind, values, base, filled, reading, { editing, locked });
    setFilled(r.filled);
    onFill(r.patch, reading);
    const part = (name: string, amount: string, remove: boolean) => (remove ? t('formFill.removed', { name }) : [name, amount && formatCurrency(Number(amount))].filter(Boolean).join(' '));
    return {
      changes: [
        ...r.changed.map((c) => `${t(`formFill.f.${c.key}`)}: ${show(c.key, c.from)} → ${show(c.key, c.to)}`),
        ...(editing ? [...reading.people.map((p) => part(p.name, p.amount, p.remove)), ...reading.lines.map((l) => part(l.category, l.amount, l.remove)), ...(reading.payments && !locked?.includes('account') ? [reading.payments.map((p) => part(show('account', p.account), p.amount, false)).join(' + ')] : [])].filter(Boolean) : []),
      ],
      check: [...r.check.map((k) => t(`formFill.f.${k}`)), ...(reading.payments && locked?.includes('account') ? ['account'] : []).concat(r.refused).map((k) => t('formFill.locked', { field: t(`formFill.f.${k}`) }))],
    };
  }

  const current = Object.fromEntries(Object.entries(values).filter(([k, v]) => v && (fields[k]?.type === 'date' || k === 'type' || (k === 'total' && fields[k]?.hidden))));
  return <div className="mb-4"><SmartFill form={{ kind, editing, current }} onFields={apply} placeholder={t(editing ? 'formFill.edit' : `formFill.ph.${kind}`)} /></div>;
}
