import { describe, it, expect } from 'vitest';
import {
  LocalProfileStore, MemoryDeviceStore, MemoryStorage, StorageDeviceStore,
} from '../../../cocos/time-survival/assets/scripts/platform/index';
import { encodeProfileEnvelope, decodeProfileEnvelope } from '../../../cocos/time-survival/assets/scripts/platform/index';
import type { DeviceStore } from '../../../cocos/time-survival/assets/scripts/platform/index';
import { applyAccountCommands, applyCommitToSnapshot, createInitialSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/index';
import type { AccountCommand, AccountSnapshot } from '../../../cocos/time-survival/assets/scripts/core/account/index';

const add = (amount: number): AccountCommand => ({ type: 'ADD_EARNED_GOLD', amount });
const defaults = { starterHeroIds: ['C01'], starterWeaponIds: ['W01'] };

function setup<D extends DeviceStore = MemoryDeviceStore>(device?: D, extra: Record<string, unknown> = {}) {
  const actual = (device === undefined ? new MemoryDeviceStore() : device) as D;
  const store = new LocalProfileStore({ device: actual, defaults, ...extra });
  return { device: actual, store };
}

async function seeded(store: LocalProfileStore, amount = 10): Promise<AccountSnapshot> {
  const r = await store.commit({ mutationId: 'seed', expectedRevision: 0, commands: [add(amount)] });
  if (r.status !== 'committed') throw new Error('seed failed: ' + r.status);
  return r.snapshot;
}

describe('LocalProfileStore: load/commit/recovery', () => {
  it('loads missing, creates with defaults, and uses keyed envelope rows', async () => {
    const { device, store } = setup();
    expect(store.keys).toEqual({ main: 'time-survival/profile/main', backup: 'time-survival/profile/backup', stage: 'time-survival/profile/stage' });
    expect(await store.load()).toEqual({ status: 'missing' });
    const created = await store.commit({ mutationId: 'm1', expectedRevision: 0, commands: [add(10)] });
    expect(created.status).toBe('committed');
    if (created.status !== 'committed') return;
    expect(created.revision).toBe(1);
    expect(created.snapshot.gold).toBe(10);
    expect(created.snapshot.ownedHeroIds).toEqual(['C01']);
    expect(created.snapshot.unlockedWeaponIds).toEqual(['W01']);
    const decoded = decodeProfileEnvelope(device.peek(store.keys.main) as string);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) { expect(decoded.envelope.kind).toBe('snapshot'); expect(decoded.envelope.schemaVersion).toBe(1); }
    const loaded = await store.load();
    expect(loaded.status).toBe('loaded');
    if (loaded.status === 'loaded') { expect(loaded.source).toBe('main'); expect(loaded.recoveredFromBackup).toBe(false); expect(loaded.snapshot).toEqual(created.snapshot); }
  });

  it('keeps the previous valid main as backup and updates main on later commits', async () => {
    const { device, store } = setup();
    const first = await seeded(store, 10);
    const second = await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(5)] });
    expect(second.status).toBe('committed');
    if (second.status !== 'committed') return;
    expect(second.snapshot.gold).toBe(15);
    const backup = decodeProfileEnvelope(device.peek(store.keys.backup) as string);
    expect(backup.ok).toBe(true);
    if (backup.ok) expect(backup.envelope.data).toEqual(first);
    expect(device.peek(store.keys.stage)).toBeNull();
    const loaded = await store.load();
    expect(loaded.status).toBe('loaded');
    if (loaded.status === 'loaded') expect(loaded.snapshot).toEqual(second.snapshot);
  });

  it('recovers the backup when main is corrupt without writing during load; retry heals main', async () => {
    const device = new MemoryDeviceStore();
    const { store } = setup(device);
    await seeded(store, 10);
    await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(5)] });
    await device.write(store.keys.main, '{not-json');
    const writesBefore = device.writes;
    const loaded = await store.load();
    expect(device.writes).toBe(writesBefore);
    expect(loaded.status).toBe('loaded');
    if (loaded.status !== 'loaded') return;
    expect(loaded.source).toBe('backup');
    expect(loaded.recoveredFromBackup).toBe(true);
    expect(loaded.snapshot.gold).toBe(10);
    expect(await device.read(store.keys.main)).toBe('{not-json');
    const healed = await store.commit({ mutationId: 'm3', expectedRevision: 1, commands: [add(7)] });
    expect(healed.status).toBe('committed');
    if (healed.status !== 'committed') return;
    expect(healed.snapshot.gold).toBe(17);
    expect(healed.snapshot.revision).toBe(2);
    const after = await store.load();
    expect(after.status).toBe('loaded');
    if (after.status === 'loaded') { expect(after.source).toBe('main'); expect(after.snapshot.gold).toBe(17); }
  });

  it('reports unreadable when both rows are invalid and refuses commits until reset', async () => {
    const device = new MemoryDeviceStore();
    const { store } = setup(device);
    await device.write(store.keys.main, 'garbage');
    await device.write(store.keys.backup, encodeProfileEnvelope('snapshot', 1, { schemaVersion: 1, revision: 0 }));
    const writes = device.writes;
    const loaded = await store.load();
    expect(loaded.status).toBe('unreadable');
    if (loaded.status === 'unreadable') { expect(loaded.mainIssue).toBe('invalid_json'); expect(loaded.backupIssue).toContain('validation'); }
    const refused = await store.commit({ mutationId: 'm1', expectedRevision: 0, commands: [add(5)] });
    expect(refused.status).toBe('failed');
    if (refused.status === 'failed') { expect(refused.code).toBe('storage_unreadable'); expect(refused.retryable).toBe(true); }
    expect(device.writes).toBe(writes);
    const reset = await store.reset();
    expect(reset).toEqual({ status: 'reset', warnings: [] });
    expect(await store.load()).toEqual({ status: 'missing' });
    expect((await store.commit({ mutationId: 'm2', expectedRevision: 0, commands: [add(3)] })).status).toBe('committed');
  });

  it('rejects tampered checksums and future schema versions, falling back to a valid backup', async () => {
    const device = new MemoryDeviceStore();
    const { store } = setup(device);
    await seeded(store, 10);
    await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(5)] });
    const raw = JSON.parse(device.peek(store.keys.main) as string) as { data: { gold: number } };
    raw.data.gold = 99999;
    await device.write(store.keys.main, JSON.stringify(raw));
    const tampered = await store.load();
    expect(tampered.status).toBe('loaded');
    if (tampered.status === 'loaded') { expect(tampered.source).toBe('backup'); expect(tampered.snapshot.gold).toBe(10); }
    await device.write(store.keys.main, encodeProfileEnvelope('snapshot', 2, { schemaVersion: 2, revision: 5 }));
    const future = await store.load();
    expect(future.status).toBe('loaded');
    if (future.status === 'loaded') expect(future.source).toBe('backup');
    await device.write(store.keys.backup, 'x');
    const none = await store.load();
    expect(none.status).toBe('unreadable');
    if (none.status === 'unreadable') expect(none.mainIssue).toBe('unsupported_schema_version:2');
  });
});

