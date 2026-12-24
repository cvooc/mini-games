import type { AccountCommand } from './commands';
import type { AdKind, AdReward } from './types';
import { checkAdEligibility, isAdKind } from './ad-rules';
import { resolveAccountPolicy } from './policy';
import type { AccountPolicyInput } from './policy';
import type { AccountService, ExclusiveCommitResult } from './account-service';
import type { AdPort, AdShowResult } from '../../platform/ad-port';
import type { ClockPort } from '../../platform/clock';
import type { CalendarPort } from '../../platform/clock';
import type { IdPort } from '../../platform/ids';

export type AdRewardPhase = 'idle' | 'confirm' | 'loading' | 'playing' | 'saving' | 'success' | 'ad-failed' | 'save-failed';

export interface AdSaveFailure { code: string; message: string; }

/** Observable state for the rewarded-ad confirmation/loading/saving/success flow (UI06/UI13/UI17/UI18 + MD09). */
export interface AdRewardView {
  phase: AdRewardPhase;
  adKind: AdKind | null;
  targetId: string | null;
  attemptId: string | null;
  eligible: boolean;
  reason: string | null;
  message: string | null;
  reward: AdReward | null;
  saveFailure: AdSaveFailure | null;
  /** True while the same attemptId can be re-committed without replaying the ad. */
  canRetrySave: boolean;
  /** True when a fresh attempt (new attemptId) may be started for the same offer. */
  canRetryAd: boolean;
  canCancel: boolean;
}

/** Result of confirm()/retrySave()/retryAd(): state-machine outcome plus whether a reward was persisted. */
export interface AdFlowResult {
  ok: boolean;
  phase: AdRewardPhase;
  attemptId: string | null;
  reward: AdReward | null;
  reason?: string;
  message?: string;
}

export interface AdRewardServiceOptions {
  account: AccountService;
  adPort: AdPort;
  id?: IdPort;
  clock?: ClockPort;
  calendar?: CalendarPort;
  policy?: AccountPolicyInput;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Rewarded-ad flow (docs 02 §7.5, 13 MD09):
 *   open -> confirm -> loading -> playing -> saving -> success
 * with ad-failed (no reward; can start a NEW attempt) and save-failed
 * (reward pending; retry the SAME attemptId/command, never replay the ad).
 * Attempt ids isolate late/wrong platform callbacks; rewards are persisted
 * before they become visible (AccountService.commitExclusive).
 */
export class AdRewardService {
  private readonly account: AccountService;
  private readonly adPort: AdPort;
  private readonly id: IdPort | null;
  private readonly clock: ClockPort;
  private readonly calendar: CalendarPort;
  private readonly policy;
  private readonly listeners: Array<(view: AdRewardView) => void> = [];

  private phase: AdRewardPhase = 'idle';
  private adKind: AdKind | null = null;
  private targetId: string | null = null;
  private attemptId: string | null = null;
  private attemptToken: number | null = null;
  private tokenCounter = 0;
  private idCounter = 0;
  private eligible = false;
  private reason: string | null = null;
  private message: string | null = null;
  private reward: AdReward | null = null;
  private saveFailure: AdSaveFailure | null = null;
  private pendingCommand: AccountCommand | null = null;
  private pendingResolve: { token: number; resolve: (result: AdFlowResult) => void } | null = null;

  constructor(options: AdRewardServiceOptions) {
    if (options === null || typeof options !== 'object' || options.account === undefined || options.adPort === undefined) {
      throw new TypeError('AdRewardService requires account and adPort');
    }
    this.account = options.account;
    this.adPort = options.adPort;
    this.id = options.id === undefined ? null : options.id;
    this.clock = options.clock === undefined ? { now: (): number => Date.now() } : options.clock;
    this.calendar = options.calendar === undefined ? defaultCalendar : options.calendar;
    const policy = options.policy;
    this.policy = resolveAccountPolicy(policy === undefined ? undefined : ({
      ad04Gold: policy.ad04Gold,
      ad04DailyLimit: policy.ad04DailyLimit,
      maxUpgradeLevel: policy.maxUpgradeLevel,
      isHeroQualified: policy.isHeroQualified,
      isAdWeaponEligible: policy.isAdWeaponEligible,
      isAdHeroEligible: policy.isAdHeroEligible,
      hasUpgradeTiers: policy.hasUpgradeTiers,
    } as AccountPolicyInput));
  }

