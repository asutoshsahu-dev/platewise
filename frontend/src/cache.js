/**
 * Lightweight, token-scoped in-memory SWR cache with:
 * - In-flight request deduplication (prevents duplicate concurrent fetches across shell + page)
 * - Sensible staleTime (per query) and gcTime (15m lazy eviction)
 * - Targeted invalidation & version guard (stale pre-mutation responses never overwrite fresh writes)
 * - Full wipe on login/logout so different accounts never share cached responses.
 */

export const STALE_TIMES = {
  NOTIFICATIONS: 15_000,
  OPS: 30_000,
  ANALYTICS: 60_000,
  MENU: 5 * 60_000,
  STATIC: 30 * 60_000,
};

export const GC_TIME_MS = 15 * 60_000;

const store = new Map();
const inflight = new Map();
const keyVersions = new Map();

function bumpVersion(key) {
  keyVersions.set(key, (keyVersions.get(key) || 0) + 1);
}

function pruneExpired() {
  const now = Date.now();
  for (const [k, entry] of store.entries()) {
    if (now - entry.ts > GC_TIME_MS) {
      store.delete(k);
    }
  }
}

export function userCacheKey(token, name) {
  const scope = token ? token.slice(-18) : 'anon';
  return `u:${scope}:${name}`;
}

export function publicCacheKey(name) {
  return `p:${name}`;
}

export function readCacheData(key, maxAgeMs = GC_TIME_MS) {
  const entry = store.get(key);
  if (!entry) return undefined;
  const age = Date.now() - entry.ts;
  if (age > GC_TIME_MS) {
    store.delete(key);
    return undefined;
  }
  if (age > maxAgeMs) return undefined;
  return entry.data;
}

export function writeCache(key, data) {
  if (store.size > 120) pruneExpired();
  store.set(key, { data, ts: Date.now() });
  return data;
}

export function updateCache(key, updater) {
  const entry = store.get(key);
  if (!entry) return undefined;
  const next = typeof updater === 'function' ? updater(entry.data) : updater;
  bumpVersion(key);
  return writeCache(key, next);
}

export function invalidateCache(substring = '') {
  if (!substring) {
    store.clear();
    inflight.clear();
    keyVersions.clear();
    return;
  }
  for (const key of Array.from(store.keys())) {
    if (key.includes(substring)) {
      store.delete(key);
      bumpVersion(key);
    }
  }
  for (const key of Array.from(inflight.keys())) {
    if (key.includes(substring)) {
      bumpVersion(key);
    }
  }
}

export function clearAllCache() {
  store.clear();
  inflight.clear();
  keyVersions.clear();
}

export async function cachedFetch(key, fetcher, { ttlMs = STALE_TIMES.OPS, force = false } = {}) {
  if (!force) {
    const fresh = readCacheData(key, ttlMs);
    if (fresh !== undefined) return fresh;
    if (inflight.has(key)) return inflight.get(key);
  }
  const versionAtStart = keyVersions.get(key) || 0;
  const promise = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      if ((keyVersions.get(key) || 0) === versionAtStart) {
        writeCache(key, data);
      }
      return data;
    })
    .finally(() => {
      if (inflight.get(key) === promise) {
        inflight.delete(key);
      }
    });
  inflight.set(key, promise);
  return promise;
}
