/** Pure geometry and text measurement for the native auxiliary pages and AuxModal.
 * No engine imports: every rect is in top-left logical coordinates so the same
 * plan can be unit-tested and then applied to Cocos nodes by NativeSkin. */
import { clamp, responsiveColumns, type Rect } from './native-layout';
import { wrapStableText } from './native-text-wrap';

export interface AuxLayoutViewport { width: number; height: number; safeTop: number; safeBottom: number; }
export type AuxTextRole = 'pageTitle' | 'summary' | 'tab' | 'itemName' | 'itemMeta' | 'itemBody' | 'itemState' | 'itemButton' | 'footerButton' | 'pagerButton' | 'modalTitle' | 'modalBody' | 'modalButton';
export interface AuxTextStyle { fontSize: number; lineHeight: number; align: 'left' | 'center' | 'right'; vertical: 'top' | 'center'; wrap: boolean; }

export const AUX_TEXT_STYLES: Record<AuxTextRole, AuxTextStyle> = {
  pageTitle: { fontSize: 48, lineHeight: 60, align: 'left', vertical: 'center', wrap: false },
  summary: { fontSize: 24, lineHeight: 34, align: 'center', vertical: 'center', wrap: true },
  tab: { fontSize: 26, lineHeight: 36, align: 'center', vertical: 'center', wrap: true },
  itemName: { fontSize: 30, lineHeight: 40, align: 'left', vertical: 'top', wrap: true },
  itemMeta: { fontSize: 26, lineHeight: 34, align: 'right', vertical: 'top', wrap: true },
  itemBody: { fontSize: 26, lineHeight: 36, align: 'left', vertical: 'top', wrap: true },
  itemState: { fontSize: 26, lineHeight: 34, align: 'right', vertical: 'top', wrap: true },
  itemButton: { fontSize: 28, lineHeight: 36, align: 'center', vertical: 'center', wrap: true },
  footerButton: { fontSize: 28, lineHeight: 36, align: 'center', vertical: 'center', wrap: true },
  pagerButton: { fontSize: 28, lineHeight: 36, align: 'center', vertical: 'center', wrap: true },
  modalTitle: { fontSize: 40, lineHeight: 52, align: 'left', vertical: 'top', wrap: true },
  modalBody: { fontSize: 28, lineHeight: 40, align: 'left', vertical: 'top', wrap: true },
  modalButton: { fontSize: 30, lineHeight: 40, align: 'center', vertical: 'center', wrap: true },
};

/** Cocos Label numeric enums (None=0, Clamp=1, ResizeHeight=3; left=0, center=1, right=2; top=0, center=1). */
export function auxLabelStyleProps(role: AuxTextRole): { fontSize: number; lineHeight: number; enableWrapText: boolean; overflow: number; horizontalAlign: number; verticalAlign: number } {
  const s = AUX_TEXT_STYLES[role];
  return { fontSize: s.fontSize, lineHeight: s.lineHeight, enableWrapText: s.wrap, overflow: 1, horizontalAlign: s.align === 'left' ? 0 : s.align === 'center' ? 1 : 2, verticalAlign: s.vertical === 'center' ? 1 : 0 };
}

export const AUX_METRICS = {
  outerMin: 32, outerMax: 40, topPad: 12, bottomPad: 12,
  titleIcon: 48, titleIconGap: 12, titleGap: 6,
  tabGap: 10, tabHeight: 88, tabPadX: 12,
  cardPadX: 16, cardPadTop: 14, cardPadBottom: 14, cardIcon: 48, cardIconGap: 12,
  cardGap: 12, rowGap: 12, textGap: 16, blockGap: 10, actionGap: 12,
  hitMin: 88, primaryMin: 96, buttonPadX: 24, buttonPadY: 20,
  pagerHeight: 88, footerGap: 10, bodyGap: 10,
  modalOuter: 32, modalPad: 24, modalTopPad: 20, modalBottomPad: 20, modalGap: 12,
} as const;