  // ---------------------------------------------------------------- observable

  subscribe(listener: (view: AdRewardView) => void): () => void {
    this.listeners.push(listener);
    return (): void => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }

  getView(): AdRewardView {
    return {
      phase: this.phase,
      adKind: this.adKind,
      targetId: this.targetId,
      attemptId: this.attemptId,
      eligible: this.eligible,
      reason: this.reason,
      message: this.message,
      reward: this.reward === null ? null : { ...this.reward },
      saveFailure: this.saveFailure === null ? null : { ...this.saveFailure },
      canRetrySave: this.phase === 'save-failed',
      canRetryAd: this.phase === 'ad-failed',
      canCancel: this.phase === 'confirm' || this.phase === 'loading' || this.phase === 'playing',
    };
  }

  private emit(): void {
    const view = this.getView();
    const listeners = this.listeners.slice();
    for (let i = 0; i < listeners.length; i += 1) {
      try { listeners[i](view); } catch { /* listener errors are isolated */ }
    }
  }

  private nextAttemptId(): string {
    if (this.id !== null) return this.id.next('ad');
    this.idCounter += 1;
    return 'ad-' + String(this.idCounter);
  }

  private freshLocalDate(now: number): string {
    return this.calendar.dateKey(now);
  }

  private flowResult(ok: boolean, reason: string | null, message: string | null): AdFlowResult {
    const result: AdFlowResult = { ok, phase: this.phase, attemptId: this.attemptId, reward: this.reward === null ? null : { ...this.reward } };
    if (reason !== null) result.reason = reason;
    if (message !== null) result.message = message;
    return result;
  }

  private finishFlow(token: number, result: AdFlowResult): void {
    const pending = this.pendingResolve;
    if (pending !== null && pending.token === token) {
      this.pendingResolve = null;
      pending.resolve(result);
    }
  }

  private isCurrent(token: number): boolean {
    return this.attemptToken === token;
  }

  // ---------------------------------------------------------------- open / confirm

  /**
   * Opens the confirmation step for an offer. Re-checks eligibility locally.
   * Ignored while an ad is loading/playing/saving or a reward awaits retrySave.
   */
  open(adKind: AdKind, targetId: string | null): AdRewardView {
    if (this.phase === 'loading' || this.phase === 'playing' || this.phase === 'saving' || this.phase === 'save-failed') {
      return this.getView();
    }
    this.attemptToken = null;
    this.attemptId = null;
    this.reward = null;
    this.saveFailure = null;
    this.pendingCommand = null;
    this.message = null;
    this.reason = null;
    const kindValid = isAdKind(adKind);
    this.adKind = kindValid ? adKind : null;
    this.targetId = typeof targetId === 'string' ? targetId : null;
    const now = this.clock.now();
    const localDate = this.freshLocalDate(now);
    const snapshot = this.account.getSnapshot();
    if (this.account.getPhase() !== 'ready' || snapshot === null) {
      this.phase = 'idle';
      this.eligible = false;
      this.reason = 'not_ready';
      this.message = 'Account is not ready for rewarded ads';
      this.emit();
      return this.getView();
    }
    const eligibility = checkAdEligibility(snapshot, kindValid ? adKind : (adKind as AdKind), targetId, this.policy, localDate);
    if (!eligibility.eligible) {
      this.phase = 'idle';
      this.eligible = false;
      this.reason = eligibility.reason;
      this.message = 'Offer is not currently available';
      this.emit();
      return this.getView();
    }
    this.phase = 'confirm';
    this.eligible = true;
    this.emit();
    return this.getView();
  }

