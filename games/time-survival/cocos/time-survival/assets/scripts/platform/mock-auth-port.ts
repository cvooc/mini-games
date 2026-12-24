/**
 * Explicit mock AuthPort for the mock assembly/tests only. No real platform
 * login, nickname or avatar authorization is implemented: Q-08 is unresolved
 * and the shipped UI must not surface a login entry based on this mock.
 */
import type { AuthPort, AuthProfile, AuthSignInResult } from './ad-port';

export class MockAuthPort implements AuthPort {
  public nextResult: AuthSignInResult = { status: 'authorized', profile: { displayName: 'Mock Player', avatarUrl: null } };
  public signInCalls = 0;
  public signOutCalls = 0;
  private authorized: AuthProfile | null = null;

  /** Scripts what the next signIn resolves to. */
  queueResult(result: AuthSignInResult): void {
    this.nextResult = result;
  }

  /** Convenience: next signIn authorizes with the given display profile. */
  queueAuthorized(profile: AuthProfile): void {
    this.nextResult = { status: 'authorized', profile: { displayName: profile.displayName, avatarUrl: profile.avatarUrl } };
  }

  /** Convenience: next signIn behaves as cancelled (user declined). */
  queueCancelled(): void {
    this.nextResult = { status: 'cancelled' };
  }

  /** Convenience: next signIn reports the provider unavailable. */
  queueUnavailable(message = 'mock auth unavailable'): void {
    this.nextResult = { status: 'unavailable', message };
  }

  async signIn(): Promise<AuthSignInResult> {
    this.signInCalls += 1;
    const result = this.nextResult;
    if (result.status === 'authorized') {
      this.authorized = { displayName: result.profile.displayName, avatarUrl: result.profile.avatarUrl };
    }
    return result;
  }

  async signOut(): Promise<void> {
    this.signOutCalls += 1;
    this.authorized = null;
  }

  /** Last mock-authorized profile (null before sign-in / after sign-out). */
  currentProfile(): AuthProfile | null {
    return this.authorized === null ? null : { displayName: this.authorized.displayName, avatarUrl: this.authorized.avatarUrl };
  }
}
