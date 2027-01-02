const {chromium}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const dir=fs.mkdtempSync(path.resolve('build/tutorial-'));
 // Run with a compiled desktop classes directory or the packaged game.jar.
 const server=spawn('java',['-cp',process.argv[2],'com.gtnh.stargate.Desktop'],{env:{...process.env,GTNH_PC_TEST_DIR:dir},stdio:'inherit'});
 let browser,page;
 try{
  const url=path.join(dir,'url.txt');
  for(let n=0;n<100&&!fs.existsSync(url);n++)await wait(50);
  browser=await chromium.launch({channel:'msedge',headless:true});
  page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(7000);
  await page.goto(fs.readFileSync(url,'utf8'));
  const tap=s=>page.locator(s).tap();
  await tap('#tutAction');
  await page.locator('#sheetCloseBtn').waitFor();
  await wait(400);await tap('#sheetCloseBtn');
  await page.locator('#tutAction').getByText('领取补给').waitFor({timeout:16000});
  await tap('#tutAction');
  for(const [idx,recipe] of ['r_mine_red_sul','r_smelt_extra','r_alloy_red'].entries()){
    await tap('#tutAction');
    await page.locator('#brushBanner').waitFor();
    if(idx===0){await tap('#cancelBrushBtn');await tap('#tutAction');}
    const box=await page.locator('#factoryCanvas').boundingBox();
    await page.touchscreen.tap(box.x+196+idx*55,box.y+252);
    await tap('#confirmTile');
    await page.locator('#tutCoach').waitFor();
    const save=JSON.parse(fs.readFileSync(path.join(dir,'save.json')));
    assert.equal(save.nd.at(-1).r,recipe);
  }
  await page.locator('#tutAction').getByText('领取补给').waitFor({timeout:40000});
  await tap('#tutAction');
  await page.locator('#tutCoach').waitFor({state:'hidden'});
  const save=JSON.parse(fs.readFileSync(path.join(dir,'save.json')));
  assert(save.tut && save.qdIds.includes('q_st_bronze'));
  await tap('[data-tab=quests]');await tap('#qToggleSaveBtn');await tap('#impSaveBtn');
  const code=Buffer.from(JSON.stringify(save)).toString('base64');
  await page.locator('#impBox').fill(code.slice(0,200));await tap('#prevImpBtn');
  assert(await page.locator('#doImpBtn').isDisabled());
  assert(await page.locator('#impBox').isVisible());
  await page.locator('#impBox').fill(code.match(/.{1,80}/g).join('\n'));await tap('#prevImpBtn');await tap('#doImpBtn');
  await page.locator('#sheetScrim').waitFor({state:'hidden'});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'save.json'))).qdIds,save.qdIds);
  // Import a legacy reactor with full batteries. Old turbo mode must not burn fuel.
  const reactor={...save,tier:5,euGrid:1e12,paused:false,
    st:{fuel_rod_uranium:500},nd:[{...save.nd[0],id:1,x:0,y:0,m:'fission_reactor',r:'r_fis_uranium',vt:5,sc:1,mode:1,en:true,dh:1}]};
  await tap('#impSaveBtn');
  await page.locator('#impBox').fill(Buffer.from(JSON.stringify(reactor)).toString('base64'));
  await tap('#prevImpBtn');
  await tap('#doImpBtn');
  await page.locator('#sheetScrim').waitFor({state:'hidden'});
  await tap('[data-tab=grid]');
  await wait(1200);await tap('#hudPowerBtn');
  const row=page.locator('[data-pw-node="1"]');
  assert.match(await row.innerText(),/跟随负载/);
  await row.tap();await wait(400);
  assert.equal(await page.locator('[data-set-mode]').count(),2);
  assert.match(await page.locator('#liveDualCard').innerText(),/动力仓/);
  await page.screenshot({path:'build/generator.png'});
  await tap('[data-set-mode="1"]');
  await page.locator('#liveModeLabel').filter({hasText:'持续产棒'}).waitFor();
  await wait(600);
  const current=()=>JSON.parse(fs.readFileSync(path.join(dir,'save.json'),'utf8'));
  assert(current().nd[0].continuousRods);
  const snapshot=async()=>JSON.parse(await page.evaluate(()=>atob(GTBridge.exportBase64())));
  const running=await snapshot();
  assert(running.st.depleted_uranium>0);
  await tap('[data-set-mode="0"]');
  await wait(500);
  assert(!current().nd[0].continuousRods);
  const idle=await snapshot();await wait(500);
  assert.equal((await snapshot()).st.fuel_rod_uranium,idle.st.fuel_rod_uranium);

  await tap('#sheetCloseBtn');
  const cat=require('../app/src/main/assets/catalog.json');
  const fleet=cat.machines.filter(m=>m.generator||m.boiler);
  assert.equal(fleet.length,16);
  const nd=fleet.map((m,i)=>{
    const r=cat.recipes.find(r=>r.machines.includes(m.id)&&r.tier<=m.maxTier);
    return {...reactor.nd[0],id:i+1,x:i%4*3,y:Math.floor(i/4)*3,m:m.id,r:r.id,vt:Math.max(r.tier,m.minTier),dh:0};
  });
  const fleetCode=Buffer.from(JSON.stringify({...reactor,nd,tier:15,nextId:17,paused:true})).toString('base64');
  await page.evaluate(c=>GTBridge.importBase64(c),fleetCode);
  await wait(1200);
  await tap('[data-tab=lines]');
  for(const [i,m] of fleet.entries()){
    if(i)await tap('[data-tab=lines]');
    await tap('[data-line-node="'+(i+1)+'"]');
    await page.locator('#genPanel').waitFor();
    assert.match(await page.locator('#genPanel').innerText(),m.boiler?/mB\/s/:/EU\/t/,m.id);
    assert.equal(await page.locator('#linkCpu').isVisible(),false);
    assert(await page.locator('#genPanel').evaluate(el=>el.scrollWidth<=el.clientWidth),m.id);
    await wait(390);await tap('#sheetCloseBtn');
  }
  assert.deepEqual(errors,[]);
  console.log('Onboarding OK',save.play,save.qdIds);
 }catch(e){
  if(page){console.log(await page.locator('#tutCoach').textContent());await page.screenshot({path:'build/tutorial-error.png'});}
  throw e;
 }finally{if(browser)await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exitCode=1});
