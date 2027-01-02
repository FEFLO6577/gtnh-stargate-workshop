// Classic GTNH NEI (Not Enough Items) Workbench
// Standalone sidebar view with:
// - Right-side full item grid + @mod / tier / stock / fluid filters + bottom search bar
// - Center recipe / uses / machine explorer with history stack (Back / Forward)
// - Left/top persistent Bookmarks rail ('A' key or star button)
// - Mouse: Left-click [R] Recipe, Right-click [U] Uses, Hover tooltip, [Backspace] Back
// - Direct integration with ME auto-craft, AE missing-parts fill, deployed node jump, and placement
window.GTNei = (() => {
  'use strict';

  const BOOKMARK_KEY = 'gtnh_nei_bookmarks';
  let mounted = false;
  let rootEl = null;
  let ctx = null; // { catalog, esc, fmt, getStock, getNet, getNodes, supports, modelCost, canAfford, onTerminal, onMissingCraft, onPlaceMachine, onJumpNode, onTogglePin, isPinned, toast }
  let zhMaps = {};
  let zhLoaded = false;

  // Precomputed indices
  let producersByItem = new Map();
  let consumersByItem = new Map();
  let machineUsesByItem = new Map();
  let recByMachine = new Map();

  // State
  let mode = 'recipe'; // 'recipe' | 'uses' | 'tree' | 'calc' | 'machines' | 'bookmarks'
  let mobilePane = 'items'; // 'items' | 'center' | 'machines' | 'bookmarks'
  let selectedType = 'item'; // 'item' | 'machine'
  let selectedId = null;
  let selectedMapKey = ''; // '' = all recipe maps / machines
  let history = [];
  let histIdx = -1;
  let bookmarks = [];
  let sideFilter = 'all'; // 'all' | 'solid' | 'fluid' | 'craftable' | 'stocked'
  let sideTier = '';
  let sideQuery = '';
  let hideLocked = false; // N03: 隐藏未解锁配方与物品
  let machFilter = '';
  let machTier = '';
  let machQuery = '';
  let recQuery = '';
  let calcQty = 64;
  let calcMode = 'total'; // 'total' | 'per_sec'
  let calcTier = 2;
  const calcRoutePick = new Map(); // itemId -> recipeId
  let longPressTimer = 0;
  let suppressNextClick = false;
  let hoveredItemId = null;
  let hoverTipVis = false;
  let lastStockHash = '';
  let tipEl = null;
  let lastTipX = -9999;
  let lastTipY = -9999;

  try {
    const raw = JSON.parse(localStorage.getItem(BOOKMARK_KEY) || '[]');
    if (Array.isArray(raw)) bookmarks = raw.filter(x => typeof x === 'string');
  } catch { bookmarks = []; }

  function saveBookmarks() {
    try { localStorage.setItem(BOOKMARK_KEY, JSON.stringify(bookmarks)); } catch {}
  }

  function isBookmarked(id) {
    return bookmarks.includes(id);
  }

  function toggleBookmark(id, notify = true) {
    if (!id || !ctx?.catalog?.itemById?.[id]) return;
    const i = bookmarks.indexOf(id);
    if (i >= 0) {
      bookmarks.splice(i, 1);
      if (notify) ctx.toast?.(`已移除 NEI 书签：${ctx.catalog.itemById[id].name}`, 'accent');
    } else {
      bookmarks.unshift(id);
      if (bookmarks.length > 60) bookmarks.pop();
      if (notify) ctx.toast?.(`已加入 NEI 书签：${ctx.catalog.itemById[id].name}`, 'ok');
    }
    saveBookmarks();
    renderBookmarks();
    syncBookmarkMarks(id);
    if (mode === 'bookmarks') renderCenter();
  }

  function mapLabel(key) {
    if (!key) return '通用工艺';
    return zhMaps[key] || key.replace(/^gt\.recipe\./, '').replace(/^tst\.recipe\./, '').replace(/RecipeMap\.name$/, '');
  }

  function buildIndices() {
    const catalog = ctx.catalog;
    producersByItem = new Map();
    consumersByItem = new Map();
    machineUsesByItem = new Map();
    recByMachine = new Map();
    catalog.items.forEach(it => {
      producersByItem.set(it.id, []);
      consumersByItem.set(it.id, []);
      machineUsesByItem.set(it.id, []);
    });
    catalog.machines.forEach(m => {
      recByMachine.set(m.id, []);
      Object.entries(m.cost || {}).forEach(([itemId, qty]) => {
        if (machineUsesByItem.has(itemId)) {
          machineUsesByItem.get(itemId).push({ m, qty });
        }
      });
    });
    catalog.recipes.forEach(r => {
      (r.machines || []).forEach(mid => {
        if (recByMachine.has(mid)) recByMachine.get(mid).push(r);
      });
      Object.keys(r.out || {}).forEach(itemId => {
        if (producersByItem.has(itemId)) producersByItem.get(itemId).push(r);
      });
      Object.keys(r.in || {}).forEach(itemId => {
        if (consumersByItem.has(itemId)) consumersByItem.get(itemId).push(r);
      });
    });
  }

  function ensureZhMaps() {
    if (zhLoaded) return;
    zhLoaded = true;
    fetch('./registry/zh_maps.json').then(r => r.ok ? r.json() : {}).then(data => {
      zhMaps = data || {};
      if (mounted && rootEl && !rootEl.closest('.view')?.classList.contains('hidden')) {
        renderCenter();
      }
    }).catch(() => {});
  }

  function pushHistory(type, id, nextMode) {
    const centerEl = rootEl?.querySelector('#neiCenterBody');
    const cur = history[histIdx];
    if (cur && centerEl) cur.scrollTop = centerEl.scrollTop || 0;
    if (cur && cur.type === type && cur.id === id && cur.mode === nextMode) return;
    history = history.slice(0, histIdx + 1);
    history.push({
      type, id, mode: nextMode,
      sideFilter, sideTier, sideQuery, hideLocked, selectedMapKey,
      scrollTop: 0,
    });
    if (history.length > 50) history.shift();
    histIdx = history.length - 1;
  }

  function applyEntry(entry) {
    if (!entry) return;
    selectedType = entry.type;
    selectedId = entry.id;
    mode = entry.mode || 'recipe';
    selectedMapKey = entry.selectedMapKey || '';
    if (entry.sideFilter !== undefined) sideFilter = entry.sideFilter;
    if (entry.sideTier !== undefined) sideTier = entry.sideTier;
    if (entry.sideQuery !== undefined) sideQuery = entry.sideQuery;
    if (entry.hideLocked !== undefined) hideLocked = !!entry.hideLocked;
    recQuery = '';
    mobilePane = entry.type === 'machine' ? 'center' : (mode === 'bookmarks' ? 'bookmarks' : 'center');
    if (rootEl) {
      rootEl.querySelectorAll('[data-ns-f]').forEach(x => x.classList.toggle('active', x.dataset.nsF === sideFilter));
      const tSel = rootEl.querySelector('#neiSideTier'); if (tSel) tSel.value = sideTier;
      const sInp = rootEl.querySelector('#neiSearch'); if (sInp && sInp.value !== sideQuery) sInp.value = sideQuery;
      const hlBtn = rootEl.querySelector('#neiHideLockedBtn'); if (hlBtn) hlBtn.classList.toggle('active', hideLocked);
      renderSideGrid();
    }
    syncModeUI();
    renderCenter();
    const centerEl = rootEl?.querySelector('#neiCenterBody');
    if (centerEl) requestAnimationFrame(() => { centerEl.scrollTop = entry.scrollTop || 0; });
    updateHistoryButtons();
  }

  function goBack() {
    if (histIdx > 0) {
      histIdx--;
      applyEntry(history[histIdx]);
      return true;
    }
    return false;
  }

  function goForward() {
    if (histIdx < history.length - 1) {
      histIdx++;
      applyEntry(history[histIdx]);
      return true;
    }
    return false;
  }

  function updateHistoryButtons() {
    if (!rootEl) return;
    const back = rootEl.querySelector('#neiBackBtn');
    const fwd = rootEl.querySelector('#neiFwdBtn');
    if (back) back.disabled = histIdx <= 0;
    if (fwd) fwd.disabled = histIdx >= history.length - 1;
  }

  function openItem(itemId, nextMode = 'recipe') {
    if (!ctx?.catalog?.itemById?.[itemId]) return;
    if (!mounted) mount(document.getElementById('neiRoot'), ctx);
    hideTooltip();
    selectedType = 'item';
    selectedId = itemId;
    mode = nextMode === 'uses' ? 'uses' : 'recipe';
    selectedMapKey = '';
    recQuery = '';
    mobilePane = 'center';
    pushHistory('item', itemId, mode);
    syncModeUI();
    renderCenter();
    renderSideSelection();
    updateHistoryButtons();
  }

  function openMachine(mId) {
    if (!ctx?.catalog?.machineById?.[mId]) return;
    if (!mounted) mount(document.getElementById('neiRoot'), ctx);
    hideTooltip();
    selectedType = 'machine';
    selectedId = mId;
    mode = 'machines';
    selectedMapKey = '';
    recQuery = '';
    mobilePane = 'center';
    pushHistory('machine', mId, 'machines');
    syncModeUI();
    renderCenter();
    updateHistoryButtons();
  }

  function switchMode(nextMode) {
    hideTooltip();
    mode = nextMode;
    if (nextMode === 'machines') {
      mobilePane = 'machines';
      if (selectedType !== 'machine') selectedId = null;
    } else if (nextMode === 'bookmarks') {
      mobilePane = 'bookmarks';
    } else {
      selectedType = 'item';
      mobilePane = 'center';
      if (!selectedId || !ctx.catalog.itemById[selectedId]) {
        selectedId = bookmarks[0] || ctx.catalog.items[0]?.id || null;
      }
      if (selectedId) pushHistory('item', selectedId, nextMode);
    }
    selectedMapKey = '';
    syncModeUI();
    renderCenter();
    updateHistoryButtons();
  }

  function syncModeUI() {
    if (!rootEl) return;
    rootEl.dataset.mobilePane = mobilePane;
    rootEl.querySelectorAll('[data-nei-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.neiMode === mode);
    });
    rootEl.querySelectorAll('[data-nei-mpane]').forEach(b => {
      b.classList.toggle('active', b.dataset.neiMpane === mobilePane);
    });
  }

  function syncBookmarkMarks(itemId) {
    if (!rootEl) return;
    const bm = isBookmarked(itemId);
    rootEl.querySelectorAll(`[data-nei-item="${CSS.escape(itemId)}"]`).forEach(el => {
      el.classList.toggle('is-bm', bm);
    });
    const bmBtn = rootEl.querySelector('#neiBookmarkBtn');
    if (bmBtn && selectedType === 'item' && selectedId === itemId) {
      bmBtn.classList.toggle('active', bm);
      bmBtn.textContent = bm ? '★ 已存书签' : '☆ 书签 (A)';
    }
  }

  function renderSideSelection() {
    if (!rootEl) return;
    rootEl.querySelectorAll('#neiItemGrid .nei-slot').forEach(el => {
      el.classList.toggle('selected', selectedType === 'item' && el.dataset.neiItem === selectedId);
    });
  }

  function itemTooltipText(it) {
    const tObj = ctx.catalog.tiers[Math.min(it.tier, ctx.catalog.tiers.length - 1)];
    const st = ctx.getStock(it.idx);
    const net = ctx.getNet(it.idx);
    const prodN = (producersByItem.get(it.id) || []).length;
    const useN = (consumersByItem.get(it.id) || []).length;
    const bm = isBookmarked(it.id);
    return {
      name: it.name,
      sub: `${it.formula || it.id} · ${tObj?.code || ''}${it.fluid ? ' · 流体 (1B=1000mB)' : ''}`,
      stock: `ME 库存 ${ctx.fmtAeQty ? ctx.fmtAeQty(it, st) : (ctx.fmt(st) + (it.fluid ? ' mB' : ''))} · 净流 ${net >= 0 ? '+' : ''}${ctx.fmtAeQty ? ctx.fmtAeQty(it, net) : ctx.fmt(net)}/s`,
      counts: `配方 ${prodN} · 用途 ${useN}${bm ? ' · ★ 书签' : ''}`,
      hint: '左键/R 配方 · 右键/U 用途 · A 书签',
    };
  }

  function showTooltip(itemId, clientX, clientY) {
    if (!tipEl || !itemId) { hideTooltip(); return; }
    const it = ctx.catalog.itemById[itemId];
    if (!it) { hideTooltip(); return; }
    const changed = hoveredItemId !== itemId;
    hoveredItemId = itemId;
    if (changed) {
      const info = itemTooltipText(it);
      const tObj = ctx.catalog.tiers[Math.min(it.tier, ctx.catalog.tiers.length - 1)];
      tipEl.innerHTML = `
        <div class="nei-tip-title"><span>${ctx.esc(info.name)}</span><b class="mono" style="color:${tObj?.color || '#ece000'};">${ctx.esc(tObj?.code || '')}</b></div>
        <div class="nei-tip-sub mono">${ctx.esc(info.sub)}</div>
        <div class="nei-tip-stock mono tnum">${ctx.esc(info.stock)}</div>
        <div class="nei-tip-meta mono tnum">${ctx.esc(info.counts)}</div>
        <div class="nei-tip-hint mono">${ctx.esc(info.hint)}</div>
      `;
    }
    const w = 236, h = 104;
    let x = Math.round(clientX + 14);
    let y = Math.round(clientY + 14);
    if (x + w > window.innerWidth - 8) x = Math.max(8, Math.round(clientX - w - 12));
    if (y + h > window.innerHeight - 8) y = Math.max(8, Math.round(clientY - h - 12));
    if (x !== lastTipX || y !== lastTipY) {
      lastTipX = x;
      lastTipY = y;
      tipEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    if (!hoverTipVis) {
      hoverTipVis = true;
      tipEl.classList.add('visible');
    }
  }

  function hideTooltip() {
    hoveredItemId = null;
    if (!hoverTipVis || !tipEl) return;
    hoverTipVis = false;
    tipEl.classList.remove('visible');
    lastTipX = -9999;
    lastTipY = -9999;
    tipEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
  }

  function renderBookmarks() {
    if (!rootEl) return;
    const valid = bookmarks.filter(id => ctx.catalog.itemById[id]);
    if (valid.length !== bookmarks.length) {
      bookmarks = valid;
      saveBookmarks();
    }
    const rail = rootEl.querySelector('#neiBmRailList');
    if (rail) {
      rail.innerHTML = valid.length ? valid.map(id => {
        const it = ctx.catalog.itemById[id];
        const tc = ctx.catalog.tiers[it.tier]?.color || '#888';
        const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, tc) : '';
        const st = ctx.getStock(it.idx);
        return `<button type="button" class="nei-bm-item ${selectedType === 'item' && selectedId === id ? 'selected' : ''}" data-nei-item="${ctx.esc(id)}" title="${ctx.esc(it.name)}">
          ${ic ? `<img src="${ic}" alt="">` : ''}
          <span class="nei-bm-name">${ctx.esc(it.name)}</span>
          <b class="mono tnum" data-nei-stock="${it.idx}">${ctx.fmt(st)}</b>
        </button>`;
      }).join('') : '<div class="nei-bm-empty">按 A 或点 ☆<br>收藏常用物品</div>';
    }
    const countEl = rootEl.querySelector('#neiBmCount');
    if (countEl) countEl.textContent = valid.length ? String(valid.length) : '';
  }

  function renderSideGrid() {
    if (!rootEl) return;
    const gridEl = rootEl.querySelector('#neiItemGrid');
    const statEl = rootEl.querySelector('#neiSideStat');
    if (!gridEl) return;
    const rawQ = sideQuery.trim();
    const modMatches = [];
    const textTokens = [];
    for (const tok of rawQ.split(/\s+/).filter(Boolean)) {
      if (tok.startsWith('@') && tok.length > 1) modMatches.push(tok.slice(1).toLowerCase());
      else textTokens.push(tok.toLowerCase());
    }

    const items = ctx.catalog.items.filter(it => {
      if (sideFilter === 'solid' && it.fluid) return false;
      if (sideFilter === 'fluid' && !it.fluid) return false;
      if (sideFilter === 'craftable' && !(producersByItem.get(it.id)?.length)) return false;
      if (sideFilter === 'stocked' && ctx.getStock(it.idx) <= 0.001) return false;
      if (sideTier !== '' && it.tier !== Number(sideTier)) return false;
      if (hideLocked && (it.tier || 0) > (ctx.getTier ? ctx.getTier() : 99)) return false;
      if (modMatches.length) {
        const mods = new Set();
        (producersByItem.get(it.id) || []).forEach(r => (r.machines || []).forEach(mid => {
          const m = ctx.catalog.machineById[mid];
          if (m?.mod) mods.add(m.mod.toLowerCase());
        }));
        (consumersByItem.get(it.id) || []).forEach(r => (r.machines || []).forEach(mid => {
          const m = ctx.catalog.machineById[mid];
          if (m?.mod) mods.add(m.mod.toLowerCase());
        }));
        const allModText = [...mods].join(' ');
        if (!modMatches.every(mm => allModText.includes(mm))) return false;
      }
      if (!textTokens.length) return true;
      const tCode = ctx.catalog.tiers[it.tier]?.code || '';
      const hay = `${it.name} ${it.formula || ''} ${it.id} ${tCode}`.toLowerCase();
      return window.GTPinyin
        ? window.GTPinyin.matchAll(hay, textTokens)
        : textTokens.every(tok => hay.includes(tok));
    });

    if (statEl) statEl.textContent = `${items.length}/${ctx.catalog.items.length}`;
    if (!items.length) {
      gridEl.innerHTML = '<div class="nei-empty">无匹配物品</div>';
      return;
    }

    gridEl.innerHTML = items.map(it => {
      const tObj = ctx.catalog.tiers[Math.min(it.tier, ctx.catalog.tiers.length - 1)];
      const tc = tObj?.color || '#888';
      const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, tc) : '';
      const st = ctx.getStock(it.idx);
      const bm = isBookmarked(it.id);
      const sel = selectedType === 'item' && selectedId === it.id;
      return `<button type="button" class="nei-slot ${it.fluid ? 'fluid' : ''} ${bm ? 'is-bm' : ''} ${sel ? 'selected' : ''}" data-nei-item="${ctx.esc(it.id)}" style="--slot-c:${tc};" aria-label="${ctx.esc(it.name)}">
        ${ic ? `<img src="${ic}" alt="" loading="lazy">` : `<span class="mono">${ctx.esc(it.name.slice(0, 2))}</span>`}
        <span class="nei-slot-qty mono tnum" data-nei-stock="${it.idx}">${st >= 1 ? ctx.fmt(st) : ''}</span>
      </button>`;
    }).join('');
  }

  function deployedByMachineMap() {
    const map = new Map();
    for (const n of ctx.getNodes()) {
      if (!map.has(n.mIdx)) map.set(n.mIdx, []);
      map.get(n.mIdx).push(n);
    }
    return map;
  }

  function renderRecipeCard(r, deployedMap, focusItemId, isUses) {
    const catalog = ctx.catalog;
    const rt = catalog.tiers[Math.min(r.tier || 0, catalog.tiers.length - 1)];
    const baseSec = ctx.fmt(r.eu < 0 || r.steam < 0 ? r.dur : Math.min(r.dur, Math.sqrt(2 * r.dur)));
    const inSlots = Object.entries(r.in || {}).map(([id, qty]) => {
      const it = catalog.itemById[id];
      const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color) : '';
      const hl = id === focusItemId ? ' focus' : '';
      return `<button type="button" class="rc-slot nei-rec-slot${hl}" data-nei-item="${ctx.esc(id)}" aria-label="${ctx.esc(it.name)} × ${ctx.fmt(qty)}${it.fluid ? ' mB' : ''}">
        ${ic ? `<img src="${ic}" alt="">` : ''}<b>${ctx.fmt(qty)}</b>
      </button>`;
    }).join('') || '<span class="rc-slot empty">—</span>';

    const outSlots = Object.entries(r.out || {}).map(([id, qty]) => {
      const it = catalog.itemById[id];
      const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color) : '';
      const bps = r.outChance?.[id];
      const chTxt = bps && bps < 10000 ? `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%` : '';
      const hl = id === focusItemId ? ' focus' : '';
      return `<button type="button" class="rc-slot nei-rec-slot ${chTxt ? 'chance' : 'out'}${hl}" data-nei-item="${ctx.esc(id)}" aria-label="${ctx.esc(it.name)} × ${ctx.fmt(qty)}${it.fluid ? ' mB' : ''}${chTxt ? ' (' + chTxt + ')' : ''}">
        ${ic ? `<img src="${ic}" alt="">` : ''}<b>${ctx.fmt(qty)}</b>${chTxt ? `<em>${chTxt}</em>` : ''}
      </button>`;
    }).join('') || `<span class="rc-slot out"><b>${r.eu < 0 ? '+' + ctx.fmt(-r.eu) : '蒸汽'}</b></span>`;

    const machButtons = (r.machines || []).map(mid => {
      const m = catalog.machineById[mid];
      if (!m) return '';
      const tier = ctx.supports(r, m.minTier) ? m.minTier : r.tier;
      const held = ctx.getMachStock ? ctx.getMachStock(m.id, tier) : 0;
      const cost = ctx.modelCost(m, tier);
      const ok = held > 0 || ctx.canAfford(cost);
      const existing = (deployedMap.get(m.idx) || []).filter(n => ctx.supports(r, n.vTier));
      const idleCnt = existing.filter(n => n.en && n.status === 0).length;
      const meNode = existing.find(n => n.cpu && n.en);
      const firstNode = meNode || existing[0];
      if (firstNode) {
        return `<button type="button" class="item-mach-btn ${meNode ? 'me' : 'built'}" data-nei-jump="${firstNode.id}" title="定位至 #${firstNode.id} ${ctx.esc(m.name)}（兼容 ${existing.length} 组，空闲 ${idleCnt} 组）">
          <span>${ctx.esc(m.name)}</span>
          <b class="mono">${meNode ? 'ME' : '建'}${existing.length}·空${idleCnt}</b>
        </button>`;
      }
      return `<div class="item-mach-pair">
        <button type="button" class="item-mach-btn ${ok ? 'ready' : 'miss'}" data-nei-place="${ctx.esc(m.id)}|${tier}|${ctx.esc(r.id)}" title="${held > 0 ? `免费消耗机器库存 ×${held}` : (ok ? '直接放置此机器并预设该配方' : '缺料：点击 AE 补齐或查看缺料')}">
          <span>${ctx.esc(m.name)} <small class="mono">${catalog.tiers[tier]?.code || ''}</small></span>
          <b>${held > 0 ? `库×${held}` : (ok ? '部署' : '缺料')}</b>
        </button>
        ${ok ? '' : `<button type="button" class="btn sm btn-ae-miss item-mach-ae" data-nei-ae="${ctx.esc(m.id)}|${tier}|${ctx.esc(r.id)}">AE补齐</button>`}
      </div>`;
    }).join('');

    return `<div class="ef-rec nei-rec-card ${isUses ? 'is-use' : ''}">
      <div class="card-row">
        <span class="ef-rec-title">${r.circuit != null ? `<span class="tag mono">C${r.circuit}</span> ` : ''}${ctx.esc(r.name)}</span>
        <span class="tier-chip" style="color:${rt?.color || '#fff'};">${r.steam > 0 && r.tier < 2 ? '蒸汽 ' + r.steam + ' mB/s' : (rt?.code || '')}${r.eu > 0 ? ' · ' + ctx.fmt(r.eu) + 'EU/t' : ''}</span>
      </div>
      <div class="ef-rec-flow">
        <div class="ef-rec-slots">${inSlots}</div>
        <div class="ef-rec-mid mono tnum"><span>▸▸▸</span><small>${baseSec}s</small></div>
        <div class="ef-rec-slots">${outSlots}</div>
      </div>
      <div class="nei-rec-meta mono tnum">
        <span>${ctx.esc(mapLabel(r.sourceMap))}${r.sourceTicks ? ' · 原时 ' + (r.sourceTicks / 20).toFixed(1) + 's' : ''}${r.die ? ' · ' + ctx.esc(r.die) : ''}</span>
      </div>
      ${machButtons ? `<div class="item-mach-grid">${machButtons}</div>` : ''}
    </div>`;
  }

  function renderMachinesView(box) {
    const catalog = ctx.catalog;
    const filtered = catalog.machines.filter(m => {
      const recs = recByMachine.get(m.id) || [];
      if (!recs.length) return false;
      if (machFilter === 'multi' && m.kind !== 'multi') return false;
      if (machFilter === 'single' && m.kind !== 'single') return false;
      if (machFilter === 'other' && !['MAGIC', 'BEE', 'CROP'].includes(m.mod)) return false;
      if (['GTNH', 'GTNL', 'TST'].includes(machFilter) && m.mod !== machFilter) return false;
      if (machTier !== '') {
        const tv = Number(machTier);
        if (tv < m.minTier || tv > m.maxTier) return false;
      }
      const q = machQuery.trim().toLowerCase();
      if (!q) return true;
      const mapNames = (m.registeredMaps || []).map(mapLabel).join(' ');
      const recNames = recs.map(r => r.name + ' ' + mapLabel(r.sourceMap)).join(' ');
      const hay = [m.name, m.desc, m.mod, m.metaId || '', mapNames, recNames].join(' ').toLowerCase();
      const tokens = q.split(/\s+/).filter(Boolean);
      return window.GTPinyin
        ? window.GTPinyin.matchAll(hay, tokens)
        : tokens.every(tok => hay.includes(tok));
    });

    box.innerHTML = `
      <div class="nei-mach-bar">
        <div class="filter-strip">
          ${[['', `全部 (${catalog.machines.length})`], ['multi', '多方块'], ['single', '单方块'], ['GTNH', 'GTNH'], ['GTNL', 'GTNL'], ['TST', 'TST'], ['other', '魔法生态']]
            .map(([k, lbl]) => `<button type="button" class="chip ${machFilter === k ? 'active' : ''}" data-nm-mod="${k}">${lbl}</button>`).join('')}
        </div>
        <div class="codex-search-row">
          <input class="search-input" id="neiMachQuery" placeholder="搜机器名、配方或拼音（如 gl、xikuang、zqbl）" value="${ctx.esc(machQuery)}">
          <select class="search-input" id="neiMachTier" style="width:94px;flex-shrink:0;">
            <option value="">全部电压</option>
            ${catalog.tiers.map(t => `<option value="${t.id}" ${String(t.id) === machTier ? 'selected' : ''}>${t.code}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="codex-grid nei-mach-grid">
        ${filtered.map(m => {
          const recs = recByMachine.get(m.id) || [];
          const tObj = catalog.tiers[Math.min(m.minTier, catalog.tiers.length - 1)];
          const thumb = window.GTSprites ? window.GTSprites.getMachineThumbUrl(m, tObj.color) : '';
          const mapTag = (m.registeredMaps || [])[0] ? mapLabel(m.registeredMaps[0]) : (m.kind === 'multi' ? '多方块工艺' : '单方块工艺');
          return `<button type="button" class="codex-card" data-nei-open-mach="${ctx.esc(m.id)}">
            <div class="codex-card-head">
              ${thumb ? `<img class="machine-thumb" src="${thumb}" alt="">` : ''}
              <div style="min-width:0;flex:1;">
                <div class="codex-card-name">${ctx.esc(m.name)}</div>
                <div class="codex-card-tags">
                  <span class="tier-chip" style="color:${tObj.color};">${tObj.code}</span>
                  <span class="tag mono">${m.mod}</span>
                  <span class="tag mono">${m.w}×${m.h}</span>
                </div>
              </div>
            </div>
            <div class="codex-card-foot mono tnum">
              <span>${ctx.esc(mapTag)}</span>
              <b>${recs.length} 配方 ▸</b>
            </div>
          </button>`;
        }).join('') || '<div class="nei-empty" style="grid-column:1/-1;">没有找到匹配的机器。</div>'}
      </div>
    `;

    box.querySelectorAll('[data-nm-mod]').forEach(b => b.onclick = () => {
      machFilter = b.dataset.nmMod;
      renderMachinesView(box);
    });
    const mq = box.querySelector('#neiMachQuery');
    if (mq) mq.oninput = () => {
      machQuery = mq.value;
      const pos = mq.selectionStart;
      renderMachinesView(box);
      const next = box.querySelector('#neiMachQuery');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    };
    const mt = box.querySelector('#neiMachTier');
    if (mt) mt.onchange = () => { machTier = mt.value; renderMachinesView(box); };
    box.querySelectorAll('[data-nei-open-mach]').forEach(b => b.onclick = () => openMachine(b.dataset.neiOpenMach));
  }

  function renderMachineDetail(box, mId) {
    const catalog = ctx.catalog;
    const m = catalog.machineById[mId];
    if (!m) { selectedType = 'item'; selectedId = null; renderMachinesView(box); return; }
    const allRecs = recByMachine.get(m.id) || [];
    const deployedMap = deployedByMachineMap();
    const tObj = catalog.tiers[Math.min(m.minTier, catalog.tiers.length - 1)];
    const thumb = window.GTSprites ? window.GTSprites.getMachineThumbUrl(m, tObj.color) : '';
    const cost = ctx.modelCost(m, m.minTier);
    const ok = ctx.canAfford(cost);
    const ql = recQuery.trim().toLowerCase();
    const qlTokens = ql ? ql.split(/\s+/).filter(Boolean) : [];
    const shown = qlTokens.length ? allRecs.filter(r => {
      const names = [...Object.keys(r.in || {}), ...Object.keys(r.out || {})].map(id => catalog.itemById[id]?.name || id).join(' ');
      const hay = `${r.name} ${names} ${mapLabel(r.sourceMap)}`.toLowerCase();
      return window.GTPinyin ? window.GTPinyin.matchAll(hay, qlTokens) : qlTokens.every(tok => hay.includes(tok));
    }) : allRecs;

    box.innerHTML = `
      <div class="nei-detail-head">
        ${thumb ? `<img class="machine-thumb" src="${thumb}" alt="">` : ''}
        <div class="nei-detail-info">
          <div class="nei-detail-title">
            <b>${ctx.esc(m.name)}</b>
            <span class="tier-chip" style="color:${tObj.color};">${tObj.code}–${catalog.tiers[m.maxTier]?.code || ''}</span>
            <span class="tag mono">${m.mod} · ${m.w}×${m.h} · 并行 ${m.parallelBase}</span>
          </div>
          <div class="sub">${ctx.esc(m.desc || '')}</div>
        </div>
        <div class="nei-detail-acts">
          <button type="button" class="btn sm" id="neiMachBackBtn">← 机器表</button>
          ${ok
            ? `<button type="button" class="btn sm primary" data-nei-place="${ctx.esc(m.id)}|${m.minTier}|">去部署</button>`
            : `<button type="button" class="btn sm btn-ae-miss" data-nei-ae="${ctx.esc(m.id)}|${m.minTier}|">AE 补齐</button>`}
        </div>
      </div>
      <input class="search-input" id="neiRecFilterInput" placeholder="筛选此机器支持的配方、物品或拼音…" value="${ctx.esc(recQuery)}">
      <div class="nei-rec-list">
        ${shown.map(r => renderRecipeCard(r, deployedMap, '', false)).join('') || '<div class="nei-empty">无匹配配方。</div>'}
      </div>
    `;
    box.querySelector('#neiMachBackBtn').onclick = () => { selectedId = null; renderMachinesView(box); };
    const rf = box.querySelector('#neiRecFilterInput');
    if (rf) rf.oninput = () => {
      recQuery = rf.value;
      const listEl = box.querySelector('.nei-rec-list');
      const nq = recQuery.trim().toLowerCase();
      const nqTokens = nq ? nq.split(/\s+/).filter(Boolean) : [];
      const filtered = nqTokens.length ? allRecs.filter(r => {
        const names = [...Object.keys(r.in || {}), ...Object.keys(r.out || {})].map(id => catalog.itemById[id]?.name || id).join(' ');
        const hay = `${r.name} ${names} ${mapLabel(r.sourceMap)}`.toLowerCase();
        return window.GTPinyin ? window.GTPinyin.matchAll(hay, nqTokens) : nqTokens.every(tok => hay.includes(tok));
      }) : allRecs;
      if (listEl) listEl.innerHTML = filtered.map(r => renderRecipeCard(r, deployedMap, '', false)).join('') || '<div class="nei-empty">无匹配配方。</div>';
    };
  }

  function renderBookmarksView(box) {
    const valid = bookmarks.filter(id => ctx.catalog.itemById[id]);
    box.innerHTML = `
      <div class="nei-sec-head">
        <strong>NEI 书签收藏 (${valid.length})</strong>
        <span class="sub">左键查配方 (R) · 右键查用途 (U) · 在右侧列表按 A 添加/移除</span>
      </div>
      <div class="nei-bm-grid">
        ${valid.map(id => {
          const it = ctx.catalog.itemById[id];
          const tObj = ctx.catalog.tiers[Math.min(it.tier, ctx.catalog.tiers.length - 1)];
          const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, tObj.color) : '';
          const st = ctx.getStock(it.idx);
          return `<div class="nei-bm-card">
            <button type="button" class="nei-bm-main" data-nei-item="${ctx.esc(id)}">
              ${ic ? `<img src="${ic}" alt="">` : ''}
              <div style="min-width:0;text-align:left;">
                <div class="nei-bm-cname">${ctx.esc(it.name)}</div>
                <div class="sub mono tnum" data-nei-stock="${it.idx}">库存 ${ctx.fmtAeQty ? ctx.fmtAeQty(it, st) : (ctx.fmt(st) + (it.fluid ? ' mB' : ''))}</div>
              </div>
            </button>
            <div class="nei-bm-acts">
              <button type="button" class="btn sm" data-nei-go-r="${ctx.esc(id)}">R</button>
              <button type="button" class="btn sm" data-nei-go-u="${ctx.esc(id)}">U</button>
              <button type="button" class="pin-unpin" data-nei-bm-rm="${ctx.esc(id)}" title="取消书签">×</button>
            </div>
          </div>`;
        }).join('') || '<div class="nei-empty" style="grid-column:1/-1;">暂无书签。鼠标悬停任意物品按 <b>A</b>，或点详情中的「☆ 书签 (A)」。</div>'}
      </div>
    `;
    box.querySelectorAll('[data-nei-go-r]').forEach(b => b.onclick = () => openItem(b.dataset.neiGoR, 'recipe'));
    box.querySelectorAll('[data-nei-go-u]').forEach(b => b.onclick = () => openItem(b.dataset.neiGoU, 'uses'));
    box.querySelectorAll('[data-nei-bm-rm]').forEach(b => b.onclick = () => toggleBookmark(b.dataset.neiBmRm));
  }

  function itemFormLabel(it) {
    if (!it) return '材料';
    if (it.fluid) return '流体';
    const id = (it.id || '').toLowerCase(), n = it.name || '';
    if (id.includes('ore') || n.includes('矿')) return '矿石';
    if (id.includes('crushed') || n.includes('碎')) return '粉碎';
    if (id.includes('dust') || n.includes('粉')) return '粉体';
    if (id.includes('ingot') || n.includes('锭')) return '锭';
    if (id.includes('plate') || n.includes('板')) return '板材';
    if (id.includes('rod') || id.includes('bolt') || id.includes('screw') || n.includes('杆') || n.includes('螺')) return '机加';
    if (id.includes('circ') || id.includes('chip') || n.includes('电路')) return '电路';
    return '组件';
  }

  /** N06: GT 材料处理树（按真实配方展示材料形态、加工步骤与上游/下游分支，独立于 AE 合成树） */
  function renderMaterialTreeView(box, it) {
    const catalog = ctx.catalog;
    const renderUpBranch = (itemId, depth, seen) => {
      if (depth > 2 || seen.has(itemId)) return '';
      const nextSeen = new Set(seen); nextSeen.add(itemId);
      const prods = (producersByItem.get(itemId) || []).filter(r => !hideLocked || (r.tier || 0) <= (ctx.getTier ? ctx.getTier() : 99)).slice(0, 4);
      if (!prods.length) return '';
      return `<div class="nei-mt-children">${prods.map(r => {
        const mName = r.machines?.[0] ? (catalog.machineById[r.machines[0]]?.name || r.machines[0]) : '工艺';
        const ins = Object.keys(r.in || {}).slice(0, 3);
        return `<div class="nei-mt-edge">
          <div class="nei-mt-step mono">${ctx.esc(mName)}${r.circuit != null ? ' C' + r.circuit : ''} ← ${ctx.esc(r.name)}</div>
          <div class="nei-mt-inputs">${ins.map(inId => {
            const inIt = catalog.itemById[inId];
            if (!inIt) return '';
            return `<div class="nei-mt-col">
              <button type="button" class="nei-mt-node" data-nei-item="${ctx.esc(inId)}"><span class="tag mono">${itemFormLabel(inIt)}</span><b>${ctx.esc(inIt.name)}</b></button>
              ${renderUpBranch(inId, depth + 1, nextSeen)}
            </div>`;
          }).join('')}</div>
        </div>`;
      }).join('')}</div>`;
    };
    const outs = (consumersByItem.get(it.id) || []).filter(r => !hideLocked || (r.tier || 0) <= (ctx.getTier ? ctx.getTier() : 99)).slice(0, 12);
    box.innerHTML = `
      <div class="nei-detail-head">
        <div class="nei-detail-info">
          <div class="nei-detail-title"><b>GT 材料处理树 · ${ctx.esc(it.name)}</b><span class="tag mono">${itemFormLabel(it)}</span></div>
          <div class="sub">按真实配方追踪上游来源与下游加工形态（与 AE 订单合成树独立；点击节点查配方，右键/长按查用途）。</div>
        </div>
        <div class="nei-detail-acts">
          <button type="button" class="btn sm" data-nei-switch="recipe">配方</button>
          <button type="button" class="btn sm" data-nei-switch="calc">算产线</button>
        </div>
      </div>
      <div class="nei-mt-wrap">
        <div class="micro-code mono">UPSTREAM // 上游加工形态</div>
        <div class="nei-mt-root">
          <button type="button" class="nei-mt-node is-focus" data-nei-item="${ctx.esc(it.id)}"><span class="tag mono">${itemFormLabel(it)}</span><b>${ctx.esc(it.name)}</b></button>
          ${renderUpBranch(it.id, 0, new Set()) || '<div class="sub" style="padding:6px;">基础原料或当前阶段暂无上游加工配方。</div>'}
        </div>
        <div class="micro-code mono" style="margin-top:8px;">DOWNSTREAM // 下游加工去向 (${outs.length})</div>
        <div class="nei-mt-down">
          ${outs.map(r => {
            const mName = r.machines?.[0] ? (catalog.machineById[r.machines[0]]?.name || r.machines[0]) : '工艺';
            const outTags = Object.keys(r.out || {}).map(oid => {
              const oIt = catalog.itemById[oid];
              return oIt ? `<button type="button" class="nei-mt-node" data-nei-item="${ctx.esc(oid)}"><span class="tag mono">${itemFormLabel(oIt)}</span><b>${ctx.esc(oIt.name)}</b></button>` : '';
            }).join('');
            return `<div class="nei-mt-down-row"><span class="nei-mt-step mono">${ctx.esc(mName)} · ${ctx.esc(r.name)} →</span><div class="nei-mt-inputs">${outTags}</div></div>`;
          }).join('') || '<div class="sub">无下游消耗配方。</div>'}
        </div>
      </div>
    `;
    box.querySelectorAll('[data-nei-switch]').forEach(b => b.onclick = () => switchMode(b.dataset.neiSwitch));
  }

  /** N07: 产线计算器（估算原料/机器数/并行/功率，支持选路线、识别副产物与循环，绝不扣料） */
  function renderCalcView(box, it) {
    const catalog = ctx.catalog;
    const rawTotals = new Map();
    const byprodTotals = new Map();
    const stepsList = [];
    const loops = new Set();
    const routeChoices = [];
    const curTier = Math.max(0, calcTier);
    const ratePerSecTarget = calcMode === 'per_sec' ? Math.max(0.01, calcQty) : Math.max(1, calcQty);
    const effUnitLabel = calcMode === 'per_sec' ? (it.fluid ? 'mB/s' : '个/s') : (it.fluid ? 'mB' : '个');

    const expand = (itemId, qty, depth, visiting) => {
      if (qty <= 1e-9) return;
      if (depth > 14 || visiting.has(itemId)) {
        loops.add(itemId);
        rawTotals.set(itemId, (rawTotals.get(itemId) || 0) + qty);
        return;
      }
      const prods = (producersByItem.get(itemId) || []).filter(r => r.eu >= 0 && r.steam >= 0 && r.out[itemId] > 0 && (!r.outChance?.[itemId] || r.outChance[itemId] >= 9999));
      if (!prods.length) {
        rawTotals.set(itemId, (rawTotals.get(itemId) || 0) + qty);
        return;
      }
      let picked = prods.find(r => r.id === calcRoutePick.get(itemId)) || prods[0];
      if (prods.length > 1 && !routeChoices.some(x => x.itemId === itemId)) {
        routeChoices.push({ itemId, prods, pickedId: picked.id });
      }
      const outPerRound = picked.out[itemId];
      const rounds = qty / outPerRound;
      const mId = picked.machines?.[0];
      const m = mId ? catalog.machineById[mId] : null;
      const baseSec = Math.max(0.05, Math.min(picked.dur || 1, Math.sqrt(2 * Math.max(0.01, picked.dur || 1))));
      const machTier = Math.max(curTier, picked.tier || 0, m?.minTier || 0);
      const oc = machTier < 2 ? 0 : Math.min(4, Math.max(0, machTier - Math.max(2, picked.tier || 2)));
      const speedOc = Math.pow(m?.perfectOC ? 4 : 2, oc);
      const euOc = Math.pow(4, oc);
      const parBase = m?.parallelBase || 1;
      const singleCps = (m?.speedMult || 1) * parBase * speedOc / baseSec;
      const machCount = calcMode === 'per_sec' ? Math.max(0.01, rounds / singleCps) : Math.max(1, Math.ceil(rounds / parBase));
      const euPerTick = (picked.eu || 0) * euOc * (m?.energyDiscount || 1) * (calcMode === 'per_sec' ? machCount : Math.ceil(machCount));
      stepsList.push({ itemId, r: picked, m, rounds, machCount, recParallel: Math.ceil(Math.max(1, rounds / Math.max(1, speedOc))), euPerTick });
      Object.entries(picked.out || {}).forEach(([oid, oq]) => {
        if (oid !== itemId && oq > 0) {
          const ch = picked.outChance?.[oid] != null ? picked.outChance[oid] / 10000 : 1;
          byprodTotals.set(oid, (byprodTotals.get(oid) || 0) + rounds * oq * ch);
        }
      });
      const nextVis = new Set(visiting); nextVis.add(itemId);
      Object.entries(picked.in || {}).forEach(([inId, iq]) => expand(inId, rounds * iq, depth + 1, nextVis));
    };

    expand(it.id, ratePerSecTarget, 0, new Set());
    const totalEu = stepsList.reduce((a, s) => a + s.euPerTick, 0);

    box.innerHTML = `
      <div class="nei-detail-head">
        <div class="nei-detail-info">
          <div class="nei-detail-title"><b>产线计算器 · ${ctx.esc(it.name)}</b><span class="tag mono">只读估算 · 不扣料</span></div>
          <div class="sub">输入目标产量，自动估算原料、设备数、建议并行与功率，并识别副产物与循环依赖。</div>
        </div>
        <div class="nei-detail-acts">
          <button type="button" class="btn sm" data-nei-switch="tree">材料树</button>
          <button type="button" class="btn sm" data-nei-switch="recipe">配方</button>
        </div>
      </div>
      <div class="nei-calc-bar">
        <label class="sub">目标数量<input id="neiCalcQty" class="search-input" type="number" min="0.1" step="any" value="${calcQty}" style="width:92px;"></label>
        <select id="neiCalcMode" class="search-input" style="width:110px;">
          <option value="total" ${calcMode === 'total' ? 'selected' : ''}>总量 (${it.fluid ? 'mB' : '件'})</option>
          <option value="per_sec" ${calcMode === 'per_sec' ? 'selected' : ''}>持续速率 (/s)</option>
        </select>
        <select id="neiCalcTier" class="search-input" style="width:96px;">
          ${catalog.tiers.map(t => `<option value="${t.id}" ${t.id === calcTier ? 'selected' : ''}>${t.code}</option>`).join('')}
        </select>
        <button type="button" class="btn sm primary" id="neiCalcRun">重算</button>
      </div>
      <div class="nei-calc-kpis mono tnum">
        <div><span>估算总功率</span><b>${ctx.fmt(Math.round(totalEu))} EU/t</b></div>
        <div><span>加工步骤</span><b>${stepsList.length} 步</b></div>
        <div><span>基础原料</span><b>${rawTotals.size} 种</b></div>
        <div><span>副产 / 循环</span><b>${byprodTotals.size} / ${loops.size}</b></div>
      </div>
      ${loops.size ? `<div class="card alert-warn" style="padding:5px 8px;font-size:11px;color:var(--warn);">检测到循环依赖：${[...loops].map(id => ctx.esc(catalog.itemById[id]?.name || id)).join('、')}</div>` : ''}
      ${routeChoices.length ? `<div class="card" style="gap:4px;"><div class="micro-code mono">ROUTE PICKS // 可切换路线 (${routeChoices.length})</div>
        ${routeChoices.slice(0, 6).map(rc => `<div class="nei-calc-route"><span class="sub">${ctx.esc(catalog.itemById[rc.itemId]?.name || rc.itemId)}</span>
          <select class="search-input" data-calc-route="${ctx.esc(rc.itemId)}" style="flex:1;min-height:26px;height:26px;font-size:11px;">
            ${rc.prods.map(p => `<option value="${ctx.esc(p.id)}" ${p.id === rc.pickedId ? 'selected' : ''}>${ctx.esc(p.name)} (${ctx.esc(catalog.machineById[p.machines?.[0]]?.name || '')})</option>`).join('')}
          </select></div>`).join('')}
      </div>` : ''}
      <div class="card" style="gap:3px;">
        <div class="micro-code mono">RAW INPUTS // 基础原料需求 (${effUnitLabel})</div>
        <div class="io-pills">${[...rawTotals.entries()].map(([id, q]) => `<button type="button" class="io-pill io-link" data-nei-item="${ctx.esc(id)}">${ctx.esc(catalog.itemById[id]?.name || id)} × ${ctx.fmt(q)}</button>`).join('') || '<span class="sub">无</span>'}</div>
      </div>
      ${byprodTotals.size ? `<div class="card" style="gap:3px;">
        <div class="micro-code mono">BYPRODUCTS // 预计副产物</div>
        <div class="io-pills">${[...byprodTotals.entries()].map(([id, q]) => `<button type="button" class="io-pill io-link chance" data-nei-item="${ctx.esc(id)}">${ctx.esc(catalog.itemById[id]?.name || id)} × ${ctx.fmt(q)}</button>`).join('')}</div>
      </div>` : ''}
      <div class="card" style="gap:3px;">
        <div class="micro-code mono">MACHINES & PARALLEL // 所需设备估算</div>
        ${stepsList.map(s => `<div class="nei-calc-step mono tnum"><span>${ctx.esc(s.m?.name || '—')} · ${ctx.esc(s.r.name)}</span><span>${calcMode === 'per_sec' ? s.machCount.toFixed(2) + ' 台' : s.rounds.toFixed(1) + ' 轮'} · 建议并行 ${s.recParallel} · ${ctx.fmt(Math.round(s.euPerTick))} EU/t</span></div>`).join('')}
      </div>
    `;
    box.querySelectorAll('[data-nei-switch]').forEach(b => b.onclick = () => switchMode(b.dataset.neiSwitch));
    box.querySelector('#neiCalcRun').onclick = () => {
      const raw = Number(box.querySelector('#neiCalcQty').value);
      calcQty = Number.isFinite(raw) ? Math.max(0.01, Math.min(1e9, raw)) : 1;
      calcMode = box.querySelector('#neiCalcMode').value;
      calcTier = Number(box.querySelector('#neiCalcTier').value) || 0;
      renderCalcView(box, it);
    };
    box.querySelectorAll('[data-calc-route]').forEach(sel => sel.onchange = () => {
      calcRoutePick.set(sel.dataset.calcRoute, sel.value);
      renderCalcView(box, it);
    });
  }

  function renderCenter() {
    if (!rootEl) return;
    const box = rootEl.querySelector('#neiCenterBody');
    if (!box) return;
    syncModeUI();
    if (mode === 'bookmarks') { renderBookmarksView(box); return; }
    if (mode === 'machines') {
      if (selectedType === 'machine' && selectedId) renderMachineDetail(box, selectedId);
      else renderMachinesView(box);
      return;
    }

    const catalog = ctx.catalog;
    const it = catalog.itemById[selectedId] || catalog.items[0];
    if (!it) {
      box.innerHTML = '<div class="nei-empty">从右侧列表点击任意物品，或按 R 查配方 / U 查用途。</div>';
      return;
    }
    selectedId = it.id;
    if (mode === 'tree') { renderMaterialTreeView(box, it); return; }
    if (mode === 'calc') { renderCalcView(box, it); return; }
    const deployedMap = deployedByMachineMap();
    const isUses = mode === 'uses';
    const baseList = ((isUses ? consumersByItem.get(it.id) : producersByItem.get(it.id)) || [])
      .filter(r => !hideLocked || (r.tier || 0) <= (ctx.getTier ? ctx.getTier() : 99));

    // Sort recipes: deterministic first, deployed machine first, tier ascending
    const sorted = [...baseList].sort((a, b) => {
      if (!isUses) {
        const aDet = a.outChance?.[it.id] ? 0 : 1;
        const bDet = b.outChance?.[it.id] ? 0 : 1;
        if (aDet !== bDet) return bDet - aDet;
      }
      const aHas = (a.machines || []).some(mid => (deployedMap.get(catalog.machineById[mid]?.idx)?.length || 0) > 0) ? 1 : 0;
      const bHas = (b.machines || []).some(mid => (deployedMap.get(catalog.machineById[mid]?.idx)?.length || 0) > 0) ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return (a.tier || 0) - (b.tier || 0);
    });

    // Group tabs by recipe map (classic NEI top tabs!)
    const mapCounts = new Map();
    for (const r of sorted) {
      const k = r.sourceMap || '__gen__';
      mapCounts.set(k, (mapCounts.get(k) || 0) + 1);
    }
    if (selectedMapKey && !mapCounts.has(selectedMapKey)) selectedMapKey = '';
    const shown = selectedMapKey ? sorted.filter(r => (r.sourceMap || '__gen__') === selectedMapKey) : sorted;
    const machUses = isUses ? (machineUsesByItem.get(it.id) || []) : [];

    const tObj = catalog.tiers[Math.min(it.tier, catalog.tiers.length - 1)];
    const ic = window.GTSprites ? window.GTSprites.getItemIconUrl(it, tObj.color) : '';
    const st = ctx.getStock(it.idx);
    const net = ctx.getNet(it.idx);
    const bm = isBookmarked(it.id);
    const pinned = ctx.isPinned(it.id);
    const prodCount = (producersByItem.get(it.id) || []).length;
    const useCount = (consumersByItem.get(it.id) || []).length + (machineUsesByItem.get(it.id) || []).length;

    const mapTabsHtml = mapCounts.size > 1 ? `<div class="nei-map-tabs">
      <button type="button" class="nei-map-tab ${selectedMapKey === '' ? 'active' : ''}" data-nei-map="">全部 (${sorted.length})</button>
      ${[...mapCounts.entries()].map(([k, cnt]) => `<button type="button" class="nei-map-tab ${selectedMapKey === k ? 'active' : ''}" data-nei-map="${ctx.esc(k)}">${ctx.esc(k === '__gen__' ? '通用工艺' : mapLabel(k))} (${cnt})</button>`).join('')}
    </div>` : '';

    const machUsesHtml = machUses.length ? `<div class="nei-mach-uses">
      <div class="micro-code mono">BUILD COST // 作为建造材料的机器 (${machUses.length})</div>
      <div class="nei-bm-grid">
        ${machUses.map(({ m, qty }) => {
          const mt = catalog.tiers[Math.min(m.minTier, catalog.tiers.length - 1)];
          const thumb = window.GTSprites ? window.GTSprites.getMachineThumbUrl(m, mt.color) : '';
          return `<button type="button" class="nei-use-mach" data-nei-open-mach="${ctx.esc(m.id)}">
            ${thumb ? `<img class="machine-thumb" src="${thumb}" alt="">` : ''}
            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${ctx.esc(m.name)}</span>
            <b class="mono">×${ctx.fmt(qty)}</b>
          </button>`;
        }).join('')}
      </div>
    </div>` : '';

    box.innerHTML = `
      <div class="nei-detail-head">
        ${ic ? `<img class="item-icon" src="${ic}" alt="" style="width:40px;height:40px;">` : ''}
        <div class="nei-detail-info">
          <div class="nei-detail-title">
            <b>${ctx.esc(it.name)}</b>
            <span class="tier-chip" style="color:${tObj.color};">${tObj.code}</span>
            ${it.formula ? `<span class="tag mono">${ctx.esc(it.formula)}</span>` : ''}
            ${it.fluid ? '<span class="tag" style="color:#0e7490;border-color:#22d3ee;">流体 mB/B</span>' : ''}
          </div>
          <div class="sub mono tnum">
            <span data-nei-stock-line="${it.idx}">ME 库存 ${ctx.fmtAeQty ? ctx.fmtAeQty(it, st) : (ctx.fmt(st) + (it.fluid ? ' mB' : ''))}${it.fluid ? ` (${ctx.fmt(st)} mB)` : ''} · 净流 ${net >= 0 ? '+' : ''}${ctx.fmtAeQty ? ctx.fmtAeQty(it, net) : ctx.fmt(net)}/s</span>
          </div>
        </div>
        <div class="nei-detail-acts">
          <button type="button" class="btn sm ${bm ? 'active nei-bm-on' : ''}" id="neiBookmarkBtn">${bm ? '★ 已存书签' : '☆ 书签 (A)'}</button>
          <button type="button" class="btn sm ${pinned ? 'primary' : ''}" id="neiPinBtn">${pinned ? '★ 左上角' : '☆ 监控'}</button>
          ${prodCount > 0 ? `<button type="button" class="btn sm primary" id="neiCraftBtn">ME 自动合成</button>` : ''}
        </div>
      </div>

      <div class="nei-ru-switch">
        <button type="button" class="nei-ru-btn ${!isUses ? 'active' : ''}" data-nei-switch="recipe">配方 (R) <b>${prodCount}</b></button>
        <button type="button" class="nei-ru-btn ${isUses ? 'active' : ''}" data-nei-switch="uses">用途 (U) <b>${useCount}</b></button>
      </div>

      ${mapTabsHtml}

      <div class="nei-rec-list">
        ${shown.map(r => renderRecipeCard(r, deployedMap, it.id, isUses)).join('') || `<div class="nei-empty">${isUses ? '暂无配方消耗此物品' : '暂无自动合成配方（基础矿物或采集资源）'}</div>`}
      </div>
      ${machUsesHtml}
    `;

    const bmBtn = box.querySelector('#neiBookmarkBtn');
    if (bmBtn) bmBtn.onclick = () => toggleBookmark(it.id);
    const pinBtn = box.querySelector('#neiPinBtn');
    if (pinBtn) pinBtn.onclick = () => {
      ctx.onTogglePin?.(it.id);
      const p = ctx.isPinned(it.id);
      pinBtn.classList.toggle('primary', p);
      pinBtn.textContent = p ? '★ 左上角' : '☆ 监控';
    };
    const craftBtn = box.querySelector('#neiCraftBtn');
    if (craftBtn) craftBtn.onclick = () => ctx.onTerminal?.(it);
    box.querySelectorAll('[data-nei-switch]').forEach(b => b.onclick = () => {
      const m = b.dataset.neiSwitch;
      if (m !== mode) {
        mode = m;
        selectedMapKey = '';
        pushHistory('item', it.id, mode);
        syncModeUI();
        renderCenter();
        updateHistoryButtons();
      }
    });
    box.querySelectorAll('[data-nei-map]').forEach(b => b.onclick = () => {
      selectedMapKey = b.dataset.neiMap;
      renderCenter();
    });
    box.querySelectorAll('[data-nei-open-mach]').forEach(b => b.onclick = () => openMachine(b.dataset.neiOpenMach));
  }

  function refreshStock() {
    if (!mounted || !rootEl) return;
    const view = rootEl.closest('.view');
    if (!view || view.classList.contains('hidden')) return;
    // Fast hash to avoid useless DOM writes
    let h = 0;
    const items = ctx.catalog.items;
    for (let i = 0; i < items.length; i += 7) {
      h = (h * 31 + Math.round(ctx.getStock(items[i].idx))) | 0;
    }
    const selStock = selectedType === 'item' && selectedId && ctx.catalog.itemById[selectedId]
      ? Math.round(ctx.getStock(ctx.catalog.itemById[selectedId].idx) * 10)
      : 0;
    const hash = `${h}|${selStock}`;
    if (hash === lastStockHash) return;
    lastStockHash = hash;

    rootEl.querySelectorAll('[data-nei-stock]').forEach(el => {
      const idx = Number(el.dataset.neiStock);
      const it = ctx.catalog.items[idx];
      const st = ctx.getStock(idx);
      const txt = el.classList.contains('nei-slot-qty')
        ? (st >= 1 ? (it?.fluid && st >= 1000 && ctx.fmtB ? ctx.fmtB(st) + 'B' : ctx.fmt(st)) : '')
        : (el.closest('.nei-bm-main') ? `库存 ${ctx.fmtAeQty ? ctx.fmtAeQty(it, st) : (ctx.fmt(st) + (it?.fluid ? ' mB' : ''))}` : ctx.fmt(st));
      if (el.textContent !== txt) el.textContent = txt;
    });
    rootEl.querySelectorAll('[data-nei-stock-line]').forEach(el => {
      const idx = Number(el.dataset.neiStockLine);
      const it = ctx.catalog.items[idx];
      if (!it) return;
      const st = ctx.getStock(idx);
      const net = ctx.getNet(idx);
      const txt = `ME 库存 ${ctx.fmtAeQty ? ctx.fmtAeQty(it, st) : (ctx.fmt(st) + (it.fluid ? ' mB' : ''))}${it.fluid ? ` (${ctx.fmt(st)} mB)` : ''} · 净流 ${net >= 0 ? '+' : ''}${ctx.fmtAeQty ? ctx.fmtAeQty(it, net) : ctx.fmt(net)}/s`;
      if (el.textContent !== txt) el.textContent = txt;
    });
  }

  function handleKey(e) {
    if (!mounted || !rootEl) return false;
    // N01: 输入框聚焦时绝不响应快捷键
    const ae = document.activeElement;
    if (ae && (ae.matches('input,textarea,select,[contenteditable="true"]') || ae.isContentEditable)) return false;
    const view = rootEl.closest('.view');
    if (!view || view.classList.contains('hidden')) return false;
    if (e.code === 'Backspace') {
      if (goBack()) { e.preventDefault(); return true; }
      return false;
    }
    const targetItem = hoveredItemId || (selectedType === 'item' ? selectedId : null);
    if (!targetItem) return false;
    if (e.code === 'KeyR') { e.preventDefault(); openItem(targetItem, 'recipe'); return true; }
    if (e.code === 'KeyU') { e.preventDefault(); openItem(targetItem, 'uses'); return true; }
    if (e.code === 'KeyA') { e.preventDefault(); toggleBookmark(targetItem); return true; }
    return false;
  }

  function mount(container, nextCtx) {
    ctx = nextCtx;
    if (!container) return;
    if (mounted && rootEl === container) return;
    rootEl = container;
    mounted = true;
    buildIndices();
    ensureZhMaps();

    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.id = 'neiTooltip';
      tipEl.className = 'nei-tooltip';
      document.body.appendChild(tipEl);
    }

    const tiers = ctx.catalog.tiers;
    rootEl.innerHTML = `
      <div class="nei-shell">
        <!-- Mobile Pane Tabs -->
        <div class="nei-mobile-tabs">
          <button type="button" class="nei-mtab active" data-nei-mpane="items">物品栏</button>
          <button type="button" class="nei-mtab" data-nei-mpane="center">配方/用途</button>
          <button type="button" class="nei-mtab" data-nei-mpane="machines">机器表</button>
          <button type="button" class="nei-mtab" data-nei-mpane="bookmarks">书签 <span id="neiBmCount"></span></button>
        </div>

        <!-- Left Bookmarks Rail (Desktop) -->
        <aside class="nei-bm-rail">
          <div class="nei-pane-head">
            <span class="mono">BOOKMARKS // 书签</span>
            <span class="sub mono">A</span>
          </div>
          <div id="neiBmRailList" class="nei-bm-rail-list"></div>
        </aside>

        <!-- Center Recipe / Uses / Machines Canvas -->
        <section class="nei-center">
          <div class="nei-topbar">
            <div class="nei-hist">
              <button type="button" class="btn sm nei-hbtn" id="neiBackBtn" title="返回上一条 (Backspace)" disabled>←</button>
              <button type="button" class="btn sm nei-hbtn" id="neiFwdBtn" title="前进" disabled>→</button>
            </div>
            <div class="nei-mode-tabs">
              <button type="button" class="nei-mtab active" data-nei-mode="recipe">合成</button>
              <button type="button" class="nei-mtab" data-nei-mode="uses">用途</button>
              <button type="button" class="nei-mtab" data-nei-mode="tree">材料树</button>
              <button type="button" class="nei-mtab" data-nei-mode="calc">计算器</button>
              <button type="button" class="nei-mtab" data-nei-mode="machines">机器表</button>
              <button type="button" class="nei-mtab" data-nei-mode="bookmarks">书签</button>
            </div>
            <span class="nei-kbd-hint mono">R 配方 · U 用途 · A 书签</span>
          </div>
          <div id="neiCenterBody" class="nei-center-body"></div>
        </section>

        <!-- Right NEI Item Index Panel -->
        <aside class="nei-side">
          <div class="nei-pane-head">
            <span class="mono">NEI // 物品索引</span>
            <span id="neiSideStat" class="sub mono tnum">0/0</span>
          </div>
          <div class="nei-side-filters">
            <div class="filter-strip nei-side-chips">
              ${[['all', '全部'], ['solid', '固体'], ['fluid', '流体'], ['craftable', '可合成'], ['stocked', '有库存']]
                .map(([k, lbl]) => `<button type="button" class="chip ${sideFilter === k ? 'active' : ''}" data-ns-f="${k}">${lbl}</button>`).join('')}
            </div>
            <select class="search-input nei-tier-sel" id="neiSideTier" aria-label="电压筛选">
              <option value="">全部电压</option>
              ${tiers.map(t => `<option value="${t.id}">${t.code}</option>`).join('')}
            </select>
            <button type="button" class="chip ${hideLocked ? 'active' : ''}" id="neiHideLockedBtn" title="隐藏超出当前电压阶段的物品与配方">隐藏未解锁</button>
          </div>
          <div id="neiItemGrid" class="nei-item-grid"></div>
          <div class="nei-search-bar">
            <input id="neiSearch" class="search-input nei-search-input" placeholder="搜物品 / 拼音(tb, gl) / @GTNL / @TST" autocomplete="off">
            <button type="button" class="btn sm nei-search-clear" id="neiSearchClear" title="清空">×</button>
          </div>
        </aside>
      </div>
    `;

    // Wire events once via delegation (zero flicker!)
    rootEl.querySelector('#neiBackBtn').onclick = goBack;
    rootEl.querySelector('#neiFwdBtn').onclick = goForward;
    rootEl.querySelectorAll('[data-nei-mode]').forEach(b => b.onclick = () => switchMode(b.dataset.neiMode));
    rootEl.querySelectorAll('[data-nei-mpane]').forEach(b => b.onclick = () => {
      hideTooltip();
      const p = b.dataset.neiMpane;
      mobilePane = p;
      if (p === 'machines') mode = 'machines';
      else if (p === 'bookmarks') mode = 'bookmarks';
      else if (p === 'center' && (mode === 'machines' || mode === 'bookmarks')) mode = 'recipe';
      syncModeUI();
      if (p !== 'items') renderCenter();
    });
    rootEl.querySelectorAll('[data-ns-f]').forEach(b => b.onclick = () => {
      sideFilter = b.dataset.nsF;
      rootEl.querySelectorAll('[data-ns-f]').forEach(x => x.classList.toggle('active', x === b));
      renderSideGrid();
    });
    rootEl.querySelector('#neiSideTier').onchange = e => {
      sideTier = e.target.value;
      renderSideGrid();
    };
    rootEl.querySelector('#neiHideLockedBtn').onclick = e => {
      hideLocked = !hideLocked;
      e.currentTarget.classList.toggle('active', hideLocked);
      renderSideGrid();
      renderCenter();
    };
    const sInput = rootEl.querySelector('#neiSearch');
    sInput.oninput = () => { sideQuery = sInput.value; renderSideGrid(); };
    rootEl.querySelector('#neiSearchClear').onclick = () => {
      sideQuery = '';
      sInput.value = '';
      renderSideGrid();
      sInput.focus();
    };

    // N01: 手机长按查用途 (500ms)，短按查配方
    rootEl.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      const itemEl = e.target.closest('[data-nei-item]');
      if (!itemEl) return;
      clearTimeout(longPressTimer);
      const id = itemEl.dataset.neiItem;
      longPressTimer = setTimeout(() => {
        suppressNextClick = true;
        openItem(id, 'uses');
        ctx.toast?.(`已查看用途：${ctx.catalog.itemById[id]?.name || id}`, 'accent');
      }, 500);
    });
    const cancelLp = () => { clearTimeout(longPressTimer); longPressTimer = 0; };
    rootEl.addEventListener('pointerup', cancelLp);
    rootEl.addEventListener('pointercancel', cancelLp);
    rootEl.addEventListener('pointermove', e => { if (e.pointerType === 'touch') cancelLp(); });

    // Delegated clicks, right-clicks (Uses!), and hover tooltips
    rootEl.addEventListener('click', e => {
      if (suppressNextClick) { suppressNextClick = false; e.preventDefault(); return; }
      const jumpBtn = e.target.closest('[data-nei-jump]');
      if (jumpBtn) { ctx.onJumpNode?.(Number(jumpBtn.dataset.neiJump)); return; }
      const aeBtn = e.target.closest('[data-nei-ae]');
      if (aeBtn) {
        const [mId, tStr, rId] = aeBtn.dataset.neiAe.split('|');
        ctx.onMissingCraft?.(mId, Number(tStr), rId || '');
        return;
      }
      const placeBtn = e.target.closest('[data-nei-place]');
      if (placeBtn) {
        const [mId, tStr, rId] = placeBtn.dataset.neiPlace.split('|');
        ctx.onPlaceMachine?.(mId, Number(tStr), rId || '');
        return;
      }
      const itemEl = e.target.closest('[data-nei-item]');
      if (itemEl) {
        openItem(itemEl.dataset.neiItem, 'recipe');
      }
    });
    rootEl.addEventListener('contextmenu', e => {
      const itemEl = e.target.closest('[data-nei-item]');
      if (itemEl) {
        e.preventDefault();
        openItem(itemEl.dataset.neiItem, 'uses');
      }
    });
    rootEl.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches)) return;
      const itemEl = e.target.closest('[data-nei-item]');
      if (itemEl) showTooltip(itemEl.dataset.neiItem, e.clientX, e.clientY);
      else hideTooltip();
    });
    rootEl.addEventListener('pointerleave', () => hideTooltip());

    // Initial selection
    if (!selectedId) {
      const preferred = bookmarks[0] || 'iron_plate' || ctx.catalog.items[0]?.id;
      selectedId = ctx.catalog.itemById[preferred] ? preferred : ctx.catalog.items[0]?.id;
      if (selectedId) pushHistory('item', selectedId, 'recipe');
    }
    renderBookmarks();
    renderSideGrid();
    renderCenter();
    updateHistoryButtons();
  }

  function open(nextCtx) {
    if (nextCtx) ctx = nextCtx;
    if (!mounted) {
      mount(document.getElementById('neiRoot'), ctx);
    } else {
      ensureZhMaps();
      refreshStock();
      renderBookmarks();
    }
  }

  function hide() {
    hideTooltip();
  }

  return { mount, open, hide, openItem, openMachine, refreshStock, goBack, handleKey, toggleBookmark };
})();

// Backward-compatible wrapper if anything still invokes openRegistry directly
async function openRegistry(openSheet, catalog, esc, opts = {}) {
  if (opts.onOpenNei) {
    opts.onOpenNei();
    return;
  }
  if (opts.onOpenItem && catalog.items[0]) opts.onOpenItem(catalog.items[0].id);
}
