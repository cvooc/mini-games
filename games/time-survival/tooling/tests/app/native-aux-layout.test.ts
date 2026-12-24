import { describe, expect, it } from 'vitest';
import { computeNativeViewport } from '../../../cocos/time-survival/assets/scripts/app/native-layout';
import {
  AUX_METRICS, AUX_TEXT_STYLES, auxLabelStyleProps, buttonHeightFor, computeAuxCardLayout,
  computeAuxModalLayout, computeAuxPanelLayout, measureTextWidth, textBlockHeight, wrapTextLines,
  type AuxCardInput, type AuxCardLayout, type AuxLayoutViewport, type AuxModalInput,
  type AuxModalLayout, type AuxPanelInput, type AuxPanelLayout, type AuxTextRole,
} from '../../../cocos/time-survival/assets/scripts/app/native-aux-layout';

type Box = { x: number; y: number; width: number; height: number };
interface Phone { name: string; w: number; h: number; dpr: number; safe: { top: number; bottom: number } }
const PHONES: Phone[] = [
  { name: '360x740', w: 360, h: 740, dpr: 2, safe: { top: 24, bottom: 16 } },
  { name: '390x844', w: 390, h: 844, dpr: 3, safe: { top: 47, bottom: 34 } },
  { name: '430x932', w: 430, h: 932, dpr: 3, safe: { top: 59, bottom: 34 } },
];
const EPS = 0.05;
function ok(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function near(a: number, b: number): boolean { return Math.abs(a - b) <= EPS; }
function viewportOf(p: Phone): AuxLayoutViewport {
  const v = computeNativeViewport(p.w, p.h, p.dpr, p.safe);
  return { width: v.width, height: v.height, safeTop: v.safeTop, safeBottom: v.safeBottom };
}
function safeBox(v: AuxLayoutViewport): Box {
  return { x: 0, y: v.safeTop, width: v.width, height: v.height - v.safeTop - v.safeBottom };
}
function inside(r: Box, outer: Box, what: string): void {
  ok(r.width > 0 && r.height > 0, what + ' has positive size');
  ok(r.x >= outer.x - EPS && r.y >= outer.y - EPS, what + ' starts inside its slot');
  ok(r.x + r.width <= outer.x + outer.width + EPS && r.y + r.height <= outer.y + outer.height + EPS, what + ' ends inside its slot');
}
function overlaps(a: Box, b: Box): boolean {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > EPS && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > EPS;
}
function noOverlap(all: { name: string; r: Box }[]): void {
  const list = all.filter(e => e.r.width > 0 && e.r.height > 0);
  for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
    ok(!overlaps(list[i].r, list[j].r), list[i].name + ' overlaps ' + list[j].name);
  }
}
function buttonLabelFits(text: string, role: AuxTextRole, button: Box): void {
  const s = AUX_TEXT_STYLES[role];
  const lines = wrapTextLines(text, s.fontSize, Math.max(20, button.width - 24)).length;
  ok(lines * s.lineHeight + 4 <= button.height - 12 + EPS, text + ' fits button label slot');
}

