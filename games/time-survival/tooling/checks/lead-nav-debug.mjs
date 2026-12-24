import { chromium } from 'playwright';
const browser=await chromium.launch({channel:'chrome',headless:true});
const ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,hasTouch:true,isMobile:true});
const page=await ctx.newPage(); page.on('pageerror',e=>console.log('PAGEERR',e.message));
await page.goto('http://127.0.0.1:4173/'); await page.waitForFunction(()=>window.__TIME_SURVIVAL__?.getState().bootDone);
const regs=()=>page.evaluate(()=>window.__TIME_SURVIVAL__.getHitRegions());
const state=()=>page.evaluate(()=>window.__TIME_SURVIVAL__.getState());
const box=await page.locator('#time-survival-canvas').boundingBox(); console.log('BOX',box);
await page.waitForTimeout(200); let rs=await regs(); console.log('BOOTREG',rs.map(r=>r.id).join(','));
let off=rs.find(r=>r.id==='ui02_offline'); await page.mouse.click(box.x+off.cx*box.width/720,box.y+(box.height-1280*box.width/720)/2+off.cy*box.width/720); await page.waitForTimeout(500); console.log('AFTEROFF',JSON.stringify((await state()).ui));
rs=await regs(); console.log('NAV',JSON.stringify(rs.filter(r=>r.id.includes('nav_'))));
await page.evaluate(()=>{window.__ptrlog=[]; const c=document.querySelector('#time-survival-canvas'); for(const t of ['pointerdown','pointerup','pointermove','mousedown','mouseup','click','touchstart','touchend']) c.addEventListener(t,e=>window.__ptrlog.push({t,x:e.clientX,y:e.clientY,p:e.pointerId,buttons:e.buttons}),true);});
const s=box.width/720, ox=box.x, oy=box.y+(box.height-1280*s)/2; const target=rs.find(r=>r.id==='ui03_nav_achievements'); const x=ox+target.cx*s,y=oy+target.cy*s; console.log('TARGET',target,'CSS',x,y);
await page.mouse.move(x,y); await page.waitForTimeout(100); console.log('HOVER_STATE',JSON.stringify((await state()).ui)); await page.mouse.down(); await page.waitForTimeout(90); console.log('DOWN_STATE',JSON.stringify((await state()).ui)); await page.mouse.up();
for(const ms of [0,30,100,250,600,1200]){await page.waitForTimeout(ms); console.log('AFTER',ms,JSON.stringify(await state(),null,0).slice(0,420));}
console.log('PTR',JSON.stringify(await page.evaluate(()=>window.__ptrlog)));
await page.screenshot({path:'tooling/reports/lead-nav-debug.png'}); await browser.close();