/** Read-only Cocos mobile layout geometry snapshot for acceptance tests.
 * Traverses the live cc.director.getScene() hierarchy without mutating nodes or
 * extending the runtime hook. Rectangles are top-left logical pixels derived from
 * each node's UITransform contentSize, worldPosition/worldScale and anchor; labels
 * outside a Mask/ScrollView clip ancestor report visibleRect=null. No mouse/desktop
 * dimensions are assumed: logical W/H and safe insets come from the live hook state.
 */
import type { Page } from '@playwright/test';
import type { NativeRegion } from './native';

export interface GeomRect { x: number; y: number; w: number; h: number }
export interface GeomLabel {
  path: string; name: string; text: string; rect: GeomRect; visibleRect: GeomRect | null;
  /** Measured glyph ink bounds (Chromium Canvas measureText at the configured live font, aligned per Label
   * horizontal alignment); unlike rect this excludes transparent Label box padding. Logical top-left px. */
  inkRect: GeomRect; inkVisibleRect: GeomRect | null; inkFullyVisible: boolean; inkMeasured: boolean;
  masked: boolean;
  fullyVisible: boolean; fontSize: number; lineHeight: number; actualFontSize: number | null;
  overflow: number | null; wrap: boolean; enabled: boolean; insideButtons: string[]; opacity: number;
}
export interface GeomButton { path: string; name: string; rect: GeomRect; visibleRect: GeomRect | null; fullyVisible: boolean; masked: boolean; interactable: boolean; enabled: boolean; fill: [number, number, number, number] | null; opacity: number }
export interface GeomSprite { path: string; name: string; rect: GeomRect; visibleRect: GeomRect | null; fullyVisible: boolean; masked: boolean; frame: string | null; parentPath: string; insideButtons: string[]; opacity: number }
export interface GeomNamedNode { path: string; name: string; rect: GeomRect; visibleRect: GeomRect | null; opacity: number }
export interface GeomClip { path: string; name: string; rect: GeomRect }
export interface LayoutSnapshot {
  scene: string; viewport: { width: number; height: number; safeTop: number; safeBottom: number };
  labels: GeomLabel[]; buttons: GeomButton[]; sprites: GeomSprite[]; clips: GeomClip[]; named: GeomNamedNode[]; regions: NativeRegion[];
  /** Hook hit regions whose corresponding live Button is fully visible at rest (not clipped/outside a Mask scroll viewport). */
  actionableRegions: NativeRegion[];
}

