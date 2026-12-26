import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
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
    for (const key of leaves(en.nova, 'nova')) expect([key, holes(at(vi, key))]).toEqual([key, holes(at(en, key))]);
  });
});
