import { describe, it, expect, beforeEach, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';

// Nova's model is never hard-coded to one release: NOVA_MODEL wins, otherwise the
// newest default-tier model from the Models API, otherwise the pinned fallback.
const api = (models: { id: string; created_at: string }[] | Error) => {
  const list = vi.fn(() => ({
    async *[Symbol.asyncIterator]() {
      if (models instanceof Error) throw models;
      yield* models;
    },
  }));
  return { client: { models: { list } } as unknown as Anthropic, list };
};
const MODELS = [
  { id: 'claude-opus-5-5', created_at: '2026-05-01T00:00:00Z' },
  { id: 'claude-opus-6', created_at: '2027-01-10T00:00:00Z' },
  { id: 'claude-opus-6-fast', created_at: '2027-02-01T00:00:00Z' },
  { id: 'claude-sonnet-6', created_at: '2027-03-01T00:00:00Z' },
  { id: 'claude-haiku-6', created_at: '2027-03-02T00:00:00Z' },
];

let claude: typeof import('../ai/claude');
beforeEach(async () => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  claude = await import('../ai/claude');
});

describe('resolveModel', () => {
  it('picks the newest model of the default tier on its own, and remembers it for a day', async () => {
    const { client, list } = api(MODELS);
    expect(await claude.resolveModel(client, 0)).toBe('claude-opus-6');
    expect(await claude.resolveModel(client, 23 * 3600_000)).toBe('claude-opus-6');
    expect(list).toHaveBeenCalledTimes(1);
    await claude.resolveModel(client, 25 * 3600_000);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('NOVA_MODEL pins a model without a code change', async () => {
    vi.stubEnv('NOVA_MODEL', 'claude-sonnet-6');
    const { client, list } = api(MODELS);
    expect(await claude.resolveModel(client)).toBe('claude-sonnet-6');
    expect(list).not.toHaveBeenCalled();
  });

  it('falls back to the pinned model when the lookup fails', async () => {
    expect(await claude.resolveModel(api(new Error('offline')).client, 0)).toBe(claude.PINNED_MODEL);
  });

  it('a new model that rejects the request is swapped for the pinned one for the rest of the day', async () => {
    const { client } = api(MODELS);
    const picked = await claude.resolveModel(client, 0);
    expect(claude.rejectModel(picked, 0)).toBe(claude.PINNED_MODEL);
    expect(await claude.resolveModel(client, 1000)).toBe(claude.PINNED_MODEL);
    expect(claude.rejectModel(claude.PINNED_MODEL, 0)).toBeNull(); // nothing better to retry with
  });
});
