import type { AccountCommand } from '../../../cocos/time-survival/assets/scripts/core/account/commands';
import type {
  ProfileCommitFailed, ProfileCommitRequest, ProfileCommitResult, ProfileLoadResult, ProfilePort,
  ProfileResetOptions, ProfileResetResult,
} from '../../../cocos/time-survival/assets/scripts/platform/profile-port';

/** Small deterministic deferred used by service tests. */
export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** Lets queued microtasks and macrotasks (real LocalProfileStore IO wrappers) settle. */
export async function flush(rounds = 2): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  }
}

export async function waitFor(predicate: () => boolean, label = 'condition', maxRounds = 300): Promise<void> {
  for (let i = 0; i < maxRounds; i += 1) {
    if (predicate()) return;
    await flush(1);
  }
  throw new Error('waitFor timed out: ' + label);
}

export type CommitHandler = (request: ProfileCommitRequest, forward: () => Promise<ProfileCommitResult>) => Promise<ProfileCommitResult>;
export type LoadHandler = () => Promise<ProfileLoadResult>;
export type ResetHandler = (options?: ProfileResetOptions) => Promise<ProfileResetResult>;

/** ProfilePort test double: records calls and allows per-call scripted failures/gates around a real port. */
export class TestPort implements ProfilePort {
  public commitHandler: CommitHandler | null = null;
  public loadHandler: LoadHandler | null = null;
  public resetHandler: ResetHandler | null = null;
  public readonly commits: ProfileCommitRequest[] = [];
  public readonly resetOptions: Array<ProfileResetOptions | undefined> = [];
  public loadCalls = 0;
  public resetCalls = 0;
  constructor(private readonly inner: ProfilePort) {}
  async load(): Promise<ProfileLoadResult> {
    this.loadCalls += 1;
    return this.loadHandler !== null ? this.loadHandler() : this.inner.load();
  }
  async commit(request: ProfileCommitRequest): Promise<ProfileCommitResult> {
    this.commits.push({ mutationId: request.mutationId, expectedRevision: request.expectedRevision, commands: request.commands.slice() });
    const forward = (): Promise<ProfileCommitResult> => this.inner.commit(request);
    return this.commitHandler !== null ? this.commitHandler(request, forward) : forward();
  }
  async reset(options?: ProfileResetOptions): Promise<ProfileResetResult> {
    this.resetCalls += 1;
    this.resetOptions.push(options);
    return this.resetHandler !== null ? this.resetHandler(options) : this.inner.reset(options);
  }
}

export function failedCommit(
  request: ProfileCommitRequest,
  code: ProfileCommitFailed['code'] = 'write_failed',
  stage: ProfileCommitFailed['stage'] = 'stage',
  retryable = true,
  message = 'simulated write failure',
): ProfileCommitFailed {
  return { status: 'failed', mutationId: request.mutationId, code, message, retryable, stage };
}

export function addGold(amount: number): AccountCommand {
  return { type: 'ADD_EARNED_GOLD', amount };
}

export function codeOf(commands: readonly AccountCommand[]): string[] {
  return commands.map((command) => command.type);
}
