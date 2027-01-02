const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{for(const key of process.argv.slice(3).length?process.argv.slice(3):['multi','dense']){
 const dir=fs.mkdtempSync(path.resolve('build/stress-run-'));
 const save=JSON.parse(fs.readFileSync('build/stress-'+(key==='flows'?'dense':key)+'.json'));
 if(key==='flows'){
   save.st.iron_rod=save.st.iron_bolt=1e7;
   for(const n of save.nd)if(n.m==='bender'&&!n.cpu){
     n.m='lathe';n.r=['r_rod_iron','r_bolt_iron','r_screw_iron'][n.x%3];
   }
 }
 save.ts=Date.now()+60000;
 fs.writeFileSync(path.join(dir,'save.json'),JSON.stringify(save));
 const server=spawn('java',['-Xmx2g','-cp',process.argv[2],'com.gtnh.stargate.Desktop'],{env:{...process.env,GTNH_PC_TEST_DIR:dir},stdio:'inherit'});
 const p=await browser.newPage({viewport:{width:1440,height:900}});
 try{
 p.on('pageerror',e=>console.log(e.message));
 const url=path.join(dir,'url.txt');
 for(let i=0;i<160&&!fs.existsSync(url);i++)await wait(50);
 await p.goto(fs.readFileSync(url,'utf8'));await wait(1300);
 console.log('fps, first frame ms, p95 ms, worst ms, >100ms count, DOM size');
 console.log(key,await p.locator('#zoneInfoBadge').innerText());
 const sample=async(name,sel,duration)=>console.log(name,await p.evaluate(async([sel,duration])=>{
 const start=performance.now();let last=start,dt=[];
 if(sel)document.querySelector(sel).click();
 do{await new Promise(requestAnimationFrame);const t=performance.now();dt.push(t-last);last=t;}while(last-start<duration||dt.length<3);
 const first=dt[0];dt.sort((a,b)=>a-b);
 return [Math.round(dt.length*1000/(last-start)),Math.round(first),Math.round(dt[Math.floor(dt.length*.95)]),Math.round(dt.at(-1)),dt.filter(t=>t>100).length,document.querySelectorAll('*').length];
 },[sel,duration]));
 await sample('grid',null,4000);
 if(key==='flows'){
   await p.locator('#flowToggleBtn').click();
   await sample('grid without flows',null,4000);
 }
 await sample('power','#hudPowerBtn',1800);
 await p.evaluate(()=>document.querySelector('#sheetCloseBtn').click());await wait(500);
 await p.locator('[data-tab=me]').click();await wait(450);
 await p.locator('#terminal').waitFor({state:'visible'});
 await sample('AE','#terminal',1800);
 await p.evaluate(()=>document.querySelector('#sheetCloseBtn').click());await wait(500);
 await p.locator('[data-tab=grid]').click();await wait(450);
 await sample('lines','[data-tab=lines]',3000);
 }finally{server.kill();await p.close();}
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
