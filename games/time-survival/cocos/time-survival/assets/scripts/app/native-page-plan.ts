/** Pure text measurement, button/icon slots and content-driven mobile layout geometry. No cc/DOM imports. */
import { wrapStableText } from './native-text-wrap';
export interface PlanRect { x: number; y: number; w: number; h: number }
export interface TextBlock { text: string; lines: string[]; width: number; height: number; fontSize: number; lineHeight: number }
export const PAGE_MARGIN = 32;
export const MIN_TOUCH = 88;
export const PRIMARY_TOUCH = 96;
export const ICON_SLOT = 32;

export function isWideCodePoint(cp: number): boolean {
  return cp >= 0x2e80 || (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x1f300 && cp <= 0x1faff);
}
export function glyphWidth(ch: string, fontSize: number): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (isWideCodePoint(cp)) return fontSize;
  if (ch === ' ') return fontSize * 0.34;
  if (/[ilI1.,:;!'|]/.test(ch)) return fontSize * 0.34;
  if (/[MW@]/.test(ch)) return fontSize * 0.9;
  return fontSize * 0.58;
}
export function textWidth(text: string, fontSize: number): number {
  let w = 0; for (const ch of text) w += glyphWidth(ch, fontSize); return w;
}
/** Explicit line breaking without truncation; preserves authored newlines and long unbroken runs. */
export function wrapNativeText(text: string, maxWidth: number, fontSize: number): string[] {
  return wrapStableText(String(text ?? ''), fontSize, maxWidth, (cp, fs) => glyphWidth(String.fromCodePoint(cp), fs));
}
export function measureNativeText(text: string, maxWidth: number, fontSize: number, lineHeight: number): TextBlock {
  const lines = wrapNativeText(text, maxWidth, fontSize);
  return { text: lines.join('\n'), lines, width: Math.max(...lines.map((l) => textWidth(l, fontSize)), 0), height: lines.length * lineHeight + 4, fontSize, lineHeight };
}
export interface ButtonPlan { height: number; label: PlanRect; icon: PlanRect; fontSize: number; lineHeight: number; lines: string[] }
/** Button copy may shrink only to the mobile readable floor (28px) when that keeps every authored line/phrase whole; otherwise it wraps at the original size and the button grows vertically. */
export const BUTTON_MIN_FONT_SIZE = 28;
export function planButton(text: string, w: number, minHeight: number, fontSize = 30, lineHeight = 40, padX = 12, padY = 12): ButtonPlan {
  const iconSize = ICON_SLOT; const iconX = 20;
  const left = iconX + iconSize + 8; const labelW = Math.max(40, w - left - padX);
  const raw = String(text ?? ''); const paragraphs = raw.split(/\r?\n/).filter((p) => p.length > 0);
  let chosen = fontSize;
  if (paragraphs.length > 1 || textWidth(raw, fontSize) > labelW) {
    for (let fs = Math.floor(fontSize); fs >= BUTTON_MIN_FONT_SIZE; fs -= 1) {
      const fits = paragraphs.every((p) => {
        const block = measureNativeText(p, labelW, fs, lineHeight);
        return block.lines.length === 1 && block.width <= labelW + 0.01;
      });
      if (fits) { chosen = fs; break; }
    }
  }
  const block = measureNativeText(raw, labelW, chosen, lineHeight);
  const h = Math.max(minHeight, block.height + padY * 2);
  return { height: Math.round(h), label: { x: left, y: Math.round((h - block.height) / 2), w: labelW, h: block.height }, icon: { x: iconX, y: Math.round((h - iconSize) / 2), w: iconSize, h: iconSize }, fontSize: chosen, lineHeight, lines: block.lines };
}
export interface UpgradeCardInput { width: number; title: string; tag: string; level: string; description: string; value?: string; minHeight?: number }
export interface UpgradeCardPlan { width: number; height: number; slots: Record<'icon' | 'title' | 'tag' | 'level' | 'value' | 'description' | 'action', PlanRect> }
/** Independently measured title/tag/level/value/description slots; icon strip is never shared with text. */
export function planUpgradeCard(c: UpgradeCardInput): UpgradeCardPlan {
  const width = Math.max(280, c.width); const padTop = 14; const padBottom = 16; const iconX = 20;
  const textX = iconX + ICON_SLOT + 14; const textW = Math.max(120, width - textX - 20);
  const title = measureNativeText(c.title, textW, 34, 44);
  const tag = measureNativeText(c.tag, textW, 28, 38);
  const level = measureNativeText(c.level, textW, 28, 38);
  const value = measureNativeText(c.value ?? '', textW, 26, 36);
  const desc = measureNativeText(c.description, textW, 28, 38);
  let y = padTop; const titleR = { x: textX, y, w: textW, h: title.height }; y += title.height + 2;
  const tagR = { x: textX, y, w: textW, h: tag.height }; y += tag.height + 2;
  const levelR = { x: textX, y, w: textW, h: level.height }; y += level.height + 2;
  const valueR = { x: textX, y, w: textW, h: c.value ? value.height : 0 }; y += c.value ? value.height + 2 : 0;
  const descR = { x: textX, y, w: textW, h: desc.height }; y += desc.height + padBottom;
  const height = Math.max(c.minHeight ?? 0, y);
  const slots = {
    icon: { x: iconX, y: Math.round((height - ICON_SLOT) / 2), w: ICON_SLOT, h: ICON_SLOT },
    title: titleR, tag: tagR, level: levelR, value: valueR, description: descR,
    action: { x: 0, y: 0, w: width, h: height },
  };
  return { width, height, slots };
}
export function rectsOverlap(a: PlanRect, b: PlanRect, tolerance = 0.01): boolean {
  return a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 && a.x < b.x + b.w - tolerance && a.x + a.w > b.x + tolerance && a.y < b.y + b.h - tolerance && a.y + a.h > b.y + tolerance;
}

/** Accessible HUD scrim geometry: starts at the safe top, ends below the last measured HUD row. */
export interface HudBackdropPlan { x: number; y: number; width: number; height: number; contentBottom: number; safeTop: number; safeBottom: number }
export const HUD_BACKDROP_PADDING_BOTTOM = 14;
export const HUD_BACKDROP_ALPHA = 230;
/**
 * Pure backdrop solver. `contentBottom` is the measured logical bottom of the active HUD children,
 * so wrapped slot text, announcement rows and safe-area/toast reserve all move the scrim end with them.
 */
export function planHudBackdrop(screenWidth: number, screenHeight: number, safeTop: number, safeBottom: number, contentBottom: number, paddingBottom = HUD_BACKDROP_PADDING_BOTTOM): HudBackdropPlan {
  const W = Number.isFinite(Number(screenWidth)) ? Math.max(0, Number(screenWidth)) : 0;
  const H = Number.isFinite(Number(screenHeight)) ? Math.max(0, Number(screenHeight)) : 0;
  const top = Math.min(H, Math.max(0, Number.isFinite(Number(safeTop)) ? Number(safeTop) : 0));
  const bottomInset = Math.min(H - top, Math.max(0, Number.isFinite(Number(safeBottom)) ? Number(safeBottom) : 0));
  const limit = Math.max(top, H - bottomInset);
  const measured = Number.isFinite(Number(contentBottom)) ? Math.max(0, Number(contentBottom)) : top;
  const pad = Number.isFinite(Number(paddingBottom)) ? Math.max(0, Number(paddingBottom)) : HUD_BACKDROP_PADDING_BOTTOM;
  const bottom = Math.min(limit, Math.max(top, measured + pad));
  return { x: 0, y: top, width: W, height: Math.max(0, bottom - top), contentBottom: measured, safeTop: top, safeBottom: bottomInset };
}

/** HUD slot presentation: frame ids are the runtime atlas keys, never design-time row ids. */
export const HUD_WEAPON_SLOTS = 5;
export const HUD_PASSIVE_SLOTS = 4;
const WEAPON_FRAMES: Record<string, string> = {
  W01: 'weapon_w01_lantern', W02: 'weapon_w02_coin_dart', W03: 'weapon_w03_soul_bell', W04: 'weapon_w04_peach_sword',
  W05: 'weapon_w05_censer', W06: 'weapon_w06_paper_crane', W07: 'weapon_w07_ink_ward', W08: 'weapon_w08_firecracker',
  W09: 'weapon_w09_flying_sword', W10: 'weapon_w10a_machine_gun', W10A: 'weapon_w10a_machine_gun', W10B: 'weapon_w10b_flying_needle',
  W11: 'weapon_w11_shotgun', W12: 'weapon_w12_sniper', W13: 'weapon_w13_cannon', W14: 'weapon_w14_laser_gun',
  W15: 'weapon_w15_hook_spear', W16: 'weapon_w16_machine_turret', W17: 'weapon_w17_rocket_launcher',
  WE01: 'weapon_we01_everlantern', WE02: 'weapon_we02_thousand_coin_rain', WE03: 'weapon_we03_dustless_bell', WE04: 'weapon_we04_night_breaker',
  WE05: 'weapon_we05_ten_mile_incense', WE06: 'weapon_we06_crane_return', WE07: 'weapon_we07_ink_sea', WE08: 'weapon_we08_thunder_fire',
  WE09: 'weapon_we09_myriad_sword_tenet', WE10: 'weapon_we10a_bullet_storm', WE10A: 'weapon_we10a_bullet_storm', WE10B: 'weapon_we10b_pear_needle_rain',
  WE11: 'weapon_we11_storm_shotgun', WE12: 'weapon_we12_star_piercer', WE13: 'weapon_we13_repeating_cannon', WE14: 'weapon_we14_light_wheel',
  WE15: 'weapon_we15_chain_traction', WE16: 'weapon_we16_heavy_turret', WE17: 'weapon_we17_saturation_strike',
};
const PASSIVE_FRAMES: Record<string, string> = {
  P01: 'passive_p01_candle_wick', P02: 'passive_p02_wind_chime', P03: 'passive_p03_tuning_mallet', P04: 'passive_p04_cinnabar',
  P05: 'passive_p05_long_incense', P06: 'passive_p06_paper_fuse', P07: 'passive_p07_inkstone', P08: 'passive_p08_oil_pot',
};
export const HUD_WEAPON_SLOT_FRAME = 'ui_weapon_slot';
export const HUD_PASSIVE_SLOT_FRAME = 'ui_passive_slot';
export function hudWeaponFrame(id: unknown): string { const key = String(id ?? '').trim().toUpperCase(); return WEAPON_FRAMES[key] ?? HUD_WEAPON_SLOT_FRAME; }
export function hudPassiveFrame(id: unknown): string { const key = String(id ?? '').trim().toUpperCase(); return PASSIVE_FRAMES[key] ?? HUD_PASSIVE_SLOT_FRAME; }
export interface HudSlotInput { id?: unknown; level?: unknown }
export interface HudSlotView { index: number; empty: boolean; text: string; iconFrame: string }
export function buildHudSlotViews(kind: 'weapon' | 'passive', items: HudSlotInput[] | null | undefined, count: number, nameOf: (id: string, level: number) => string): HudSlotView[] {
  const list = Array.isArray(items) ? items : []; const out: HudSlotView[] = [];
  for (let index = 0; index < count; index += 1) {
    const item = list[index]; const id = String(item?.id ?? '').trim(); const level = Number(item?.level ?? 0);
    if (!id) { out.push({ index, empty: true, text: '空槽', iconFrame: kind === 'weapon' ? HUD_WEAPON_SLOT_FRAME : HUD_PASSIVE_SLOT_FRAME }); continue; }
    const label = String(nameOf(id, level) ?? id) + (Number.isFinite(level) && level > 0 ? ' Lv.' + level : '');
    out.push({ index, empty: false, text: label, iconFrame: kind === 'weapon' ? hudWeaponFrame(id) : hudPassiveFrame(id) });
  }
  return out;
}
