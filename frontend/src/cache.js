/**
 * Lightweight, token-scoped in-memory SWR cache with in-flight request deduplication.
 * Wiped completely on login/logout so different accounts never share cached responses.
 */

const store = new Map();
const inflight = new Map();

export function userCacheKey(token, name) {
  const scope = token ? token.slice(-18) : 'anon';
  return `u:${scope}:${name}`;
}

export function publicCacheKey(name) {
  return `p:${name}`;
}

export function readCacheData(key, maxAgeMs = Infinity) {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts > maxAgeMs) return undefined;
  return entry.data;
}

export function writeCache(key, data) {
  store.set(key, { data, ts: Date.now() });
  return data;
}

export function invalidateCache(substring = '') {
  if (!substring) {
    store.clear();
    inflight.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.includes(substring)) {
      store.delete(key);
    }
  }
}

export function clearAllCache() {
  store.clear();
  inflight.clear();
}

export async function cachedFetch(key, fetcher, { ttlMs = 60000, force = false } = {}) {
  if (!force) {
    const fresh = readCacheData(key, ttlMs);
    if (fresh !== undefined) return fresh;
    if (inflight.has(key)) return inflight.get(key);
  }
  const promise = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      writeCache(key, data);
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
