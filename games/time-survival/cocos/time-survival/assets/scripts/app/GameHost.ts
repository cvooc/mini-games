/**
 * GameHost — Cocos-native host component (DEC-28). One editable scene per screen;
 * a single persistent NativeApp survives director.loadScene and re-attaches its
 * UILayer / ModalLayer / BattleLayer node roots. This component only wires the
 * layer nodes, forwards update and refreshes the backing canvas on resize.
 */
import { _decorator, Component, view } from 'cc';
import { acquireNativeApp, detachNativeApp, type NativeApp, type NativeRoots } from '../cocos/NativeApp';

const { ccclass } = _decorator;

@ccclass('GameHost')
export class GameHost extends Component {
  private app: NativeApp | null = null;
  private roots: NativeRoots | null = null;

  private readonly handleWindowResize = (): void => {
    try {
      if (typeof window === 'undefined') return;
      const width = window.innerWidth | 0;
      const height = window.innerHeight | 0;
      if (width < 2 || height < 2) return;
      view.setCanvasSize(width, height);
      this.app?.applyViewport();
    } catch (_e) { /* engine view unavailable */ }
  };

  override onLoad(): void {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this.handleWindowResize);
    }
    const battleLayer = this.node.getChildByName('BattleLayer');
    const uiLayer = this.node.getChildByName('UILayer');
    const modalLayer = this.node.getChildByName('ModalLayer');
    if (!battleLayer || !uiLayer || !modalLayer) {
      console.error('[TimeSurvival] GameHost is missing BattleLayer/UILayer/ModalLayer in scene ' + String(this.node.scene?.name));
      return;
    }
    this.roots = { battleLayer, uiLayer, modalLayer };
    const sceneName = this.node.scene?.name ?? null;
    this.app = acquireNativeApp(this.roots, sceneName);
  }

  override update(dt: number): void { this.app?.update(dt); }

  override onDestroy(): void {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this.handleWindowResize);
    }
    if (this.roots) detachNativeApp(this.roots);
    this.roots = null; this.app = null;
  }
}