/** Conservative width estimate in logical pixels for the bundled CJK + Latin UI font. */
export function glyphWidth(codePoint: number, fontSize: number): number {
  if (codePoint === 9) return fontSize * 1.2;
  if (codePoint === 32 || codePoint === 0x3000) return fontSize * 0.34;
  if (codePoint === 0x00b7 || codePoint === 0x30fb) return fontSize * 0.5;
  if (codePoint >= 0x2e80) return fontSize;
  if (codePoint >= 0x1100 && codePoint <= 0x11ff) return fontSize;
  if (codePoint >= 0x2010 && codePoint <= 0x2027) return fontSize * 0.85;
  if (codePoint >= 0x2190 && codePoint <= 0x25ff) return fontSize * 0.92;
  if (codePoint >= 48 && codePoint <= 57) return fontSize * 0.62;
  if (codePoint >= 65 && codePoint <= 90) return fontSize * 0.72;
  if (codePoint >= 97 && codePoint <= 122) return fontSize * 0.6;
  if (codePoint >= 0x00c0) return fontSize * 0.68;
  if ('.,:;!|\'`ilI'.includes(String.fromCodePoint(codePoint))) return fontSize * 0.34;
  if (' ()[]{}-_/\\+='.includes(String.fromCodePoint(codePoint))) return fontSize * 0.46;
  return fontSize * 0.62;
}

export function measureTextWidth(text: string, fontSize: number): number {
  let widest = 0; let current = 0;
  for (const ch of String(text ?? '')) {
    if (ch === '\n' || ch === '\r') { widest = Math.max(widest, current); current = 0; continue; }
    current += glyphWidth(ch.codePointAt(0) ?? 0, fontSize);
  }
  return Math.max(widest, current);
}

function tokenize(paragraph: string): string[] {
  const out: string[] = []; let word = '';
  const flush = (): void => { if (word) { out.push(word); word = ''; } };
  for (const ch of paragraph) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x2e80 && /[A-Za-z0-9_.:\/%-]/.test(ch)) { word += ch; continue; }
    flush(); out.push(ch);
  }
  flush(); return out;
}

/** Greedy wrap (CJK per glyph, Latin words kept together) returning displayed lines. */
export function wrapTextLines(text: string, fontSize: number, maxWidth: number): string[] {
  return wrapStableText(String(text ?? ''), fontSize, maxWidth, (cp, fs) => glyphWidth(cp, fs));
}

/** Layout height for a text slot, including a small rounding cushion. Always >= one line. */
export function textBlockHeight(text: string, role: AuxTextRole, width: number): number {
  const s = AUX_TEXT_STYLES[role];
  const lines = wrapTextLines(text, s.fontSize, Math.max(s.fontSize, width - 4));
  return Math.max(s.lineHeight, lines.length * s.lineHeight) + 4;
}

export function buttonHeightFor(text: string, role: AuxTextRole, width: number, minHeight: number): number {
  const s = AUX_TEXT_STYLES[role];
  const lines = wrapTextLines(text, s.fontSize, Math.max(20, width - 4)).length;
  return Math.max(minHeight, lines * s.lineHeight + AUX_METRICS.buttonPadY);
}

export interface AuxCardInput {
  name: string; meta: string; body: string; state: string; primary: string; secondary: string;
  /** Presence and interactability are independent: a disabled action stays visible and laid out. */
  primaryPresent: boolean; secondaryPresent: boolean;
  primaryEnabled: boolean; secondaryEnabled: boolean;
}
export interface AuxCardLayout {
  height: number; icon: { x: number; y: number; size: number };
  name: Rect; meta: Rect; body: Rect; state: Rect; primary: Rect | null; secondary: Rect | null;
  primaryEnabled: boolean; secondaryEnabled: boolean;
}
export interface AuxPanelActive { prev: boolean; next: boolean; confirm: boolean; cancel: boolean; back: boolean; }
export interface AuxPanelLabels { back: string; prev: string; next: string; confirm: string; cancel: string; }
export interface AuxPanelInput {
  viewport: AuxLayoutViewport; title: string; summary: string; tabs: string[]; items: AuxCardInput[];
  active: AuxPanelActive; labels: AuxPanelLabels;
}
export interface AuxPanelLayout {
  header: Rect; title: Rect; titleIcon: Rect; summary: Rect; tabs: Rect[];
  body: Rect; listViewport: Rect; listContent: { width: number; height: number };
  items: Rect[]; cards: AuxCardLayout[];
  footer: Rect; back: Rect | null; prev: Rect | null; next: Rect | null; confirm: Rect | null; cancel: Rect | null;
  scrollable: boolean; maxOffset: number;
}