  /** Player confirmed the offer: revalidate freshly, then load/show the ad with a new attemptId. */
  confirm(): Promise<AdFlowResult> {
    if (this.phase !== 'confirm') return Promise.resolve(this.flowResult(this.phase === 'success', null, null));
    const adKind = this.adKind;
    const targetId = this.targetId;
    if (adKind === null) {
      this.phase = 'idle';
      this.eligible = false;
      this.reason = 'invalid_kind';
      this.emit();
      return Promise.resolve(this.flowResult(false, this.reason, this.message));
    }
    const now = this.clock.now();
    const localDate = this.freshLocalDate(now);
    const snapshot = this.account.getSnapshot();
    if (this.account.getPhase() !== 'ready' || snapshot === null) {
      this.phase = 'idle';
      this.eligible = false;
      this.reason = 'not_ready';
      this.message = 'Account is not ready for rewarded ads';
      this.emit();
      return Promise.resolve(this.flowResult(false, this.reason, this.message));
    }
    const eligibility = checkAdEligibility(snapshot, adKind, targetId, this.policy, localDate);
    if (!eligibility.eligible) {
      // Stale offer: no ad is requested and nothing is granted.
      this.phase = 'idle';
      this.eligible = false;
      this.reason = eligibility.reason;
      this.message = 'Offer is no longer available';
      this.emit();
      return Promise.resolve(this.flowResult(false, this.reason, this.message));
    }
    return this.beginAttempt(adKind, targetId, snapshot, now, localDate);
  }

  /** After an ad-failed attempt: revalidate and start a NEW attemptId (a fresh ad view). Never reuses a failed attempt. */
  retryAd(): Promise<AdFlowResult> {
    if (this.phase !== 'ad-failed') return Promise.resolve(this.flowResult(this.phase === 'success', null, null));
    const adKind = this.adKind;
    const targetId = this.targetId;
    if (adKind === null) return Promise.resolve(this.flowResult(false, 'invalid_kind', 'No offer to retry'));
    const now = this.clock.now();
    const localDate = this.freshLocalDate(now);
    const snapshot = this.account.getSnapshot();
    if (this.account.getPhase() !== 'ready' || snapshot === null) {
      this.phase = 'idle';
      this.eligible = false;
      this.reason = 'not_ready';
      this.message = 'Account is not ready for rewarded ads';
      this.emit();
      return Promise.resolve(this.flowResult(false, this.reason, this.message));
    }
    const eligibility = checkAdEligibility(snapshot, adKind, targetId, this.policy, localDate);
    if (!eligibility.eligible) {
      this.phase = 'idle';
      this.eligible = false;
      this.reason = eligibility.reason;
      this.message = 'Offer is no longer available';
      this.emit();
      return Promise.resolve(this.flowResult(false, this.reason, this.message));
    }
    return this.beginAttempt(adKind, targetId, snapshot, now, localDate);
  }

  private beginAttempt(adKind: AdKind, targetId: string | null, snapshot: ReturnType<AccountService['getSnapshot']>, now: number, localDate: string): Promise<AdFlowResult> {
    this.tokenCounter += 1;
    const token = this.tokenCounter;
    this.attemptToken = token;
    this.attemptId = this.nextAttemptId();
    this.phase = 'loading';
    this.eligible = true;
    this.reason = null;
    this.message = null;
    this.reward = null;
    this.saveFailure = null;
    this.pendingCommand = null;
    this.emit();
    const flow = new Promise<AdFlowResult>((resolve) => { this.pendingResolve = { token, resolve }; });
    void this.executeAttempt(token, this.attemptId, adKind, targetId, snapshot, now, localDate);
    return flow;
  }

