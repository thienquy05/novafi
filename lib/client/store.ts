'use client';
import { loadBatch, type BatchData, type BatchKey } from './api';

/**
 * Client-side stale-while-revalidate cache for the batch resources.
 *
 * ── Why this exists ───────────────────────────────────────────────────────────
 * The API routes already throttle Google Sheets with a server-side TTL cache
 * (lib/cache.ts). But every page is a fresh `'use client'` component that, on
 * mount, set `loading=true`, flashed skeletons, and re-fetched `/api/*` — so
 * switching sections *visibly reloaded every number* even when the server
 * answered instantly from memory. This module holds the last-loaded data in
 * module memory (surviving client-side navigation) plus a sessionStorage mirror
 * (surviving a full reload), so a revisit renders cached numbers immediately and
 * only revalidates in the background.
 *
 * Mirrors the existing sessionStorage pattern in `useCategories`/`Sidebar`,
 * generalized over the batch API. Pure cache logic (freshness, dedup, merge) is
 * node-testable; browser APIs (sessionStorage) are guarded so it no-ops on the
 * server and in tests.
 */

type Entry = { data: unknown; ts: number };

const PERSIST_KEY = 'nf_store_v1';

/** Default freshness window. A revalidation throttle, not a correctness boundary —
 * mutations clear the cache explicitly via invalidateClientCache(). */
export const CLIENT_CACHE_TTL = 30_000;

const mem = new Map<BatchKey, Entry>();
const subs = new Set<() => void>();
/** In-flight fetches keyed per-resource so overlapping page loads dedupe. */
const inflight = new Map<BatchKey, Promise<void>>();

// The fetcher is injectable so the cache can be exercised in node tests without
// a real network. Production uses the one-round-trip batch loader.
type Fetcher = <K extends BatchKey>(keys: readonly K[]) => Promise<Pick<BatchData, K>>;
let fetcher: Fetcher = loadBatch;

/** Test seam: swap the network fetcher. Returns a restore fn. */
export function __setFetcherForTests(f: Fetcher): () => void {
  const prev = fetcher;
  fetcher = f;
  return () => { fetcher = prev; };
}

function notify(): void {
  for (const fn of subs) fn();
}

function persist(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const obj: Record<string, Entry> = {};
    for (const [k, v] of mem) obj[k] = v;
    sessionStorage.setItem(PERSIST_KEY, JSON.stringify(obj));
  } catch { /* quota / unavailable — cache simply doesn't survive reload */ }
}

// ── Per-user scoping ──────────────────────────────────────────────────────────
// sessionStorage outlives a sign-out → Google sign-in round trip in the same tab,
// so without an owner check a second account could briefly render the previous
// account's cached balances. Every NovaFi session cache uses the `nf_` prefix.
const OWNER_KEY = 'nf_store_owner';
const SESSION_PREFIX = 'nf_';
let owner: string | null = null;

/** Wipe every NovaFi client cache (module memory + `nf_*` sessionStorage). */
export function clearAllClientCaches(): void {
  mem.clear();
  inflight.clear();
  if (typeof sessionStorage === 'undefined') return;
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(SESSION_PREFIX)) sessionStorage.removeItem(k);
  } catch { /* unavailable */ }
}

/**
 * Bind the client caches to the signed-in user (an opaque id from the server).
 * CacheSync calls this while rendering — it renders before any page body, so it
 * runs before the first peekCache(). A different or unknown previous owner wipes
 * all caches first. Idempotent.
 */
export function setCacheOwner(id: string): void {
  if (typeof window === 'undefined' || owner === id) return;
  owner = id;
  try {
    if (sessionStorage.getItem(OWNER_KEY) !== id) {
      clearAllClientCaches();
      sessionStorage.setItem(OWNER_KEY, id);
    }
  } catch { /* unavailable — nothing persisted to leak */ }
}

let hydrated = false;
let appHydrated = false;
/** Called once by CacheSync after the first client commit (see peekCache). */
export function markAppHydrated(): void {
  appHydrated = true;
}
/** Lazily restore the sessionStorage mirror into module memory, once per session —
 *  only once the owner is known and matches the mirror's owner. */
