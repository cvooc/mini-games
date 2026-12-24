/** Pure display-only feedback policies shared by the native controller and unit tests. */

export interface NativeButtonPalette { fillR: number; fillG: number; fillB: number; fillA: number; strokeA: number; }

/** Interactive buttons use the theme palette; disabled buttons are visibly muted, not just non-clickable. */
export function nativeButtonPalette(accent: boolean, interactable: boolean): NativeButtonPalette {
  if (!interactable) return accent ? { fillR: 92, fillG: 62, fillB: 48, fillA: 255, strokeA: 16 } : { fillR: 29, fillG: 39, fillB: 51, fillA: 255, strokeA: 16 };
  return accent ? { fillR: 178, fillG: 86, fillB: 42, fillA: 255, strokeA: 34 } : { fillR: 46, fillG: 62, fillB: 80, fillA: 255, strokeA: 34 };
}

const PUBLIC_ANNOUNCEMENTS: ReadonlyMap<string, string> = new Map([
  ['DEAD', '你已倒下'],
  ['STAGE CLEAR', '试炼完成'],
  ['RUN FAILED', '挑战失败'],
  ['Hidden interactable discovered', '发现隐藏交互物'],
]);

/** Translate known engine tokens; hide untranslated ASCII tokens rather than leaking debug text. */
export function nativeAnnouncementText(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return '';
  const known = PUBLIC_ANNOUNCEMENTS.get(text);
  if (known !== undefined) return known;
  return /^[\x00-\x7F]+$/.test(text) ? '' : text;
}

/** Storage errors can contain adapter prefixes and injected diagnostics; never render those to players. */
export function friendlyStorageFailureNotice(_detail?: unknown): string {
  return '本机存档暂时无法写入，请检查可用存储空间后重试。';
}
