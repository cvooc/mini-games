/** Static audio facade. Imports the bundled procedural audio barrel so Cocos/Web builds include it. Any failure is contained: audio never breaks play. */
import { createAudioService, createWebAudioBackend } from '../audio/index';

export interface AudioSafeOptions {
  /** Injected raw WebAudio-like context factory (tests/alternate hosts). Defaults to window.AudioContext. */
  createContext?: () => any | null;
  seed?: number;
}

function defaultCreateContext(): any | null {
  const C: any = typeof window !== 'undefined' && ((window as any).AudioContext || (window as any).webkitAudioContext);
  if (!C) return null;
  return new C();
}

export class AudioHolder {
  private service: any = null; private failed = false; private disposed = false; private seekLoad = false; private music = true; private sfx = true; private lastError = '';
  private pendingScreen: string | null = null; private pendingScreenOptions: any = undefined;
  constructor(private readonly options: AudioSafeOptions = {}) {}
  private ensure(): void {
    if (this.service || this.failed || this.disposed) return;
    try {
      const backendFactory = () => {
        try {
          const context = this.options.createContext ? this.options.createContext() : defaultCreateContext();
          if (!context) return null;
          return createWebAudioBackend(context as any);
        } catch { return null; }
      };
      const svc: any = createAudioService({
        createBackend: backendFactory,
        ...(this.options.seed !== undefined ? { seed: this.options.seed } : {}),
      });
      this.service = svc; this.lastError = '';
      try { svc.resetSession({ musicEnabled: this.music, sfxEnabled: this.sfx }); } catch { /* optional */ }
      // Replay the route chosen before the first gesture so the service knows which page/map to start.
      if (this.pendingScreen !== null) { try { svc.showScreen(this.pendingScreen as any, this.pendingScreenOptions); } catch { /* */ } }
    } catch (e) { this.failed = true; this.lastError = '音频不可用：' + String(e instanceof Error ? e.message : e); }
  }
  applySettings(music: boolean, sfx: boolean): void { this.music = Boolean(music); this.sfx = Boolean(sfx); if (this.service) { try { this.service.setMusicEnabled(this.music); this.service.setSfxEnabled(this.sfx); } catch { /* */ } } }
  unlock(): void { if (this.disposed) return; this.seekLoad = true; this.ensure(); if (this.service) { try { this.service.unlock(); } catch { /* */ } } }
  emit(key: string, payload: Record<string, any> = {}): void { if (!this.service) return; try { this.service.emit({ key, ...payload } as any); } catch { /* audio never breaks play */ } }
  emitMany(events: any[]): void { if (!this.service) return; try { this.service.emitMany(events as any); } catch { /* */ } }
  showScreen(screenId: string, opts: any = undefined): void {
    if (this.disposed) return;
    this.pendingScreen = screenId; this.pendingScreenOptions = opts;
    if (!this.service) return; // cached until the first user gesture creates the service
    try { this.service.showScreen(screenId as any, this.pendingScreenOptions); } catch { /* */ }
  }
  pause(): void { if (!this.service) return; try { this.service.pause(); } catch { /* */ } }
  resume(): void { if (!this.service) return; try { this.service.resume(); } catch { /* */ } }
  suspend(): void { if (!this.service) return; try { this.service.suspend(); } catch { /* */ } }
  restore(): void { if (!this.service) return; try { this.service.restore(); } catch { /* */ } }
  tick(): void { if (!this.service) return; try { this.service.tick(); } catch { /* */ } }
  dispose(): void { this.disposed = true; if (!this.service) return; try { this.service.dispose(); } catch { /* */ } this.service = null; }
  diagnostics(): any { if (!this.service) return { ready: false, pending: !this.failed && !this.disposed, error: this.lastError || null, music: this.music, sfx: this.sfx, disposed: this.disposed }; try { return { ready: true, ...(this.service.getDiagnostics?.() ?? {}) }; } catch { return { ready: true }; } }
}
export function createAudioSafe(options: AudioSafeOptions = {}): AudioHolder { return new AudioHolder(options); }
