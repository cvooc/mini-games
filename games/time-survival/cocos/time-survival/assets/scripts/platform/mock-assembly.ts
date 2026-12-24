import type { AccountPolicyInput } from '../core/account/policy';
import type { AccountDefaults } from '../core/account/types';
import { AccountService } from '../core/account/account-service';
import { AdRewardService } from '../core/account/ad-reward-service';
import { FixedOffsetCalendar, ManualClock } from './clock';
import type { CalendarPort } from './clock';
import { SequentialIdPort } from './ids';
import type { IdPort } from './ids';
import { MockAdPort } from './mock-ad-port';
import { MockAuthPort } from './mock-auth-port';
import { LocalProfileStore } from './local-profile-store';
import type { AccountMigration } from './local-profile-store';
import { MemoryStorage, StorageDeviceStore } from './storage';
import type { DeviceStore, StorageLike } from './storage';

/**
 * Mock-only assembly: in-memory storage, device clock, sequential ids, fake
 * auth port and scriptable mock ad port. Never import this from production
 * gameplay paths; real platforms must bind their own adapters (Q-08: no real
 * login is implemented here, and no real ad SDK is present).
 */
export interface MockPlatformRuntimeOptions {
  /** Any StorageLike (defaults to a fresh MemoryStorage). */
  storage?: StorageLike;
  /** Async device store override; takes precedence over storage. */
  device?: DeviceStore;
  prefix?: string;
  defaults?: AccountDefaults;
  policy?: AccountPolicyInput;
  migrations?: readonly AccountMigration[];
  /** Initial device epoch milliseconds for the manual clock. */
  now?: number;
  /** Calendar override (defaults to UTC/FixedOffsetCalendar(0)). */
  calendar?: CalendarPort;
  clock?: ManualClock;
  id?: IdPort;
  adPort?: MockAdPort;
  authPort?: MockAuthPort;
}

export interface MockPlatformRuntime {
  storage: StorageLike;
  device: DeviceStore;
  profileStore: LocalProfileStore;
  clock: ManualClock;
  calendar: CalendarPort;
  id: IdPort;
  adPort: MockAdPort;
  authPort: MockAuthPort;
  account: AccountService;
  ads: AdRewardService;
}

export const MOCK_PLATFORM_DEFAULT_NOW = 1_700_000_000_000;

export function createMockPlatformRuntime(options: MockPlatformRuntimeOptions = {}): MockPlatformRuntime {
  const storage: StorageLike = options.storage === undefined ? new MemoryStorage() : options.storage;
  const device: DeviceStore = options.device === undefined ? new StorageDeviceStore(storage) : options.device;
  const clock: ManualClock = options.clock === undefined ? new ManualClock(options.now === undefined ? MOCK_PLATFORM_DEFAULT_NOW : options.now) : options.clock;
  const calendar: CalendarPort = options.calendar === undefined ? new FixedOffsetCalendar(0) : options.calendar;
  const id: IdPort = options.id === undefined ? new SequentialIdPort('mock') : options.id;
  const adPort: MockAdPort = options.adPort === undefined ? new MockAdPort() : options.adPort;
  const authPort: MockAuthPort = options.authPort === undefined ? new MockAuthPort() : options.authPort;
  const profileStore = new LocalProfileStore({
    device, prefix: options.prefix, defaults: options.defaults, policy: options.policy, migrations: options.migrations,
  });
  const account = new AccountService({
    port: profileStore, defaults: options.defaults, policy: options.policy, id, clock, calendar,
  });
  const ads = new AdRewardService({ account, adPort, id, clock, calendar, policy: options.policy });
  return { storage, device, profileStore, clock, calendar, id, adPort, authPort, account, ads };
}