export async function layoutSnapshot(page: Page): Promise<LayoutSnapshot> {
  return page.evaluate(() => {
    const anyWindow = window as any;
    const cc = anyWindow.cc;
    const scene = cc?.director?.getScene?.();
    const hook = anyWindow.__TIME_SURVIVAL__;
    if (!scene || !hook) throw new Error('缺少运行中 Cocos scene 或原生 hook，无法读取布局几何');
    const st = hook.getState?.();
    const vp = st?.viewport;
    if (!vp || !(Number(vp.width) > 0) || !(Number(vp.height) > 0)) throw new Error('缺少实时逻辑 viewport: ' + JSON.stringify(vp));
    const W = Number(vp.width), H = Number(vp.height);
    const getUi = (n: any): any => { try { return n.getComponent?.('cc.UITransform') ?? n._uiProps?.uiTransformComp ?? null; } catch { return null; } };
    const getComp = (n: any, name: string): any => { try { return n.getComponent?.(name) ?? null; } catch { return null; } };
    const num = (v: unknown, d: number): number => Number.isFinite(Number(v)) ? Number(v) : d;
    const rectOf = (n: any): GeomRect | null => {
      try {
        const ui = getUi(n); if (!ui) return null;
        const wp = n.worldPosition || { x: 0, y: 0 }; const ws = n.worldScale || { x: 1, y: 1 };
        const size = ui.contentSize || {}; const sw = num(size.width, 0) * Math.abs(num(ws.x, 1)); const sh = num(size.height, 0) * Math.abs(num(ws.y, 1));
        if (!(sw > 0) || !(sh > 0)) return null;
        const ax = num(ui.anchorX, 0.5), ay = num(ui.anchorY, 0.5);
        const cx = num(wp.x, 0) + (0.5 - ax) * num(size.width, 0) * num(ws.x, 1);
        const cy = num(wp.y, 0) + (0.5 - ay) * num(size.height, 0) * num(ws.y, 1);
        return { x: +(cx - sw / 2).toFixed(2), y: +(H - (cy + sh / 2)).toFixed(2), w: +sw.toFixed(2), h: +sh.toFixed(2) };
      } catch { return null; }
    };
    const intersect = (a: GeomRect, b: GeomRect): GeomRect | null => {
      const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
      const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
      return x2 - x > 0.25 && y2 - y > 0.25 ? { x: +x.toFixed(2), y: +y.toFixed(2), w: +(x2 - x).toFixed(2), h: +(y2 - y).toFixed(2) } : null;
    };
    const labels: any[] = [], buttons: any[] = [], sprites: any[] = [], clips: any[] = [], named: any[] = [];
    const rootClip: GeomRect = { x: 0, y: 0, w: W, h: H };
    // Real font metrics from Chromium itself. Labels here are system-font Labels whose live _textLayoutData
    // holds the wrapped lines; paint bounds are tighter than the authored contentSize box. The offscreen
    // measurement surface is never inserted into the page/scene and mutates nothing.
    const measureCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : null;
    const measureCtx = measureCanvas ? measureCanvas.getContext('2d') : null;
    const measureInk = (lab: any, rect: GeomRect, localW: number, localH: number): { ink: GeomRect; measured: boolean } => {
      try {
        if (!measureCtx || !(localW > 0) || !(localH > 0)) return { ink: rect, measured: false };
        // Configured fontSize is the logical CSS font size actually drawn after Cocos node scaling.
        // actualFontSize is a texture-raster metric that grows with deviceScaleFactor (e.g. 48 → 57.33
        // at 430x932@3x) while on-screen PNG pixels still measure the 48px glyph (成长: ~94.3px wide).
        // Using the raster value overstated ink width by ~20% and produced false overlap failures.
        const logicalFont = num(lab.fontSize, num(lab.actualFontSize ?? lab._actualFontSize, 0));
        const family = String(lab.fontFamily || 'sans-serif').replace(/["']/g, '');
        const bold = Boolean(lab.isBold || lab._isBold) ? 'bold ' : '';
        const italic = Boolean(lab.isItalic || lab._isItalic) ? 'italic ' : '';
        measureCtx.font = italic + bold + logicalFont + 'px "' + family + '", sans-serif';
        const layout = lab._textLayoutData;
        const parsed = layout && Array.isArray(layout.parsedString) ? layout.parsedString.map((x: unknown) => String(x)) : [];
        const lines: string[] = (parsed.length ? parsed : String(lab.string ?? '').split('\n')).filter((x: string) => x.length > 0);
        if (!lines.length) return { ink: rect, measured: false };
        const sx = rect.w / localW, sy = rect.h / localH;
        const lineH = Math.max(1, num(lab.lineHeight, logicalFont + 6)) * sy;
        const align = num(lab._horizontalAlign, 1);
        let left = Infinity, top = Infinity, rightB = -Infinity, bottomB = -Infinity;
        for (let i = 0; i < lines.length; i++) {
          const m = measureCtx.measureText(lines[i]);
          const adv = num(m.width, 0);
          const ascent = num(m.actualBoundingBoxAscent, logicalFont * 0.8);
          const descent = num(m.actualBoundingBoxDescent, logicalFont * 0.2);
          const bearingL = num(m.actualBoundingBoxLeft, 0);
          const bearingR = num(m.actualBoundingBoxRight, adv - bearingL);
          const originX = align === 1 ? (localW - adv) / 2 : align === 2 ? localW - adv : 0;
          const inkLeft = rect.x + (originX - bearingL) * sx;
          const inkRight = rect.x + (originX + bearingR) * sx;
          // Cocos centers each line's glyph box in its lineHeight slot for these labels.
          const baselineY = rect.y + i * lineH + Math.max(0, (lineH - (ascent + descent) * sy) / 2) + ascent * sy;
          left = Math.min(left, inkLeft); rightB = Math.max(rightB, inkRight);
          top = Math.min(top, baselineY - ascent * sy); bottomB = Math.max(bottomB, baselineY + descent * sy);
        }
        if (![left, top, rightB, bottomB].every(Number.isFinite) || rightB - left <= 0 || bottomB - top <= 0) return { ink: rect, measured: false };
        return { ink: { x: +left.toFixed(2), y: +top.toFixed(2), w: +(rightB - left).toFixed(2), h: +(bottomB - top).toFixed(2) }, measured: true };
      } catch { return { ink: rect, measured: false }; }
    };
    const walk = (n: any, parentPath: string, clip: GeomRect, ancestorButtons: string[], parentOpacity: number, maskAncestor: boolean): void => {
      if (!n || n.active === false) return;
      const name = String(n.name ?? ''); const path = parentPath ? parentPath + '/' + name : name;
      const rect = rectOf(n);
      const uiOpacity = getComp(n, 'cc.UIOpacity');
      const rawOpacity = uiOpacity ? num(uiOpacity.opacity, 255) : num(n.opacity, 255);
      const opacity = +(parentOpacity * Math.max(0, Math.min(255, rawOpacity)) / 255).toFixed(4);
      let localClip = clip; const mask = getComp(n, 'cc.Mask'); let masked = maskAncestor;
      if (mask && rect) {
        const next = intersect(clip, rect);
        if (next) {
          localClip = next; masked = true; clips.push({ path, name, rect });
          if (name.startsWith('AuxLayout_') || /Viewport|Scroll|ListRoot|AuxModal$/.test(name)) clips.push({ path: path + '[clip]', name, rect: next });
        }
      }
      const visibleRect = rect ? intersect(rect, localClip) : null;
      if (rect && /Toast/i.test(name)) named.push({ path, name, rect, visibleRect, opacity });
      const ownButtons = [...ancestorButtons];
      const comp = getComp(n, 'cc.Button');
      if (comp) {
        if (comp.enabled !== false && rect) {
          let fill: [number, number, number, number] | null = null;
          const graphics = getComp(n, 'cc.Graphics'); const c = graphics?.fillColor;
          if (c && [c.r, c.g, c.b, c.a].every((v: unknown) => typeof v === 'number')) fill = [Number(c.r), Number(c.g), Number(c.b), Number(c.a)];
          buttons.push({ path, name, rect, visibleRect, fullyVisible: !!visibleRect && visibleRect.w >= rect.w - 0.8 && visibleRect.h >= rect.h - 0.8, masked, interactable: comp.interactable !== false, enabled: true, fill, opacity });
          ownButtons.push(path);
        }
      }
      const lab = getComp(n, 'cc.Label');
      if (lab && lab.enabled !== false && rect) {
        const text = String(lab.string ?? '');
        const actualRaw = lab.actualFontSize ?? lab._actualFontSize ?? null;
        const actual = typeof actualRaw === 'number' && Number.isFinite(actualRaw) ? actualRaw : null;
        const labelAlpha = Number.isFinite(Number(lab.color?.a)) ? Math.max(0, Math.min(255, Number(lab.color.a))) / 255 : 1;
        const uiSize = getUi(n)?.contentSize || {};
        const measured = measureInk(lab, rect, num(uiSize.width, rect.w), num(uiSize.height, rect.h));
        const inkVisibleRect = intersect(measured.ink, localClip);
        labels.push({
          path, name, text, rect, visibleRect, fullyVisible: !!visibleRect && visibleRect.w >= rect.w - 0.6 && visibleRect.h >= rect.h - 0.6,
          inkRect: measured.ink, inkVisibleRect, inkFullyVisible: !!inkVisibleRect && inkVisibleRect.w >= measured.ink.w - 0.8 && inkVisibleRect.h >= measured.ink.h - 0.8, inkMeasured: measured.measured,
          masked, fontSize: num(lab.fontSize, 0), lineHeight: num(lab.lineHeight, 0), actualFontSize: actual,
          overflow: typeof lab.overflow === 'number' ? lab.overflow : null, wrap: lab.enableWrapText !== false && lab.enableWrapText !== undefined ? !!lab.enableWrapText : false,
          enabled: true, insideButtons: ownButtons, opacity: +(opacity * labelAlpha).toFixed(4),
        });
      }
      const sprite = getComp(n, 'cc.Sprite');
      if (sprite && sprite.enabled !== false && rect) {
        const sf = sprite.spriteFrame; const frame = sf ? String(sf.name ?? sf._name ?? '') : null;
        const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        const spriteAlpha = Number.isFinite(Number(sprite.color?.a)) ? Math.max(0, Math.min(255, Number(sprite.color.a))) / 255 : 1;
        sprites.push({ path, name, rect, visibleRect, fullyVisible: !!visibleRect && visibleRect.w >= rect.w - 0.6 && visibleRect.h >= rect.h - 0.6, masked, frame, parentPath, insideButtons: ownButtons, opacity: +(opacity * spriteAlpha).toFixed(4) });
      }
      const children = Array.isArray(n.children) ? n.children : [];
      for (const c of children) walk(c, path, localClip, ownButtons, opacity, masked);
    };
    walk(scene, '', rootClip, [], 1, false);
    const rawRegions = hook.getHitRegions?.() ?? [];
    // Runtime enumerates every active Button including rows outside a scroll Mask; touch hit-testing clips
    // those behind the Mask. Only fully visible rows are rest-state actionable targets for layout gates.
    const actionableRegions = rawRegions.filter((r: any) => {
      const matches = buttons.filter(b => b.enabled && (b.path === r.path || b.path.endsWith('/' + r.path)) && Math.abs(b.rect.x - num(r.x, NaN)) <= 1 && Math.abs(b.rect.y - num(r.y, NaN)) <= 1 && Math.abs(b.rect.w - num(r.w, NaN)) <= 1 && Math.abs(b.rect.h - num(r.h, NaN)) <= 1);
      if (!matches.length) return true;
      return matches.some(b => b.fullyVisible && b.opacity > 0.01 && b.interactable);
    });
    return {
      scene: String(scene.name ?? ''), viewport: { width: W, height: H, safeTop: num(vp.safeTop, 0), safeBottom: num(vp.safeBottom, 0) },
      labels, buttons, sprites, clips, named, regions: rawRegions, actionableRegions,
    };
  });
}

export function geomIntersection(a: GeomRect, b: GeomRect): GeomRect | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return x2 - x > 0.25 && y2 - y > 0.25 ? { x, y, w: x2 - x, h: y2 - y } : null;
}

export interface ToastTraceFrame {
  at: number; phase: string; visible: boolean; opacity: number; offsetY: number | null; rect: GeomRect | null;
  raw: string; activeText: string; activeScope: string; holdRemainingMs: number; reducedMotion: boolean; queueLength: number;
}

/** Start a read-only once-per-animation-frame recorder before the real touch that triggers a Toast.
 * It samples the runtime's own visual state continuously (entering/holding/exiting/hidden), so the
 * acceptance test does not miss the ~120ms slide by polling across CDP round trips. */
export async function startToastTrace(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as any;
    if (w.__QA_TOAST_TRACE__) throw new Error('Toast trace already installed');
    const frames: any[] = [];
    const t0 = performance.now(), wallEpoch = Date.now();
    let stopped = false;
    const tick = (): void => {
      if (stopped) return;
      const s = w.__TIME_SURVIVAL__?.getState?.();
      if (s) {
        const ts = s.toastState || {};
        const r = s.toastRect;
        frames.push({
          at: +(performance.now() - t0).toFixed(2), phase: String(ts.phase ?? 'missing'), visible: Boolean(ts.visible),
          opacity: r ? Number(r.opacity) : 0, offsetY: r ? Number(r.offsetY) : null,
          rect: r ? { x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h) } : null,
          raw: String(s.toast ?? ''), activeText: String(ts.activeText ?? ''), activeScope: String(ts.activeScope ?? ''),
          holdRemainingMs: Number(ts.holdRemainingMs ?? 0), reducedMotion: Boolean(ts.reducedMotion), queueLength: Number(ts.queueLength ?? 0),
        });
      }
      w.requestAnimationFrame(tick);
    };
    w.requestAnimationFrame(tick);
    w.__QA_TOAST_TRACE__ = { stop: () => { stopped = true; return frames; }, wallEpoch };
    return wallEpoch as number;
  });
}

export async function stopToastTrace(page: Page): Promise<ToastTraceFrame[]> {
  return page.evaluate(() => {
    const w = window as any;
    const handle = w.__QA_TOAST_TRACE__;
    const frames = handle ? handle.stop() : [];
    delete w.__QA_TOAST_TRACE__;
    return frames as any[];
  });
}