export function computeAuxCardLayout(input: AuxCardInput, width: number): AuxCardLayout {
  const M = AUX_METRICS; const w = Math.max(220, width);
  const padX = M.cardPadX; const iconSize = M.cardIcon;
  const textX = padX + iconSize + M.cardIconGap;
  const textW = Math.max(120, w - textX - padX);
  const nameH = textBlockHeight(input.name, 'itemName', textW);
  let name: Rect; let meta: Rect; let topBottom: number = M.cardPadTop;
  const metaText = input.meta ?? '';
  const hasMeta = metaText.trim().length > 0;
  if (!hasMeta) {
    name = { x: textX, y: M.cardPadTop, width: textW, height: nameH };
    meta = { x: textX, y: M.cardPadTop + nameH, width: textW, height: 0 };
    topBottom = M.cardPadTop + nameH;
  } else {
    const nameWant = Math.ceil(measureTextWidth(input.name, AUX_TEXT_STYLES.itemName.fontSize)) + 6;
    const metaWant = Math.ceil(measureTextWidth(metaText, AUX_TEXT_STYLES.itemMeta.fontSize)) + 6;
    if (nameWant + M.textGap + metaWant <= textW) {
      const nameW = Math.min(Math.max(96, nameWant), textW - M.textGap - metaWant);
      const metaW = textW - M.textGap - nameW;
      const nh = textBlockHeight(input.name, 'itemName', nameW);
      const mh = textBlockHeight(metaText, 'itemMeta', metaW);
      name = { x: textX, y: M.cardPadTop, width: nameW, height: nh };
      meta = { x: textX + nameW + M.textGap, y: M.cardPadTop, width: metaW, height: mh };
      topBottom = M.cardPadTop + Math.max(nh, mh);
    } else {
      name = { x: textX, y: M.cardPadTop, width: textW, height: nameH };
      const mh = textBlockHeight(metaText, 'itemMeta', textW);
      meta = { x: textX, y: M.cardPadTop + nameH + 2, width: textW, height: mh };
      topBottom = M.cardPadTop + nameH + 2 + mh;
    }
  }
  const bodyText = input.body ?? ''; const stateText = input.state ?? '';
  const hasBody = bodyText.trim().length > 0; const hasState = stateText.trim().length > 0;
  let middleTop = topBottom + M.blockGap; let middleBottom = middleTop;
  let body: Rect = { x: textX, y: middleTop, width: textW, height: 0 };
  let state: Rect = { x: textX, y: middleTop, width: textW, height: 0 };
  const maxStateW = Math.min(260, Math.max(96, Math.floor(textW * 0.42)));
  if (hasBody && hasState) {
    const stateWant = Math.ceil(measureTextWidth(stateText, AUX_TEXT_STYLES.itemState.fontSize)) + 6;
    const stateW = Math.max(96, Math.min(stateWant, maxStateW));
    const bodyW = textW - M.textGap - stateW;
    if (stateWant <= stateW && bodyW >= 200) {
      const bh = textBlockHeight(bodyText, 'itemBody', bodyW);
      const sh = textBlockHeight(stateText, 'itemState', stateW);
      body = { x: textX, y: middleTop, width: bodyW, height: bh };
      state = { x: textX + bodyW + M.textGap, y: middleTop, width: stateW, height: sh };
      middleBottom = middleTop + Math.max(bh, sh);
    } else {
      const bh = textBlockHeight(bodyText, 'itemBody', textW);
      const sh = textBlockHeight(stateText, 'itemState', textW);
      body = { x: textX, y: middleTop, width: textW, height: bh };
      state = { x: textX, y: middleTop + bh + 2, width: textW, height: sh };
      middleBottom = middleTop + bh + 2 + sh;
    }
  } else if (hasBody) {
    const bh = textBlockHeight(bodyText, 'itemBody', textW);
    body = { x: textX, y: middleTop, width: textW, height: bh }; middleBottom = middleTop + bh;
  } else if (hasState) {
    const sh = textBlockHeight(stateText, 'itemState', textW);
    state = { x: textX, y: middleTop, width: textW, height: sh }; middleBottom = middleTop + sh;
  }
  let primary: Rect | null = null; let secondary: Rect | null = null; let actionBottom = middleBottom;
  const hasP = !!input.primaryPresent && String(input.primary ?? '').trim().length > 0;
  const hasS = !!input.secondaryPresent && String(input.secondary ?? '').trim().length > 0;
  if (hasP || hasS) {
    const actionTop = (hasBody || hasState ? middleBottom : topBottom) + M.actionGap;
    actionBottom = actionTop;
    if (hasP && hasS) {
      const pWant = Math.max(176, Math.ceil(measureTextWidth(input.primary, AUX_TEXT_STYLES.itemButton.fontSize)) + 54);
      const sWant = Math.max(112, Math.ceil(measureTextWidth(input.secondary, AUX_TEXT_STYLES.itemButton.fontSize)) + 54);
      if (pWant + M.cardGap + sWant <= textW) {
        const secW = Math.min(Math.floor(textW * 0.38), sWant);
        const priW = textW - M.cardGap - secW;
        const h = Math.max(buttonHeightFor(input.primary, 'itemButton', priW, M.primaryMin), buttonHeightFor(input.secondary, 'itemButton', secW, M.hitMin));
        primary = { x: textX, y: actionTop, width: priW, height: h };
        secondary = { x: textX + priW + M.cardGap, y: actionTop, width: secW, height: h };
        actionBottom = actionTop + h;
      } else {
        const ph = buttonHeightFor(input.primary, 'itemButton', textW, M.primaryMin);
        primary = { x: textX, y: actionTop, width: textW, height: ph };
        const sh = buttonHeightFor(input.secondary, 'itemButton', textW, M.hitMin);
        secondary = { x: textX, y: actionTop + ph + 10, width: textW, height: sh };
        actionBottom = actionTop + ph + 10 + sh;
      }
    } else if (hasP) {
      const ph = buttonHeightFor(input.primary, 'itemButton', textW, M.primaryMin);
      primary = { x: textX, y: actionTop, width: textW, height: ph }; actionBottom = actionTop + ph;
    } else {
      const sh = buttonHeightFor(input.secondary, 'itemButton', textW, M.hitMin);
      secondary = { x: textX, y: actionTop, width: textW, height: sh }; actionBottom = actionTop + sh;
    }
  }
  const height = Math.ceil(actionBottom + M.cardPadBottom);
  return { height, icon: { x: padX, y: M.cardPadTop, size: iconSize }, name, meta, body, state, primary, secondary,
    primaryEnabled: hasP && !!input.primaryEnabled, secondaryEnabled: hasS && !!input.secondaryEnabled };
}

