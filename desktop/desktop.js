(()=>{
  const call=(method,...args)=>{
    const request=new XMLHttpRequest();
    request.open('POST','./api/'+method,false);
    request.send(JSON.stringify(args));
    if(request.status!==200)throw Error('本地游戏引擎请求失败 '+method);
    const warning=document.getElementById('saveWarning');
    if(request.getResponseHeader('X-Save-Failed')==='1'){
      let errMsg='';
      const rawErr=request.getResponseHeader('X-Save-Err');
      if(rawErr){try{errMsg=decodeURIComponent(escape(atob(rawErr)));}catch{}}
      window.__gtSaveState={ok:false,err:errMsg||'写入失败',at:Date.now()};
      if(!warning && document.body){
        const bar=document.createElement('div');
        bar.id='saveWarning';
        bar.setAttribute('role','alert');
        bar.style.cssText='position:fixed;top:0;left:10%;width:80%;z-index:2147483647;background:#911;color:white;text-align:center;padding:5px 8px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:12px;';
        const sp=document.createElement('span');
        sp.textContent='存档写入失败（'+(errMsg||'请检查权限/磁盘空间')+'），进度仅在内存中。';
        const btn=document.createElement('button');
        btn.type='button';btn.id='saveRetryBtn';btn.textContent='重试保存';
        btn.style.cssText='background:#fff;color:#911;border:0;padding:2px 8px;font-weight:700;cursor:pointer;';
        btn.onclick=()=>{const ok=call('saveNow')==='ok';if(ok){bar.remove();window.__gtSaveState={ok:true,err:'',at:Date.now()};}};
        bar.append(sp,btn);
        document.body.append(bar);
      }
    }else{
      warning?.remove();
      if(method==='saveNow'||!['getSnapshot','saveMeta','previewImportBase64','copyText','exportBase64','openSavesDir'].includes(method)){
        window.__gtSaveState={ok:true,err:'',at:Date.now()};
      }
    }
    return method==='importBase64'?request.responseText==='true':request.responseText;
  };
  window.GTBridge=new Proxy({vibrate(){},setBarTheme(){},setOrientation(){}},{
    get:(target,key)=>target[key]||((...args)=>call(key,...args))
  });
  addEventListener('wheel',e=>{
    if(e.ctrlKey){e.preventDefault();e.stopImmediatePropagation();}
  },{capture:true,passive:false});
  addEventListener('keydown',e=>{
    if(e.ctrlKey&&['+','=','-','_','0'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();}
  },true);
  document.documentElement.classList.add('is-desktop');
  addEventListener('pagehide',()=>navigator.sendBeacon('./api/close','[]'));
  addEventListener('keydown',e=>{
    if(e.repeat||e.altKey)return;
    const editing=e.target.closest('textarea,input,select,[contenteditable]');
    if(e.key==='Escape'&&editing?.matches('input[type=search],input.search-input')){
      e.preventDefault();
      if(editing.value){editing.value='';editing.dispatchEvent(new Event('input',{bubbles:true}));}
      else editing.blur();
      return;
    }
    if(((e.ctrlKey||e.metaKey)&&e.code==='KeyK')||(!editing&&e.key==='/'&&!e.ctrlKey&&!e.metaKey)){
      const scope=document.querySelector('#sheetScrim:not(.hidden)')||document;
      const s=[...scope.querySelectorAll('input.search-input,input[type=search],#neiSearch,#codexQuery,#patternQuery')].find(el=>el.offsetParent&&!el.disabled);
      if(s){e.preventDefault();s.focus();s.select();}
      return;
    }
    if(e.ctrlKey||e.metaKey||editing)return;
    const click=id=>document.getElementById(id)?.click();
    if(!document.getElementById('sheetScrim').classList.contains('hidden')){
      if(e.key==='Escape')click('sheetCloseBtn');
      return;
    }
    if(window.GTNei&&window.GTNei.handleKey&&window.GTNei.handleKey(e))return;
    if(e.code==='KeyP')click('pauseBtn');
    if(e.code==='KeyF')click('centerBtn');
    if(e.code==='KeyM')click('flowToggleBtn');
    if(e.code==='KeyG')click('pinFoldBtn');
    if(e.key==='='||e.key==='+')click('zoomInBtn');
    if(e.key==='-'||e.key==='_')click('zoomOutBtn');
    if(e.key==='Escape'&&document.getElementById('cancelBrushBtn').offsetWidth)click('cancelBrushBtn');
    if(e.code==='KeyB'&&document.getElementById('openBuildBtn').offsetWidth)click('openBuildBtn');
    if(/^[1-6]$/.test(e.key))document.querySelectorAll('.nav-btn')[+e.key-1]?.click();
  });
  addEventListener('contextmenu',e=>{
    const cancel=document.getElementById('cancelBrushBtn');
    if(e.target.closest('#factoryCanvas')&&cancel&&cancel.offsetWidth){
      e.preventDefault();
      cancel.click();
    }
  });
  addEventListener('wheel',e=>{
    const strip=e.target.closest('.filter-strip,.zone-bar,.bq-chapters');
    if(strip&&strip.scrollWidth>strip.clientWidth&&e.deltaY){strip.scrollLeft+=e.deltaY;e.preventDefault();}
  },{passive:false});
})();