const CARD_LONG: AuxCardInput = {
  name: '额外灯火与余烬增益强化',
  meta: 'L2/6 · 已启用 · 本地进度',
  body: '当前：灯火伤害 +12% | 下级：160 金币 · 灯火伤害 +18% | 第 2 阶 · 开 · 公告与加成在下一局生效',
  state: '金币差额 80',
  primary: '购买 L3 · 160 金币',
  secondary: '关闭或重置强化',
  primaryPresent: true, secondaryPresent: true, primaryEnabled: true, secondaryEnabled: true,
};
function checkCard(card: AuxCardLayout, width: number, what: string): void {
  const whole: Box = { x: 0, y: 0, width, height: card.height };
  inside(whole, { x: -EPS, y: -EPS, width: width + EPS * 2, height: card.height + EPS * 2 }, what);
  const icon: Box = { x: card.icon.x, y: card.icon.y, width: card.icon.size, height: card.icon.size };
  ok(card.icon.size === 48, what + ' keeps the 48px icon slot');
  inside(icon, whole, what + ' icon');
  const fields: { name: string; r: Box }[] = [
    { name: 'icon', r: icon }, { name: 'name', r: card.name }, { name: 'meta', r: card.meta },
    { name: 'body', r: card.body }, { name: 'state', r: card.state },
  ];
  if (card.primary) fields.push({ name: 'primary', r: card.primary });
  if (card.secondary) fields.push({ name: 'secondary', r: card.secondary });
  for (const field of fields) inside(field.r, whole, what + ' ' + field.name);
  noOverlap(fields);
  if (card.primary) {
    ok(card.primary.height >= 96, what + ' primary stays >=96px');
    ok(card.primary.width >= 88, what + ' primary width >=88');
    buttonLabelFits(CARD_LONG.primary, 'itemButton', card.primary);
  }
  if (card.secondary) {
    ok(card.secondary.height >= 88, what + ' secondary stays >=88px');
    ok(card.secondary.width >= 88, what + ' secondary width >=88');
    buttonLabelFits(CARD_LONG.secondary, 'itemButton', card.secondary);
  }
}

function modalInput(v: AuxLayoutViewport, over: Partial<AuxModalInput> = {}): AuxModalInput {
  return {
    viewport: v, title: '确认使用每日额外金币',
    body: Array.from({ length: 24 }, (_, i) => '第 ' + (i + 1) + ' 条说明：本局生效，离线与不观看广告都不会扣减已有奖励。').join('\n'),
    primary: '每日额外金币（开发模拟）', secondary: '取消',
    primaryPresent: true, secondaryPresent: true, primaryEnabled: true, secondaryEnabled: true,
    ...over,
  };
}
function checkModal(plan: AuxModalLayout, v: AuxLayoutViewport, input: AuxModalInput, what: string): void {
  const safe = safeBox(v); const dialog = plan.dialog; inside(dialog, safe, what + ' dialog');
  const titleSlot: Box = { x: dialog.x, y: dialog.y, width: dialog.width, height: plan.bodyViewport.y - dialog.y };
  for (const x of [plan.title, plan.titleIcon]) inside(x, titleSlot, what + ' title slot');
  noOverlap([{ name: 'title', r: plan.title }, { name: 'title icon', r: plan.titleIcon }]);
  ok(plan.titleIcon.width === 48 && plan.titleIcon.height === 48, what + ' title icon stays 48px');
  inside(plan.bodyViewport, dialog, what + ' body viewport');
  noOverlap([{ name: 'title', r: plan.title }, { name: 'title icon', r: plan.titleIcon }, { name: 'body', r: plan.bodyViewport }]);
  ok(plan.bodyContent.width === plan.bodyViewport.width, what + ' body content shares viewport width');
  ok(plan.bodyContent.height + EPS >= plan.bodyViewport.height, what + ' content covers viewport');
  inside(plan.bodyText, { x: 0, y: 0, width: plan.bodyContent.width, height: plan.bodyContent.height + 1920 }, what + ' body text');
  const expectedContent = Math.max(textBlockHeight(input.body, 'modalBody', plan.bodyContent.width), plan.bodyViewport.height);
  expect(plan.bodyContent.height).toBeCloseTo(expectedContent, 3);
  expect(plan.maxOffset).toBeCloseTo(Math.max(0, plan.bodyContent.height - plan.bodyViewport.height), 3);
  expect(plan.scrollable).toBe(plan.maxOffset > 0.5);
  const buttons: { name: string; r: Box; text: string }[] = [];
  if (plan.primary) buttons.push({ name: 'primary', r: plan.primary, text: input.primary });
  if (plan.secondary) buttons.push({ name: 'secondary', r: plan.secondary, text: input.secondary });
  for (const b of buttons) {
    inside(b.r, dialog, what + ' ' + b.name);
    ok(b.r.y >= plan.bodyViewport.y + plan.bodyViewport.height - EPS, what + ' buttons below body');
    ok(b.r.width >= 88, what + ' button width');
    ok(b.r.height >= (b.name === 'primary' ? 96 : 88), what + ' button height');
    buttonLabelFits(b.text, 'modalButton', b.r);
  }
  noOverlap([{ name: 'body', r: plan.bodyViewport }, ...buttons.map(b => ({ name: b.name, r: b.r }))]);
}