export function computeAuxPanelLayout(input: AuxPanelInput): AuxPanelLayout {
  const M = AUX_METRICS; const vp = input.viewport;
  const W = vp.width; const H = vp.height;
  const safeTop = Math.max(0, Math.min(vp.safeTop || 0, H * 0.3));
  const safeBottom = Math.max(0, Math.min(vp.safeBottom || 0, H * 0.3));
  const outer = clamp(Math.round(W * 0.055), M.outerMin, M.outerMax);
  const contentX = (W - Math.min(W - outer * 2, 1320)) / 2;
  const contentW = Math.max(240, Math.min(W - outer * 2, 1320));
  const top = safeTop + M.topPad;
  const titleTextX = contentX + M.titleIcon + M.titleIconGap;
  const titleTextW = Math.max(120, contentW - M.titleIcon - M.titleIconGap);
  const titleH = Math.max(AUX_TEXT_STYLES.pageTitle.lineHeight + 4, textBlockHeight(input.title, 'pageTitle', titleTextW));
  const title: Rect = { x: titleTextX, y: top, width: titleTextW, height: titleH };
  const titleIcon: Rect = { x: contentX, y: top + Math.max(0, (titleH - M.titleIcon) / 2), width: M.titleIcon, height: M.titleIcon };
  let cursorY = top + titleH + M.titleGap;
  const summaryH = textBlockHeight(input.summary, 'summary', contentW);
  const summary: Rect = { x: contentX, y: cursorY, width: contentW, height: summaryH };
  cursorY += summaryH;
  const tabs: Rect[] = [];
  if (input.tabs.length) {
    cursorY += 10;
    const tabGap = M.tabGap; const twoW = (contentW - tabGap) / 2;
    const tabNeed = Math.max(...input.tabs.map(t => Math.ceil(measureTextWidth(t, AUX_TEXT_STYLES.tab.fontSize)) + M.tabPadX * 2 + 6));
    const cols = input.tabs.length > 1 && tabNeed <= twoW ? 2 : 1;
    const rows = Math.ceil(input.tabs.length / cols);
    const tabW = cols === 2 ? twoW : contentW;
    const tabTextW = Math.max(40, tabW - 16);
    const tabHeights = input.tabs.map(t => Math.max(M.tabHeight, textBlockHeight(t, 'tab', tabTextW) + 8));
    const rowHeights: number[] = [];
    for (let i = 0; i < input.tabs.length; i += 1) {
      const row = Math.floor(i / cols);
      rowHeights[row] = Math.max(rowHeights[row] ?? 0, tabHeights[i]);
    }
    let tabY = cursorY;
    for (let i = 0; i < input.tabs.length; i += 1) {
      const row = Math.floor(i / cols); const col = i % cols;
      if (col === 0 && row > 0) tabY += rowHeights[row - 1] + tabGap;
      tabs.push({ x: contentX + col * (tabW + tabGap), y: tabY, width: tabW, height: rowHeights[row] });
    }
    cursorY += rowHeights.reduce((sum, h) => sum + h, 0) + Math.max(0, rows - 1) * tabGap;
  }
  const headerBottom = cursorY + 6;
  const header: Rect = { x: contentX, y: top, width: contentW, height: headerBottom - top };
  const bottomLimit = H - safeBottom - M.bottomPad;
  const bodyTop = headerBottom + M.bodyGap;
  // Footer is built bottom-up so its real content height never lives inside a fixed fraction.
  const gap = M.rowGap;
  const A = input.active; const L = input.labels;
  const footerText = (t: string): string => String(t ?? '');
  const intrinsic = (text: string, min: number): number => Math.max(min, Math.ceil(measureTextWidth(text, AUX_TEXT_STYLES.footerButton.fontSize)) + 54);
  const backW = intrinsic(footerText(L.back || '返回'), 128);
  const cancelW = intrinsic(footerText(L.cancel || '取消'), 112);
  const confirmW = intrinsic(footerText(L.confirm), 176);
  const backOn = !!A.back; const cancelOn = !!A.cancel; const confirmOn = !!A.confirm;
  interface Row { keys: string[]; rects: Rect[]; height: number; }
  const actionRows: Row[] = [];
  const oneRow = (keys: string[], total: number): Row => {
    const h = 96; const y = 0; const rects: Rect[] = []; let x = contentX;
    for (const k of keys) {
      const isConfirm = k === 'confirm';
      let w = k === 'back' ? backW : k === 'cancel' ? cancelW : confirmW;
      if (isConfirm && total <= contentW) w = Math.max(w, contentW - (keys.length - 1) * gap - rects.reduce((s, r) => s + r.width, 0));
      rects.push({ x, y, width: w, height: h });
      x += w + gap;
    }
    return { keys, rects, height: h };
  };
  if (confirmOn) {
    const companion = (backOn ? backW : 0) + (cancelOn ? cancelW : 0) + (backOn && cancelOn ? gap : 0) + ((backOn || cancelOn) ? gap : 0);
    if (backOn || cancelOn) {
      if (confirmW + companion <= contentW) {
        const keys = [...(backOn ? ['back'] : []), ...(cancelOn ? ['cancel'] : []), 'confirm'];
        const total = keys.reduce((s, k) => s + (k === 'back' ? backW : k === 'cancel' ? cancelW : confirmW) + gap, -gap);
        actionRows.push(oneRow(keys, total));
      } else {
        actionRows.push({ keys: ['confirm'], rects: [{ x: contentX, y: 0, width: contentW, height: 96 }], height: 96 });
        actionRows.push(bottomCompanions(backOn, cancelOn, backW, cancelW, gap, contentX, contentW));
      }
    } else {
      actionRows.push({ keys: ['confirm'], rects: [{ x: contentX, y: 0, width: contentW, height: 96 }], height: 96 });
    }
  } else if (backOn || cancelOn) {
    actionRows.push(bottomCompanions(backOn, cancelOn, backW, cancelW, gap, contentX, contentW));
  }
  let rowBottom = bottomLimit;
  let actionTop = bottomLimit;
  for (let i = actionRows.length - 1; i >= 0; i -= 1) {
    const row = actionRows[i];
    row.rects = row.rects.map((r, j) => ({ x: r.x, y: rowBottom - row.height, width: r.width, height: row.height }));
    actionTop = rowBottom - row.height;
    rowBottom = actionTop - gap;
  }
  if (actionRows.length) actionTop = Math.min(...actionRows.flatMap(r => r.rects.map(x => x.y)));
  let confirm: Rect | null = null; let cancel: Rect | null = null; let back: Rect | null = null;
  for (const row of actionRows) row.rects.forEach((r, j) => {
    const k = row.keys[j]; if (k === 'confirm') confirm = r; else if (k === 'cancel') cancel = r; else if (k === 'back') back = r;
  });
  const pagerOn = !!(A.prev || A.next);
  let prev: Rect | null = null; let next: Rect | null = null; let footerTop = actionRows.length ? actionTop : bottomLimit;
  if (pagerOn) {
    const pagerY = footerTop - M.footerGap - M.pagerHeight;
    const pagerW = (contentW - M.cardGap) / 2;
    prev = A.prev ? { x: contentX, y: pagerY, width: pagerW, height: M.pagerHeight } : null;
    next = A.next ? { x: contentX + pagerW + M.cardGap, y: pagerY, width: pagerW, height: M.pagerHeight } : null;
    footerTop = pagerY;
  }
  const footer: Rect = { x: contentX, y: footerTop, width: contentW, height: Math.max(0, bottomLimit - footerTop) };
  const bodyBottom = footerTop - M.bodyGap;
  const bodyH = Math.max(0, bodyBottom - bodyTop);
  const body: Rect = { x: contentX, y: bodyTop, width: contentW, height: bodyH };
  const columns = responsiveColumns(body.width, { preferred: 3, minCardWidth: 340, gap: 16 });
  const colW = (body.width - 16 * (columns - 1)) / columns;
  const cards: AuxCardLayout[] = input.items.map(it => computeAuxCardLayout(it, colW));
  const items: Rect[] = new Array(cards.length);
  let rowTop = 0;
  for (let i = 0; i < cards.length; i += columns) {
    const rowCards = cards.slice(i, i + columns);
    const rowH = Math.max(0, ...rowCards.map(c => c.height));
    rowCards.forEach((card, j) => {
      const col = j;
      items[i + j] = { x: col * (colW + 16), y: rowTop, width: colW, height: card.height };
    });
    rowTop += rowH + 12;
  }
  if (cards.length) rowTop -= 12;
  const contentH = Math.max(body.height, rowTop + 8);
  const maxOffset = Math.max(0, contentH - body.height);
  return {
    header, title, titleIcon, summary, tabs, body,
    listViewport: body, listContent: { width: body.width, height: contentH }, items, cards,
    footer, back, confirm, cancel, prev, next,
    scrollable: maxOffset > 0.5, maxOffset,
  };
}

