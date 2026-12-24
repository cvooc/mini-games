import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await context.newPage(); const logs=[];
page.on('console', m=>{const t=m.text(); if(!t.startsWith('LoadScene')) logs.push('console.'+m.type()+': '+t);});
page.on('pageerror', e=>logs.push('pageerror: '+e.message)); page.on('requestfailed', r=>logs.push('requestfailed: '+r.url()+' '+r.failure()?.errorText));
const state=()=>page.evaluate(()=>window.__TIME_SURVIVAL__.getState());
const slim=s=>({ui:s.ui,modal:s.modal,runStatus:s.runStatus,time:s.time===null?null:+s.time.toFixed(2),hp:s.player?.hp,level:s.player?.level,kills:s.kills,enemies:s.enemies,gold:s.gold,cards:s.cards,chest:s.chest,error:s.error,music:s.audio?.music?.playing});
try {
 await page.goto('http://127.0.0.1:4173/',{waitUntil:'domcontentloaded',timeout:30000});
 await page.waitForFunction(()=>window.__TIME_SURVIVAL__?.getState().bootDone===true,null,{timeout:30000});
 const ok=await page.evaluate(()=>window.__TIME_SURVIVAL__.startSolo('S01','C01'));
 await page.waitForFunction(()=>window.__TIME_SURVIVAL__.getState().runStatus==='running',null,{timeout:12000});
 await page.waitForTimeout(500); console.log('READY',JSON.stringify({ok,state:slim(await state())}));
 const box=await page.locator('#time-survival-canvas').boundingBox(); const s=Math.min(box.width/720,box.height/1280); const ox=box.x+(box.width-720*s)/2, oy=box.y+(box.height-1280*s)/2;
 const cx=ox+360*s, cy=oy+860*s; await page.mouse.move(cx,cy); await page.mouse.down();
 const start=Date.now(); let last=''; let shot=false; let ticks=0;
 while(Date.now()-start<45000){
   const a=(Date.now()-start)/1000*1.8; const vec=a%4.5<3.9?[Math.cos(a)*58,Math.sin(a)*46]:[0,0]; await page.mouse.move(cx+vec[0],cy+vec[1]);
   await page.waitForTimeout(300); const st=await state(); const key=[st.ui,st.modal,st.runStatus,st.level,st.kills,st.chest].join('|');
   if(key!==last||ticks++%8===0){console.log('PLAY',JSON.stringify(slim(st)));last=key;}
   if(st.ui!=='UI13'||st.error){console.log('STOP_OVERLAY',JSON.stringify(slim(st)));console.log('REGIONS',JSON.stringify(await page.evaluate(()=>window.__TIME_SURVIVAL__.getHitRegions().map(r=>({id:r.id,cx:Math.round(r.cx),cy:Math.round(r.cy)})))));await page.screenshot({path:'tooling/reports/lead-deep-overlay.png'}); break;}
   if(Date.now()-start>8000&&!shot){await page.screenshot({path:'tooling/reports/lead-deep-fighting.png'});shot=true;}
 }
 await page.mouse.up(); const end=await state();console.log('END',JSON.stringify(slim(end))); if(end.error)console.log('STACK',end.stack);
}catch(e){console.log('PROBE_ERROR',String(e?.stack||e));}
console.log('LOGS',logs.slice(0,40).join('\n')); await browser.close();