function hydrate(): void {
  if (hydrated) return;
  if (typeof sessionStorage === 'undefined') { hydrated = true; return; }
  if (owner === null) return; // not bound yet → serve nothing persisted
  hydrated = true;
  try {
    if (sessionStorage.getItem(OWNER_KEY) !== owner) return;
    const raw = sessionStorage.getItem(PERSIST_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw) as Record<string, Entry>;
    for (const k of Object.keys(obj)) mem.set(k as BatchKey, obj[k]);
  } catch { /* corrupt mirror — ignore, will refetch */ }
}

/**
 * Synchronously read cached data for a key set, or null if ANY key is missing.
 * Used to seed a page's initial state so the first render shows real numbers
 * (no skeleton) when we've loaded before. Does not consider freshness — a
 * background revalidation runs alongside.
 */
export function peekCache<K extends BatchKey>(keys: readonly K[]): Pick<BatchData, K> | null {
  // During React's hydration render the server had no cache, so returning data
  // here made the first client render differ from the server HTML ("Hydration
  // failed … tree will be regenerated" on every client page after a reload).
  // Serve cached data only once the app has hydrated (client-side navigations).
  if (!appHydrated) return null;
  hydrate();
  const out = {} as Record<string, unknown>;
  for (const k of keys) {
    const e = mem.get(k);
    if (!e) return null;
    out[k] = e.data;
  }
  return out as Pick<BatchData, K>;
}

/** True only when every requested key is present and within `ttl`. */
export function isFresh(keys: readonly BatchKey[], ttl = CLIENT_CACHE_TTL): boolean {
  hydrate();
  const now = Date.now();
  return keys.every((k) => {
    const e = mem.get(k);
    return e != null && now - e.ts < ttl;
  });
}

/**
 * Return the requested resources, fetching only the keys that are missing/stale
 * (or all of them when `force`). Concurrent calls for the same key share one
 * network round trip. Always resolves to the latest cached values.
 */
export async function ensureResources<K extends BatchKey>(
  keys: readonly K[],
  opts: { force?: boolean; ttl?: number } = {},
): Promise<Pick<BatchData, K>> {
  hydrate();
  const ttl = opts.ttl ?? CLIENT_CACHE_TTL;
  const now = Date.now();
  const need: BatchKey[] = [];
  const awaiting: Promise<unknown>[] = [];

  for (const k of keys) {
    const e = mem.get(k);
    const fresh = e != null && now - e.ts < ttl;
    if (!opts.force && fresh) continue;
    const pending = inflight.get(k);
    if (pending) { awaiting.push(pending); continue; }
    need.push(k);
  }

  if (need.length > 0) {
    const p = (async () => {
      const data = await fetcher(need);
      const ts = Date.now();
      for (const k of need) (mem.set(k, { data: (data as Record<string, unknown>)[k], ts }));
      persist();
      notify();
    })();
    for (const k of need) inflight.set(k, p);
    // Clear the in-flight markers once settled (success or failure) so a later
    // call can retry; failures propagate to the caller via Promise.all below.
    const settle = p.finally(() => {
      for (const k of need) if (inflight.get(k) === p) inflight.delete(k);
    });
    awaiting.push(settle);
  }

  await Promise.all(awaiting);

  const out = {} as Record<string, unknown>;
  const dropped: K[] = [];
  for (const k of keys) {
    const e = mem.get(k);
    if (e) out[k] = e.data;
    else dropped.push(k);
  }
  // A write that finished while we were waiting clears the cache, including keys
  // that were fresh enough not to be fetched. Read those now: a page must never
  // be handed a missing resource.
  if (dropped.length > 0) {
    const data = await fetcher(dropped);
    const ts = Date.now();
    for (const k of dropped) {
      out[k] = data[k];
      mem.set(k, { data: data[k], ts });
    }
    persist();
    notify();
  }
  return out as Pick<BatchData, K>;
}

/**
 * Drop cached resources after a mutation so the next read refetches. Call with
 * no args to clear everything (the safe default when a write may cross-affect
 * several resources — e.g. a transaction touches accounts, dashboard, badges).
 */
export function invalidateClientCache(...keys: BatchKey[]): void {
  hydrate();
  if (keys.length === 0) mem.clear();
  else for (const k of keys) mem.delete(k);
  persist();
  notify();
}

