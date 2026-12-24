import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const base = 'http://127.0.0.1:4173/';
const log = (...a) => console.log(...a);
const slim = s => ({ui:s.ui,modal:s.modal,status:s.runStatus,time:s.time===null?null:+s.time.toFixed(2),hp:s.player?.hp,maxHp:s.player?.maxHp,level:s.player?.level,kills:s.kills,gold:s.gold,enemies:s.enemies,cards:s.cards,chest:s.chest,deathOffer:s.deathOffer,adState:s.adState,toast:s.toast,error:s.error});
async function openScenario(name){
  const context = await browser.newContext({ viewport:{width:390,height:844}, deviceScaleFactor:1, hasTouch:true, isMobile:true });
  const page = await context.newPage(); const errors=[];
  page.on('console', m=>{ if(m.type()==='error') errors.push('console: '+m.text()); });
  page.on('pageerror', e=>errors.push('pageerror: '+e.message)); page.on('requestfailed', r=>errors.push('requestfailed: '+r.url()+' '+r.failure()?.errorText));
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>window.__TIME_SURVIVAL__?.getState().bootDone===true,null,{timeout:30000});
  const state=()=>page.evaluate(()=>window.__TIME_SURVIVAL__.getState());
  const regions=()=>page.evaluate(()=>window.__TIME_SURVIVAL__.getHitRegions().map(r=>({id:r.id,cx:Math.round(r.cx),cy:Math.round(r.cy),w:Math.round(r.rect?.w??r.w??0),h:Math.round(r.rect?.h??r.h??0)})));
  const tap=async(id)=>{ const box=await page.locator('#time-survival-canvas').boundingBox(); const s=Math.min(box.width/720,box.height/1280); const ox=box.x+(box.width-720*s)/2, oy=box.y+(box.height-1280*s)/2; let rg=null; const t=Date.now(); while(!rg&&Date.now()-t<1600){rg=(await page.evaluate(()=>window.__TIME_SURVIVAL__.getHitRegions())).find(r=>r.id===id); if(!rg) await page.waitForTimeout(60);} if(!rg) throw new Error('missing region '+id+' have '+JSON.stringify(await regions())); const x=ox+rg.cx*s,y=oy+rg.cy*s; await page.mouse.move(x,y); await page.mouse.down(); await page.waitForTimeout(70); await page.mouse.up(); log(name,'TAP',id,Math.round(rg.cx),Math.round(rg.cy)); };
  const wait=async(pred,timeout=12000)=>{const t=Date.now();while(Date.now()-t<timeout){const s=await state();if(pred(s))return s;await page.waitForTimeout(60);}throw new Error(name+' wait timeout; state='+JSON.stringify(slim(await state()))+' regions='+JSON.stringify(await regions()));};
  const shot=async(tag)=>{await page.screenshot({path:'tooling/reports/lead-e2e-'+name+'-'+tag+'.png'});};
  const dev=async(fn,...args)=>page.evaluate(({fn,args})=>window.__TIME_SURVIVAL__[fn](...args),{fn,args});
  return {context,page,errors,state,regions,tap,wait,shot,dev,name};
}
async function finish(sc, ok){ log(sc.name, ok?'PASS':'FAIL'); if(sc.errors.length) log(sc.name,'ERRORS',sc.errors.slice(0,12).join(' | ')); await sc.context.close(); if(!ok) process.exitCode=1; }

// A: natural real-touch upgrade, real tap selection, then debug-seeded chest delivery and real confirm.
{const sc=await openScenario('overlays'); try{
  log('BOOT',JSON.stringify(slim(await sc.state())));
  const ok=await sc.dev('startSolo','S01','C01'); log('startSolo',ok);
  let s=await sc.wait(x=>x.runStatus==='running'); log('READY',JSON.stringify(slim(s))); log('BATTLE_REGIONS',JSON.stringify(await sc.regions()));
  await sc.dev('devGodMode',true); await sc.dev('devSetSpawning',false);
  let r=await sc.dev('devXp',8); log('XP',JSON.stringify({ok:r.ok,result:r.result,state:slim(r.state)}));
  s=await sc.wait(x=>x.ui==='UI14'&&x.runStatus==='upgrade'); const before=s.time; log('UPGRADE_OPEN',JSON.stringify(slim(s))); log('UPGRADE_REGIONS',JSON.stringify(await sc.regions())); await sc.shot('upgrade');
  await sc.page.waitForTimeout(550); let frozen=await sc.state(); log('UPGRADE_FROZEN',frozen.time===s.time,JSON.stringify(slim(frozen)));
  await sc.tap('ui14_card_0');
  s=await sc.wait(x=>x.ui==='UI13'&&x.runStatus==='running'); log('UPGRADE_CHOSEN',JSON.stringify(slim(s))); await sc.page.waitForTimeout(450); let resumed=await sc.state(); log('RESUMED',resumed.time>s.time,JSON.stringify(slim(resumed))); await sc.shot('resumed');
  r=await sc.dev('devSpawnChest','CHEST01'); log('SPAWN_CHEST',JSON.stringify({ok:r.ok,result:r.result,state:slim(r.state)}));
  try { s=await sc.wait(x=>x.ui==='UI15'&&x.runStatus==='chest',4000); log('CHEST_OPEN',JSON.stringify(slim(s))); log('CHEST_REGIONS',JSON.stringify(await sc.regions())); await sc.shot('chest'); await sc.tap('ui15_confirm'); s=await sc.wait(x=>x.ui==='UI13'&&x.runStatus==='running',5000); log('CHEST_CONFIRMED',JSON.stringify(slim(s))); } catch(e){ log('CHEST_STEP',String(e.message||e)); }
  // Pause is optional exploratory: list regions and click when its stable ID is present.
  const pause=(await sc.regions()).find(r=>/pause/i.test(r.id)); log('PAUSE_REGION',JSON.stringify(pause??null));
  if(pause){ await sc.tap(pause.id); await sc.page.waitForTimeout(250); let p=await sc.state(); log('PAUSED',JSON.stringify(slim(p))); log('PAUSE_SCREEN_REGIONS',JSON.stringify(await sc.regions())); await sc.shot('pause'); const cont=(await sc.regions()).find(r=>/ui16_continue/i.test(r.id)); if(cont){await sc.tap(cont.id); await sc.page.waitForTimeout(250); log('CONTINUED',JSON.stringify(slim(await sc.state())));} }
  const end=await sc.state(); await finish(sc,!end.error && end.level>=2 && (end.ui==='UI13'||end.ui==='UI16'));
}catch(e){log(sc.name,'EXCEPTION',String(e?.stack||e)); await sc.shot('error').catch(()=>{}); await finish(sc,false);}}

