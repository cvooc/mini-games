/**
 * Bounded LRU cache for rendered mono PCM (uintfloat32 frames).
 * Keys are recipe/variant/sample-rate strings; entries larger than maxEntryBytes
 * are refused, and eviction is least-recently-used until the byte budget fits.
 */

export interface PcmCacheStats {
  readonly entries: number;
  readonly bytes: number;
  readonly maxBytes: number;
  readonly maxEntryBytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
  readonly rejected: number;
}

interface CacheEntry { pcm: Float32Array; bytes: number; }

export class PcmCache {
  private readonly map = new Map<string, CacheEntry>();
  private bytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private rejected = 0;

  constructor(
    private readonly maxBytes: number = 16 * 1024 * 1024,
    private readonly maxEntryBytes: number = 2 * 1024 * 1024,
  ) {
    if (!Number.isFinite(maxBytes) || maxBytes < 0) throw new RangeError('cache maxBytes must be >= 0');
    if (!Number.isFinite(maxEntryBytes) || maxEntryBytes < 0) throw new RangeError('cache maxEntryBytes must be >= 0');
  }

  /** Look up and mark recently used. */
  get(key: string): Float32Array | undefined {
    const entry = this.map.get(key);
    if (!entry) { this.misses += 1; return undefined; }
    this.map.delete(key);
    this.map.set(key, entry);
    this.hits += 1;
    return entry.pcm;
  }

  /** Peek without touching hit/miss counters (diagnostics/tests). */
  peek(key: string): Float32Array | undefined {
    return this.map.get(key)?.pcm;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  /**
   * Insert an entry, evicting LRU entries until it fits. Oversized entries are
   * refused (returns false) and never cached.
   */
  set(key: string, pcm: Float32Array): boolean {
    const bytes = pcm.byteLength;
    if (!Number.isFinite(bytes) || bytes <= 0) { this.rejected += 1; return false; }
    if (bytes > this.maxEntryBytes || bytes > this.maxBytes) { this.rejected += 1; return false; }
    const existing = this.map.get(key);
    if (existing) {
      this.map.delete(key);
      this.bytes -= existing.bytes;
    }
    while (this.bytes + bytes > this.maxBytes && this.map.size > 0) {
      const oldestKey = this.map.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldest) this.bytes -= oldest.bytes;
      this.evictions += 1;
    }
    this.map.set(key, { pcm, bytes });
    this.bytes += bytes;
    return true;
  }

  delete(key: string): boolean {
    const existing = this.map.get(key);
    if (!existing) return false;
    this.map.delete(key);
    this.bytes -= existing.bytes;
    return true;
  }

  clear(): void {
    this.map.clear();
    this.bytes = 0;
  }

  stats(): PcmCacheStats {
    return {
      entries: this.map.size, bytes: this.bytes, maxBytes: this.maxBytes, maxEntryBytes: this.maxEntryBytes,
      hits: this.hits, misses: this.misses, evictions: this.evictions, rejected: this.rejected,
    };
  }
}
