// Load only the selected recipe map. A stale fetch must never replace a newer sheet.
async function openRegistry(openSheet,catalog,esc) {
  openSheet('GTNH 2.9.2 · 离线图鉴','registry');
  const root=document.createElement('div');
  root.className='stack-list';
  document.getElementById('sheetBody').replaceChildren(root);
  const load=async key=>{
    const res=await fetch('./registry/'+key+'.json');
    if(!res.ok)throw Error(key);
    return res.json();
  };
  const local=new Map(catalog.machines.map(m=>[m.metaId,m.name]));
  root.textContent='正在加载控制器索引…';
  try {
    const [machines,maps]=await Promise.all(['machines','maps'].map(load));
    root.innerHTML=`<div class="sub">原包注册记录，含变体和仅展示配方。标有中文游戏名的控制器已关联，实际建造和生产以游戏目录为准。</div>
      <select class="search-input" id="source"><option value="">全部多方块</option><option>GTNL</option><option>TST</option><option>GTNH</option><option value="all">全部已索引机器</option><option value="maps">全部非空配方表</option></select>
      <input class="search-input" placeholder="机器名、编号或配方表" id="registryQuery">
      <div class="stack-list" id="records"></div><div class="stack-list" id="detail" hidden></div>`;
    const find=id=>root.querySelector('#'+id);
    const source=find('source'),query=find('registryQuery'),rows=find('records'),detail=find('detail');
    function page(host,list,render,start=0) {
      host.innerHTML=`<div class="card-row"><button class="btn sm" ${start?'':'disabled'}>上一页</button>
        ${list.length?start+1:0}–${Math.min(start+20,list.length)} / ${list.length}
        <button class="btn sm" ${start+20>=list.length?'disabled':''}>下一页</button></div>`+
        list.slice(start,start+20).map(render).join('');
      host.firstChild.children[0].onclick=()=>page(host,list,render,start-20);
      host.firstChild.children[1].onclick=()=>page(host,list,render,start+20);
      host.querySelectorAll('[data-map]').forEach(btn=>btn.onclick=()=>show(btn.dataset.map));
    }
    const link=k=>maps[k]?`<button class="btn sm" style="white-space:normal;height:auto;overflow-wrap:anywhere" data-map="${esc(k)}">${esc(k)} · ${maps[k][1]}</button>`:'';
    function filter(){
      const q=query.value.trim().toLowerCase(),mode=source.value;
      if(mode==='maps')return page(rows,Object.keys(maps).filter(k=>k.toLowerCase().includes(q)),link);
      page(rows,machines.filter(([id,en,mod,multi,groups,cls])=>
        (mode==='all'||(multi&&(!mode||mod===mode)))&&
        [id,en,local.get(id),groups,cls].join(' ').toLowerCase().includes(q)),
        ([id,en,mod,multi,groups,cls])=>`<div class="card" style="overflow-wrap:anywhere"><div class="sub">${mod} · #${id} ${esc(local.get(id))}</div>
        <b>${esc(en||cls)}</b>${groups.map(link).join('')||'<div class="sub">未找到直接关联的配方表</div>'}</div>`);
    }
    source.onchange=query.oninput=filter;filter();
    let items;
    async function show(key){
      const scroll=root.parentElement.scrollTop;
      rows.style.display=query.style.display=source.style.display='none';
      detail.hidden=false;
      detail.innerHTML=`<button class="btn">返回检索</button><div class="sub" style="overflow-wrap:anywhere">${esc(key)} · 原始时间 · 数量 0 为工具或配置</div>
        <input class="search-input" placeholder="输入或输出的英文名 / 注册 ID"><div class="stack-list">加载中…</div>`;
      root.parentElement.scrollTop=0;
      const [back,,search,results]=detail.children;
      back.onclick=()=>{
        detail.replaceChildren();detail.hidden=true;
        rows.style.display=query.style.display=source.style.display='';
        root.parentElement.scrollTop=scroll;
      };
      try{
        const [dict,data]=await Promise.all([items||load('items'),load(maps[key][0])]);
        items=dict;
        const io=(arr,prob)=>arr.map(([i,q,tag],k)=>{
          const [name,id]=dict[i];
          return esc(name||id)+(id==='fluid'?'':` <small>${esc(id)}</small>`)+
            ` × ${q}${id==='fluid'?' L':''}${tag?' [NBT]':''}${prob&&prob[k]!==10000?' ('+prob[k]/100+'%)':''}`;
        }).join(' + ')||'—';
        function update(){
          const q=search.value.trim().toLowerCase();
          const match=([i])=>dict[i].some(x=>x.toLowerCase().includes(q));
          page(results,q?data.filter(r=>r[5].some(match)||r[6].some(match)):data,
            ([eu,t,spec,on,fake,a,b,pa,pb,extra])=>`<div class="card" style="overflow-wrap:anywhere">
              <div class="sub">${eu} EU/t · ${t/20}s ${spec?'特殊值 '+spec:''} ${extra?'特殊条件':''} ${on?'':'禁用'} ${fake?'仅展示':''}</div>
              <div>${io(a,pa)}</div><b>→ ${io(b,pb)}</b></div>`);
        }
        search.oninput=update;update();
      }catch{results.textContent='无法读取配方表';}
    }
  }catch{root.textContent='无法读取整合包索引';}
}
