/** Semantic visual tokens for skin SKIN01 (docs/12/13/20). No content IDs and no rule values live here. */
export interface ThemeColors {
  readonly bg: string; readonly bgDeep: string; readonly backdropTop: string; readonly backdropMid: string; readonly backdropBottom: string;
  readonly panel: string; readonly panelRaised: string; readonly panelEdge: string; readonly panelShadow: string;
  readonly slot: string; readonly slotEdge: string; readonly surface: string;
  readonly text: string; readonly textMuted: string; readonly textDark: string; readonly sub: string;
  readonly gold: string; readonly warm: string; readonly amber: string; readonly ember: string; readonly cinnabar: string;
  readonly danger: string; readonly dangerSoft: string; readonly success: string; readonly heal: string; readonly warning: string; readonly info: string;
  readonly white: string; readonly black: string; readonly scrim: string;
  readonly shadow: string; readonly dust: string; readonly paper: string; readonly spirit: string; readonly rain: string;
  readonly telegraphFill: string; readonly telegraphEdge: string; readonly telegraphDanger: string; readonly telegraphDangerEdge: string;
  readonly hpFill: string; readonly hpTrack: string; readonly xpFill: string; readonly xpTrack: string;
  readonly buttonFill: string; readonly buttonEdge: string; readonly buttonText: string; readonly disabled: string; readonly focus: string;
  readonly damage: string; readonly damageStroke: string; readonly silentUi: string;
}
export interface ThemeSizes { readonly radiusSm: number; readonly radiusMd: number; readonly radiusLg: number; readonly border: number; readonly fontXs: number; readonly fontSm: number; readonly fontMd: number; readonly fontLg: number; readonly fontXl: number }
export interface ThemeTokens { readonly id: string; readonly colors: ThemeColors; readonly fontFamily: string; readonly sizes: ThemeSizes }

export const SKIN01: ThemeTokens = Object.freeze({
  id: 'SKIN01',
  fontFamily: "'Noto Sans SC','Microsoft YaHei','PingFang SC',sans-serif",
  sizes: Object.freeze({ radiusSm: 8, radiusMd: 16, radiusLg: 24, border: 2, fontXs: 18, fontSm: 22, fontMd: 28, fontLg: 36, fontXl: 46 }),
  colors: Object.freeze({
    bg: '#10161C', bgDeep: '#0B1015', backdropTop: '#0C1219', backdropMid: '#121B23', backdropBottom: '#1B1612',
    panel: '#172026', panelRaised: '#202C34', panelEdge: '#6B4A2F', panelShadow: '#070B0F',
    slot: '#111A20', slotEdge: '#3D4B55', surface: '#EFE5D2',
    text: '#F8F0DE', textMuted: '#B9C2C7', textDark: '#231F1A', sub: '#CBD0D2',
    gold: '#C99645', warm: '#E6A845', amber: '#F2C14E', ember: '#D66A2C', cinnabar: '#B94B3A',
    danger: '#E2564A', dangerSoft: 'rgba(226,86,74,0.34)', success: '#6FA88A', heal: '#8FD8B0', warning: '#E6A845', info: '#7FB6D9',
    white: '#FFFFFF', black: '#000000', scrim: 'rgba(6,10,14,0.60)',
    shadow: 'rgba(4,7,10,0.46)', dust: '#CDB79A', paper: '#F1E7D2', spirit: '#BFE9EE', rain: '#A9C7D9',
    telegraphFill: 'rgba(230,168,69,0.22)', telegraphEdge: 'rgba(242,193,78,0.92)', telegraphDanger: 'rgba(226,86,74,0.26)', telegraphDangerEdge: 'rgba(255,138,116,0.96)',
    hpFill: '#D6564A', hpTrack: 'rgba(9,13,17,0.82)', xpFill: '#E6A845', xpTrack: 'rgba(9,13,17,0.82)',
    buttonFill: '#24323B', buttonEdge: '#C99645', buttonText: '#F8F0DE', disabled: '#5A646B', focus: '#F2C14E',
    damage: '#FFF1CF', damageStroke: '#1A1210', silentUi: 'rgba(0,0,0,0)',
  }),
});

export function hexToRgba(hex: string, alpha: number): string {
  const a = clampUnit(alpha);
  if (hex.startsWith('rgba(') || hex.startsWith('rgb(')) return hex;
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
  const n = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return hex;
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (Math.round(a * 1000) / 1000) + ')';
}
function clampUnit(v: number): number { return v < 0 ? 0 : v > 1 ? 1 : v; }
