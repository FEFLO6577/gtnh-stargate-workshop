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
  await page.locator('#impBox').fill(code.slice(0,200));await tap('#doImpBtn');
  assert(await page.locator('#impBox').isVisible());
  await page.locator('#impBox').fill(code.match(/.{1,80}/g).join('\n'));await tap('#doImpBtn');
  await page.locator('#sheetScrim').waitFor({state:'hidden'});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'save.json'))).qdIds,save.qdIds);
  assert.deepEqual(errors,[]);
  console.log('Onboarding OK',save.play,save.qdIds);
 }catch(e){
  if(page){console.log(await page.locator('#tutCoach').textContent());await page.screenshot({path:'build/tutorial-error.png'});}
  throw e;
 }finally{if(browser)await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exitCode=1});
