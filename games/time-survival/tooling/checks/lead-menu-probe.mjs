import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const log = (...a) => console.log(...a);
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await context.newPage(); const errors=[];
page.on('console', m => { if (m.type()==='error') errors.push('console: '+m.text()); });
page.on('pageerror', e => errors.push('pageerror: '+e.message)); page.on('requestfailed', r => errors.push('requestfailed: '+r.url()+' '+r.failure()?.errorText));
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__TIME_SURVIVAL__?.getState().bootDone === true, null, { timeout: 30000 });
const state = () => page.evaluate(() => window.__TIME_SURVIVAL__.getState());
const rawRegions = () => page.evaluate(() => window.__TIME_SURVIVAL__.getHitRegions().map(r => ({id:r.id,cx:Math.round(r.cx),cy:Math.round(r.cy),w:Math.round(r.w??0),h:Math.round(r.h??0)})));
const slim = s => ({ui:s.ui,mode:s.mode,modal:s.modal,variant:s.modalVariant,phase:s.phase,runStatus:s.runStatus,gold:s.gold,achCount:s.achCount,toast:s.toast,adState:s.adState,error:s.error});
const shot = async tag => { await page.waitForTimeout(330); await page.screenshot({path:'tooling/reports/lead-menu-'+tag+'.png'}); log('SHOT',tag,JSON.stringify(slim(await state()))); };
const ids = async () => (await rawRegions()).map(r=>r.id);
const tap = async id => { const box = await page.locator('#time-survival-canvas').boundingBox(); const scale=Math.min(box.width/720,box.height/1280); const ox=box.x+(box.width-720*scale)/2, oy=box.y+(box.height-1280*scale)/2; let rg=null; const t=Date.now(); while(!rg&&Date.now()-t<1800){rg=(await rawRegions()).find(r=>r.id===id); if(!rg) await page.waitForTimeout(60);} if(!rg) throw new Error('missing region '+id+' have '+JSON.stringify(await ids())); const x=ox+rg.cx*scale,y=oy+rg.cy*scale; await page.mouse.move(x,y); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); await page.waitForTimeout(180); log('TAP',id,'logical',rg.cx,rg.cy,'rect',rg.w,rg.h,'client',Math.round(x),Math.round(y)); };
const expectUi = async (ui,modal=null) => {const s=await state(); if(s.ui!==ui||s.modal!==modal) throw new Error('expected '+ui+'/'+modal+' got '+JSON.stringify(slim(s))+' regions='+JSON.stringify(await ids())); log('OK',JSON.stringify(slim(s))); return s;};
try {
  log('BOOT',JSON.stringify(slim(await state())),JSON.stringify(await ids()));
  await tap('ui02_privacy'); await expectUi('UI02','MD05'); await shot('privacy'); await tap('modal_close'); await expectUi('UI02');
  await tap('ui02_offline'); await expectUi('UI03'); await shot('home'); log('HOME_IDS',JSON.stringify(await ids()));
  for (const [nav,tag,ui] of [['ui03_nav_heroes','heroes','UI05'],['ui03_nav_growth','growth','UI06'],['ui03_nav_achievements','achievements','UI07'],['ui03_nav_codex','codex','UI08'],['ui03_help','howto','UI09'],['ui03_settings','settings','UI10'],['ui03_profile','profile','UI11'],['ui03_early_unlock','earlyunlock','UI18']]) {
    await tap(nav); await expectUi(ui); await shot(tag); log(tag.toUpperCase()+'_IDS',JSON.stringify(await ids())); await tap('hdr-back'); await expectUi('UI03');
  }
  log('MENUS_DONE',JSON.stringify(slim(await state())),'ERRORS',JSON.stringify(errors));
} catch(e) { log('FAILED',String(e?.stack||e)); await shot('error').catch(()=>{}); process.exitCode=1; }
await browser.close();