describe('aux text measurement', () => {
  it('gives every auxiliary role wrapped/clamped label props without shrinking body copy below 24px', () => {
    const roles = Object.keys(AUX_TEXT_STYLES) as AuxTextRole[];
    expect(roles).toHaveLength(13);
    for (const role of roles) {
      const props = auxLabelStyleProps(role);
      expect(props.overflow, role).toBe(1);
      expect(props.fontSize, role).toBeGreaterThanOrEqual(24);
      expect(props.lineHeight, role).toBeGreaterThanOrEqual(props.fontSize);
      expect(props.enableWrapText, role).toBe(AUX_TEXT_STYLES[role].wrap);
      expect(props.horizontalAlign, role).toBeGreaterThanOrEqual(0);
      expect(props.verticalAlign, role).toBeGreaterThanOrEqual(0);
    }
  });
  it('trims soft-wrap boundary spaces without dropping words or CJK text', () => {
    const wrapped = wrapTextLines('aaaa bbbb cccc', 30, 170);
    expect(wrapped).toEqual(['aaaa bbbb', 'cccc']);
    const mixed = wrapTextLines('  灯火伤害 +12%   下一局生效   end  ', 26, 170);
    expect(mixed.length).toBeGreaterThan(1);
    for (const line of mixed) {
      expect(line).toBe(line.replace(/^[ \t]+|[ \t]+$/g, ''));
      expect(measureTextWidth(line, 26)).toBeLessThanOrEqual(170.01);
    }
    expect(mixed.join(' ').replace(/\s+/g, '')).toContain('下一局生效');
    expect(wrapTextLines('第一行\n\n第二行', 24, 500)).toEqual(['第一行', '', '第二行']);
  });
  it('grows text slots and buttons from measured line count', () => {
    const short = textBlockHeight('短', 'itemBody', 540);
    const long = textBlockHeight(CARD_LONG.body, 'itemBody', 540);
    expect(long).toBeGreaterThan(short);
    expect(long).toBeGreaterThan(36);
    const one = buttonHeightFor('关闭', 'itemButton', 200, 88);
    const many = buttonHeightFor(Array(22).fill('关闭或重置强化').join('，'), 'itemButton', 120, 88);
    expect(one).toBe(88);
    expect(many).toBeGreaterThan(88);
  });
});

describe('aux card layout', () => {
  it.each(PHONES)('keeps every long field clear of the icon and other fields on $name', (phone) => {
    const vp = viewportOf(phone);
    const cardWidth = vp.width - 64;
    const card = computeAuxCardLayout(CARD_LONG, cardWidth);
    checkCard(card, cardWidth, phone.name);
    expect(card.name.y + card.name.height <= card.body.y).toBe(true);
    expect(card.primary).not.toBeNull();
    expect(card.secondary).not.toBeNull();
  });
  it('lays out disabled actions exactly like enabled actions and only flips their flags', () => {
    const a = computeAuxCardLayout(CARD_LONG, 640);
    const b = computeAuxCardLayout({ ...CARD_LONG, primaryEnabled: false, secondaryEnabled: false }, 640);
    expect(b.height).toBe(a.height);
    expect(b.primary).toEqual(a.primary);
    expect(b.secondary).toEqual(a.secondary);
    expect(a.primaryEnabled).toBe(true);
    expect(b.primaryEnabled).toBe(false);
    expect(b.secondaryEnabled).toBe(false);
    expect(b.primary).not.toBeNull();
  });
  it('drops absent actions without reserving their slot and stacks actions that cannot share a row', () => {
    const single = computeAuxCardLayout({ ...CARD_LONG, secondaryPresent: false }, 640);
    expect(single.secondary).toBeNull();
    expect(single.primary).not.toBeNull();
    expect(single.primary!.width).toBeGreaterThan(400);
    const both = computeAuxCardLayout(CARD_LONG, 640);
    expect(single.height).toBeLessThan(both.height);
    const narrow = computeAuxCardLayout(CARD_LONG, 360);
    expect(narrow.primary).not.toBeNull();
    expect(narrow.secondary).not.toBeNull();
    expect(narrow.secondary!.y).toBeGreaterThan(narrow.primary!.y + narrow.primary!.height);
    noOverlap([{ name: 'primary', r: narrow.primary! }, { name: 'secondary', r: narrow.secondary! }]);
  });
  it('keeps an unknown Codex entry readable without inventing action slots', () => {
    const unknown = computeAuxCardLayout({ name: '未知档案', meta: '', body: '', state: '尚未遇到', primary: '', secondary: '', primaryPresent: false, secondaryPresent: false, primaryEnabled: false, secondaryEnabled: false }, 640);
    expect(unknown.primary).toBeNull();
    expect(unknown.secondary).toBeNull();
    expect(unknown.name.height).toBeGreaterThan(0);
    expect(unknown.state.height).toBeGreaterThan(0);
    expect(unknown.height).toBeGreaterThanOrEqual(88);
  });
});