function bottomCompanions(backOn: boolean, cancelOn: boolean, backW: number, cancelW: number, gap: number, x: number, width: number): { keys: string[]; rects: Rect[]; height: number } {
  const cx = x; let keys: string[] = []; let rects: Rect[] = [];
  if (backOn && cancelOn) {
    const cw = Math.max(112, Math.min(cancelW, Math.floor(width * 0.3)));
    keys = ['back', 'cancel'];
    rects = [ { x: cx, y: 0, width: width - gap - cw, height: 88 }, { x: cx + width - cw, y: 0, width: cw, height: 88 } ];
  } else if (backOn) {
    keys = ['back']; rects = [ { x: cx, y: 0, width: width, height: 88 } ];
  } else {
    keys = ['cancel']; rects = [ { x: cx, y: 0, width: Math.min(width, Math.max(112, cancelW)), height: 88 } ];
  }
  return { keys, rects, height: 88 };
}

export interface AuxModalInput {
  viewport: AuxLayoutViewport; title: string; body: string; primary: string; secondary: string;
  primaryPresent: boolean; secondaryPresent: boolean;
  primaryEnabled: boolean; secondaryEnabled: boolean;
}
export interface AuxModalLayout {
  dialog: Rect; title: Rect; titleIcon: Rect; bodyViewport: Rect; bodyContent: { width: number; height: number }; bodyText: Rect;
  primary: Rect | null; secondary: Rect | null; scrollable: boolean; maxOffset: number;
  primaryEnabled: boolean; secondaryEnabled: boolean;
}