/** Subscribe to cache changes (set/invalidate). Returns an unsubscribe fn. */
export function subscribeCache(fn: () => void): () => void {
  subs.add(fn);
  return () => { subs.delete(fn); };
}

// Derived-warning caches live OUTSIDE this store (sessionStorage-backed — the
// sidebar badges and the notification bell). Any write can change what they
// warn about, so the same global guard busts them and fires DATA_CHANGED_EVENT.
// Centralized here so no mutation path can ever forget to dispatch.
export const BADGES_CACHE_KEY = 'nf_badges_cache_v2';
export const NOTIFICATIONS_CACHE_KEY = 'nf_notifications_cache_v1';
/** Fired after any successful write; every view using useAutoRefresh refreshes. */
export const DATA_CHANGED_EVENT = 'novafi:data-changed';

/**
 * Run `fn` once the browser is idle (page data and first paint first), falling
 * back to a short timeout where requestIdleCallback is missing (Safari). Used for
 * the shell's secondary fetches (badges, bell) so they don't compete with the
 * page's own data request on load. Returns a cancel fn.
 */
export function afterIdle(fn: () => void, timeoutMs = 1500): () => void {
  if (typeof window === 'undefined') return () => {};
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn, { timeout: timeoutMs });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 300);
  return () => clearTimeout(id);
}

function invalidateDerivedWarnings(): void {
  try {
    sessionStorage.removeItem(BADGES_CACHE_KEY);
    sessionStorage.removeItem(NOTIFICATIONS_CACHE_KEY);
  } catch { /* sessionStorage unavailable */ }
}

/**
 * Install a one-time global guard so writes keep every page correct without each
 * mutation handler touching the cache: after any successful mutating request to
 * our own API (POST/PUT/PATCH/DELETE on `/api/*`, excluding the auth endpoints),
 * drop the client read-cache so the next navigation refetches fresh data — and
 * bust the badge/notification caches so their bells refetch too. Read navigation
 * between sections stays cache-served; a write is the only thing that busts it.
 * The same guard queues those writes so they reach the server one at a time.
 * Idempotent and browser-only.
 */
let guardInstalled = false;
/** Tail of the browser's write queue (see installCacheInvalidation). */
let writeQueue: Promise<unknown> = Promise.resolve();

/** POSTs that save nothing: the Nova chat stream and Smart Fill. */
const READ_ONLY_POSTS = new Set(['/api/advisor', '/api/ai/fill']);

/** A mutating call to our own API (auth is NextAuth's). */
export function isApiWrite(method: string, url: string): boolean {
  if (method === 'GET' || method === 'HEAD') return false;
  const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
  return path.startsWith('/api/') && !path.startsWith('/api/auth') && !READ_ONLY_POSTS.has(path);
}

export function installCacheInvalidation(): void {
  if (guardInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  guardInstalled = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let write = false;
    try {
      const method = (
        init?.method ??
        (typeof input === 'object' && input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      const url =
        typeof input === 'string' ? input
        : input instanceof URL ? input.href
        : input.url;
      write = isApiWrite(method, url);
    } catch { /* bookkeeping must never break the request */ }
    if (!write) return orig(input, init);

    // Writes go out ONE AT A TIME, in the order they were made. Each save is
    // several Google Sheets calls (ledger row, balances, the loan/split record);
    // tapping "paid" on five rows quickly used to run five saves at once, which
    // overwrote each other's balances and burst through the Sheets quota. Queued,
    // every tap is kept and saved in turn — nothing is dropped or blocked.
    const run = () => orig(input, init);
    const mine = writeQueue.then(run, run);
    writeQueue = mine.catch(() => undefined);
    const res = await mine;
    try {
      if (res.ok) {
        invalidateClientCache();
        invalidateDerivedWarnings();
        window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT));
      }
    } catch { /* cache bookkeeping must never break the request */ }
    return res;
  };
}

/** Test helper: wipe all in-memory state (does not touch sessionStorage). */
export function __resetCacheForTests(): void {
  mem.clear();
  inflight.clear();
  subs.clear();
  hydrated = true; // skip sessionStorage hydration in node tests
  appHydrated = true;
}