describe('LocalProfileStore: atomicity, idempotency, serialization', () => {
  it('does not write anything for a rejected command batch', async () => {
    const device = new MemoryDeviceStore();
    const { store } = setup(device);
    await seeded(store, 10);
    const writes = device.writes;
    const rejected = await store.commit({ mutationId: 'bad', expectedRevision: 1, commands: [add(50), { type: 'HIRE_HERO', heroId: 'C02', cost: 500 }] });
    expect(rejected.status).toBe('rejected');
    if (rejected.status === 'rejected') { expect(rejected.code).toBe('insufficient_gold'); expect(rejected.index).toBe(1); }
    expect(device.writes).toBe(writes);
    const loaded = await store.load();
    if (loaded.status === 'loaded') expect(loaded.snapshot.gold).toBe(10);
  });

  it('deduplicates mutation ids and reports revision conflicts with the current snapshot', async () => {
    const { store } = setup();
    const first = await store.commit({ mutationId: 'm1', expectedRevision: 0, commands: [add(10)] });
    expect(first.status).toBe('committed');
    const dup = await store.commit({ mutationId: 'm1', expectedRevision: 0, commands: [add(999)] });
    expect(dup.status).toBe('duplicate');
    if (dup.status === 'duplicate') { expect(dup.revision).toBe(1); expect(dup.outcomes).toEqual([]); expect(dup.snapshot.gold).toBe(10); }
    const conflict = await store.commit({ mutationId: 'm2', expectedRevision: 0, commands: [add(5)] });
    expect(conflict.status).toBe('conflict');
    if (conflict.status === 'conflict') { expect(conflict.currentRevision).toBe(1); expect(conflict.snapshot.gold).toBe(10); }
  });

  it('serializes concurrent commits so no update is lost', async () => {
    const { store } = setup();
    const [a, b] = await Promise.all([
      store.commit({ mutationId: 'a', expectedRevision: 0, commands: [add(10)] }),
      store.commit({ mutationId: 'b', expectedRevision: 1, commands: [add(5)] }),
    ]);
    expect(a.status).toBe('committed');
    expect(b.status).toBe('committed');
    const loaded = await store.load();
    expect(loaded.status).toBe('loaded');
    if (loaded.status === 'loaded') { expect(loaded.snapshot.gold).toBe(15); expect(loaded.snapshot.revision).toBe(2); }
    const racing = await Promise.all([
      store.commit({ mutationId: 'c', expectedRevision: 2, commands: [add(1)] }),
      store.commit({ mutationId: 'd', expectedRevision: 2, commands: [add(2)] }),
    ]);
    expect(racing.map((r) => r.status).sort()).toEqual(['committed', 'conflict']);
  });
});

