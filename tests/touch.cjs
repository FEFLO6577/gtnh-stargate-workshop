const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'), path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:'msedge', headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 try {
 page.setDefaultTimeout(3500);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);if(errors.length<3)console.log(e.message)});
 await page.route('https://gtnh.local/**',route=>route.fulfill({path:path.resolve('app/src/main/assets',new URL(route.request().url()).pathname.slice(1))}));
 await page.addInitScript(()=>localStorage.setItem('gtnh_tut_done','1'));
 await page.goto('https://gtnh.local/index.html');
 const el=s=>page.locator(s),tap=s=>el(s).tap();
 await el('#hudTierPill').getByText('Steam').waitFor();
 const box=await el('#factoryCanvas').boundingBox();
 const grid=(x,y)=>page.touchscreen.tap(box.x+x,box.y+y);
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:box.y+y}]:[]});
 await touch('touchStart',88,116);
 await touch('touchCancel');
 assert(!await el('#sheetScrim').isVisible());
 await grid(88,116);
 await el('#orderBtn').waitFor();
 const control=await el('#orderBtn').elementHandle();
 await page.waitForTimeout(900);
 assert(await control.isVisible());
 assert(await control.evaluate(e=>e.isConnected));
 await tap('#programBtn');
 assert(await el('[data-apply]').count()>1);
 await tap('#returnMachine');
 await page.waitForTimeout(100);
 await tap('#orderBtn'); await el('#orderQty').fill('123'); await tap('#bindOrder');
 assert.match(await el('#sheetBody').innerText(),/123/);
 await tap('#actMoveBtn'); await grid(270,252);
 await el('#confirmTile').waitFor();
 await tap('#cancelBrushBtn');
 await grid(88,116);await el('#orderBtn').waitFor();await tap('#sheetCloseBtn');
 await tap('#openBuildBtn');
 // v1.9.0: verify custom Endfield select picker opens on real tap/pointerdown
 await el('[data-filter=tier]').tap();
 await el('#efSelScrim').waitFor();
 await page.waitForTimeout(260);
 await page.screenshot({path:'build/custom-select.png'});
 await el('#efSelScrim .ef-sel-opt').first().tap();
 assert(!await el('#efSelScrim').isVisible());
 await el('[data-filter=tier]').selectOption('2');
 await el('[data-filter=cat]').selectOption('metal');
 await el('[data-filter=mod]').selectOption('GTNH');
 assert(await el('[data-batch-m]').count()>0);
 assert(!await el('[data-batch-m^="steam_furnace|"]').count());
 await tap('#clearBuild');await el('#buildReady').check();await el('#buildSearchInput').fill('合金 蒸汽');
 await tap('[data-pick-m^="steam_furnace|"]');
 await touch('touchStart',270,252);await touch('touchCancel');
 assert(!await el('#confirmTile').isVisible());
 await grid(270,252);await el('#confirmTile').waitFor();await tap('#confirmTile');
 assert(!await el('#brushBanner').isVisible());
 await grid(270,252);await el('#orderBtn').waitFor();
 // v1.6.0: singleblock must NOT show multiblock mode bar
 assert.equal(await el('[data-set-mode]').count(),0);
 await tap('#sheetCloseBtn');
 // open a multiblock (coke_oven #5) from lines tab and verify mode switching
 await tap('[data-tab=lines]');
 await el('#lineSearch').fill('#5');
 assert.equal(await el('[data-line-node]').count(),1);
 await tap('[data-locate-node="5"]');
 await tap('[data-tab=lines]');
 await el('#lineSearch').fill('');
 await el('[data-line-node="5"]').tap();
 await el('[data-set-mode="3"]').waitFor();
 await page.waitForTimeout(380);
 await tap('[data-set-mode="3"]');
 assert(await el('[data-set-mode="3"]').evaluate(e=>e.classList.contains('active')));
 await page.waitForTimeout(300);await page.screenshot({path:'build/mode.png'});
 await tap('#sheetCloseBtn');
 await tap('[data-tab=grid]');
 await tap('[data-tab=special]');await tap('[data-spec="storage|0"]');
 assert.match(await el('#sheetBody').innerText(),/钢锭/);
 assert(await el('#doUpgrade').isDisabled());
 await tap('#sheetCloseBtn');
 await tap('[data-tab=me]');
 await tap('#terminal');await el('#patternQuery').fill('铁板');
 assert(await el('#pattern option').count()>0);
 await page.screenshot({path:'build/terminal.png'});
 await tap('#sheetCloseBtn');await tap('#jobs');await el('#tasks').waitFor();await tap('#sheetCloseBtn');
 // Standalone NEI tab (only playable machines & zh_CN maps)
 await tap('[data-tab=nei]');
 await el('#neiItemGrid .nei-slot').first().waitFor();
 await el('[data-nei-mpane="machines"]').tap();
 await el('[data-nm-mod]').first().waitFor();
 await el('.nei-mach-grid [data-nei-open-mach]').first().waitFor();
 await page.waitForTimeout(220);await page.screenshot({path:'build/codex.png'});
 await el('[data-nm-mod="multi"]').tap();
 await el('#neiMachQuery').fill('高炉');
 await el('[data-nei-open-mach="ebf"]').tap();
 await el('.nei-rec-list .ef-rec').first().waitFor();
 await page.waitForTimeout(220);await page.screenshot({path:'build/codex-detail.png'});
 assert(!/Fluid Drilling Rig II/.test(await el('#neiRoot').innerText()));
 await tap('[data-tab=me]');
 await el('#meSearch').fill('水 water');
 await tap('[data-open-item=water]');
 await page.waitForTimeout(380);
 await tap('#itemRequest');assert.equal(await el('#reqItem').inputValue(),'water');
 await el('#reqTarget').fill('0.0009');await tap('#reqApply');assert.equal(await el('[data-request-id=water]').count(),0);
 await el('#reqTarget').fill('1.001');await el('#reqLimit').fill('3');await tap('#reqApply');
 await el('[data-request-id=water]').waitFor();await tap('#sheetCloseBtn');
 await tap('#stockRequests');assert.equal(await el('#reqLimit').inputValue(),'3');
 assert.equal(await el('#reqTarget').inputValue(),'1.001');await el('#reqTarget').fill('');
 await tap('#reqStop');assert.equal(await el('[data-request-id=water]').count(),0);
 await tap('#sheetCloseBtn');await tap('[data-open-item=water]');await page.waitForTimeout(380);
 await tap('[data-order-machine="1"]');
 await el('#orderQty').fill('75');await tap('#batchOrder');
 assert.match(await el('#liveOrder').innerText(),/剩余.*75/);
 await tap('#sheetCloseBtn');await tap('[data-tab=lines]');await tap('[data-lf=orders]');
 assert.equal(await el('[data-line-node]').count(),1);
 // v1.9.0: Endfield orthogonal quest dependency tree
 await tap('[data-tab=quests]');
 await page.waitForTimeout(260);await page.screenshot({path:'build/quest-tree.png'});
 // All chapter layouts must keep cards separated and reachable.
 const chapterIds=await el('[data-bq-ch]').evaluateAll(bs=>bs.map(b=>b.dataset.bqCh));
 const ids=new Set();
 for(const chapter of chapterIds){
   await el('[data-bq-ch="'+chapter+'"]').click();
   const boxes=await el('[data-sel-q]').evaluateAll(bs=>bs.map(b=>({id:b.dataset.selQ,x:b.offsetLeft,y:b.offsetTop,w:b.offsetWidth,h:b.offsetHeight})));
   for(const [i,a] of boxes.entries()){
     ids.add(a.id);
     for(const b of boxes.slice(i+1))assert(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,a.id+' overlaps '+b.id);
   }
 }
 assert.equal(ids.size,require('../app/src/main/assets/catalog.json').quests.length);
 // v1.9.0: rotation button cycles auto -> landscape -> portrait
 const r0 = await el('#rotateBtn').getAttribute('data-mode');
 await tap('#rotateBtn');
 const r1 = await el('#rotateBtn').getAttribute('data-mode');
 assert.notEqual(r0, r1);
 await tap('#rotateBtn');
 await tap('#rotateBtn');
 // v1.9.0: manual sheet
 if (await el('#helpBtn').isVisible()) {
   await tap('#helpBtn');
   await page.waitForTimeout(200);await page.screenshot({path:'build/manual.png'});
   await tap('#sheetCloseBtn');
 }
 await tap('[data-tab=grid]');
 // Mineral profiles and per-feed exclusions must survive switching panels.
 const oreRoute=route=>route.fulfill({contentType:'text/javascript',body:require('node:fs')
   .readFileSync('app/src/main/assets/app.js','utf8')
   .replace("'ore_drill', 'r_pump_water', 0","'steam_macerator', 'r_mill_iron', 0")});
 await page.route('https://gtnh.local/app.js',oreRoute);
 await page.reload();await el('#hudTierPill').getByText('Steam').waitFor();
 await grid(88,116);await page.waitForTimeout(380);await tap('#oreMode');
 await tap('[data-stage=raw]');await tap('[data-feed=raw_iron_ore]');
 assert.equal(await el('[data-feed=raw_iron_ore]').getAttribute('aria-pressed'),'true');
 await page.screenshot({path:'build/ore17.png'});
 await el('#oreKeep').fill('12');await tap('#oreApply');await page.waitForTimeout(380);
 assert.match(await el('#oreMode').innerText(),/粗矿研磨.*1/);
 await tap('#oreMode');assert.equal(await el('#oreKeep').inputValue(),'12');await tap('[data-stage=ore]');
 assert.equal(await el('[data-feed=iron_ore]').getAttribute('aria-pressed'),'false');
 await page.unroute('https://gtnh.local/app.js',oreRoute);
 // Exercise actual circuit selection with a preconfigured preview factory.
 await page.route('https://gtnh.local/app.js', async route=>{
   const js=require('node:fs').readFileSync('app/src/main/assets/app.js','utf8')
     .replace("'ore_drill', 'r_pump_water', 0","'distillery', 'r_oil_single', 2");
   await route.fulfill({contentType:'text/javascript',body:js});
 });
 await page.reload(); await el('#hudTierPill').getByText('Steam').waitFor();
 await grid(88,116);await page.waitForTimeout(380);await tap('#programBtn');
 await el('#circuit').selectOption('2');
 assert.equal(await el('[data-apply]').count(),1);
 assert.match(await el('#patternResult').innerText(),/含硫轻燃油/);
 await el('[data-slot=oil]').fill('1');
 assert.equal(await el('[data-apply]').count(),0);
 await el('[data-slot=oil]').fill('100');
 await tap('[data-apply=r_distill_light_fuel]');
 assert.match(await el('#programBtn').innerText(),/电路 2/);
 if(process.argv[2]){
   const fixture=JSON.parse(require('node:fs').readFileSync(process.argv[2],'utf8'));
   await page.addInitScript(([before,plan,submit,queue,cancel])=>{
     let state=before;
     window.GTBridge={
       getSnapshot:()=>JSON.stringify(state),
       craft(action,item,num){
         const base=String(action||'').split(':')[0];
         if(base==='cancel'&&num===1){state=before;return JSON.stringify(cancel);}
         if(item!=='iron_screw'||num!==10)throw Error('Unexpected order');
         if(base==='submit'){state=queue;return JSON.stringify(submit);}
         return JSON.stringify(plan);
       }
     };
   },fixture);
   await page.reload();await el('#hudTierPill').getByText('Steam').waitFor();
   await tap('[data-tab=me]');await tap('#terminal');await page.waitForTimeout(380);
   await el('#pattern').selectOption('iron_screw');await el('#count').fill('10');
   await tap('#preview');await el('#submitJob').waitFor();
   await page.waitForTimeout(350);await page.screenshot({path:'build/plan.png'});
   // v1.7.0: toggle AE recursive dependency tree view & landscape checks
   await tap('#aeViewToggle');
   await el('.ae-tree-canvas').waitFor();
   await page.waitForTimeout(200);await page.screenshot({path:'build/ae-tree.png'});
   await page.setViewportSize({width:844,height:390});
   await page.waitForTimeout(250);await page.screenshot({path:'build/landscape-ae-tree.png'});
   const canvas=el('.ae-tree-canvas');
   const height=await canvas.evaluate(e=>e.clientHeight);
   assert(await canvas.evaluate(e=>e.scrollHeight<=e.clientHeight),'three-step tree fits landscape');
   await tap('#aeExpand');
   assert(await canvas.evaluate(e=>e.clientHeight)>height);
   await tap('#aeExpand');
   await tap('#aeViewToggle');
   await el('.ae-grid').waitFor();
   await page.waitForTimeout(200);await page.screenshot({path:'build/landscape-ae-grid.png'});
   await el('[data-select-cpu="3"]').waitFor();
   await tap('#submitJob');await el('#step0_1').waitFor();
   await tap('[data-cancel]');await tap('[data-cancel]');
   await el('#tasks').getByText('当前没有未完成的订单').waitFor();
   await tap('#sheetCloseBtn');
   await tap('[data-tab=me]');await page.waitForTimeout(200);await page.screenshot({path:'build/landscape-me.png'});
   await tap('#meLayout');assert(!await el('#meList').evaluate(e=>e.classList.contains('tiles')));
   await tap('#meLayout');
   for(const tab of ['lines','special','quests']){
     await tap('[data-tab='+tab+']');await page.waitForTimeout(350);
     await page.screenshot({path:'build/'+tab+'.png'});
   }
   await tap('[data-tab=grid]');await page.waitForTimeout(250);await page.screenshot({path:'build/landscape-grid.png'});
   await tap('#openBuildBtn');await page.waitForTimeout(350);await page.screenshot({path:'build/build.png'});
   const directory=el('#buildList');
   assert(await directory.evaluate(e=>e.scrollHeight>e.clientHeight));
   await directory.evaluate(e=>e.scrollTop=400);
   await el('#buildSearchInput').fill('蒸汽');
   assert.equal(await directory.evaluate(e=>e.scrollTop),0);
   await tap('#sheetCloseBtn');

 }
 assert.deepEqual(errors,[]);
 console.log('touch UI OK');
 }catch(e){await page.screenshot({path:'build/ui.png'});throw e}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
