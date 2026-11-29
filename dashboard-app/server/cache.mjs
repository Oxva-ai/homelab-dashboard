/**
 * Lightweight stale-while-revalidate TTL cache with in-flight request deduplication.
 */
export class TTLCache {
  constructor() {
    this.store = new Map();
    this.inflight = new Map();
  }

  async getOrFetch(key, ttlMs, fetcher, { staleMaxMs = ttlMs * 6 } = {}) {
    const now = Date.now();
    const entry = this.store.get(key);

    if (entry && now - entry.ts < ttlMs) {
      return entry.value;
    }

    if (entry && now - entry.ts < staleMaxMs) {
      if (!this.inflight.has(key)) {
        const bg = this.#refresh(key, fetcher).catch(() => entry.value);
        this.inflight.set(key, bg);
      }
      return entry.value;
    }

    if (this.inflight.has(key)) {
      return this.inflight.get(key);
    }

    const promise = this.#refresh(key, fetcher).catch((err) => {
      if (entry) return entry.value;
      throw err;
    });
    this.inflight.set(key, promise);
    return promise;
  }

  async #refresh(key, fetcher) {
    try {
      const value = await fetcher();
      this.store.set(key, { value, ts: Date.now() });
      return value;
    } finally {
      this.inflight.delete(key);
    }
  }

  invalidate(key) {
    this.store.delete(key);
  }

  invalidatePrefix(prefix) {
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) {
        this.store.delete(k);
      }
    }
  }

  clear() {
    this.store.clear();
  }
}

export const cache = new TTLCache();
