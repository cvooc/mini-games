import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await context.newPage();
const logs = [];
page.on('console', m => { const t = m.text(); if (!t.startsWith('LoadScene')) logs.push('console.' + m.type() + ': ' + t); });
page.on('pageerror', e => { logs.push('pageerror: ' + e.message); });
page.on('requestfailed', r => { logs.push('requestfailed: ' + r.url() + ' ' + r.failure()?.errorText); });
const state = () => page.evaluate(() => window.__TIME_SURVIVAL__.getState());
const regions = () => page.evaluate(() => window.__TIME_SURVIVAL__.getHitRegions());
async function tap(id) {
  const rs = await regions(); const r = rs.find(x => x.id === id); if (!r) { console.log('NO_REGION', id, JSON.stringify(rs)); return false; }
  const box = await page.locator('#time-survival-canvas').boundingBox(); const s = Math.min(box.width / 720, box.height / 1280); const ox = box.x + (box.width - 720*s) / 2, oy = box.y + (box.height - 1280*s) / 2;
  await page.touchscreen.tap(ox + r.cx * s, oy + r.cy * s); console.log('TAP', id, 'css', (ox+r.cx*s).toFixed(1), (oy+r.cy*s).toFixed(1)); await page.waitForTimeout(350); return true;
}
try {
  const resp = await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded', timeout: 30000 }); console.log('HTTP', resp?.status());
  await page.waitForFunction(() => window.__TIME_SURVIVAL__?.getState().bootDone === true, null, { timeout: 30000 }); await page.waitForTimeout(800);
  console.log('BOOT', JSON.stringify(await state())); console.log('REGIONS', JSON.stringify(await regions())); await page.screenshot({ path: 'tooling/reports/lead-smoke-login.png' });
  if (await tap('ui02_offline')) { await page.waitForFunction(() => window.__TIME_SURVIVAL__.getState().ui === 'UI03', null, { timeout: 8000 }).catch(e => console.log('UI03 wait:', e.message)); console.log('HOME', JSON.stringify(await state())); console.log('REGIONS', JSON.stringify(await regions())); await page.screenshot({ path: 'tooling/reports/lead-smoke-home.png' }); }
  if (await tap('ui03_start')) { await page.waitForFunction(() => window.__TIME_SURVIVAL__.getState().ui === 'UI04', null, { timeout: 8000 }).catch(e => console.log('UI04 wait:', e.message)); console.log('STAGES', JSON.stringify(await state())); console.log('REGIONS', JSON.stringify(await regions())); await page.screenshot({ path: 'tooling/reports/lead-smoke-stages.png' }); }
  if (await tap('ui04_card_S01')) { console.log('AFTER_S01', JSON.stringify(await state())); }
  if (await tap('ui04_cta')) { await page.waitForFunction(() => window.__TIME_SURVIVAL__.getState().ui === 'UI05', null, { timeout: 8000 }).catch(e => console.log('UI05 wait:', e.message)); console.log('HEROES', JSON.stringify(await state())); console.log('REGIONS', JSON.stringify(await regions())); await page.screenshot({ path: 'tooling/reports/lead-smoke-heroes.png' }); }
  if (await tap('ui05_cta')) {
    console.log('AFTER_CTA', JSON.stringify(await state()));
    await page.waitForFunction(() => ['UI13','UI14','UI15'].includes(window.__TIME_SURVIVAL__.getState().ui), null, { timeout: 12000 }).catch(async e => console.log('battle wait:', e.message, JSON.stringify(await state())));
    await page.waitForTimeout(1800); console.log('BATTLE', JSON.stringify(await state())); console.log('REGIONS', JSON.stringify(await regions())); await page.screenshot({ path: 'tooling/reports/lead-smoke-battle.png' });
    const box = await page.locator('#time-survival-canvas').boundingBox(); const s = Math.min(box.width / 720, box.height / 1280); const ox = box.x + (box.width - 720*s) / 2, oy = box.y + (box.height - 1280*s) / 2;
    const before = (await state()).player; await page.mouse.move(ox+250*s, oy+860*s); await page.mouse.down(); await page.mouse.move(ox+360*s, oy+820*s, { steps: 8 }); await page.waitForTimeout(1500); await page.mouse.up();
    console.log('MOVED', JSON.stringify({before, after:(await state()).player, t:(await state()).time})); await page.screenshot({ path: 'tooling/reports/lead-smoke-battle-moved.png' });
  }
  console.log('FINAL', JSON.stringify(await state()));
} catch (e) { console.log('PROBE_ERROR', String(e?.stack || e)); }
console.log('LOGS', logs.slice(0, 60).join('\n'));
await browser.close();