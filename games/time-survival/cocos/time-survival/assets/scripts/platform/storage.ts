/**
 * Storage boundary: synchronous Web/small-game storage-like objects are adapted
 * to an async DeviceStore. No DOM or wx/tt globals are touched in this module.
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Minimal async string store used by LocalProfileStore; a future HTTP-backed store can implement it too. */
export interface DeviceStore {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Adapts a synchronous StorageLike (e.g. the host's local storage) to DeviceStore. */
export class StorageDeviceStore implements DeviceStore {
  constructor(private readonly storage: StorageLike) {}
  async read(key: string): Promise<string | null> {
    return this.storage.getItem(key);
  }
  async write(key: string, value: string): Promise<void> {
    this.storage.setItem(key, value);
  }
  async remove(key: string): Promise<void> {
    this.storage.removeItem(key);
  }
}

/**
 * In-memory StorageLike for tests and the mock assembly. Fault hooks allow
 * simulating quota errors and failed removals deterministically.
 */
export class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();
  /** Throw from this hook to simulate a failing setItem (e.g. quota exceeded). */
  public beforeEachSet: ((key: string, value: string) => void) | null = null;
  /** Throw from this hook to simulate a failing removeItem. */
  public beforeEachRemove: ((key: string) => void) | null = null;
  /** Throw from this hook to simulate a failing getItem. */
  public beforeEachGet: ((key: string) => void) | null = null;
  private pendingSetError: Error | null = null;
  private pendingSetKey: string | null = null;
  private pendingRemoveError: Error | null = null;

  getItem(key: string): string | null {
    if (this.beforeEachGet !== null) this.beforeEachGet(key);
    const value = this.values.get(key);
    return value === undefined ? null : value;
  }
  setItem(key: string, value: string): void {
    if (this.beforeEachSet !== null) this.beforeEachSet(key, value);
    if (this.pendingSetError !== null && (this.pendingSetKey === null || this.pendingSetKey === key)) {
      const error = this.pendingSetError;
      this.pendingSetError = null;
      this.pendingSetKey = null;
      throw error;
    }
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    if (this.beforeEachRemove !== null) this.beforeEachRemove(key);
    if (this.pendingRemoveError !== null) {
      const error = this.pendingRemoveError;
      this.pendingRemoveError = null;
      throw error;
    }
    this.values.delete(key);
  }
  /** Returns the stored value without firing read-failure hooks. */
  peek(key: string): string | null {
    const value = this.values.get(key);
    return value === undefined ? null : value;
  }
  /** Raw snapshot for assertions. */
  snapshot(): Record<string, string> {
    const out: Record<string, string> = {};
    this.values.forEach((value: string, key: string): void => { out[key] = value; });
    return out;
  }
  keys(): string[] {
    const out: string[] = [];
    this.values.forEach((_value: string, key: string): void => { out.push(key); });
    return out;
  }
  /** Next matching setItem throws `error` once (optionally only for `key`). */
  failNextSet(error: Error, key?: string): void {
    this.pendingSetError = error;
    this.pendingSetKey = key === undefined ? null : key;
  }
  /** Next removeItem throws `error` once. */
  failNextRemove(error: Error): void {
    this.pendingRemoveError = error;
  }
  clear(): void {
    this.values.clear();
  }
}

/** Async in-memory DeviceStore with optional fault hooks for store tests. */
export class MemoryDeviceStore implements DeviceStore {
  private readonly values = new Map<string, string>();
  /** Hooks may throw to inject read/write/remove failures. */
  public beforeEachRead: ((key: string) => void) | null = null;
  public beforeEachWrite: ((key: string, value: string) => void) | null = null;
  public beforeEachRemove: ((key: string) => void) | null = null;
  public writes = 0;
  public reads = 0;
  public removes = 0;

  async read(key: string): Promise<string | null> {
    this.reads += 1;
    if (this.beforeEachRead !== null) this.beforeEachRead(key);
    const value = this.values.get(key);
    return value === undefined ? null : value;
  }
  async write(key: string, value: string): Promise<void> {
    this.writes += 1;
    if (this.beforeEachWrite !== null) this.beforeEachWrite(key, value);
    this.values.set(key, value);
  }
  async remove(key: string): Promise<void> {
    this.removes += 1;
    if (this.beforeEachRemove !== null) this.beforeEachRemove(key);
    this.values.delete(key);
  }
  peek(key: string): string | null {
    const value = this.values.get(key);
    return value === undefined ? null : value;
  }
  keys(): string[] {
    const out: string[] = [];
    this.values.forEach((_value: string, key: string): void => { out.push(key); });
    return out;
  }
  snapshot(): Record<string, string> {
    const out: Record<string, string> = {};
    this.values.forEach((value: string, key: string): void => { out[key] = value; });
    return out;
  }
}