// B: clock reaches S01 duration (600s) via core debug clock control, then real UI path to settlement.
{const sc=await openScenario('victory'); try{
  await sc.dev('startSolo','S01','C01'); let s=await sc.wait(x=>x.runStatus==='running'); await sc.dev('devGodMode',true); await sc.dev('devSetSpawning',false); let r=await sc.dev('devSetTime',599.45); log('SET_TIME',JSON.stringify({ok:r.ok,result:r.result,state:slim(r.state)}));
  s=await sc.wait(x=>x.runStatus==='victory'&&x.ui==='UI17',6000); log('VICTORY_SETTLEMENT',JSON.stringify(slim(s))); log('SETTLEMENT_REGIONS',JSON.stringify(await sc.regions())); await sc.page.waitForTimeout(300); await sc.shot('settlement');
  const home=(await sc.regions()).find(r=>/home|back|lobby|menu/i.test(r.id)); log('HOME_REGION',JSON.stringify(home??null)); if(home){await sc.tap(home.id); await sc.page.waitForTimeout(500); log('AFTER_HOME',JSON.stringify(slim(await sc.state()))); await sc.shot('home'); }
  const end=await sc.state(); await finish(sc,!end.error && s.runStatus==='victory');
}catch(e){log(sc.name,'EXCEPTION',String(e?.stack||e)); await sc.shot('error').catch(()=>{}); await finish(sc,false);}}

// C: spawn a lethal high-damage enemy next to the player, observe death offer then choose give-up via real tap.
{const sc=await openScenario('death'); try{
  await sc.dev('startSolo','S01','C01'); let s=await sc.wait(x=>x.runStatus==='running'); await sc.dev('devSetSpawning',false); await sc.dev('devGodMode',false);
  const p=s.player; let r=await sc.dev('devSpawnEnemy','E01',p.x+28,p.y+8,{hp:999999,damage:500,speed:120}); log('SPAWN_LETHAL',JSON.stringify({ok:r.ok,result:r.result,state:slim(r.state)}));
  s=await sc.wait(x=>x.runStatus==='dead-offer'||x.deathOffer===true,12000); log('DEATH_OFFER',JSON.stringify(slim(s))); log('DEATH_REGIONS',JSON.stringify(await sc.regions())); await sc.page.waitForTimeout(250); await sc.shot('offer');
  const give=(await sc.regions()).find(r=>r.id==='death_give_up'); if(!give) throw new Error('death_give_up region missing'); await sc.tap('death_give_up');
  s=await sc.wait(x=>x.ui==='UI17'&&x.runStatus==='failed',12000); log('FAILED_SETTLEMENT',JSON.stringify(slim(s))); log('SETTLEMENT_REGIONS',JSON.stringify(await sc.regions())); await sc.page.waitForTimeout(250); await sc.shot('settlement');
  const retry=(await sc.regions()).find(r=>/replay|retry|again/i.test(r.id)); log('RETRY_REGION',JSON.stringify(retry??null)); if(retry){ await sc.tap(retry.id); await sc.page.waitForTimeout(800); let rr=await sc.state(); log('AFTER_RETRY',JSON.stringify(slim(rr))); await sc.shot('retry'); if(rr.ui!=='UI13'||rr.runStatus!=='running') throw new Error('retry did not start new run'); }
  const end=await sc.state(); await finish(sc,!end.error && end.ui==='UI13' && end.runStatus==='running');
}catch(e){log(sc.name,'EXCEPTION',String(e?.stack||e)); await sc.shot('error').catch(()=>{}); await finish(sc,false);}}
await browser.close();