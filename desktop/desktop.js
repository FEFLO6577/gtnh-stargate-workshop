(()=>{
  const call=(method,...args)=>{
    const request=new XMLHttpRequest();
    request.open('POST','./api/'+method,false);
    request.send(JSON.stringify(args));
    if(request.status!==200)throw Error('本地游戏引擎请求失败 '+method);
    return method==='importBase64'?request.responseText==='true':request.responseText;
  };
  window.GTBridge=new Proxy({vibrate(){},setBarTheme(){},setOrientation(){}},{
    get:(target,key)=>target[key]||((...args)=>call(key,...args))
  });
  document.documentElement.classList.add('is-desktop');
  addEventListener('pagehide',()=>navigator.sendBeacon('./api/close','[]'));
  addEventListener('keydown',e=>{
    if(e.repeat||e.altKey)return;
    if((e.ctrlKey||e.metaKey)&&e.code==='KeyK'){
      const s=[document.getElementById('buildSearchInput'),document.getElementById('neiSearch'),document.getElementById('codexQuery'),document.getElementById('patternQuery'),document.getElementById('lineSearch'),document.getElementById('meSearch')].find(el=>el&&el.offsetParent);
      if(s){e.preventDefault();s.focus();s.select();}
      return;
    }
    if(e.ctrlKey||e.metaKey||e.target.closest('textarea,input,select,[contenteditable]'))return;
    const click=id=>document.getElementById(id)?.click();
    if(e.key==='/'){
      const s=[document.getElementById('buildSearchInput'),document.getElementById('neiSearch'),document.getElementById('codexQuery'),document.getElementById('patternQuery'),document.getElementById('lineSearch'),document.getElementById('meSearch')].find(el=>el&&el.offsetParent);
      if(s){e.preventDefault();s.focus();s.select();}
      return;
    }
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
