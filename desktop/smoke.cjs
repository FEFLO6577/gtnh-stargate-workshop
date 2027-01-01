const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{spawn}=require('child_process');
const {chromium}=require('playwright-core');
const dir=fs.mkdtempSync(path.resolve('build/smoke-')),url=path.join(dir,'url.txt');
const web=process.argv[2].endsWith('GTNH-WebUI.exe');
const save=path.join(path.dirname(process.argv[2]),'saves','save.json');
if(web&&fs.existsSync(save))throw Error('Only test a clean, unpacked copy');
async function test(){
 const b=await chromium.launch({channel:'msedge',headless:true});
 try{
 for(let i=0;i<2;i++){
  if(fs.existsSync(url))fs.unlinkSync(url);
  const p=spawn(path.resolve(process.argv[2]),[],{windowsHide:true,env:{...process.env,GTNH_PC_TEST_DIR:dir}});
  const done=new Promise(resolve=>p.once('exit',resolve));
  try{
   for(let k=0;k<100&&!fs.existsSync(url);k++)await new Promise(r=>setTimeout(r,100));
   const page=await b.newPage({viewport:{width:1360,height:810}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(()=>localStorage.setItem('gtnh_tut_done','1'));
   await page.goto(fs.readFileSync(url,'utf8'));
   await page.waitForTimeout(1600);
   const state=()=>page.evaluate(()=>JSON.parse(GTBridge.getSnapshot()));
   if(web){
      await page.locator('#webSave').click({timeout:3000});
      assert(fs.existsSync(save));
      assert.equal(JSON.parse(fs.readFileSync(save,'utf8')).v,6);
      assert.equal((await page.request.get(new URL('saves/save.json',page.url()).href)).status(),404);
   }
   const s=await state();
   console.log('cycle',i,'time',s.playSec,'nodes',s.nodes.length,'paused',s.paused);
   assert(s.nodes.length>0&&s.playSec>=1);
   assert.equal(s.paused,!!i);
   if(!i){
     await page.screenshot({path:'build/pc-preview.png'});
     await page.keyboard.press('b');await page.locator('#buildSearchInput').waitFor({timeout:3000});
     await page.keyboard.press('Escape');await page.keyboard.press('3');
     await page.locator('#terminal').click({timeout:3000});
     await page.locator('#pattern').selectOption('iron_screw',{timeout:3000});
     await page.locator('#preview').click();
     await page.keyboard.press('Escape');
     assert(await page.evaluate(()=>GTBridge.importBase64(GTBridge.exportBase64())));
     await page.keyboard.press('p');assert((await state()).paused);
   }
   assert.deepEqual(errors,[]);
   await page.close();
   assert.equal(await Promise.race([done,new Promise(r=>setTimeout(()=>r('timeout'),8000))]),0);
  }finally{if(p.exitCode===null)p.kill()}
 }
 }finally{await b.close()}
}
test().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