export function computeAuxModalLayout(input: AuxModalInput): AuxModalLayout {
  const M = AUX_METRICS; const vp = input.viewport;
  const W = vp.width; const H = vp.height;
  const safeTop = Math.max(0, Math.min(vp.safeTop || 0, H * 0.3));
  const safeBottom = Math.max(0, Math.min(vp.safeBottom || 0, H * 0.3));
  const dialogW = Math.max(240, Math.min(640, W - M.modalOuter * 2));
  const padX = Math.min(M.modalPad, Math.max(12, dialogW * 0.06));
  const innerW = dialogW - padX * 2;
  const titleTextX = padX + M.titleIcon + M.titleIconGap; const titleTextW = innerW - M.titleIcon - M.titleIconGap;
  const titleH = textBlockHeight(input.title, 'modalTitle', titleTextW);
  const bodyH = textBlockHeight(input.body, 'modalBody', innerW);
  const hasP = !!input.primaryPresent && String(input.primary ?? '').trim().length > 0;
  const hasS = !!input.secondaryPresent && String(input.secondary ?? '').trim().length > 0;
  const pH = hasP ? buttonHeightFor(input.primary, 'modalButton', innerW, M.primaryMin) : 0;
  const sH = hasS ? buttonHeightFor(input.secondary, 'modalButton', innerW, M.hitMin) : 0;
  const buttonsH = pH + sH + (hasP && hasS ? M.modalGap : 0);
  const fixed = M.modalTopPad + titleH + M.modalGap + M.modalGap + buttonsH + M.modalBottomPad;
  const maxH = Math.max(240, H - safeTop - safeBottom - 24);
  const desired = fixed + bodyH;
  const dialogH = Math.min(maxH, desired);
  const dialogY = safeTop + 12 + (maxH - dialogH) / 2;
  const dialogX = (W - dialogW) / 2;
  const dialog: Rect = { x: dialogX, y: dialogY, width: dialogW, height: dialogH };
  const bodyViewportH = Math.max(48, dialogH - fixed);
  const bodyViewport: Rect = { x: dialogX + padX, y: dialogY + M.modalTopPad + titleH + M.modalGap, width: innerW, height: bodyViewportH };
  const contentH = Math.max(bodyH, bodyViewportH);
  const bodyContent = { width: innerW, height: contentH };
  const bodyText: Rect = { x: 0, y: 0, width: innerW, height: bodyH };
  const title: Rect = { x: dialogX + titleTextX, y: dialogY + M.modalTopPad, width: titleTextW, height: titleH };
  const titleIcon: Rect = { x: dialogX + padX, y: dialogY + M.modalTopPad + Math.max(0, (titleH - M.titleIcon) / 2), width: M.titleIcon, height: M.titleIcon };
  let cursor = bodyViewport.y + bodyViewport.height + M.modalGap;
  let primary: Rect | null = null; let secondary: Rect | null = null;
  if (hasP) { primary = { x: dialogX + padX, y: cursor, width: innerW, height: pH }; cursor += pH + (hasS ? M.modalGap : 0); }
  if (hasS) { secondary = { x: dialogX + padX, y: cursor, width: innerW, height: sH }; cursor += sH; }
  return { dialog, title, titleIcon, bodyViewport, bodyContent, bodyText, primary, secondary,
    primaryEnabled: hasP && !!input.primaryEnabled, secondaryEnabled: hasS && !!input.secondaryEnabled,
    scrollable: bodyH > bodyViewportH + 0.5, maxOffset: Math.max(0, bodyH - bodyViewportH) };
}
