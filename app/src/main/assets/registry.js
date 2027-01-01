// Endfield-style graphic encyclopedia: shows ONLY recipes and machines present in the game,
// localized using local GTNH zh_CN.lang recipe map names (assets/registry/zh_maps.json).
async function openRegistry(openSheet, catalog, esc, opts = {}) {
  openSheet('工业图鉴 · 机器与配方', 'registry');
  const root = document.createElement('div');
  root.className = 'codex-shell';
  document.getElementById('sheetBody').replaceChildren(root);

  let zhMaps = {};
  try {
    const res = await fetch('./registry/zh_maps.json');
    if (res.ok) zhMaps = await res.json();
  } catch {}

  const mapLabel = key => {
    if (!key) return '通用工艺';
    return zhMaps[key] || key.replace(/^gt\.recipe\./, '').replace(/^tst\.recipe\./, '').replace(/RecipeMap\.name$/, '');
  };
  const fmt = v => {
    if (!Number.isFinite(v)) return '0';
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1) + 'M';
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(v % 1000 === 0 ? 0 : 1) + 'K';
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  };

  // Pre-group only playable recipes by machine id
  const recByMachine = new Map();
  catalog.machines.forEach(m => recByMachine.set(m.id, []));
  catalog.recipes.forEach(r => {
    (r.machines || []).forEach(mid => {
      if (recByMachine.has(mid)) recByMachine.get(mid).push(r);
    });
  });

  root.innerHTML = `
    <div class="codex-bar">
      <div class="filter-strip" id="codexModStrip">
        <button class="chip active" data-cm="">全部 (${catalog.machines.length})</button>
        <button class="chip" data-cm="multi">多方块</button>
        <button class="chip" data-cm="single">单方块</button>
        <button class="chip" data-cm="GTNH">GTNH</button>
        <button class="chip" data-cm="GTNL">GTNL</button>
        <button class="chip" data-cm="TST">TST</button>
        <button class="chip" data-cm="other">魔法生态</button>
      </div>
      <div class="codex-search-row">
        <input class="search-input" id="codexQuery" placeholder="搜机器名、产物、配方或配方表（如 线圈、洗矿、聚变）">
        <select class="search-input" id="codexTier" style="width:92px;flex-shrink:0;">
          <option value="">全部电压</option>
          ${catalog.tiers.map(t => `<option value="${t.id}">${t.code}</option>`).join('')}
        </select>
      </div>
    </div>
    <div id="codexList" class="codex-grid"></div>
    <div id="codexDetail" class="codex-detail hidden"></div>
  `;

  let modFilter = '';
  const queryEl = root.querySelector('#codexQuery');
  const tierEl = root.querySelector('#codexTier');
  const listEl = root.querySelector('#codexList');
  const detailEl = root.querySelector('#codexDetail');
  const barEl = root.querySelector('.codex-bar');

  function renderGrid() {
    const q = queryEl.value.trim().toLowerCase();
    const tVal = tierEl.value;
    const filtered = catalog.machines.filter(m => {
      const recs = recByMachine.get(m.id) || [];
      if (!recs.length) return false;
      if (modFilter === 'multi' && m.kind !== 'multi') return false;
      if (modFilter === 'single' && m.kind !== 'single') return false;
      if (modFilter === 'other' && !['MAGIC', 'BEE', 'CROP'].includes(m.mod)) return false;
      if (['GTNH', 'GTNL', 'TST'].includes(modFilter) && m.mod !== modFilter) return false;
      if (tVal !== '') {
        const tv = Number(tVal);
        if (tv < m.minTier || tv > m.maxTier) return false;
      }
      if (!q) return true;
      const mapNames = (m.registeredMaps || []).map(mapLabel).join(' ');
      const recNames = recs.map(r => r.name + ' ' + mapLabel(r.sourceMap)).join(' ');
      return [m.name, m.desc, m.mod, m.metaId || '', mapNames, recNames].join(' ').toLowerCase().includes(q);
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="ae-empty" style="grid-column:1/-1;">没有找到匹配的机器或配方。</div>`;
      return;
    }

    listEl.innerHTML = filtered.map(m => {
      const recs = recByMachine.get(m.id) || [];
      const tObj = catalog.tiers[Math.min(m.minTier, catalog.tiers.length - 1)];
      const thumb = window.GTSprites ? window.GTSprites.getMachineThumbUrl(m, tObj.color) : '';
      const mapTag = (m.registeredMaps || [])[0] ? mapLabel(m.registeredMaps[0]) : (m.kind === 'multi' ? '多方块工艺' : '单方块工艺');
      return `<button class="codex-card" data-open-mach="${esc(m.id)}">
        <div class="codex-card-head">
          ${thumb ? `<img class="machine-thumb" src="${thumb}" alt="">` : ''}
          <div style="min-width:0;flex:1;">
            <div class="codex-card-name">${esc(m.name)}</div>
            <div class="codex-card-tags">
              <span class="tier-chip" style="color:${tObj.color};">${tObj.code}</span>
              <span class="tag mono">${m.mod}</span>
              <span class="tag mono">${m.w}×${m.h}</span>
            </div>
          </div>
        </div>
        <div class="codex-card-foot mono tnum">
          <span>${esc(mapTag)}</span>
          <b>${recs.length} 配方 ▸</b>
        </div>
      </button>`;
    }).join('');

    listEl.querySelectorAll('[data-open-mach]').forEach(b => {
      b.onclick = () => showMachineDetail(b.dataset.openMach);
    });
  }

  function showMachineDetail(mId) {
    const m = catalog.machineById[mId];
    if (!m) return;
    const recs = recByMachine.get(m.id) || [];
    const tObj = catalog.tiers[Math.min(m.minTier, catalog.tiers.length - 1)];
    const thumb = window.GTSprites ? window.GTSprites.getMachineThumbUrl(m, tObj.color) : '';
    const scrollY = root.parentElement.scrollTop;

    barEl.classList.add('hidden');
    listEl.classList.add('hidden');
    detailEl.classList.remove('hidden');
    root.parentElement.scrollTop = 0;

    const renderRecs = (q = '') => {
      const ql = q.trim().toLowerCase();
      const shown = ql ? recs.filter(r => {
        const names = [...Object.keys(r.in), ...Object.keys(r.out)].map(id => catalog.itemById[id]?.name || id).join(' ');
        return (r.name + ' ' + names + ' ' + mapLabel(r.sourceMap)).toLowerCase().includes(ql);
      }) : recs;
      return shown.map(r => {
        const rt = catalog.tiers[Math.min(r.tier, catalog.tiers.length - 1)];
        const baseSec = fmt(r.eu < 0 || r.steam < 0 ? r.dur : Math.min(r.dur, Math.sqrt(2 * r.dur)));
        const inSlots = Object.entries(r.in).map(([id, qty]) => {
          const it = catalog.itemById[id];
          const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color) : '';
          return `<span class="rc-slot" data-codex-item="${esc(id)}" title="${esc(it.name)} × ${fmt(qty)}"><img src="${ic}" alt=""><b>${fmt(qty)}</b></span>`;
        }).join('') || '<span class="rc-slot empty">—</span>';
        const outSlots = Object.entries(r.out).map(([id, qty]) => {
          const it = catalog.itemById[id];
          const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color) : '';
          const bps = r.outChance?.[id];
          const chTxt = bps && bps < 10000 ? `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%` : '';
          return `<span class="rc-slot ${chTxt ? 'chance' : 'out'}" data-codex-item="${esc(id)}" title="${esc(it.name)} × ${fmt(qty)}${chTxt ? ' (' + chTxt + ')' : ''}"><img src="${ic}" alt=""><b>${fmt(qty)}</b>${chTxt ? `<em>${chTxt}</em>` : ''}</span>`;
        }).join('') || `<span class="rc-slot out"><b>${r.eu < 0 ? '+' + fmt(-r.eu) : '蒸汽'}</b></span>`;
        return `<div class="ef-rec">
          <div class="card-row">
            <span class="ef-rec-title">${r.circuit != null ? `<span class="tag mono">C${r.circuit}</span> ` : ''}${esc(r.name)}</span>
            <span class="tier-chip" style="color:${rt.color};">${r.steam > 0 && r.tier < 2 ? '蒸汽 ' + r.steam + 'L/s' : rt.code}${r.eu > 0 ? ' · ' + fmt(r.eu) + 'EU/t' : ''}</span>
          </div>
          <div class="ef-rec-flow">
            <div class="ef-rec-slots">${inSlots}</div>
            <div class="ef-rec-mid mono tnum"><span>▸▸▸</span><small>${baseSec}s</small></div>
            <div class="ef-rec-slots">${outSlots}</div>
          </div>
          <div class="sub mono tnum">${esc(mapLabel(r.sourceMap))}${r.sourceTicks ? ' · 原时间 ' + (r.sourceTicks / 20).toFixed(1) + 's' : ''}${r.die ? ' · ' + esc(r.die) : ''}</div>
        </div>`;
      }).join('') || '<div class="ae-empty">没有匹配的配方。</div>';
    };

    detailEl.innerHTML = `
      <div class="codex-detail-head">
        <button class="btn sm" id="codexBackBtn">← 返回图鉴</button>
        <button class="btn sm primary" id="codexBuildBtn">去建造此机器</button>
      </div>
      <div class="card" style="padding:9px 11px;">
        <div class="card-row" style="align-items:flex-start;">
          ${thumb ? `<img class="machine-thumb" src="${thumb}" alt="">` : ''}
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;">
              <b style="font-size:14px;">${esc(m.name)}</b>
              <span class="tier-chip" style="color:${tObj.color};">${tObj.code}–${catalog.tiers[m.maxTier].code}</span>
              <span class="tag mono">${m.mod} · ${m.w}×${m.h} · 并行 ${m.parallelBase}</span>
            </div>
            <div class="sub" style="margin-top:2px;">${esc(m.desc || '')}</div>
          </div>
        </div>
      </div>
      <input class="search-input" id="codexRecQuery" placeholder="筛选此机器的配方或物品">
      <div class="stack-list" id="codexRecBox">${renderRecs()}</div>
    `;

    const bindItemClicks = () => {
      if (!opts.onOpenItem) return;
      detailEl.querySelectorAll('[data-codex-item]').forEach(el => {
        el.style.cursor = 'pointer';
        el.onclick = () => opts.onOpenItem(el.dataset.codexItem);
      });
    };
    bindItemClicks();
    detailEl.querySelector('#codexRecQuery').oninput = e => {
      detailEl.querySelector('#codexRecBox').innerHTML = renderRecs(e.target.value);
      bindItemClicks();
    };
    detailEl.querySelector('#codexBackBtn').onclick = () => {
      detailEl.classList.add('hidden');
      detailEl.innerHTML = '';
      barEl.classList.remove('hidden');
      listEl.classList.remove('hidden');
      root.parentElement.scrollTop = scrollY;
    };
    detailEl.querySelector('#codexBuildBtn').onclick = () => {
      if (opts.onJumpBuild) opts.onJumpBuild(m.id);
    };
  }

  root.querySelectorAll('[data-cm]').forEach(btn => {
    btn.onclick = () => {
      modFilter = btn.dataset.cm;
      root.querySelectorAll('[data-cm]').forEach(x => x.classList.toggle('active', x === btn));
      renderGrid();
    };
  });
  queryEl.oninput = renderGrid;
  tierEl.onchange = renderGrid;
  renderGrid();
}
