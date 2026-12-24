import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await context.newPage(); const logs=[];
page.on('console', m => logs.push(m.type()+': '+m.text()));
page.on('pageerror', e => logs.push('PAGEERROR '+e.message));
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__TIME_SURVIVAL__?.getState().bootDone === true, null, { timeout: 30000 }); await page.waitForTimeout(500);
const pick = s => ({ui:s.ui,mode:s.mode,modal:s.modal,runStatus:s.runStatus,time:s.time,enemies:s.enemies,player:s.player,error:s.error,stack:s.stack,deathOffer:s.deathOffer,loading:s.loading,audio:s.audio,toast:s.toast});
console.log('before', JSON.stringify(pick(await page.evaluate(()=>window.__TIME_SURVIVAL__.getState()))));
console.log('startSolo', await page.evaluate(()=>window.__TIME_SURVIVAL__.startSolo('S01','C01')));
for(let i=0;i<10;i++){ await page.waitForTimeout(300); console.log('t'+i, JSON.stringify(pick(await page.evaluate(()=>window.__TIME_SURVIVAL__.getState())))); }
console.log('visibility', await page.evaluate(()=>({hidden:document.hidden,now:performance.now(),hook:Object.keys(window.__TIME_SURVIVAL__),debug:window.__TIME_SURVIVAL__.getDebug()})));
await page.screenshot({path:'tooling/reports/lead-battle-debug.png'});
console.log('LOGS', logs.slice(-15).join('\n')); await browser.close();