const TABS = ['● 武器 5/34', '○ 被动 2/12', '○ 敌人 3/14', '○ 地图物件 0/2'];
const SUMMARY = '金币 1280 · 已强化 2/12 · 每日额外金币 今日剩余 3/5（每次 30 金币） · 开发模拟广告（非真实平台）';
function panelInput(v: AuxLayoutViewport, over: Partial<AuxPanelInput> = {}): AuxPanelInput {
  return {
    viewport: v, title: '提前解锁', summary: SUMMARY, tabs: TABS,
    items: [CARD_LONG, CARD_LONG, CARD_LONG, CARD_LONG, CARD_LONG, CARD_LONG],
    active: { back: true, prev: true, next: true, confirm: true, cancel: true },
    labels: { back: '返回', prev: '上一页', next: '下一页', confirm: '每日额外金币（开发模拟）', cancel: '取消' },
    ...over,
  };
}
function checkPanel(plan: AuxPanelLayout, input: AuxPanelInput, what: string, requireScroll = true): void {
  const v = input.viewport; const safe = safeBox(v); const list = input.items;
  inside(plan.header, safe, what + ' header'); inside(plan.footer, safe, what + ' footer');
  inside(plan.title, plan.header, what + ' title'); inside(plan.titleIcon, plan.header, what + ' title icon');
  inside(plan.summary, plan.header, what + ' summary');
  ok(plan.titleIcon.width === 48 && plan.titleIcon.height === 48, what + ' title icon uses its 48px slot');
  for (let i = 0; i < plan.tabs.length; i += 1) {
    inside(plan.tabs[i], plan.header, what + ' tab ' + i);
    const lines = textBlockHeight(input.tabs[i], 'tab', plan.tabs[i].width - 16) + 8;
    ok(lines <= plan.tabs[i].height + EPS, what + ' tab ' + i + ' label fits its dynamic row');
  }
  noOverlap([{ name: 'title', r: plan.title }, { name: 'title icon', r: plan.titleIcon }, { name: 'summary', r: plan.summary }, ...plan.tabs.map((r, i) => ({ name: 'tab ' + i, r }))]);
  inside(plan.body, safe, what + ' body'); inside(plan.listViewport, safe, what + ' list viewport');
  expect(plan.listViewport).toEqual(plan.body);
  ok(plan.body.height > 0, what + ' has a positive scroll viewport');
  ok(plan.body.y >= plan.header.y + plan.header.height - EPS, what + ' header clears body');
  ok(plan.footer.y >= plan.body.y + plan.body.height - EPS, what + ' footer clears body');
  expect(plan.listContent.width).toBe(plan.body.width);
  ok(plan.listContent.height + EPS >= plan.body.height, what + ' content covers viewport');
  expect(plan.maxOffset).toBeCloseTo(Math.max(0, plan.listContent.height - plan.body.height), 3);
  expect(plan.scrollable).toBe(plan.maxOffset > 0.5);
  if (requireScroll) ok(plan.scrollable && plan.maxOffset > 100, what + ' long six-card list is actually scrollable');
  expect(plan.items).toHaveLength(list.length); expect(plan.cards).toHaveLength(list.length);
  for (let i = 0; i < plan.items.length; i += 1) {
    const item = plan.items[i];
    ok(item.x >= -EPS && item.y >= -EPS, what + ' item ' + i + ' origin inside content');
    ok(item.x + item.width <= plan.listContent.width + EPS, what + ' item ' + i + ' inside content width');
    ok(item.y + item.height <= plan.listContent.height + EPS, what + ' item ' + i + ' inside content height');
    expect(item.width).toBeCloseTo(plan.listContent.width, 3);
    expect(plan.cards[i].height).toBe(item.height);
    checkCard(plan.cards[i], item.width, what + ' card ' + i);
  }
  noOverlap(plan.items.map((r, i) => ({ name: 'item ' + i, r })));
  const allButtons: { nullName: string; rect: Box | null; text: string; role: AuxTextRole; min: number }[] = [
    { nullName: 'back', rect: plan.back, text: input.labels.back, role: 'footerButton', min: 88 },
    { nullName: 'cancel', rect: plan.cancel, text: input.labels.cancel, role: 'footerButton', min: 88 },
    { nullName: 'confirm', rect: plan.confirm, text: input.labels.confirm, role: 'footerButton', min: 96 },
    { nullName: 'prev', rect: plan.prev, text: input.labels.prev, role: 'pagerButton', min: 88 },
    { nullName: 'next', rect: plan.next, text: input.labels.next, role: 'pagerButton', min: 88 },
  ];
  const present = allButtons.filter(b => b.rect);
  for (const b of present) {
    const rect = b.rect!; inside(rect, plan.footer, what + ' ' + b.nullName);
    ok(rect.width >= 88, what + ' ' + b.nullName + ' width >=88');
    ok(rect.height >= b.min, what + ' ' + b.nullName + ' height >= ' + b.min);
    buttonLabelFits(b.text, b.role, rect);
  }
  noOverlap(present.map(b => ({ name: b.nullName, r: b.rect! })));
}
describe('aux panel layout', () => {
  it.each(PHONES)('keeps header, tabs and bottom actions inside the safe area on $name', (phone) => {
    const vp = viewportOf(phone); const input = panelInput(vp); const plan = computeAuxPanelLayout(input);
    checkPanel(plan, input, phone.name);
    expect(plan.prev).not.toBeNull(); expect(plan.next).not.toBeNull();
    expect(plan.confirm).not.toBeNull(); expect(plan.cancel).not.toBeNull(); expect(plan.back).not.toBeNull();
    expect(plan.items[5].y + plan.items[5].height).toBeGreaterThan(plan.body.y + plan.body.height);
  });
  it.each(PHONES)('keeps a single-page empty Codex state usable on $name', (phone) => {
    const vp = viewportOf(phone);
    const input = panelInput(vp, { title: '图鉴', tabs: [], items: [], active: { back: true, prev: false, next: false, confirm: false, cancel: false } });
    const plan = computeAuxPanelLayout(input);
    expect(plan.tabs).toHaveLength(0); expect(plan.items).toHaveLength(0);
    expect(plan.prev).toBeNull(); expect(plan.next).toBeNull(); expect(plan.confirm).toBeNull();
    inside(plan.body, safeBox(vp), phone.name + ' empty body');
    expect(plan.body.height).toBeGreaterThan(200);
    expect(plan.scrollable).toBe(false);
    expect(plan.maxOffset).toBe(0);
    expect(plan.back).not.toBeNull();
    inside(plan.back!, plan.footer, phone.name + ' back');
    ok(plan.back!.height >= 88 && plan.back!.width >= 88, phone.name + ' back hit target');
    noOverlap([{ name: 'header', r: plan.header }, { name: 'body', r: plan.body }, { name: 'footer', r: plan.footer }]);
  });
  it('grows a tab row when a long tab label needs more than two lines', () => {
    const vp = viewportOf(PHONES[1]);
    const longTab = '● 极其漫长的图鉴分类标签会在这里自动换行并撑开这一行的高度，再长一些也不会挤压其他页签或底部按钮，继续补充更多文字确认至少三行。';
    const input = panelInput(vp, { tabs: [longTab], items: [CARD_LONG] });
    const plan = computeAuxPanelLayout(input);
    expect(plan.tabs).toHaveLength(1);
    expect(plan.tabs[0].height).toBeGreaterThan(AUX_METRICS.tabHeight);
    checkPanel(plan, input, 'long tab', false);
  });
  it('keeps pager hit areas present but non-interactive at the ends of a multi-page list', () => {
    const vp = viewportOf(PHONES[1]);
    const input = panelInput(vp, { active: { back: true, prev: false, next: true, confirm: false, cancel: false } });
    const plan = computeAuxPanelLayout(input);
    expect(plan.prev).toBeNull();
    expect(plan.next).not.toBeNull();
    inside(plan.next!, plan.footer, 'next page');
    ok(plan.next!.height >= 88 && plan.next!.width >= 88, 'disabled-looking pager still keeps its 88px target');
    checkPanel(plan, input, 'pager end');
  });
});