  private async executeAttempt(
    token: number, attemptId: string, adKind: AdKind, targetId: string | null,
    snapshot: ReturnType<AccountService['getSnapshot']>, now: number, localDate: string,
  ): Promise<void> {
    try {
      if (this.adPort.isAvailable !== undefined) {
        let available: boolean;
        try {
          available = await this.adPort.isAvailable();
        } catch (error) {
          this.failAd(token, 'ad_unavailable', describeError(error));
          return;
        }
        if (!this.isCurrent(token)) return;
        if (!available) {
          this.failAd(token, 'ad_unavailable', 'Rewarded ad is not available right now');
          return;
        }
      }
      let shown: AdShowResult;
      try {
        shown = await this.adPort.loadAndShow(
          { attemptId, adKind, targetId, snapshot: snapshot as NonNullable<typeof snapshot> },
          { onPlaying: (): void => {
              if (this.isCurrent(token) && (this.phase === 'loading' || this.phase === 'playing')) {
                this.phase = 'playing';
                this.emit();
              }
            } },
        );
      } catch (error) {
        this.failAd(token, 'ad_error', describeError(error));
        return;
      }
      if (!this.isCurrent(token) || this.attemptId !== attemptId) return;
      if (shown === null || typeof shown !== 'object' || shown.attemptId !== attemptId) {
        this.failAd(token, 'attempt_mismatch', 'Ad callback did not match the active attempt');
        return;
      }
      if (shown.outcome !== 'completed') {
        this.failAd(token, String(shown.outcome), shown.message === undefined ? 'Ad was not completed; no reward granted' : shown.message);
        return;
      }
      if (this.phase !== 'loading' && this.phase !== 'playing') return;
      const command: AccountCommand = {
        type: 'REDEEM_AD_REWARD', attemptId, adKind, targetId, localDate, at: now,
      };
      this.pendingCommand = command;
      this.phase = 'saving';
      this.emit();
      await this.persistReward(token, attemptId, command);
    } catch (error) {
      if (this.isCurrent(token)) this.failAd(token, 'ad_error', describeError(error));
    }
  }

  /** Non-completed/failed attempt: no reward, no receipt; a retry needs a new attemptId. */
  private failAd(token: number, reason: string, message: string): void {
    if (!this.isCurrent(token)) return;
    this.phase = 'ad-failed';
    this.eligible = false;
    this.reason = reason;
    this.message = message;
    this.reward = null;
    this.saveFailure = null;
    this.pendingCommand = null;
    this.emit();
    this.finishFlow(token, this.flowResult(false, reason, message));
  }

  // ---------------------------------------------------------------- persistence

  /**
   * Retry persistence of the watched ad (same attemptId and command); never
   * calls the ad port. Only valid in save-failed; other phases return current.
   */
  retrySave(): Promise<AdFlowResult> {
    if (this.phase !== 'save-failed') return Promise.resolve(this.flowResult(this.phase === 'success', null, null));
    const token = this.attemptToken;
    const attemptId = this.attemptId;
    const command = this.pendingCommand;
    if (token === null || attemptId === null || command === null) {
      return Promise.resolve(this.flowResult(false, this.reason, this.message));
    }
    this.phase = 'saving';
    this.saveFailure = null;
    this.emit();
    const flow = new Promise<AdFlowResult>((resolve) => { this.pendingResolve = { token, resolve }; });
    void this.persistReward(token, attemptId, command);
    return flow;
  }

