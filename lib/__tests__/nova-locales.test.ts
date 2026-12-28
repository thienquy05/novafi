import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { FORMS, FORM_KINDS } from '@/lib/formFill';
import en from '@/locales/en.json';
import vi from '@/locales/vi.json';

// A missing key would show its raw name on a confirm card.
const at = (o: unknown, key: string) => key.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);
const holes = (s: unknown) => [...String(s).matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort();
const leaves = (o: object, prefix: string): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? leaves(v, `${prefix}.${k}`) : [`${prefix}.${k}`]));

describe('Nova card wording', () => {
  const used = new Set(readdirSync('lib/ai').flatMap((f) => [...readFileSync(`lib/ai/${f}`, 'utf8').matchAll(/'(nova\.[\w.]*\w)'/g)].map((x) => x[1])));

  it('has every key the actions use, in both languages', () => {
    expect(used.size).toBeGreaterThan(50);
    for (const key of used) expect([key, typeof at(en, key), typeof at(vi, key)]).toEqual([key, 'string', 'string']);
  });

  it('uses the same placeholders in both languages', () => {
    for (const key of [...leaves(en.nova, 'nova'), ...leaves(en.smartFill, 'smartFill'), ...leaves(en.quickAdd, 'quickAdd'), ...leaves(en.bill, 'bill'), ...leaves(en.formFill, 'formFill'), ...leaves(en.suggest, 'suggest'), ...leaves(en.payment, 'payment')]) expect([key, holes(at(vi, key))]).toEqual([key, holes(at(en, key))]);
  });

  it('has a question, note or message for everything Smart Fill can say', () => {
    const keys = [
      ...['amount', 'description', 'account', 'from', 'to', 'category', 'date', 'frequency', 'direction', 'person', 'tab', 'target', 'payment'].map((x) => `need_${x}`),
      ...['ambiguous', 'unknown', 'same'].map((x) => `why_${x}`),
      ...['match', 'categoryPast', 'categoryAi', 'amount', 'date', 'photo', 'who', 'account', 'newPerson', 'unused', 'payments', 'onePayment'].map((x) => `note_${x}`),
      ...[...['lib/ai/fill.ts', 'lib/ai/actionCore.ts', 'lib/ai/actions-edits.ts', 'lib/ai/actions-records.ts'].map((f) => readFileSync(f, 'utf8')).join('\n').matchAll(/new Problem\('(\w+)'|code: '(\w+)'(?=[,\s}])/g)].map((x) => x[1] ?? x[2]).filter((x) => !/^(match|categoryPast|categoryAi|amount|date|photo|who|account|payments|onePayment)$/.test(x)).map((x) => `problem_${x}`),
      'problem_nothingToRepay', 'problem_generic',
    ];
    expect(keys.length).toBeGreaterThan(30);
    for (const key of keys) for (const dict of [en, vi]) expect([key, typeof at(dict, `smartFill.${key}`)]).toEqual([key, 'string']);
  });

  it('names every field, value and example of the page forms', () => {
    const keys = [
      ...FORM_KINDS.map((k) => `ph.${k}`),
      ...Object.values(FORMS).flatMap((f) => [...Object.entries(f.fields).filter(([, x]) => !x.hidden).map(([k]) => `f.${k}`), ...Object.values(f.fields).flatMap((x) => (x.type === 'flag' ? ['yes', 'no'] : x.choices ?? []).map((v) => `v.${v}`))]),
      'f.people', 'f.lines',
    ];
    for (const key of new Set(keys)) for (const dict of [en, vi]) expect([key, typeof at(dict, `formFill.${key}`)]).toEqual([key, 'string']);
  });
});