describe('LocalProfileStore: failed writes, quota, readback and retry', () => {
  async function storageSetup(commits = 1) {
    const storage = new MemoryStorage();
    const store = new LocalProfileStore({ device: new StorageDeviceStore(storage), defaults });
    if (commits > 0) await store.commit({ mutationId: 'seed', expectedRevision: 0, commands: [add(10)] });
    return { storage, store };
  }
  for (const keyName of ['stage', 'backup', 'main'] as const) {
    it('keeps the old profile when the ' + keyName + ' write fails once; retry applies once', async () => {
      const { storage, store } = await storageSetup();
      let revision = 1;
      let gold = 10;
      if (keyName === 'backup') {
        // Make the backup target differ from the current backup bytes, otherwise skipping the identical write is harmless.
        const warm = await store.commit({ mutationId: 'warm', expectedRevision: 1, commands: [add(5)] });
        expect(warm.status).toBe('committed');
        revision = 2;
        gold = 15;
      }
      const target = keyName === 'stage' ? store.keys.stage : keyName === 'backup' ? store.keys.backup : store.keys.main;
      storage.failNextSet(new Error('quota-exhausted'), target);
      const failed = await store.commit({ mutationId: 'm2', expectedRevision: revision, commands: [add(5)] });
      expect(failed.status).toBe('failed');
      if (failed.status === 'failed') { expect(failed.code).toBe('write_failed'); expect(failed.retryable).toBe(true); expect(failed.stage).toBe(keyName); }
      const afterFail = await store.load();
      expect(afterFail.status).toBe('loaded');
      if (afterFail.status === 'loaded') { expect(afterFail.source).toBe('main'); expect(afterFail.snapshot.gold).toBe(gold); expect(afterFail.snapshot.revision).toBe(revision); }
      const retried = await store.commit({ mutationId: 'm2', expectedRevision: revision, commands: [add(5)] });
      expect(retried.status).toBe('committed');
      if (retried.status === 'committed') { expect(retried.snapshot.gold).toBe(gold + 5); expect(retried.revision).toBe(revision + 1); }
      const loaded = await store.load();
      if (loaded.status === 'loaded') expect(loaded.snapshot.gold).toBe(gold + 5);
    });
  }

  it('treats a throwing main write that actually landed as success (no false failure)', async () => {
    const inner = new MemoryDeviceStore();
    let throwOnce = true;
    const device: DeviceStore = {
      read: (k) => inner.read(k), remove: (k) => inner.remove(k),
      write: async (k, v) => { await inner.write(k, v); if (throwOnce && k.endsWith('/main')) { throwOnce = false; throw new Error('ack lost'); } },
    };
    const { store } = setup(device);
    const r = await store.commit({ mutationId: 'm1', expectedRevision: 0, commands: [add(10)] });
    expect(r.status).toBe('committed');
    if (r.status === 'committed') expect(r.snapshot.gold).toBe(10);
    const loaded = await store.load();
    if (loaded.status === 'loaded') expect(loaded.snapshot.gold).toBe(10);
  });

  it('persistent main-write failure leaves old profile; later retry with same mutationId grants once', async () => {
    const storage = new MemoryStorage();
    const store = new LocalProfileStore({ device: new StorageDeviceStore(storage), defaults });
    await store.commit({ mutationId: 'seed', expectedRevision: 0, commands: [add(10)] });
    let failing = true;
    storage.beforeEachSet = (key, value): void => { if (failing && key === store.keys.main) throw new Error('disk-full'); };
    for (let i = 0; i < 2; i += 1) {
      const failed = await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(7)] });
      expect(failed.status).toBe('failed');
    }
    const old = await store.load();
    if (old.status === 'loaded') { expect(old.snapshot.gold).toBe(10); expect(old.snapshot.revision).toBe(1); }
    failing = false;
    const ok = await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(7)] });
    expect(ok.status).toBe('committed');
    const dup = await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(7)] });
    expect(dup.status).toBe('duplicate');
    const loaded = await store.load();
    if (loaded.status === 'loaded') expect(loaded.snapshot.gold).toBe(17);
  });

  it('detects a torn main write via readback and keeps backup recoverable', async () => {
    const inner = new MemoryDeviceStore();
    let corruptOnce = false;
    const device: DeviceStore = {
      read: (k) => inner.read(k), remove: (k) => inner.remove(k),
      write: async (k, v) => { await inner.write(k, corruptOnce && k.endsWith('/main') ? v.slice(0, 12) : v); if (k.endsWith('/main')) corruptOnce = false; },
    };
    const { store } = setup(device);
    await seeded(store, 10);
    corruptOnce = true;
    const failed = await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(5)] });
    expect(failed.status).toBe('failed');
    if (failed.status === 'failed') { expect(failed.code).toBe('verify_failed'); expect(failed.stage).toBe('main'); }
    const loaded = await store.load();
    expect(loaded.status).toBe('loaded');
    if (loaded.status === 'loaded') { expect(loaded.recoveredFromBackup).toBe(true); expect(loaded.snapshot.gold).toBe(10); }
    const retry = await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(5)] });
    expect(retry.status).toBe('committed');
  });
});

