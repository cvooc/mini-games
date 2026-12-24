/** Id generation boundary (injectable, no global mutable counter leakage between services). */
export interface IdPort {
  /** Returns a globally unique id for this prefix within the runtime's scope. */
  next(prefix: string): string;
}

/** Deterministic sequential ids ('prefix-1', 'prefix-2', ...) for tests and mock assembly. */
export class SequentialIdPort implements IdPort {
  private counter = 0;
  constructor(private readonly defaultPrefix = 'id') {}
  next(prefix?: string): string {
    const p = prefix === undefined ? this.defaultPrefix : prefix;
    this.counter += 1;
    return p + '-' + String(this.counter);
  }
}

const UNSAFE_PREFIX = /[^A-Za-z0-9_.-]/;

function safePrefix(prefix: string): string {
  if (prefix.length === 0 || UNSAFE_PREFIX.test(prefix)) return 'id';
  return prefix;
}

function hex2(value: number): string {
  const text = (value & 0xff).toString(16);
  return text.length < 2 ? '0' + text : text;
}

/**
 * Prefers platform CSPRNG bytes when available (web/canvas hosts) and falls back
 * to time+Math.random for hosts without Web Crypto. Uniqueness is the goal;
 * these ids are not authentication tokens. Injectable IdPort allows tests to use
 * SequentialIdPort.
 */
export class SecureIdPort implements IdPort {
  constructor(private readonly fallbackPrefix = 'id') {}
  next(prefix?: string): string {
    const p = safePrefix(prefix === undefined ? this.fallbackPrefix : prefix);
    const cryptoLike = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
    let body = '';
    if (cryptoLike !== undefined && typeof cryptoLike.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      cryptoLike.getRandomValues(bytes);
      for (let i = 0; i < bytes.length; i += 1) body += hex2(bytes[i]);
    } else {
      for (let i = 0; i < 4; i += 1) {
        body += Math.floor(Math.random() * 0x100000000).toString(16);
      }
      body += Date.now().toString(16);
    }
    return p + '-' + body;
  }
}