  private async persistReward(token: number, attemptId: string, command: AccountCommand): Promise<void> {
    let result: ExclusiveCommitResult;
    try {
      result = await this.account.commitExclusive([command], { mutationId: attemptId });
    } catch (error) {
      result = { ok: false, code: 'save_failed', saveCode: 'storage_exception', message: describeError(error), retryable: true };
    }
    if (!this.isCurrent(token) || this.attemptId !== attemptId) return;
    if (result.ok) {
      const receipt = result.snapshot.ad.receipts[attemptId];
      this.reward = receipt === undefined ? null : { ...receipt.reward };
      this.phase = 'success';
      this.eligible = true;
      this.reason = null;
      this.message = null;
      this.saveFailure = null;
      this.pendingCommand = null;
      this.emit();
      this.finishFlow(token, this.flowResult(true, null, null));
      return;
    }
    const saveLike = result.retryable === true || result.code === 'save_failed' || result.code === 'blocked_by_unsaved_changes' || result.code === 'transaction_locked';
    if (saveLike) {
      // Persistence failed after a completed view: keep the attempt pending; the ad must not be replayed.
      const code = result.saveCode === undefined ? result.code : result.saveCode;
      this.phase = 'save-failed';
      this.eligible = true;
      this.reason = 'save_failed';
      this.message = result.message;
      this.reward = null;
      this.saveFailure = { code, message: result.message };
      this.emit();
      this.finishFlow(token, this.flowResult(false, 'save_failed', result.message));
      return;
    }
    // Reducer/rules rejected the reward (e.g. already owned / daily cap reached): no reward was persisted.
    this.phase = 'ad-failed';
    this.eligible = false;
    this.reason = result.code;
    this.message = result.message;
    this.reward = null;
    this.saveFailure = null;
    this.pendingCommand = null;
    this.emit();
    this.finishFlow(token, this.flowResult(false, result.code, result.message));
  }

  // ---------------------------------------------------------------- cancel / give up / close

  /**
   * Player cancelled before the reward was persisted. Invalidates the active
   * attempt token so late platform callbacks are ignored. Ignored while saving
   * or when a completed ad's reward awaits retrySave (use giveUp for that).
   */
  cancel(): AdRewardView {
    if (this.phase === 'confirm') {
      this.phase = 'idle';
      this.eligible = false;
      this.reason = 'cancelled';
      this.message = null;
      this.emit();
      return this.getView();
    }
    if (this.phase === 'loading' || this.phase === 'playing') {
      const token = this.attemptToken;
      this.attemptToken = null;
      this.phase = 'idle';
      this.attemptId = null;
      this.reward = null;
      this.reason = 'cancelled';
      this.message = null;
      this.pendingCommand = null;
      this.emit();
      if (token !== null) this.finishFlow(token, { ok: false, phase: 'idle', attemptId: null, reward: null, reason: 'cancelled', message: 'Ad cancelled by player' });
      return this.getView();
    }
    return this.getView();
  }

  /** Abandons an unpersisted reward after save-failed (no reward is granted; the ad is not replayed). */
  giveUp(): AdRewardView {
    if (this.phase !== 'save-failed') return this.getView();
    const token = this.attemptToken;
    this.attemptToken = null;
    this.phase = 'idle';
    this.attemptId = null;
    this.reward = null;
    this.saveFailure = null;
    this.pendingCommand = null;
    this.reason = 'abandoned';
    this.message = null;
    this.emit();
    if (token !== null) this.finishFlow(token, { ok: false, phase: 'idle', attemptId: null, reward: null, reason: 'abandoned', message: 'Reward save abandoned' });
    return this.getView();
  }

  /** UI close: cancels an in-flight pre-save flow; never drops a pending save-failed reward or an in-flight save. */
  close(): AdRewardView {
    if (this.phase === 'saving' || this.phase === 'save-failed') return this.getView();
    if (this.phase === 'confirm' || this.phase === 'loading' || this.phase === 'playing') {
      this.cancel();
      this.adKind = null;
      this.targetId = null;
      this.reason = null;
      this.message = null;
      this.eligible = false;
      this.emit();
      return this.getView();
    }
    this.attemptToken = null;
    this.attemptId = null;
    this.adKind = null;
    this.targetId = null;
    this.eligible = false;
    this.reason = null;
    this.message = null;
    this.reward = null;
    this.saveFailure = null;
    this.pendingCommand = null;
    this.phase = 'idle';
    this.emit();
    return this.getView();
  }
}

const defaultCalendar: CalendarPort = {
  dateKey(timestamp: number): string {
    const date = new Date(timestamp);
    const month = date.getMonth() + 1;
    const day = date.getDate();
    return String(date.getFullYear()) + '-' + (month < 10 ? '0' + String(month) : String(month)) + '-' + (day < 10 ? '0' + String(day) : String(day));
  },
  weekKey(timestamp: number): string {
    return this.dateKey(timestamp);
  },
};
