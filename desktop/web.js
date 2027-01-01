(()=>{
  const save=document.createElement('button');
  save.id='webSave';
  save.className='icon-btn';
  save.style.cssText='width:auto;padding:0 9px;font-size:12px;font-weight:bold';
  save.textContent='保存';
  save.title='保存到启动器旁的 saves/save.json（Ctrl+S）';
  let timer;
  save.onclick=()=>{
    clearTimeout(timer);
    try{
      if(window.GTBridge.saveNow()!=='ok')throw Error();
      save.textContent='已保存';
    }catch{save.textContent='保存失败';}
    timer=setTimeout(()=>save.textContent='保存',2000);
  };
  document.querySelector('.hud-actions').prepend(save);
  addEventListener('keydown',e=>{
    if(e.ctrlKey&&e.code==='KeyS'){e.preventDefault();save.click();}
  });
})();
