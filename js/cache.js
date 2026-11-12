/**
 * Client-side TTL Cache Layer (Offline + Online Hybrid)
 * Persists fetched API vocabularies & dictionary lookups in localStorage with explicit expiration (TTL).
 * Falls back to in-memory store in non-browser (Node.js test) environments.
 */

const CACHE_PREFIX = 'english_ttl_cache_v1:';
const INDEX_KEY = 'english_ttl_cache_index_v1';

export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 giờ

const memoryCache = new Map();

function hasLocalStorage() {
  return typeof window !== 'undefined' && Boolean(window.localStorage);
}

function readIndex() {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(INDEX_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.from(memoryCache.keys());
}

function writeIndex(keys) {
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(INDEX_KEY, JSON.stringify([...new Set(keys)]));
    } catch (e) {
      console.warn('Failed to write TTL cache index:', e);
    }
  }
}

function readRawEntry(key) {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(CACHE_PREFIX + key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  return memoryCache.get(key) || null;
}

function writeRawEntry(key, entry) {
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
      const idx = readIndex();
      if (!idx.includes(key)) {
        writeIndex([...idx, key]);
      }
      return;
    } catch (e) {
      console.warn('localStorage full or unavailable for TTL cache, using memory fallback:', e);
    }
  }
  memoryCache.set(key, entry);
}

function deleteRawEntry(key) {
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(CACHE_PREFIX + key);
      const idx = readIndex().filter(k => k !== key);
      writeIndex(idx);
    } catch (e) {
      console.warn('Failed to remove TTL cache entry:', e);
    }
  }
  memoryCache.delete(key);
}

export function formatRemainingTTL(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 'đã hết hạn';
  const totalMinutes = Math.ceil(remainingMs / 60000);
  if (totalMinutes < 60) return `còn ${totalMinutes} phút`;
  const totalHours = Math.round(totalMinutes / 60);
  if (totalHours < 24) return `còn ${totalHours} giờ`;
  const days = Math.round(totalHours / 24);
  return `còn ${days} ngày`;
}

export const TTLCache = {
  set(key, data, ttlMs = DEFAULT_TTL_MS, meta = {}, now = Date.now()) {
    const safeTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS;
    const entry = {
      key,
      data,
      meta,
      cachedAt: now,
      ttlMs: safeTtl,
      expiresAt: now + safeTtl
    };
    writeRawEntry(key, entry);
    return entry;
  },

  get(key, { allowStale = false, now = Date.now() } = {}) {
    const entry = readRawEntry(key);
    if (!entry) return null;

    const isFresh = now < entry.expiresAt;
    if (!isFresh && !allowStale) {
      return null;
    }

    return {
      hit: true,
      fresh: isFresh,
      stale: !isFresh,
      data: entry.data,
      meta: entry.meta || {},
      cachedAt: entry.cachedAt,
      expiresAt: entry.expiresAt,
      ttlMs: entry.ttlMs,
      remainingMs: Math.max(0, entry.expiresAt - now)
    };
  },

  remove(key) {
    deleteRawEntry(key);
  },

  pruneExpired(now = Date.now()) {
    const keys = readIndex();
    let removed = 0;
    for (const key of keys) {
      const entry = readRawEntry(key);
      if (!entry || now >= entry.expiresAt) {
        deleteRawEntry(key);
        removed++;
      }
    }
    return removed;
  },

  clearAll() {
    const keys = readIndex();
    const count = keys.length;
    for (const key of keys) {
      deleteRawEntry(key);
    }
    if (hasLocalStorage()) {
      writeIndex([]);
    } else {
      memoryCache.clear();
    }
    return count;
  },

  getStats(now = Date.now()) {
    const keys = readIndex();
    let freshCount = 0;
    let expiredCount = 0;
    const entries = [];

    for (const key of keys) {
      const entry = readRawEntry(key);
      if (!entry) continue;
      const fresh = now < entry.expiresAt;
      if (fresh) freshCount++;
      else expiredCount++;
      entries.push({
        key,
        fresh,
        cachedAt: entry.cachedAt,
        expiresAt: entry.expiresAt,
        meta: entry.meta || {}
      });
    }

    return {
      total: entries.length,
      freshCount,
      expiredCount,
      entries
    };
  }
};
