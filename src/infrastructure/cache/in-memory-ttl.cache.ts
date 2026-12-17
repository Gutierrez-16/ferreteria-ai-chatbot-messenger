import type { ICacheService } from '../../application/ports/outbound/cache.port.js';

interface CacheEntry<T> {
  readonly value: T;
  readonly expiresAt: number;
}

/**
 * Caché TTL acotada en memoria (con límite de entradas) para deduplicación rápida de
 * webhooks Meta (`mid`) y protección contra picos sin sobrecargar MySQL.
 */
export class InMemoryTTLCache implements ICacheService {
  private readonly store = new Map<string, CacheEntry<unknown>>();

  constructor(private readonly maxEntries = 2000) {}

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    if (this.store.size >= this.maxEntries) {
      this.pruneExpired();
      if (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + Math.max(1000, ttlMs) });
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [k, v] of this.store.entries()) {
      if (now > v.expiresAt) this.store.delete(k);
    }
  }
}