describe('LocalProfileStore: reset tombstones', () => {
  it('resets with a verified tombstone, enforces expectedRevision, and clears backup/stage', async () => {
    const storage = new MemoryStorage();
    const store = new LocalProfileStore({ device: new StorageDeviceStore(storage), defaults });
    await store.commit({ mutationId: 'seed', expectedRevision: 0, commands: [add(10)] });
    await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(5)] });
    const mismatch = await store.reset({ expectedRevision: 1 });
    expect(mismatch.status).toBe('failed');
    if (mismatch.status === 'failed') expect(mismatch.code).toBe('revision_conflict');
    expect(storage.peek(store.keys.main)).not.toBeNull();
    const ok = await store.reset({ expectedRevision: 2 });
    expect(ok).toEqual({ status: 'reset', warnings: [] });
    expect(storage.peek(store.keys.backup)).toBeNull();
    expect(storage.peek(store.keys.stage)).toBeNull();
    const tomb = decodeProfileEnvelope(storage.peek(store.keys.main) as string);
    expect(tomb.ok).toBe(true);
    if (tomb.ok) expect(tomb.envelope.kind).toBe('cleared');
    expect(await store.load()).toEqual({ status: 'missing' });
    const fresh = await store.commit({ mutationId: 'seed', expectedRevision: 0, commands: [add(3)] });
    expect(fresh.status).toBe('committed');
    if (fresh.status === 'committed') expect(fresh.snapshot.gold).toBe(3);
  });

  it('keeps the old profile when reset main write fails and reports rollback warning when needed', async () => {
    const storage = new MemoryStorage();
    const store = new LocalProfileStore({ device: new StorageDeviceStore(storage), defaults });
    await store.commit({ mutationId: 'seed', expectedRevision: 0, commands: [add(10)] });
    await store.commit({ mutationId: 'm2', expectedRevision: 1, commands: [add(5)] });
    storage.failNextSet(new Error('main-quota'), store.keys.main);
    const failed = await store.reset({ expectedRevision: 2 });
    expect(failed.status).toBe('failed');
    if (failed.status === 'failed') expect(failed.code).toBe('write_failed');
    const loaded = await store.load();
    expect(loaded.status).toBe('loaded');
    if (loaded.status === 'loaded') { expect(loaded.source).toBe('main'); expect(loaded.snapshot.gold).toBe(15); }
  });

  it('a cleared main abandons stale backup rows (loads as missing)', async () => {
    const device = new MemoryDeviceStore();
    const { store } = setup(device);
    await seeded(store, 10);
    await device.write(store.keys.main, encodeProfileEnvelope('cleared', 1, null));
    expect(await store.load()).toEqual({ status: 'missing' });
  });
});

describe('profile envelope codec', () => {
  it('round-trips and detects format/schema/checksum tampering', () => {
    const snap = createInitialSnapshot();
    const encoded = encodeProfileEnvelope('snapshot', 1, snap);
    const decoded = decodeProfileEnvelope(encoded);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.envelope.data).toEqual(snap);
    expect(decodeProfileEnvelope('nope').ok).toBe(false);
    const tampered = JSON.parse(encoded) as { data: { gold: number } };
    tampered.data.gold = 1;
    const bad = decodeProfileEnvelope(JSON.stringify(tampered));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issue).toBe('checksum_mismatch');
    expect(decodeProfileEnvelope(JSON.stringify({ format: 'time-survival-profile', kind: 'cleared', schemaVersion: 1, checksum: 'x', data: null })).ok).toBe(false);
  });
});