describe('aux modal layout', () => {
  it.each(PHONES)('scrolls a long body inside the safe dialog on $name', (phone) => {
    const vp = viewportOf(phone); const input = modalInput(vp); const plan = computeAuxModalLayout(input);
    checkModal(plan, vp, input, phone.name);
    expect(plan.scrollable).toBe(true); expect(plan.maxOffset).toBeGreaterThan(500);
    expect(plan.primary).not.toBeNull(); expect(plan.secondary).not.toBeNull();
    expect(plan.dialog.y).toBeGreaterThanOrEqual(vp.safeTop - EPS);
    expect(plan.dialog.y + plan.dialog.height).toBeLessThanOrEqual(vp.height - vp.safeBottom + EPS);
  });
  it('keeps a disabled modal action visible with identical geometry and only an enabled=false result', () => {
    const vp = viewportOf(PHONES[1]); const a = modalInput(vp); const b = { ...a, primaryEnabled: false, secondaryEnabled: false };
    const pa = computeAuxModalLayout(a); const pb = computeAuxModalLayout(b);
    expect(pa.primary).toEqual(pb.primary); expect(pa.secondary).toEqual(pb.secondary);
    expect(pa.dialog).toEqual(pb.dialog); expect(pa.bodyViewport).toEqual(pb.bodyViewport);
    expect(pa.primaryEnabled).toBe(true); expect(pb.primaryEnabled).toBe(false); expect(pb.secondaryEnabled).toBe(false);
    expect(pb.primary).not.toBeNull(); expect(pb.secondary).not.toBeNull();
  });
  it('drops an absent secondary button and short bodies without leaving dead scroll range', () => {
    const vp = viewportOf(PHONES[1]);
    const absent = modalInput(vp, { secondaryPresent: false });
    const pa = computeAuxModalLayout(absent);
    expect(pa.secondary).toBeNull(); expect(pa.primary).not.toBeNull();
    checkModal(pa, vp, absent, 'no secondary');
    const short = modalInput(vp, { body: '确认后立即生效。' });
    const ps = computeAuxModalLayout(short);
    checkModal(ps, vp, short, 'short body');
    expect(ps.scrollable).toBe(false); expect(ps.maxOffset).toBe(0);
    expect(ps.bodyContent.height).toBe(ps.bodyViewport.height);
    expect(ps.dialog.height).toBeLessThan(vp.height - vp.safeTop - vp.safeBottom);
  });
  it('wraps a long modal title instead of colliding with its icon', () => {
    const vp = viewportOf(PHONES[0]);
    const input = modalInput(vp, { title: '确认使用每日额外金币并立即将这项奖励计入下一局的全部初始属性' });
    const plan = computeAuxModalLayout(input);
    checkModal(plan, vp, input, 'long modal title');
    expect(plan.title.height).toBeGreaterThan(textBlockHeight('确认使用每日额外金币', 'modalTitle', plan.title.width));
    expect(plan.scrollable).toBe(true);
  });
});
