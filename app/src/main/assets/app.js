/* =====================================================================
   GTNH: Stargate Grid — Mobile UI Controller
   Connects to Android ART native background SimulationEngine via GTBridge
   (with an automatic read-only demo mock if opened in desktop browser QA).
===================================================================== */
(() => {
  'use strict';

  const ZONE_NAMES = ['主工业区', '石化铂系', '魔法生态', '聚变巨构'];
  const STATUS_TEXT = {
    0: '待机', 8: '订单已满足',
    1: '满载运行',
    2: '缺料停滞',
    3: '副产满仓堵线',
    4: '电网/蒸汽不足降频',
    5: '工业高炉线圈温度不足',
    6: '机器电压等级不足',
    7: '已手动暂停',
  };
  const LINE_LABELS = {
    all: '全部', orders: '订单', oreAuto:'矿物轮换', alert: '仅看瓶颈', steam: '蒸汽', mine: '采矿', power: '发电',
    metal: '冶金', petro: '石化', chem: '化工', plat: '铂系', rare: '独居石',
    water: '超纯水', naq: '硅岩', fusion: '聚变', circuit: '电路',
    endgame: '终局巨构', stargate: '星门', magic: '魔法', bio: '养蜂杂交',
  };
  const CAT_LABELS = {
    all: '全部', pinned: '已收藏', short: '短缺(-)', active: '流转中', part: '板杆零件', ore: '矿石', metal: '金属',
    plat: '铂系', rare: '稀土', chem: '化工', water: '超纯水', naq: '硅岩聚变',
    circuit: '电路', comp: '部件星门', magic: '魔法', bee: '养蜂', crop: '杂交',
  };
  const build = (() => {
    const def = { tier: '', cat: '', mod: '', kind: '', ready: false, stockOnly: false };
    try { return { ...def, ...(JSON.parse(localStorage.getItem('gtnh_build_filter') || '{}')) }; } catch { return def; }
  })();
  let __contBuild = false;
  let __minimapOpen = false;
  let __lineGroupBy = '';
  let openBlueprintSheet = () => {};
let openNodeAdvSheet = () => {};
let openJobTreeSheet = () => {};
const aeTreeStates = new Map();
const WAIT_REASON_LABELS = ['', '无料', '拉取受限', '输出堵塞', '配方不可用', '条件停机', '缺电/缺汽', '线圈不足', '电压不足', '等待 AE', '已达目标', '手动暂停'];
const ROUTE_POLICY_LABELS = ['默认 / 优先中间品', '低功耗路线', '低成本路线', '高速度路线'];
let __activeJobTreeCtx = null;
let openPerfSheet = () => {};
// Batch 5: S01-S04 storage tracking & D01-D03 diagnostics state
const __itemRateSmooth = new Map(); // idx -> { prod, cons, net, prevNet }
const __itemPrevStock = new Map();  // idx -> stock
const __recentGained = new Map();   // idx -> timestamp ms
const __nodeIdleSince = new Map();  // nodeId -> timestamp ms
let meTierFilter = '', meFormFilter = '', meModFilter = '', meRecentOnly = false;
const __diagMuted = new Map();      // key -> expireMs
const __diagExpanded = new Set();
let __diagZoneFilter = -1;
let __diagActive = [];
let __diagCounts = { p1: 0, p2: 0, total: 0 };

function itemFormOf(it) {
  if (!it) return 'other';
  if (it.fluid) return 'fluid';
  const id = (it.id || '').toLowerCase();
  const n = (it.name || '');
  if (id.includes('ore') || n.includes('矿')) return 'ore';
  if (id.includes('dust') || id.includes('crushed') || n.includes('粉') || n.includes('碎')) return 'dust';
  if (id.includes('ingot') || id.includes('billet') || n.includes('锭')) return 'ingot';
  if (id.includes('plate') || id.includes('foil') || n.includes('板') || n.includes('箔')) return 'plate';
  if (id.includes('rod') || id.includes('bolt') || id.includes('screw') || id.includes('wire') || n.includes('杆') || n.includes('螺') || n.includes('线')) return 'rod';
  if (id.includes('circ') || id.includes('chip') || id.includes('cpu') || n.includes('电路') || n.includes('芯片')) return 'circ';
  return 'other';
}

function updateBatch5Telemetry(nowMs) {
  if (!snap || !catalog) return;
  const alpha = 0.25;
  for (const row of (snap.items || [])) {
    const idx = row[0], st = row[1] || 0, net = row[2] || 0, prod = row[3] || 0, cons = row[4] || 0;
    const prevSt = __itemPrevStock.get(idx);
    if (prevSt !== undefined && st > prevSt + 0.01) __recentGained.set(idx, nowMs);
    __itemPrevStock.set(idx, st);
    const sm = __itemRateSmooth.get(idx);
    if (!sm) {
      __itemRateSmooth.set(idx, { prod, cons, net, prevNet: net });
    } else {
      sm.prevNet = sm.net;
      sm.prod = sm.prod + (prod - sm.prod) * alpha;
      sm.cons = sm.cons + (cons - sm.cons) * alpha;
      sm.net = sm.net + (net - sm.net) * alpha;
    }
  }
  const seenNodes = new Set();
  for (const n of nodesById.values()) {
    seenNodes.add(n.id);
    const m = catalog.machines[n.mIdx];
    const isIdle = n.en && !n.cpu && !isStorageMach(m) && n.status === 0 && n.waitReason !== 5 && n.waitReason !== 10;
    if (isIdle) {
      if (!__nodeIdleSince.has(n.id)) __nodeIdleSince.set(n.id, nowMs);
    } else {
      __nodeIdleSince.delete(n.id);
    }
  }
  for (const id of __nodeIdleSince.keys()) {
    if (!seenNodes.has(id)) __nodeIdleSince.delete(id);
  }
  __diagActive = computeDiagnostics(nowMs);
  let p1 = 0, p2 = 0;
  for (const d of __diagActive) {
    if (d.muted) continue;
    if (d.sev === 1) p1++;
    else if (d.sev === 2) p2++;
  }
  __diagCounts = { p1, p2, total: p1 + p2 };
}

function computeDiagnostics(nowMs) {
  if (!snap || !catalog) return [];
  const groups = new Map();
  const add = (key, sev, kind, title, sub, n, itemId = '') => {
    let g = groups.get(key);
    if (!g) {
      const muteUntil = __diagMuted.get(key) || 0;
      if (muteUntil > 0 && muteUntil <= nowMs) __diagMuted.delete(key);
      g = { key, sev, kind, title, sub, itemId, nodes: [], zones: new Set(), muted: muteUntil > nowMs, muteUntil };
      groups.set(key, g);
    }
    g.nodes.push(n);
    g.zones.add(n.zone);
  };
  for (const n of nodesById.values()) {
    const m = catalog.machines[n.mIdx];
    if (!n.en || isStorageMach(m)) continue;
    // D01: 严格排除正常待命、满电停机（gen status=0）、订单达标（wr=10/st=8）、条件停机（wr=5）、等待AE（wr=9）
    if (n.waitReason === 5 || n.waitReason === 9 || n.waitReason === 10 || n.status === 8) continue;
    if (m.generator && n.status === 0 && n.waitReason !== 2 && n.waitReason !== 1) continue;
    const bi = n.bItem >= 0 ? catalog.items[n.bItem] : null;
    if (n.status === 4 || n.waitReason === 6) {
      const isSteam = n.vTier < 2 && (catalog.recipes[n.rIdx]?.steam || 0) > 0;
      add(isSteam ? 'steam_low' : 'power_low', 1, 'power', isSteam ? '蒸汽供应不足' : '全厂电力不足', isSteam ? '请扩建锅炉或降低蒸汽消耗' : '请增设发电机或扩容电容库', n, isSteam ? 'steam' : '');
    } else if (n.status === 5 || n.waitReason === 7) {
      const need = catalog.recipes[n.rIdx]?.coilReq || 0;
      add(`coil_${need}`, 1, 'coil', `高炉线圈温度不足 (需 Lv.${need})`, '前往专项升级提升线圈等级', n);
    } else if (n.status === 6 || n.waitReason === 8) {
      const need = catalog.recipes[n.rIdx]?.tier || 0;
      add(`volt_${need}`, 1, 'volt', `电压不足 (需 ${catalog.tiers[need]?.code || need})`, '升级设备电压或切换低阶配方', n);
    } else if (n.waitReason === 2) {
      const bid = bi ? bi.id : 'unknown';
      add(`pull_${bid}`, 2, 'pull', bi ? `拉取受限：${bi.name}` : '拉取受限', '受本机白/黑名单或最低保留库存限制', n, bi ? bi.id : '');
    } else if (n.status === 2 || n.waitReason === 1) {
      const bid = bi ? bi.id : 'unknown';
      const hasProd = bi ? catalog.recipes.some(r => r.out[bi.id] !== undefined && !(r.eu < 0 || r.steam < 0)) : false;
      add(`miss_${bid}`, 1, 'miss', bi ? `缺料：${bi.name}` : '原料不足', hasProd ? '上游产能不足或尚未接入' : '需采集/虚空采矿机补充基础原料', n, bi ? bi.id : '');
    } else if (n.status === 3 || n.waitReason === 3) {
      const bid = bi ? bi.id : 'unknown';
      add(`full_${bid}`, 2, 'full', bi ? `输出满仓：${bi.name}` : '输出仓库已满', '扩容 ME 驱动器、消费该产物或手动开溢流阀', n, bi ? bi.id : '');
    } else if (n.waitReason === 4) {
      add(`norec_${n.mIdx}`, 2, 'norec', `配方不可用/未选：${m.name}`, '检查是否未选配方或当前配方已被禁用', n);
    } else {
      const since = __nodeIdleSince.get(n.id);
      if (since && nowMs - since >= 60000) {
        add(`idle_${n.mIdx}`, 3, 'idle', `长期闲置：${m.name}`, '已开启但持续空闲超过 60 秒', n);
      }
    }
  }
  const arr = [...groups.values()];
  arr.sort((a, b) => (Number(a.muted) - Number(b.muted)) || (a.sev - b.sev) || (b.nodes.length - a.nodes.length));
  return arr;
}
let __pwTrendRange = '1m';
const __pwHistory = { '1m': [], '10m': [], '1h': [] };
const __pwLastSample = { '1m': 0, '10m': 0, '1h': 0 };

function recordPowerSample(nowMs) {
  if (!snap) return;
  const sup = Number(snap.euSup) || 0;
  const dem = Number(snap.euDem) || 0;
  const net = typeof snap.euNet === 'number' ? snap.euNet : (sup - dem);
  const cap = Number(snap.euBufCap) || 0;
  const bufPct = cap > 0 ? Math.min(100, ((Number(snap.euBuf) || 0) / cap) * 100) : 0;
  const pt = { t: nowMs, sup, dem, net, bufPct };
  const gaps = { '1m': 1000, '10m': 10000, '1h': 60000 };
  for (const k of ['1m', '10m', '1h']) {
    if (nowMs - __pwLastSample[k] >= gaps[k]) {
      __pwLastSample[k] = nowMs;
      __pwHistory[k].push(pt);
      if (__pwHistory[k].length > 60) __pwHistory[k].shift();
    }
  }
}

function parseQtyInput(rawText, isFluid) {
  const s = String(rawText ?? '').trim().replace(/,/g, '');
  if (!s) return NaN;
  const m = s.match(/^([0-9]*\.?[0-9]+)\s*([kKmMgG])?$/);
  if (!m) return NaN;
  let num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return NaN;
  const suf = (m[2] || '').toLowerCase();
  const mult = suf === 'k' ? 1e3 : (suf === 'm' ? 1e6 : (suf === 'g' ? 1e9 : 1));
  num *= mult;
  const out = isFluid ? Math.round(num * 1000) : Math.round(num);
  const maxQ = isFluid ? 2000000000 : 100000000;
  if (!Number.isSafeInteger(out) || out < 1 || out > maxQ) return NaN;
  return out;
}
  let openRegionSheet = () => {};
  let openBatchUpgradeSheet = () => {};
  let __buildFavs = (() => { try { return new Set(JSON.parse(localStorage.getItem('gtnh_build_favs') || '[]')); } catch { return new Set(); } })();
  let __buildRecent = (() => { try { return JSON.parse(localStorage.getItem('gtnh_build_recent') || '[]'); } catch { return []; } })();
  let __blueprints = (() => { try { return JSON.parse(localStorage.getItem('gtnh_blueprints') || '[]'); } catch { return []; } })();
  function saveBuildPrefs() {
    try {
      localStorage.setItem('gtnh_build_filter', JSON.stringify(build));
      localStorage.setItem('gtnh_build_favs', JSON.stringify([...__buildFavs]));
      localStorage.setItem('gtnh_build_recent', JSON.stringify(__buildRecent.slice(0, 8)));
      localStorage.setItem('gtnh_blueprints', JSON.stringify(__blueprints));
    } catch {}
  }
  let __lastBuildListKey = '';
  let brushTier = 0;
  let preview = null;
  let touchActive = false;
  window.addEventListener('blur', () => { touchActive = false; });
  document.addEventListener('pointerdown', () => { touchActive = true; }, true);
  for (const type of ['pointerup','pointercancel']) {
    document.addEventListener(type, () => { touchActive = false; }, true);
  }
  function tierCompId(prefix, tier, maxSuffix) {
    const codes = ['lv', 'lv', 'lv', 'mv', 'hv', 'ev', 'iv', 'luv', 'zpm', 'uv', 'uhv', 'uev'];
    const idx = Math.max(2, Math.min(codes.length - 1, tier));
    const cand = prefix + '_' + codes[idx];
    if (catalog.itemById[cand]) return cand;
    const fb = prefix + '_' + maxSuffix;
    return catalog.itemById[fb] ? fb : null;
  }
  function energyHatchIdForTier(tier) {
    const t = Math.max(2, Math.min(10, tier));
    if (t <= 2) return 'hatch_energy';
    return 'hatch_energy_' + (catalog?.tiers?.[t]?.code || 'lv').toLowerCase();
  }
  function laserHatchIdForTier(tier) {
    const t = Math.max(7, Math.min(10, tier));
    return 'hatch_laser_' + (catalog?.tiers?.[t]?.code || 'luv').toLowerCase();
  }
  function wirelessHatchIdForTier(tier) {
    const t = Math.max(11, Math.min(15, tier));
    return 'hatch_wireless_' + (catalog?.tiers?.[t]?.code || 'uev').toLowerCase();
  }
  function powerPort(m,id){
    return m.generator?id.replace('hatch_energy','hatch_dynamo').replace('hatch_laser','hatch_source').replace('hatch_wireless','hatch_output'):id;
  }
  const LASER_AMPS = { 7: '1024A', 8: '4096A', 9: '16384A', 10: '65536A' };
  function effectiveTierOf(n, mObj) {
    const m = mObj || (catalog && catalog.machines[n.mIdx]);
    if (!m || m.kind !== 'multi' || isStorageMach(m) || n.vTier < 2 || n.vTier >= 11 || !n.dualHatch) return n.vTier;
    return Math.min(m.maxTier, n.vTier + 1);
  }
  function oreDrillTierMult(tier) {
    if (tier >= 10) return 48;
    return [1, 1, 2, 4, 6, 8, 12, 16, 24, 32][tier] || 1;
  }
  function displayMachineName(m, tier) {
    if (!m) return '';
    if (m.id !== 'ore_drill') return m.name;
    const names = [
      '原始虚空采矿机 (Steam)',
      '基础虚空采矿机 (ULV)',
      '基础虚空采矿机 (LV)',
      '进阶虚空采矿机 (MV)',
      '进阶虚空采矿机 (HV)',
      '高级虚空采矿机 (EV)',
      '精英虚空采矿机 (IV)',
      '终极虚空采矿机 (LuV)',
      '超凡虚空采矿机 (ZPM)',
      '极致虚空采矿机 (UV)',
      '神话虚空采矿机 (UHV)',
    ];
    return names[Math.max(0, Math.min(names.length - 1, Number(tier) || 0))];
  }
  function upgradeCostMap(m, tier) {
    const cost = {};
    if (tier <= m.minTier) return cost;
    if (m.id === 'ore_drill') {
      if (tier === 1) {
        if (catalog.itemById.steel) cost.steel = 8;
        if (catalog.itemById.bronze_gear) cost.bronze_gear = 4;
        return cost;
      }
      const circId = 'circ_' + catalog.tiers[Math.max(2, tier)].code.toLowerCase();
      if (catalog.itemById[circId]) cost[circId] = 2;
      const hull = tierCompId('hull', tier, 'uev'); if (hull) cost[hull] = 1;
      const motor = tierCompId('motor', tier, 'uhv'); if (motor) cost[motor] = 2;
      const piston = tierCompId('piston', tier, 'uev'); if (piston) cost[piston] = 2;
      if (tier === 3 || tier === 4) {
        if (catalog.itemById.diamond) cost.diamond = 2;
      } else if (tier === 5) {
        if (catalog.itemById.diamond) cost.diamond = 4;
      } else if (tier >= 6) {
        const sensor = tierCompId('sensor', tier, 'uev'); if (sensor) cost[sensor] = 1;
        if (catalog.itemById.lapotron_crystal) cost.lapotron_crystal = 1;
        if (tier >= 7) {
          const fg = tierCompId('field_gen', tier, 'uev'); if (fg) cost[fg] = 1;
        }
      }
      return cost;
    }
    const circId = 'circ_' + catalog.tiers[Math.max(2, tier)].code.toLowerCase();
    if (catalog.itemById[circId]) cost[circId] = 2;
    if (m.kind === 'single' && !m.steamOnly && tier >= 2) {
      const hull = tierCompId('hull', tier, 'uev');
      if (hull) cost[hull] = 1;
      const motor = tierCompId('motor', tier, 'uhv');
      if (motor && m.id !== 'electric_furnace' && m.id !== 'alloy_smelter') {
        cost[motor] = (m.id === 'bender' || m.id === 'wiremill' || m.id === 'centrifuge' || m.id === 'electrolyzer') ? 2 : 1;
      }
      if (m.id === 'macerator' || m.id === 'lathe') {
        const p = tierCompId('piston', tier, 'uev'); if (p) cost[p] = 1;
      } else if (m.id === 'bender') {
        const p = tierCompId('piston', tier, 'uev'); if (p) cost[p] = 2;
      } else if (m.id === 'distillery' || m.id === 'washer' || m.id === 'chem_reactor') {
        const p = tierCompId('pump', tier, 'uev'); if (p) cost[p] = 1;
      } else if (m.id === 'assembler' || m.id === 'circuit_assembler') {
        const arm = tierCompId('robot_arm', tier, 'uev');
        const conv = tierCompId('conveyor', tier, 'uev');
        if (arm) cost[arm] = 2;
        if (conv) cost[conv] = 2;
      }
    } else if (m.kind === 'multi' && tier >= 2) {
      if (tier >= 11) {
        const w = powerPort(m,wirelessHatchIdForTier(tier));
        if (catalog.itemById[w]) cost[w] = 1;
      } else {
        const eh = powerPort(m,energyHatchIdForTier(tier));
        if (catalog.itemById[eh]) cost[eh] = 1;
        if (tier >= 7) {
          const lz = powerPort(m,laserHatchIdForTier(tier));
          if (catalog.itemById[lz]) cost[lz] = 1;
        } else if (tier >= 5 && catalog.itemById.p2p_eu) {
          cost.p2p_eu = 1;
        }
      }
    }
    return cost;
  }
  function modelCost(m, tier) {
    const cost = {...m.cost};
    if (tier > m.minTier) {
      for (const [k, v] of Object.entries(upgradeCostMap(m, tier))) {
        cost[k] = (cost[k] || 0) + v;
      }
    }
    return cost;
  }
  function machKey(mId, tier) { return `${mId}|${tier}`; }
  function machStockOf(mId, tier) {
    const ms = snap?.machStock;
    return ms ? (ms[machKey(mId, tier)] || 0) : 0;
  }
  function scaleCostMap(cost, count) {
    const n = Math.max(1, Number(count) || 1);
    const out = {};
    for (const [k, v] of Object.entries(cost || {})) out[k] = v * n;
    return out;
  }
  function maxAffordableCount(unitCost, cap = 64) {
    const entries = Object.entries(unitCost || {});
    if (!entries.length) return cap;
    let mx = cap;
    for (const [id, need] of entries) {
      if (need <= 0) continue;
      const it = catalog.itemById[id];
      if (!it) return 0;
      mx = Math.min(mx, Math.floor((stockOf(it.idx) + 1e-6) / need));
      if (mx <= 0) return 0;
    }
    return Math.max(0, mx);
  }
  function isStorageMach(m) {
    return !!m && (m.id === 'battery_buffer' || m.id === 'lsc' || m.id === 'mega_capacitor');
  }
  function batteryItemForTier(tier) {
    if (tier <= 2) return 'bat_lv';
    if (tier === 3) return 'bat_mv';
    if (tier === 4) return 'bat_hv';
    if (tier === 5) return 'bat_ev';
    if (tier === 6) return 'bat_iv';
    if (tier === 7) return 'bat_luv';
    if (tier === 8) return 'bat_zpm';
    if (tier === 9) return 'bat_uv';
    if (tier === 10) return 'bat_uhv';
    if (tier === 11) return 'bat_uev';
    if (tier <= 13) return 'bat_uiv';
    return 'bat_max';
  }
  const BAT_UPGRADE_STEP = [0, 1, 3, 5, 7];
  const BAT_SLOT_LABELS = ['内置电容 (5s)', '1 槽电池箱 (20s)', '4 槽电池箱 (60s)', '9 槽电池箱 (180s)', '16 槽电池箱 (600s)'];
  const STOR_SLOT_LABELS = ['基础容量 (1×)', '1 槽电容核心 (4×)', '4 槽电容核心 (10×)', '9 槽电容核心 (24×)', '16 槽电容核心 (60×)'];
  function fmtEu(v) {
    const n = Number(v) || 0;
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1e18) return sign + (abs / 1e18).toFixed(2) + ' E';
    if (abs >= 1e15) return sign + (abs / 1e15).toFixed(2) + ' P';
    if (abs >= 1e12) return sign + (abs / 1e12).toFixed(2) + ' T';
    if (abs >= 1e9) return sign + (abs / 1e9).toFixed(2) + ' G';
    if (abs >= 1e6) return sign + (abs / 1e6).toFixed(2) + ' M';
    if (abs >= 1e3) return sign + (abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1) + ' k';
    return sign + Math.round(abs);
  }
  function fmtEta(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '平衡';
    if (sec < 1) return '瞬时';
    if (sec < 60) return `${Math.ceil(sec)}s`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m${Math.floor(sec % 60)}s`;
    if (sec < 86400) return `${(sec / 3600).toFixed(1)}h`;
    return `${(sec / 86400).toFixed(1)}d`;
  }
  function totalMachStockSummary() {
    const ms = snap?.machStock || {};
    let kinds = 0, total = 0;
    for (const [k, v] of Object.entries(ms)) {
      if (v > 0 && catalog?.machineById?.[k.split('|')[0]]) {
        kinds++;
        total += v;
      }
    }
    return { kinds, total };
  }
  function supports(r, tier) {
    return r.tier <= tier || (tier < 2 && r.steam > 0 && r.eu >= 0);
  }

  let catalog = null;
  let snap = null;
  let itemStateByIdx = new Map();
  let nodesById = new Map();
  let currentTab = 'grid';
  let currentZone = 0;
  let selectedNodeId = null;
  let confirmRemoveNodeId = null;
  let movingNodeId = null;
  let brushMachineId = null;
  let brushRecipeId = null;

  let lineFilter = 'all';
  let lineQuery = '';
  let meFilter = 'active';
  let meQuery = '';
  let pinnedIds = [];
  let pinnedQuestIds = [];
  let pinHudCollapsed = localStorage.getItem('gtnh_pin_collapsed') === '1';
  try {
    const savedPins = JSON.parse(localStorage.getItem('gtnh_pinned_items') || '[]');
    if (Array.isArray(savedPins)) pinnedIds = savedPins.filter(x => typeof x === 'string');
  } catch { pinnedIds = []; }
  try {
    const savedQPins = JSON.parse(localStorage.getItem('gtnh_pinned_quests') || '[]');
    if (Array.isArray(savedQPins)) pinnedQuestIds = savedQPins.filter(x => typeof x === 'string');
  } catch { pinnedQuestIds = []; }
  const isPinned = id => pinnedIds.includes(id);
  const isQuestPinned = qid => pinnedQuestIds.includes(qid);
  function savePins() {
    try { localStorage.setItem('gtnh_pinned_items', JSON.stringify(pinnedIds)); } catch {}
  }
  function savePinnedQuests() {
    try { localStorage.setItem('gtnh_pinned_quests', JSON.stringify(pinnedQuestIds)); } catch {}
  }
  function togglePinQuest(qid, silent = false) {
    if (!catalog || !catalog.questById[qid]) return;
    const idx = pinnedQuestIds.indexOf(qid);
    const q = catalog.questById[qid];
    if (idx >= 0) {
      pinnedQuestIds.splice(idx, 1);
      if (!silent) toast(`已取消追踪任务：${q.title}`, 'accent');
    } else {
      pinnedQuestIds.push(qid);
      if (!silent) toast(`已追踪任务：${q.title}（工厂左上角显示）`, 'ok');
    }
    savePinnedQuests();
    renderPinHud();
    if (currentTab === 'quests') renderQuests(true);
  }
  function calcTps(tickUs) {
    const mspt = Math.max(0, (Number(tickUs) || 0) / 1000);
    // MC standard formula: 20 TPS target = 50ms per tick budget
    const tps = Math.min(20, 1000 / Math.max(50, mspt));
    return { tps, mspt };
  }
  function questAmount(it,got,need) {
    return it.name+' '+fmtAeQty(it,Math.min(got,need))+' / '+fmtAeQty(it,need);
  }
  function formatQuestPinProgress(q, ev) {
    const parts = [];
    for (const [id, qty] of Object.entries(q.req || {})) {
      const it = catalog.itemById[id];
      if (!it) continue;
      const got = totalProdOf(it.idx);
      const ok = got + 1e-6 >= qty;
      parts.push(`<span class="pq-chip ${ok ? 'ok' : ''}">${esc(questAmount(it,got,qty))}</span>`);
    }
    for (const mid of (q.reqMach || [])) {
      const m = catalog.machineById[mid];
      const ok = hasMachineOrUpgrade(mid);
      parts.push(`<span class="pq-chip ${ok ? 'ok' : ''}">${ok ? '✓ ' : ''}${esc(m ? m.name : mid)}</span>`);
    }
    const specShort = {
      coil: v => `线圈 ${snap.coil}/${v}`,
      water: v => `超纯水 ${ev.tunedW}/${v}`,
      bee: v => `养蜂 ${snap.bee}/${v}`,
      crop: v => `杂交 ${snap.crop}/${v}`,
      gf: v => `神炉 ${snap.gf}/${v}`,
      eoh: v => `鸿蒙 ${ev.eohSum}/${v}`,
    };
    for (const [sk, sv] of Object.entries(q.reqSpec || {})) {
      const ok = (sk === 'coil' && snap.coil >= sv) || (sk === 'water' && ev.tunedW >= sv) || (sk === 'bee' && snap.bee >= sv)
        || (sk === 'crop' && snap.crop >= sv) || (sk === 'gf' && snap.gf >= sv) || (sk === 'eoh' && ev.eohSum >= sv);
      if (specShort[sk]) parts.push(`<span class="pq-chip ${ok ? 'ok' : ''}">${ok ? '✓ ' : ''}${specShort[sk](sv)}</span>`);
    }
    return parts.join('');
  }
  function togglePin(id, silent = false) {
    if (!catalog || !catalog.itemById[id]) return;
    const idx = pinnedIds.indexOf(id);
    const it = catalog.itemById[id];
    if (idx >= 0) {
      pinnedIds.splice(idx, 1);
      if (!silent) toast(`已取消收藏 ${it.name}`, 'accent');
    } else {
      pinnedIds.push(id);
      if (!silent) toast(`已收藏 ${it.name}，在工厂左上角常驻显示 I/O`, 'ok');
    }
    savePins();
    renderPinHud();
    if (currentTab === 'me') renderME();
    if (sheetKind === 'item' && sheetItemId === id) {
      const btn = document.getElementById('itemPinBtn');
      if (btn) {
        const p = isPinned(id);
        btn.className = `btn ${p ? 'primary' : ''}`;
        btn.textContent = p ? '★ 已收藏' : '☆ 收藏到左上角';
      }
    }
  }
  function fmtRate(v) {
    if (!v || Math.abs(v) < 1e-4) return '0';
    return fmt(v);
  }
  let __lastPinHudHtml = '';
  function renderPinHud() {
    const hud = document.getElementById('pinHud');
    if (!hud || !catalog || !snap) return;
    const valid = pinnedIds.filter(id => catalog.itemById[id]);
    if (valid.length !== pinnedIds.length) {
      pinnedIds = valid;
      savePins();
    }
    const validQ = pinnedQuestIds.filter(qid => catalog.questById[qid]);
    if (validQ.length !== pinnedQuestIds.length) {
      pinnedQuestIds = validQ;
      savePinnedQuests();
    }
    const totalCount = valid.length + validQ.length;
    if (!totalCount) {
      if (!hud.classList.contains('hidden')) {
        hud.classList.add('hidden');
        hud.innerHTML = '';
        __lastPinHudHtml = '';
      }
      return;
    }
    hud.classList.remove('hidden');
    hud.classList.toggle('collapsed', pinHudCollapsed);
    const itemsHtml = pinHudCollapsed || !valid.length ? '' : valid.map(id => {
      const it = catalog.itemById[id];
      const row = itemStateByIdx.get(it.idx);
      const st = stockOf(it.idx);
      const cached = cacheOf(it.idx);
      const net = row ? row[2] : 0;
      const prod = row ? row[3] : 0;
      const cons = row ? row[4] : 0;
      const vf = row ? row[6] === 1 : false;
      const tc = catalog.tiers[it.tier]?.color || 'var(--accent)';
      const netCls = net < -1e-4 ? 'err' : (net > 1e-4 ? 'ok' : 'flat');
      const netStr = `${net > 1e-4 ? '+' : ''}${it.fluid ? (Math.abs(net) < 1e-4 ? '0 B' : fmtBucketVal(net) + ' B') : fmtRate(net)}/s`;
      return `<div class="pin-row ${netCls}" style="--material:${tc}" data-pin-open="${esc(id)}" title="点击查看 ${esc(it.name)} 详情与配方${cached >= 0.01 ? '（含 AE2 缓存锁定 ' + fmtAeQty(it, cached) + '）' : ''}">
        <img class="pin-icon" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />
        <div class="pin-main">
          <div class="pin-name-line">
            <span class="pin-name">${esc(it.name)}</span>
            ${vf ? '<span class="pin-void mono">V</span>' : ''}
            <span class="pin-stock mono tnum">${fmtAeQty(it, st)}</span>
          </div>
          <div class="pin-io mono tnum">
            <span class="pin-i" title="产入 (Input)"><b>I</b>:${it.fluid ? (Math.abs(prod) < 1e-4 ? '0' : fmtBucketVal(prod) + 'B') : fmtRate(prod)}</span>
            <span class="pin-o" title="消耗 (Output)"><b>O</b>:${it.fluid ? (Math.abs(cons) < 1e-4 ? '0' : fmtBucketVal(cons) + 'B') : fmtRate(cons)}</span>
            <span class="pin-net ${netCls}" title="净流速">${netStr}</span>
          </div>
        </div>
        <button class="pin-unpin" type="button" data-pin-rm="${esc(id)}" title="取消收藏" aria-label="取消收藏 ${esc(it.name)}">×</button>
      </div>`;
    }).join('');
    const questsHtml = pinHudCollapsed || !validQ.length ? '' : validQ.map(qid => {
      const q = catalog.questById[qid];
      const idx = q.idx;
      const ev = evalQuestState(q, idx);
      const tObj = catalog.tiers[Math.min(q.tier, catalog.tiers.length - 1)];
      const cls = ev.done ? 'done' : (ev.ready ? 'ready' : (!ev.unlocked ? 'locked' : 'active'));
      const stTxt = ev.done ? '已完成' : (ev.ready ? '可领取' : (!ev.unlocked ? '待前置' : '进行中'));
      const progHtml = ev.done ? '<span class="pq-chip ok">✓ 已领取奖励</span>' : formatQuestPinProgress(q, ev);
      return `<div class="pin-quest ${cls}" data-pin-q-open="${esc(qid)}" title="点击前往任务书查看">
        <div class="pin-q-head">
          <span class="pin-q-tier mono" style="color:${cls==='ready'?'#141517':tObj.color};">${tObj.code}</span>
          <span class="pin-q-title">${esc(q.title)}</span>
          ${ev.ready ? `<button type="button" class="pin-q-claim" data-pin-q-claim="${idx}">领取</button>` : `<span class="pin-q-st mono">${stTxt}</span>`}
          <button class="pin-unpin" type="button" data-pin-q-rm="${esc(qid)}" title="取消追踪" aria-label="取消追踪 ${esc(q.title)}">×</button>
        </div>
        ${progHtml ? `<div class="pin-q-prog tnum">${progHtml}</div>` : ''}
      </div>`;
    }).join('');
    const headTitle = valid.length && validQ.length
      ? `★ PIN <b class="tnum">${valid.length}+${validQ.length}</b>`
      : (validQ.length ? `★ PIN 任务 <b class="tnum">${validQ.length}</b>` : `★ PIN I/O <b class="tnum">${valid.length}</b>`);
    const bodyHtml = pinHudCollapsed ? '' : `
      <div class="pin-list">
        ${valid.length ? `${validQ.length ? `<div class="pin-sec-label mono">ITEMS I/O // ${valid.length}</div>` : ''}${itemsHtml}` : ''}
        ${validQ.length ? `${valid.length ? `<div class="pin-sec-label mono">QUESTS // ${validQ.length}</div>` : ''}${questsHtml}` : ''}
      </div>`;
    const fullHtml = `
      <div class="pin-head">
        <span class="pin-title mono">${headTitle}</span>
        <div class="pin-head-btns">
          <button class="pin-hbtn" type="button" id="pinClearBtn" title="清空全部 PIN">清空</button>
          <button class="pin-hbtn" type="button" id="pinFoldBtn" title="${pinHudCollapsed ? '展开面板' : '折叠面板'}">${pinHudCollapsed ? '展开' : '收起'}</button>
        </div>
      </div>
      ${bodyHtml}
    `;
    if (fullHtml === __lastPinHudHtml) return;
    __lastPinHudHtml = fullHtml;
    hud.innerHTML = fullHtml;
    const foldBtn = document.getElementById('pinFoldBtn');
    if (foldBtn) foldBtn.onclick = e => {
      e.stopPropagation();
      pinHudCollapsed = !pinHudCollapsed;
      localStorage.setItem('gtnh_pin_collapsed', pinHudCollapsed ? '1' : '0');
      renderPinHud();
    };
    const clearBtn = document.getElementById('pinClearBtn');
    if (clearBtn) clearBtn.onclick = e => {
      e.stopPropagation();
      pinnedIds = [];
      pinnedQuestIds = [];
      savePins();
      savePinnedQuests();
      renderPinHud();
      if (currentTab === 'me') renderME();
      if (currentTab === 'quests') renderQuests(true);
      toast('已清空全部 PIN 物品与任务', 'accent');
    };
    hud.querySelectorAll('[data-pin-rm]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      togglePin(b.dataset.pinRm);
    });
    hud.querySelectorAll('[data-pin-open]').forEach(el => el.onclick = e => {
      if (e.target.closest('[data-pin-rm]')) return;
      openItemSheet(el.dataset.pinOpen);
    });
    hud.querySelectorAll('[data-pin-q-rm]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      togglePinQuest(b.dataset.pinQRm);
    });
    hud.querySelectorAll('[data-pin-q-claim]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const res = bridgeCall('claimQuest', parseInt(b.dataset.pinQClaim, 10));
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) { haptic(16); pollSnapshot(); notifyTutorialAction('claim_quest'); }
    });
    hud.querySelectorAll('[data-pin-q-open]').forEach(el => el.onclick = e => {
      if (e.target.closest('[data-pin-q-rm],[data-pin-q-claim]')) return;
      const q = catalog.questById[el.dataset.pinQOpen];
      if (!q) return;
      questChapterId = q.ch;
      window.__selQuestId = q.id;
      switchTab('quests');
      renderQuests(true);
    });
  }

  let buildQuery = '';
  let questChapterId = 'ch_steam';
  let showSavePanel = false;
  let manualTab = 'basic';
  let tutActive = false;
  let tutStep = 0;
  let tutAutoChecked = false;
  let refreshUpgrade = null;
  let sheetKind = null; // 'build' | 'node' | 'item' | 'save' | 'victory' | 'manual'
  let sheetItemId = null;
  let stargateAlertShown = false;
  let themeLight = localStorage.getItem('gtnh_theme') !== 'dark';

  /* ---------- Bridge Wrapper (Native Android ART or Browser Preview Fallback) ---------- */
  const hasNative = !!(window.GTBridge && typeof window.GTBridge.getSnapshot === 'function');
  let mockState = null;

  function bridgeCall(fn, ...args) {
    if (hasNative) {
      const raw = window.GTBridge[fn](...args);
      if (typeof raw === 'string' && (raw.startsWith('{') || raw.startsWith('['))) {
        try { return JSON.parse(raw); } catch { return raw; }
      }
      return raw;
    }
    return mockCall(fn, ...args);
  }

  function initBrowserMock() {
    const items = [];
    const starters = { bronze: 48, iron: 96, copper: 24, tin: 12, coal: 40, coke: 48, wood: 40, water: 2000, steam: 2400, steel: 24, sticky_resin: 16 };
    for (const [id, v] of Object.entries(starters)) {
      const it = catalog.itemById[id];
      if (it) items.push([it.idx, v, id === 'iron' ? 2 : (id === 'steam' ? 180 : 0), id === 'iron' ? 2 : 0, 0, v, id === 'water' || id === 'steam' ? 1 : 0, it.fluid ? 200000 : 5000]);
    }
    const mkNode = (id, z, x, y, mId, rId, vt) => [
      id, z, x, y, catalog.machineById[mId].idx, catalog.recipeById[rId].idx, vt, 0, 1, 1, 1, -1, 0.5, 0, 1, 0.4, -1, 0, 0, 0, 0, 0, 0, 1, 1000, 0, 0
    ];
    mockState = {
      tier: 0, coil: 0, bee: 0, crop: 1, gf: 0, eoh: [1,1,1,0], storMult: 1,
      euSup: 0, euCap: 0, euDem: 0, euNet: 0, euScale: 1, euBuf: 0, euBufCap: 0, euGridBuf: 0, euGridCap: 0, euNodeBuf: 0, euNodeCap: 0, euStorCount: 0, euEtaSec: -1, euAmpsSup: 0, euAmpsDem: 0, numCpus: 4,
      stSup: 240, stDem: 64, stScale: 1,
      playSec: 120, tickUs: 18.4, sg: false, tut: false, paused: false, offSec: 0, offGain: 0,
      zSz: [24,24,24,24], wTuned: [0,0,0,0,0,0,0,0], qDone: new Array(catalog.quests.length).fill(0),
      machStock: {},
      mBuilt: [
        catalog.machineById['ore_drill'].idx,
        catalog.machineById['coal_boiler'].idx,
        catalog.machineById['steam_furnace'].idx,
        catalog.machineById['coke_oven'].idx,
        catalog.machineById['crop_field'].idx,
      ],
      items,
      nodes: [
        mkNode(1, 0, 1, 1, 'ore_drill', 'r_pump_water', 0),
        mkNode(2, 0, 2, 1, 'coal_boiler', 'r_boil_coal', 0),
        mkNode(3, 0, 3, 1, 'ore_drill', 'r_mine_basic', 0),
        mkNode(4, 0, 4, 1, 'steam_furnace', 'r_smelt_basic', 0),
        mkNode(5, 0, 1, 3, 'coke_oven', 'r_coke_coal', 0),
        mkNode(6, 0, 3, 3, 'crop_field', 'r_crop_rubber', 0),
      ]
    };
  }

  function mockGrantItem(id, qty) {
    const it = catalog.itemById[id];
    if (!it) return;
    const row = mockState.items.find(x => x[0] === it.idx);
    if (row) { row[1] += qty; row[5] += qty; }
    else mockState.items.push([it.idx, qty, 0, 0, 0, qty, 0, it.fluid ? 200000 : 5000]);
  }

  function mockBuyCost(cost, count) {
    const need = scaleCostMap(cost, count);
    if (!canAffordMap(need)) return false;
    for (const [id, q] of Object.entries(need)) {
      const it = catalog.itemById[id];
      if (!it) return false;
      const row = mockState.items.find(x => x[0] === it.idx);
      if (!row || row[1] + 1e-6 < q) return false;
      row[1] = Math.max(0, row[1] - q);
    }
    return true;
  }

  function mockCall(fn, ...args) {
    if (fn === 'getSnapshot') {
      mockState.playSec += 0.25;
      mockState.nodes.forEach(n => { n[15] = (n[15] + 0.08) % 1; });
      return mockState;
    }
    if (fn === 'craftMachine') {
      const [mId, tier, count] = args;
      const m = catalog.machineById[mId];
      if (!m) return { ok: false, msg: '未知机器' };
      const t = m.steamOnly ? m.minTier : Math.max(m.minTier, Math.min(m.maxTier, Number(tier) || 0));
      const cnt = Math.max(1, Math.min(64, Number(count) || 1));
      if (!mockBuyCost(modelCost(m, t), cnt)) return { ok: false, msg: `材料不足，无法制造 ${cnt} 台 ${m.name}` };
      mockState.machStock = mockState.machStock || {};
      const k = machKey(mId, t);
      mockState.machStock[k] = (mockState.machStock[k] || 0) + cnt;
      return { ok: true, msg: `已制造 ${catalog.tiers[t]?.code || ''} ${m.name} ×${cnt}（库存 ×${mockState.machStock[k]}）`, id: mockState.machStock[k] };
    }
    if (fn === 'salvageMachine') {
      const [mId, tier, count] = args;
      const m = catalog.machineById[mId];
      if (!m) return { ok: false, msg: '未知机器' };
      const t = m.steamOnly ? m.minTier : Number(tier) || 0;
      const k = machKey(mId, t);
      const held = mockState.machStock?.[k] || 0;
      if (held <= 0) return { ok: false, msg: '机器库存为空' };
      const n = Math.max(1, Math.min(held, Number(count) || 1));
      for (const [id, q] of Object.entries(scaleCostMap(modelCost(m, t), n))) mockGrantItem(id, q);
      mockState.machStock[k] = held - n;
      if (mockState.machStock[k] <= 0) delete mockState.machStock[k];
      return { ok: true, msg: `已拆解 ${m.name} ×${n}（100% 返还建材）`, id: mockState.machStock[k] || 0 };
    }
    if (fn === 'unstackNode') {
      const [nid, count] = args;
      const n = mockState.nodes.find(a => a[0] === nid);
      if (!n) return { ok: false, msg: '机器不存在' };
      if (n[8] <= 1) return { ok: false, msg: '当前仅剩 1 台，如需回收整格请使用拆除回收' };
      const take = Math.max(1, Math.min(n[8] - 1, Number(count) || 1));
      const m = catalog.machines[n[4]];
      mockState.machStock = mockState.machStock || {};
      const k = machKey(m.id, n[6]);
      mockState.machStock[k] = (mockState.machStock[k] || 0) + take;
      n[8] -= take;
      return { ok: true, msg: `已拆出 ${m.name} ×${take} 至机器库存（当前堆叠 ×${n[8]}）`, id: n[8] };
    }
    if (fn === 'addStackN' || fn === 'addStack') {
      const nid = args[0];
      const cnt = fn === 'addStackN' ? Math.max(1, Number(args[1]) || 1) : 1;
      const n = mockState.nodes.find(a => a[0] === nid);
      if (!n) return { ok: false, msg: '机器不存在' };
      const m = catalog.machines[n[4]];
      const avail = 64 - n[8];
      if (avail <= 0) return { ok: false, msg: '单格堆叠上限 64 台' };
      if (cnt > avail) return { ok: false, msg: `本次最多可堆叠 ${avail} 台` };
      mockState.machStock = mockState.machStock || {};
      const k = machKey(m.id, n[6]);
      const held = mockState.machStock[k] || 0;
      const fromStock = Math.min(cnt, held);
      const needBuy = cnt - fromStock;
      if (needBuy > 0 && !mockBuyCost(modelCost(m, n[6]), needBuy)) {
        return { ok: false, msg: `材料不足，无法补货堆叠 ${needBuy} 台` };
      }
      if (fromStock > 0) {
        mockState.machStock[k] = held - fromStock;
        if (mockState.machStock[k] <= 0) delete mockState.machStock[k];
      }
      n[8] += cnt;
      const detail = fromStock > 0 && needBuy > 0 ? `（库存 ×${fromStock} + 现造 ×${needBuy}）` : (fromStock > 0 ? `（消耗库存 ×${fromStock}）` : '');
      return { ok: true, msg: `机组扩容 +${cnt} → ×${n[8]}${detail}`, id: n[0] };
    }
    if (fn === 'remove') {
      const idx = mockState.nodes.findIndex(a => a[0] === args[0]);
      if (idx < 0) return { ok: false, msg: '机器不存在' };
      const n = mockState.nodes.splice(idx, 1)[0];
      const m = catalog.machines[n[4]];
      mockState.machStock = mockState.machStock || {};
      const k = machKey(m.id, n[6]);
      mockState.machStock[k] = (mockState.machStock[k] || 0) + n[8];
      return { ok: true, msg: `已回收 ${m.name} ×${n[8]} 至机器库存`, id: n[8] };
    }
    if (fn === 'place') {
      const [z, x, y, mId, rId, vt] = args;
      const m = catalog.machineById[mId];
      const t = m.steamOnly ? m.minTier : Math.max(m.minTier, vt || 0);
      mockState.machStock = mockState.machStock || {};
      const k = machKey(mId, t);
      const held = mockState.machStock[k] || 0;
      const fromStock = held > 0;
      if (fromStock) {
        mockState.machStock[k] = held - 1;
        if (mockState.machStock[k] <= 0) delete mockState.machStock[k];
      }
      const r = rId ? catalog.recipeById[rId] : catalog.recipes.find(x => x.machines.includes(mId));
      const nid = Math.max(10, ...mockState.nodes.map(a => a[0])) + 1;
      mockState.nodes.push([nid, z, x, y, m.idx, r ? r.idx : -1, t, 0, 1, 1, 1, -1, 0.5, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1, 1000, 0, 0]);
      mockState.mBuilt = mockState.mBuilt || [];
      if (!mockState.mBuilt.includes(m.idx)) mockState.mBuilt.push(m.idx);
      return { ok: true, msg: fromStock ? `已从机器库存部署 ${m.name}${held > 1 ? `，剩余 ×${held - 1}` : ''}` : `已部署 ${m.name}`, id: nid };
    }
    if (fn === 'craft') {
      const rawAct = String(args[0] || '');
      const [action, cpuRaw] = rawAct.split(':');
      const val = args[1];
      const nid = args[2];
      const n = mockState.nodes.find(a => a[0] === nid);
      if(action==='restock'){
        mockState.requests=(mockState.requests||[]).filter(r=>r.item!==val);
        if(nid)mockState.requests.push({item:val,target:nid,limit:+cpuRaw,incoming:0,status:'预览'});
        return {ok:true,msg:'已更新库存请求'};
      }
      if(action==='ore'&&n){
        const cfg=JSON.parse(val);
        n[27]=-1;n[28]=cfg.enabled?1:0;n[29]=cfg.blocked.join(',');n[30]=cfg.stage;n[31]=cfg.keep;
        return {ok:true,msg:'已更新矿物模式'};
      }
      if (action === 'planBatch' || action === 'submitBatch') {
        try {
          const pairs = JSON.parse(String(val || '[]'));
          const items = pairs.map(([id, qty]) => {
            const it = catalog.itemById[id];
            const hasRec = it && catalog.recipes.some(r => r.out[id] !== undefined && !(r.eu < 0 || r.steam < 0));
            return {
              id, qty,
              ok: !!hasRec && hasNative,
              loop: false, steps: hasRec ? 1 : 0, missing: [],
              msg: !hasNative ? '自动合成需要 Android 模拟引擎' : (hasRec ? '可自动合成' : '暂无可用配方'),
            };
          });
          return { ok: false, cpu: Number(cpuRaw) || 0, ready: 0, submitted: 0, total: items.length, msg: '自动合成需要 Android 模拟引擎', items };
        } catch {
          return { ok: false, msg: '缺料清单格式无效' };
        }
      }
      if (action === 'mode' && n) {
        const m = catalog.machines[n[4]];
        if (m.kind !== 'multi') return { ok: false, msg: '仅多方块支持工作模式切换' };
        n[22] = Math.max(0, Math.min(modesFor(m).length-1, Number(val) || 0));
        return { ok: true, msg: `已切换为${modesFor(m)[n[22]].name}`, id: nid };
      }
      if (action === 'priority' && n) {
        n[23] = Math.max(0, Math.min(2, Number(val) || 0));
        return { ok: true, msg: `已设为${PRI_LABELS[n[23]]}优先级`, id: nid };
      }
      if (action === 'maintain' && n) {
        n[24] = 1000;
        return { ok: true, msg: '维护检修完成，效率恢复 100%', id: nid };
      }
      if (action === 'cacheRelease') {
        mockState.aeCache = mockState.aeCache || [];
        if (!val || val === '*') {
          for (const [ci, cq] of mockState.aeCache) {
            const row = mockState.items.find(x => x[0] === ci);
            if (row) row[1] += cq;
          }
          mockState.aeCache = [];
          mockState.aeCacheUsed = 0;
          return { ok: true, msg: '已释放全部缓存物品回 ME' };
        }
        const it = catalog.itemById[val];
        const idx = it ? mockState.aeCache.findIndex(x => x[0] === it.idx) : -1;
        if (idx < 0) return { ok: false, msg: '该物品不在合成缓存中' };
        const [ci, cq] = mockState.aeCache.splice(idx, 1)[0];
        const row = mockState.items.find(x => x[0] === ci);
        if (row) row[1] += cq;
        mockState.aeCacheUsed = mockState.aeCache.reduce((s, x) => s + x[1] * (catalog.items[x[0]]?.fluid ? 0.001 : 1), 0);
        return { ok: true, msg: `已释放 ${it.name} 回 ME` };
      }
      if (action === 'dualhatch' && n) {
        const m = catalog.machines[n[4]];
        if (!m || m.kind !== 'multi' || isStorageMach(m)) return { ok: false, msg: '仅多方块控制器支持双仓升压' };
        if (n[6] < 2) return { ok: false, msg: '蒸汽多方块使用蒸汽仓，无需能源仓' };
        if (n[6] >= 11) return { ok: false, msg: 'UEV+ 已接入无线仓，无需双仓升压' };
        if (n[6] >= m.maxTier) return { ok: false, msg: '已达该结构最高电压上限' };
        if ((n[35] || 0) > 0) return { ok: false, msg: '已配备双仓 (4A)' };
        const hId = powerPort(m,energyHatchIdForTier(n[6]));
        const hIt = catalog.itemById[hId];
        const row = hIt ? mockState.items.find(x => x[0] === hIt.idx) : null;
        const need = Math.max(1, n[8] || 1);
        if (!row || row[1] + 1e-6 < need) return { ok: false, msg: `需要 ${need} 个 ${hIt ? hIt.name : hId}` };
        row[1] = Math.max(0, row[1] - need);
        n[35] = 2;
        return { ok: true, msg: `已加装双仓 (4A)，等效升压至 ${catalog.tiers[n[6] + 1]?.code || ''}`, id: nid };
      }
      if (action === 'battery' && n) {
        if (n[6] < 2) return { ok: false, msg: '蒸汽时代节点无需电池箱，升至 LV 后可加装' };
        const curLvl = n[34] || 0;
        if (curLvl >= 4) return { ok: false, msg: '电池箱已升至满级 (16 槽)' };
        const nextLvl = curLvl + 1;
        const batId = batteryItemForTier(n[6]);
        const need = BAT_UPGRADE_STEP[nextLvl];
        const it = catalog.itemById[batId];
        const row = it ? mockState.items.find(x => x[0] === it.idx) : null;
        if (!row || row[1] + 1e-6 < need) return { ok: false, msg: `需要 ${need} 个 ${it ? it.name : batId}` };
        row[1] = Math.max(0, row[1] - need);
        n[34] = nextLvl;
        n[33] = Math.max(1000, (catalog.tiers[n[6]]?.eu || 32) * (n[8] || 1) * [100, 400, 1200, 3600, 12000][nextLvl]);
        return { ok: true, msg: `节点电池箱已升至 ${[0, 1, 4, 9, 16][nextLvl]} 槽缓存`, id: nid };
      }
      if (action === 'hatch' && n) {
        if ((n[25] || 0) >= 2) return { ok: false, msg: '仓口已达最高等级' };
        n[25] = (n[25] || 0) + 1;
        return { ok: true, msg: `仓口已升级至 Lv.${n[25]}`, id: nid };
      }
      if (action === 'pattern' && n) {
        n[26] = val === '1' ? 1 : 0;
        return { ok: true, msg: n[26] ? '已锁定仅手选样板' : '已恢复全兼容自动样板', id: nid };
      }
      if (action === 'parallel' && n) {
        n[21] = Number(val) || 0;
        return { ok: true, msg: '已调整并行', id: nid };
      }
      return { ok: false, msg: '自动合成需要 Android 模拟引擎' };
    }
    if (fn === 'program') {
      const n = mockState.nodes.find(n=>n[0]===args[0]);
      const slots = JSON.parse(args[2]);
      const matches = catalog.recipes.filter(r=>r.machines.includes(catalog.machines[n[4]].id) &&
        supports(r, effectiveTierOf({ mIdx: n[4], vTier: n[6], dualHatch: n[35] || 0 })) && matchesPattern(r,args[1],slots));
      if (matches.length !== 1) return {ok:false,msg:'请检查电路和原料'};
      return mockCall('setRecipe',args[0],matches[0].id);
    }
    if (fn === 'setOrder' || fn === 'setRecipe') {
      const n = mockState.nodes.find(n => n[0] === args[0]);
      if (fn === 'setRecipe') n[5] = catalog.recipeById[args[1]].idx;
      n[16] = fn === 'setOrder' && args[2] ? catalog.itemById[args[1]].idx : -1;
      n[17] = args[2] || 0;
      n[19] = args[3] ? 1 : 0;
      return {ok:true, msg:'预览已更新'};
    }
    if (fn === 'remove') {
      const nid = args[0];
      mockState.nodes = mockState.nodes.filter(x => x[0] !== nid);
      return { ok: true, msg: '已拆除并 100% 返还建材', id: nid };
    }
    if (fn === 'move') {
      const [nid, x, y] = args;
      const nd = mockState.nodes.find(a => a[0] === nid);
      if (nd) { nd[2] = x; nd[3] = y; }
      return { ok: true, msg: '已搬迁至新位置', id: nid };
    }
    if (fn === 'claimQuest') {
      const idx = args[0];
      const q = catalog.quests[idx];
      if (!q || mockState.qDone[idx]) return { ok: false, msg: '奖励已领取' };
      mockState.qDone[idx] = 1;
      for (const [k, v] of Object.entries(q.reward || {})) mockGrantItem(k, v);
      if (q.tier > mockState.tier) mockState.tier = q.tier;
      return { ok: true, msg: '任务完成，已发放补给', id: idx };
    }
    if (fn === 'claimChapter') {
      const chId = args[0];
      let c = 0;
      catalog.quests.forEach((q, idx) => {
        if (q.ch !== chId || mockState.qDone[idx]) return;
        const ev = evalQuestState(q, idx);
        if (ev.ready) {
          mockState.qDone[idx] = 1;
          for (const [k, v] of Object.entries(q.reward || {})) mockGrantItem(k, v);
          c++;
        }
      });
      return c > 0 ? { ok: true, msg: `已批量领取 ${c} 项任务补给`, id: c } : { ok: false, msg: '当前章节暂无可领取项' };
    }
    if (fn === 'setTutorialDone') { mockState.tut = !!args[0]; return true; }
    if (fn === 'hardReset') { initBrowserMock(); return true; }
    if (fn === 'togglePause') { mockState.paused = !mockState.paused; return true; }
    return { ok: true, msg: '演示环境操作已执行' };
  }

  /* ---------- Monoline Industrial SVG Icons ---------- */
  const ICON_PATHS = {
    pause: '<rect x="6" y="5" width="4" height="14" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" fill="currentColor" stroke="none"/>',
    play: '<polygon points="6,4 20,12 6,20" fill="currentColor" stroke="none"/>',
    bolt: '<polygon points="13,2 4,14 11,14 10,22 20,10 13,10" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"/>',
    warn: '<polygon points="12,3 22,20 2,20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"/><line x1="12" y1="9" x2="12" y2="14" stroke="currentColor" stroke-width="2"/><rect x="11" y="16" width="2" height="2" fill="currentColor" stroke="none"/>',
    check: '<polyline points="4,13 9,18 20,6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter"/>',
    lock: '<rect x="5" y="11" width="14" height="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="2"/>',
    copy: '<rect x="9" y="9" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 15H4V4h11v1" fill="none" stroke="currentColor" stroke-width="2"/>',
    move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square"/>',
    plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/>',
    gear: '<rect x="8" y="8" width="8" height="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
    book: '<rect x="4" y="3" width="16" height="18" fill="none" stroke="currentColor" stroke-width="2"/><line x1="8" y1="8" x2="16" y2="8" stroke="currentColor" stroke-width="1.8"/><line x1="8" y1="12" x2="16" y2="12" stroke="currentColor" stroke-width="1.8"/><line x1="8" y1="16" x2="13" y2="16" stroke="currentColor" stroke-width="1.8"/>',
    flame: '<polygon points="12,3 19,12 16,20 8,20 5,12" fill="none" stroke="currentColor" stroke-width="2"/><polygon points="12,10 15,15 12,18 9,15" fill="currentColor" stroke="none"/>',
    drop: '<path d="M12 3l6.5 9.5a6.5 6.5 0 1 1-13 0z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"/>',
    hex: '<polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="none" stroke="currentColor" stroke-width="2"/>',
    leaf: '<polygon points="12,3 20,12 12,21 4,12" fill="none" stroke="currentColor" stroke-width="2"/><line x1="12" y1="3" x2="12" y2="21" stroke="currentColor" stroke-width="1.5"/>',
    sun: '<rect x="8" y="8" width="8" height="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="square"/>',
    orbit: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/>',
    db: '<rect x="4" y="4" width="16" height="5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="4" y="10" width="16" height="5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="4" y="16" width="16" height="4" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    ring: '<polygon points="12,2 19,5 22,12 19,19 12,22 5,19 2,12 5,5" fill="none" stroke="currentColor" stroke-width="2"/><polygon points="12,7 16,12 12,17 8,12" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  };
  function ic(name, sz = 12) {
    const p = ICON_PATHS[name];
    if (!p) return '';
    return `<svg class="inline-ic" width="${sz}" height="${sz}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  }

  /* ---------- Number Formatting ---------- */
  function fmt(n) {
    if (!Number.isFinite(n)) return '0';
    const abs = Math.abs(n);
    const s = n < 0 ? '-' : '';
    if (abs < 1000) return s + (abs < 10 && abs !== Math.floor(abs) ? abs.toFixed(1) : Math.floor(abs).toString());
    if (abs < 1e6) return s + (abs / 1e3).toFixed(abs < 1e4 ? 2 : 1).replace(/\.0+$/, '') + 'k';
    if (abs < 1e9) return s + (abs / 1e6).toFixed(abs < 1e7 ? 2 : 1).replace(/\.0+$/, '') + 'M';
    if (abs < 1e12) return s + (abs / 1e9).toFixed(abs < 1e10 ? 2 : 1).replace(/\.0+$/, '') + 'G';
    if (abs < 1e15) return s + (abs / 1e12).toFixed(1).replace(/\.0+$/, '') + 'T';
    return s + abs.toExponential(2).replace('+', '');
  }
  function fmtBucketVal(mb) {
    const b = (Number(mb) || 0) / 1000;
    if (!Number.isFinite(b) || Math.abs(b) < 1e-6) return '0';
    const abs = Math.abs(b);
    const s = b < 0 ? '-' : '';
    if (abs < 1000 && Number.isSafeInteger(Number(mb))) return String(b);
    if (abs >= 1000) return fmt(b);
    if (abs >= 100) return s + abs.toFixed(abs === Math.floor(abs) ? 0 : 1).replace(/\.0$/, '');
    if (abs >= 1) return s + abs.toFixed(2).replace(/\.?0+$/, '');
    return s + abs.toFixed(3).replace(/\.?0+$/, '');
  }
  function fmtAeQty(it, qty) {
    if (it && it.fluid) return fmtBucketVal(qty) + ' B';
    return fmt(qty);
  }
  function fmtQtyMb(it, qty) {
    if (it && it.fluid) return fmt(qty) + ' mB';
    return fmt(qty);
  }

  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h > 0) return `${h}时${m}分`;
    if (m > 0) return `${m}分${s}秒`;
    return `${s}秒`;
  }

  function resolveToneColor(tone) {
    if (!tone) return '';
    if (tone === 'ok') return '#32c37a';
    if (tone === 'err') return '#ef5350';
    if (tone === 'warn') return '#e59f1a';
    if (tone === 'accent') return '#ece000';
    return tone;
  }

  function toast(msg, tone) {
    const layer = document.getElementById('toastLayer');
    const el = document.createElement('div');
    el.className = 'toast-pill';
    const col = resolveToneColor(tone);
    if (col) el.style.borderLeftColor = col;
    el.innerHTML = (col ? `<span class="dot" style="background:${col};"></span>` : '') + `<span>${esc(msg)}</span>`;
    layer.replaceChildren(el);
    setTimeout(() => el.remove(), 2600);
  }

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  }

  function haptic(ms = 8) {
    if (hasNative) try { window.GTBridge.vibrate(ms); } catch {}
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', themeLight ? 'light' : 'dark');
    localStorage.setItem('gtnh_theme', themeLight ? 'light' : 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeLight ? '#e5e5e0' : '#0e0f11');
    if (hasNative) try { window.GTBridge.setBarTheme(themeLight); } catch {}
  }

  let aeCacheByIdx = new Map();
  function cacheOf(itemIdx) {
    return aeCacheByIdx.get(itemIdx) || 0;
  }
  function freeStockOf(itemIdx) {
    const row = itemStateByIdx.get(itemIdx);
    return row ? row[1] : 0;
  }
  function stockOf(itemIdx) {
    return freeStockOf(itemIdx) + cacheOf(itemIdx);
  }

  function totalProdOf(itemIdx) {
    const row = itemStateByIdx.get(itemIdx);
    return row ? row[5] : 0;
  }

  function canAffordMap(costMap) {
    for (const [id, qty] of Object.entries(costMap)) {
      const it = catalog.itemById[id];
      if (!it || stockOf(it.idx) + 1e-6 < qty) return false;
    }
    return true;
  }

  function renderCostPills(costMap) {
    return Object.entries(costMap).map(([id, qty]) => {
      const it = catalog.itemById[id];
      if (!it) return '';
      const have = stockOf(it.idx);
      const ok = have + 1e-6 >= qty;
      const tc = catalog.tiers[it.tier]?.color;
      return `<span class="io-pill ${ok ? '' : 'missing'} tnum">
        <img class="item-icon sm" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />
        <span>${esc(it.name)} ${fmt(qty)}</span>
      </span>`;
    }).join('');
  }

  const FISSION_MODES = [
    {name:'跟随负载', desc:'按用电和充电需求消耗燃料。满电无负载时停堆，有需求时自动恢复。'},
    {name:'持续产棒', desc:'满电仍消耗燃料并生产枯竭棒，多余电力丢弃。可用并行上限控制消耗。'}
  ];
  function modesFor(m){return m.id==='fission_reactor'?FISSION_MODES:MODE_META;}
  function machineStatus(n){
    if(catalog.machines[n.mIdx]?.id==='fission_reactor' && n.en){
      if(n.status===0 && !n.mode)return '待机 · 等待用电';
      if(n.status===1)return n.mode?'持续产棒':'按需发电';
    }
    const m=catalog.machines[n.mIdx];
    if(n.en && m.generator && n.status===1)return '并网发电中';
    if(n.en && m.boiler && n.status===1)return '供汽中';
    return STATUS_TEXT[n.status];
  }
  const MODE_META = [
    { name: '标准', desc: '100% 速度 · 100% 能耗 · 100% 并行 · 100% 副产', chanceMult: 1.0 },
    { name: '高速', desc: '160% 速度 · 145% 能耗 · 75% 并行 · 90% 副产', chanceMult: 0.9 },
    { name: '节能', desc: '70% 速度 · 65% 能耗 · 100% 并行 · 100% 副产', chanceMult: 1.0 },
    { name: '富集', desc: '85% 速度 · 120% 能耗 · 100% 并行 · 135% 副产', chanceMult: 1.35 },
  ];

  function chanceText(r, id, mode = 0) {
    const raw = r.outChance?.[id];
    if (raw == null || raw >= 10000) return '';
    const mult = MODE_META[mode]?.chanceMult || 1;
    const pct = Math.min(100, (raw / 100) * mult);
    return ` (${pct >= 100 ? '100' : pct.toFixed(pct % 1 === 0 ? 0 : 1)}%)`;
  }

  function outText(r, mode = 0) {
    return Object.entries(r.out).map(([id, q]) => `${catalog.itemById[id].name}×${fmt(q)}${chanceText(r, id, mode)}`).join(' + ')
      || (r.eu < 0 ? `发电 +${fmt(-r.eu)} EU/t` : '产蒸汽');
  }

  const PRI_LABELS = ['低', '普通', '高'];
  const HATCH_LABELS = ['基础仓口', '进阶仓口 (+15%并行/+5%速)', '高阶仓口 (+35%并行/+12%速)'];
  let aeSelectedCpu = 0;

  function unpackNode(arr) {
    return {
      id: arr[0], zone: arr[1], x: arr[2], y: arr[3], mIdx: arr[4], rIdx: arr[5],
      vTier: arr[6], pCores: arr[7], stack: arr[8], en: arr[9] === 1,
      status: arr[10], bItem: arr[11], cps: arr[12], euFlow: arr[13], ws: arr[14] === 1, prog: arr[15], order: arr[16] ?? -1, target: arr[17] || 0, steam: arr[18] || 0, batch: arr[19] === 1, cpu: arr[20] === 1, limit:arr[21]||0, mode:arr[22]||0,
      pri: arr[23] ?? 1, mnt: arr[24] ?? 1000, hatch: arr[25] || 0, plock: arr[26] === 1,
      localEu: arr[32] || 0, localEuCap: arr[33] || 0, batLvl: arr[34] || 0, dualHatch: arr[35] || 0, rated:arr[36]||0,
      waitReason: arr[37] || 0, advMask: arr[38] || 0,
    };
  }

  let __lastPollCostMs = 0;
  let __lowPerfMode = (() => {
    try { return localStorage.getItem('gtnh_low_perf') === '1'; } catch { return false; }
  })();
  let __pwGroupSimilar = true;
  let __lineFoldMode = false;
  const __lineExpandedGroups = new Set();

  function pollSnapshot() {
    const _t0 = performance.now();
    const raw = bridgeCall('getSnapshot');
    __lastPollCostMs = performance.now() - _t0;
    if (!raw || !raw.items) return;
    snap = raw;
    if (window.GTGrid && GTGrid.setRegions) GTGrid.setRegions(Array.isArray(snap.regions) ? snap.regions : []);
    if(typeof snap.pendingBuilds==='string' && snap.pendingBuilds!==pendingRaw){
      pendingRaw=snap.pendingBuilds;
      try{
        pendingAeBuilds=JSON.parse(pendingRaw).filter(x=>x&&Object.prototype.hasOwnProperty.call(catalog.machineById,x.mId)&&x.cost&&
          ['craft','stack','place'].includes(x.kind)&&Number.isInteger(x.nodeId)&&Number.isInteger(x.tier)&&catalog.tiers[x.tier]&&
          Number.isInteger(x.count)&&x.count>=1&&x.count<=64);
      }catch{pendingAeBuilds=[];}
    }
    itemStateByIdx.clear();
    for (let i = 0; i < snap.items.length; i++) {
      itemStateByIdx.set(snap.items[i][0], snap.items[i]);
    }
    aeCacheByIdx.clear();
    if (Array.isArray(snap.aeCache)) {
      for (const [ci, cq] of snap.aeCache) {
        if (cq > 0.01) aeCacheByIdx.set(ci, cq);
      }
    }
    nodesById.clear();
    for (let i = 0; i < snap.nodes.length; i++) {
      const n = unpackNode(snap.nodes[i]);
      const row=snap.nodes[i];
      n.oreAuto=row[28]===1;
      n.oreStage=row[30]||"";n.oreKeep=row[31]||0;
      n.pullBlock=(row[29]||'').split(',').filter(Boolean);
      const active=snap.jobs?.[0]?.steps[0];
      n.activeIdx=n.cpu||n.oreAuto?(row[27]??(active?.[0]===n.id?catalog.recipeById[active[1]].idx:-1)):n.rIdx;
      nodesById.set(n.id, n);
    }

    if (snap.offSec >= 20) {
      const offS = snap.offSec, offG = snap.offGain, offD = snap.offDetail || null;
      bridgeCall('clearOffline');
      if (offD) {
        openOfflineReportSheet(offS, offG, offD);
      } else {
        toast(`离线结算 ${fmtDur(offS)} · 累计产出 ${fmt(offG)} 单位`, 'ok');
      }
    }
    if (!snap.sg) stargateAlertShown=false;
    if (snap.sg && !stargateAlertShown && !sheetKind) {
      stargateAlertShown = true;
      openVictorySheet();
    }
    renderHUD();
    renderPinHud();
    if (Array.isArray(snap.pbDone)) {
      if (lastSeenPbDoneSeq === null) {
        lastSeenPbDoneSeq = snap.pbDone.reduce((mx, e) => Math.max(mx, e[0] || 0), 0);
      } else {
        for (const e of snap.pbDone) {
          const seq = e[0] || 0;
          if (seq <= lastSeenPbDoneSeq) continue;
          lastSeenPbDoneSeq = seq;
          toast(e[6] || 'AE2 自动完工：目标机器已合成入库', 'ok');
          haptic(14);
        }
      }
    }
    processPendingAeBuilds();
    renderAeHud();
    if (touchActive) return;
    const _nowMs = Date.now();
    recordPowerSample(_nowMs);
    updateBatch5Telemetry(_nowMs);
    if(sheetKind==='perf') openPerfSheet(true);
    if(sheetKind==='jobs') refreshJobs();
    if(sheetKind==='jobtree' && __activeJobTreeCtx) __activeJobTreeCtx.refresh();
    document.getElementById('jobs').textContent='任务队列'+(snap.jobs?.length?' '+snap.jobs.length:'');
    if (sheetKind === 'build') {
      renderBuildSheet(true);
    }
    if (sheetKind === 'upgrade' && refreshUpgrade) refreshUpgrade();
    if (sheetKind === 'power') updatePowerSheetInPlace();
    if(tutActive&&!sheetKind)refreshTutorialProgress();
    if(sheetKind==='stockRequest')refreshRequests();
    if(sheetKind==='ore')document.querySelectorAll('[data-ore-stock]').forEach(el=>{
      const v=String(fmt(freeStockOf(+el.dataset.oreStock)));
      if(el.textContent!==v)el.textContent=v;
    });
    if (sheetKind === 'node' && selectedNodeId) {
      const n = nodesById.get(selectedNodeId);
      const body = document.getElementById('sheetBody');
      if (!n) closeSheet();
      else if (body.dataset.nodeStructKey !== nodeStructKey(n)) renderNodeSheet(n.id);
      else updateNodeSheetInPlace(n);
    }
    if (sheetKind) {
      document.getElementById('aeHud')?.classList.add('hidden');
      return;
    }
    if (currentTab === 'lines') renderLines();
    else if (currentTab === 'me') renderME();
    else if (currentTab === 'nei' && window.GTNei) window.GTNei.refreshStock();
    else if (currentTab === 'special') renderSpecial();
    else if (currentTab === 'quests') renderQuests();

  }

  /* ---------- HUD & Zone Controls ---------- */
  const AE_CPU_TIERS = [4, 6, 8, 12, 16, 24, 32, 48, 64];
  const AE_CPU_COSTS = {
    1: { ae_crafting_unit: 2, ae_proc_calc: 2, ae_fluix_cable: 4, circ_mv: 2 },
    2: { ae_crafting_unit: 4, ae_proc_calc: 4, ae_proc_eng: 2, circ_hv: 4 },
    3: { ae_crafting_unit: 6, ae_proc_eng: 4, ae_fluix_cable: 8, circ_ev: 4 },
    4: { ae_crafting_unit: 8, ae_proc_eng: 6, rhodium_plated_palladium: 16, circ_luv: 4 },
    5: { ae_crafting_unit: 12, ae_proc_eng: 8, osmiridium: 16, circ_zpm: 4 },
    6: { ae_crafting_unit: 16, ae_proc_eng: 12, tritanium: 24, circ_uv: 4 },
    7: { ae_crafting_unit: 24, ae_proc_eng: 16, neutronium: 24, circ_uhv: 4 },
    8: { ae_crafting_unit: 32, ae_proc_eng: 24, infinity: 16, circ_uev: 4 },
  };
  const AE_PAR_COSTS = {
    1: { ae_proc_logic: 2, ae_fluix_cable: 4, fluix: 4, circ_lv: 2 },
    2: { ae_crafting_unit: 1, ae_proc_logic: 2, ae_proc_eng: 1, circ_mv: 2 },
    3: { ae_crafting_unit: 2, ae_proc_eng: 2, fluix: 8, circ_hv: 2 },
    4: { ae_crafting_unit: 3, ae_proc_eng: 4, ae_fluix_cable: 8, circ_hv: 4 },
    5: { ae_crafting_unit: 4, ae_proc_eng: 6, titanium_plate: 16, circ_ev: 4 },
    6: { ae_crafting_unit: 6, ae_proc_eng: 8, tungstensteel_plate: 24, circ_iv: 4 },
    7: { ae_crafting_unit: 8, ae_proc_eng: 12, rhodium_plated_palladium: 16, circ_luv: 4 },
    8: { ae_crafting_unit: 12, ae_proc_eng: 16, osmiridium: 16, circ_zpm: 4 },
    9: { ae_crafting_unit: 16, ae_proc_eng: 24, tritanium: 24, circ_uv: 4 },
    10: { ae_crafting_unit: 24, ae_proc_eng: 32, neutronium: 24, circ_uhv: 4 },
    11: { ae_crafting_unit: 32, ae_proc_eng: 48, infinity: 12, circ_uev: 4 },
  };
  const AE_CACHE_CAPS = [4096, 16384, 65536, 262144, 1048576, 4194304, 16777216, 67108864, 268435456, 1073741824, 4294967296, 17179869184];
  const AE_CACHE_LABELS = ['4k', '16k', '64k', '256k', '1M', '4M', '16M', '64M', '256M', '1G', '4G', '16G'];
  const AE_CACHE_COSTS = {
    1: { ae_storage_cell: 1, ae_crafting_unit: 1, certus_quartz: 8, redstone: 16 },
    2: { ae_storage_cell: 2, ae_crafting_unit: 1, ae_proc_calc: 2, circ_mv: 2 },
    3: { ae_storage_cell: 4, ae_crafting_unit: 2, ae_proc_eng: 2, circ_hv: 2 },
    4: { ae_storage_cell: 6, ae_crafting_unit: 2, ae_fluix_cable: 8, circ_ev: 4 },
    5: { ae_storage_cell: 8, ae_crafting_unit: 4, ae_proc_eng: 4, circ_iv: 4 },
    6: { ae_storage_cell: 12, ae_crafting_unit: 4, bat_luv: 1, circ_luv: 4 },
    7: { ae_storage_cell: 16, ae_crafting_unit: 6, bat_zpm: 1, circ_zpm: 4 },
    8: { ae_storage_cell: 24, ae_crafting_unit: 8, bat_uv: 1, circ_uv: 4 },
    9: { ae_storage_cell: 32, ae_crafting_unit: 8, bat_uhv: 1, circ_uhv: 4 },
    10: { ae_storage_cell: 48, ae_crafting_unit: 12, bat_uev: 1, circ_uev: 4 },
    11: { ae_storage_cell: 64, ae_crafting_unit: 16, bat_uiv: 1, circ_uiv: 4 },
  };
  function openAeCacheSheet() {
    openSheet('AE2 合成缓存（防抢料隔离仓）', 'ae_cache');
    const body = document.getElementById('sheetBody');
    const render = () => {
      const lvl = snap?.aeCacheLvl || 0;
      const cap = snap?.aeCacheCap || AE_CACHE_CAPS[lvl] || 4096;
      const used = snap?.aeCacheUsed || 0;
      const pct = Math.min(100, (used / Math.max(1, cap)) * 100);
      const nextLbl = AE_CACHE_LABELS[lvl + 1];
      const entries = [...aeCacheByIdx.entries()].sort((a, b) => {
        const wa = (catalog.items[a[0]]?.fluid ? 0.001 : 1) * a[1];
        const wb = (catalog.items[b[0]]?.fluid ? 0.001 : 1) * b[1];
        return wb - wa;
      });
      body.innerHTML = `<div class="card">
        <div class="card-row">
          <div>
            <div class="micro-code mono">AE2 CRAFT STORAGE // ${AE_CACHE_LABELS[lvl] || '4k'}</div>
            <div class="card-title tnum">已锁定 ${fmt(used)} / ${fmt(cap)} B（${pct.toFixed(1)}%）</div>
            <div class="sub">补料成品与待建材料锁存于独立合成缓存池（固体 1 件 = 1 B，流体 1000 mB = 1 B，AE 优先按 B 显示与计算），常驻普通机器绝不可偷料；建造/堆叠/升级优先消耗缓存。</div>
          </div>
          ${nextLbl ? `<button type="button" id="cacheUpBtn" class="btn sm primary">升至 ${nextLbl}</button>` : '<span class="tag ok mono">MAX</span>'}
        </div>
        <div class="bar-track" style="height:6px;"><div class="bar-fill" style="width:${pct}%;background:${pct >= 90 ? 'var(--warn)' : '#38bdf8'};"></div></div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="cacheRelAllBtn" class="btn sm" style="flex:1;" ${entries.length ? '' : 'disabled'}>全部释放回 ME</button>
          <button type="button" id="cacheGoSpecBtn" class="btn sm" style="flex:1;">前往专项升级</button>
        </div>
      </div>
      <div class="card">
        <div class="micro-code mono">LOCKED ITEMS (${entries.length} 种)</div>
        ${entries.length ? entries.map(([ci, cq]) => {
          const it = catalog.items[ci];
          if (!it) return '';
          const tc = catalog.tiers[it.tier]?.color;
          return `<div class="card-row ae-cache-row">
            <button type="button" class="ae-cache-item" data-cache-open="${it.id}">
              <img class="item-icon sm" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />
              <span>${esc(it.name)}</span>
            </button>
            <b class="mono tnum" style="color:#38bdf8;" title="${it.fluid ? fmt(cq) + ' mB' : fmt(cq) + ' 件'}">锁 ${fmtAeQty(it, cq)}</b>
            <button type="button" class="btn sm" data-cache-rel="${it.id}">释放</button>
          </div>`;
        }).join('') : '<div class="sub" style="text-align:center;padding:12px;">当前合成缓存为空。点击「AE 补料」后，已就绪与刚产出的物资会自动锁入此处受保护。</div>'}
      </div>`;
      const upBtn = body.querySelector('#cacheUpBtn');
      if (upBtn) upBtn.onclick = () => { closeSheet(); switchTab('special'); };
      const goBtn = body.querySelector('#cacheGoSpecBtn');
      if (goBtn) goBtn.onclick = () => { closeSheet(); switchTab('special'); };
      const relAll = body.querySelector('#cacheRelAllBtn');
      if (relAll) relAll.onclick = () => {
        const res = bridgeCall('craft', 'cacheRelease', '*', 0);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { pollSnapshot(); render(); }
      };
      body.querySelectorAll('[data-cache-rel]').forEach(b => b.onclick = () => {
        const res = bridgeCall('craft', 'cacheRelease', b.dataset.cacheRel, 0);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { pollSnapshot(); render(); }
      });
      body.querySelectorAll('[data-cache-open]').forEach(b => b.onclick = () => openItemSheet(b.dataset.cacheOpen));
    };
    render();
    revealSheet();
  }
  let lastSeenAeDoneSeq = null;
  let lastSeenPbDoneSeq = null;
  let aeDoneCards = [];
  let __lastAeHudHtml = '';
  // Pending builds belong to the save, not the browser profile.
  let pendingAeBuilds=[],pendingRaw=null;
  function savePendingBuilds(){
    if(!hasNative)return;
    const data=JSON.stringify(pendingAeBuilds);
    const res=bridgeCall('craft','pending',data,0);
    if(res?.ok)pendingRaw=data;
    else {pendingRaw=null;toast(res?.msg||'待建任务保存失败','err');}
  }
  function matchesStack(b,n){
    return n && catalog.machines[n.mIdx]?.id===b.mId && n.vTier===b.tier;
  }
  let __autoFinishGuard = false;
  function addPendingBuild(ctx) {
    if (!ctx || !['place', 'craft', 'stack'].includes(ctx.kind) || !ctx.mId || !ctx.cost) return;
    const key = `${ctx.kind}|${ctx.nodeId || 0}|${ctx.mId}|${ctx.tier}|${ctx.rId || ''}|${ctx.count || 1}`;
    const prev = pendingAeBuilds.find(x => !x.crafted && `${x.kind || 'place'}|${x.nodeId || 0}|${x.mId}|${x.tier}|${x.rId || ''}|${x.count || 1}` === key);
    const mergedJobIds = [...new Set([...(Array.isArray(prev?.jobIds) ? prev.jobIds : []), ...(Array.isArray(ctx.jobIds) ? ctx.jobIds : [])].filter(n => Number.isInteger(n) && n > 0))];
    pendingAeBuilds = pendingAeBuilds.filter(x => x !== prev);
    pendingAeBuilds.unshift({
      kind: ctx.kind || 'place',
      nodeId: Number(ctx.nodeId) || 0,
      count: Math.max(1, Number(ctx.count) || 1),
      mId: ctx.mId,
      tier: Number(ctx.tier) || 0,
      rId: ctx.rId || '',
      cost: { ...ctx.cost },
      cpu: ctx.cpu ?? prev?.cpu,
      jobIds: mergedJobIds,
      autoCraft: ctx.autoCraft !== false,
      crafted: false,
      autoFailed: false,
      readyNotified: false,
    });

    savePendingBuilds();
    renderAeHud();
  }
  function removePendingBuild(idx) {
    pendingAeBuilds.splice(idx, 1);
    savePendingBuilds();
    renderAeHud();
  }
  // Auto-finalize pending AE machine builds.
  // With the native Java engine, synthesis executes atomically inside SimulationEngine (zero race/double-spend);
  // keep JS synthesis only for browser mock mode.
  function processPendingAeBuilds() {
    if (hasNative || __autoFinishGuard || !catalog || !snap || !pendingAeBuilds.length) return;
    __autoFinishGuard = true;
    try {
      let changed = false;
      const keep = [];
      for (const b of pendingAeBuilds) {
        const m = catalog.machineById[b.mId];
        if (!m) { changed = true; continue; }
        const kind = b.kind || 'place';
        const cnt = Math.max(1, Number(b.count) || 1);

        // Already synthesized into machine stockpile waiting for player to place
        if (b.crafted) {
          if(machStockOf(b.mId,b.tier)<=0){changed=true;continue;}
          keep.push(b);
          continue;
        }
        const ready = canAffordMap(b.cost);
        if (!ready) {
          if (b.readyNotified || b.autoFailed) {
            b.readyNotified = false;
            b.autoFailed = false;
            changed = true;
          }
          keep.push(b);
          continue;
        }

        // Materials are ready! Auto-craft the actual machine / execute auto-stack.
        if (b.autoCraft !== false && !b.autoFailed) {
          const tCode = catalog.tiers[b.tier]?.code || '';
          if (kind === 'craft') {
            const res = bridgeCall('craftMachine', b.mId, b.tier, cnt);
            if (res?.ok) {
              changed = true;
              toast(`AE2 自动完工：已合成 ${tCode} ${m.name} ×${cnt} 并存入机器库存`, 'ok');
              haptic(14);
              continue; // Done! Remove from pending list.
            }
            b.autoFailed = true;
            changed = true;
          } else if (kind === 'place') {
            const res = bridgeCall('craftMachine', b.mId, b.tier, 1);
            if (res?.ok) {
              b.crafted = true;
              b.readyNotified = true;
              changed = true;
              toast(`AE2 自动完工：${tCode} ${m.name} 已合成入库，点击右上角「放置」即可部署`, 'ok');
              haptic(14);
              keep.push(b);
              continue;
            }
            b.autoFailed = true;
            changed = true;
          } else if (kind === 'stack') {
            const target = nodesById.get(b.nodeId);
            const canStack = matchesStack(b,target) && (64 - target.stack >= cnt);
            if (canStack) {
              const res = bridgeCall('addStackN', b.nodeId, cnt);
              if (res?.ok) {
                changed = true;
                toast(`AE2 自动完工：已为 #${b.nodeId} ${m.name} 堆叠 +${cnt}`, 'ok');
                haptic(14);
                continue;
              }
            } else {
              const missing=Math.max(0,cnt-machStockOf(b.mId,b.tier));
              if(!missing){changed=true;continue;}
              // Fallback: target node removed or full -> craft into machine stockpile so nothing is lost
              const res = bridgeCall('craftMachine', b.mId, b.tier, missing);
              if (res?.ok) {
                changed = true;
                toast(`AE2 自动完工：原设备已更换或无法堆叠，已合成 ${tCode} ${m.name} ×${missing} 存入机器库存`, 'ok');
                haptic(14);
                continue;
              }
            }
            b.autoFailed = true;
            changed = true;
          }
        }

        if (!b.readyNotified) {
          b.readyNotified = true;
          changed = true;
          const actTxt = kind === 'stack' ? `可直接堆叠 +${cnt}` : (kind === 'craft' ? `可制造入库 ×${cnt}` : '可直接放置');
          toast(`材料已齐：${catalog.tiers[b.tier]?.code || ''} · ${m.name} ${actTxt}`, 'ok');
        }
        keep.push(b);
      }
      pendingAeBuilds = keep;
      if (changed) {
        savePendingBuilds();
        setTimeout(() => { if (snap) pollSnapshot(); }, 0);
      }
    } finally {
      __autoFinishGuard = false;
    }
  }
  function triggerPendingPlace(idx) {
    const item = pendingAeBuilds[idx];
    if (!item) return;
    const m = catalog.machineById[item.mId];
    if (!m) { removePendingBuild(idx); return; }
    const kind = item.kind || 'place';
    const count = Math.max(1, Number(item.count) || 1);
    if (item.crafted && machStockOf(item.mId, item.tier) <= 0) {
      removePendingBuild(idx);
      toast(`${catalog.tiers[item.tier]?.code || ''} · ${m.name} 库存已部署完毕`, 'accent');
      return;
    }
    if (item.crafted || (kind === 'place' && machStockOf(item.mId, item.tier) > 0)) {
      brushMachineId = item.mId;
      brushTier = item.tier;
      brushRecipeId = item.rId || null;
      movingNodeId = preview = null;
      removePendingBuild(idx);
      closeSheet();
      switchTab('grid');
      syncBrushBanner();
      toast(`已载入库存 ${catalog.tiers[item.tier]?.code || ''} · ${m.name}，选址后点确认放置`, 'ok');
      return;
    }
    if (!canAffordMap(item.cost)) {
      const label = kind === 'stack'
        ? `堆叠 +${count} · ${catalog.tiers[item.tier]?.code || ''} ${m.name}`
        : (kind === 'craft' ? `制造 ×${count} · ${catalog.tiers[item.tier]?.code || ''} ${m.name}` : `${catalog.tiers[item.tier]?.code || ''} · ${m.name}`);
      openMissingCraftSheet(item.cost, label, item);
      return;
    }
    if (kind === 'craft') {
      const res = bridgeCall('craftMachine', item.mId, item.tier, count);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) {
        removePendingBuild(idx);
        haptic(12);
        pollSnapshot();
      }
      return;
    }
    if (kind === 'stack') {
      if(!matchesStack(item,nodesById.get(item.nodeId)))return toast('目标机器或电压已变化，请重新选择','err');
      const res = bridgeCall('addStackN', item.nodeId, count);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) {
        removePendingBuild(idx);
        haptic(12);
        pollSnapshot();
      }
      return;
    }
    brushMachineId = item.mId;
    brushTier = item.tier;
    brushRecipeId = item.rId || null;
    movingNodeId = preview = null;
    removePendingBuild(idx);
    closeSheet();
    switchTab('grid');
    syncBrushBanner();
    toast(`已载入 ${catalog.tiers[item.tier]?.code || ''} · ${m.name}，选址后点确认放置`, 'ok');
  }

  function renderAeHud() {
    const hud = document.getElementById('aeHud');
    if (!hud || !catalog || !snap) return;
    hud.classList.toggle('on-grid', currentTab === 'grid');
    hud.classList.toggle('on-nei', currentTab === 'nei');
    if (sheetKind) {
      hud.classList.add('hidden');
      return;
    }
    const now = Date.now();
    const events = Array.isArray(snap.aeDone) ? snap.aeDone : [];
    if (lastSeenAeDoneSeq === null) {
      lastSeenAeDoneSeq = events.reduce((mx, e) => Math.max(mx, e[0] || 0), 0);
    } else {
      for (const e of events) {
        const [seq, cpu, id, itemIdx, qty] = e;
        if (seq > lastSeenAeDoneSeq) {
          lastSeenAeDoneSeq = seq;
          const it = catalog.items[itemIdx];
          if (it) {
            aeDoneCards.unshift({ seq, cpu, id, itemIdx, qty, at: now });
            toast(`AE2 合成完成：${it.name} ${it.fluid ? fmtAeQty(it, qty) : '× ' + fmt(qty)}`, 'ok');
          }
        }
      }
      if (aeDoneCards.length > 12) aeDoneCards = aeDoneCards.slice(0, 12);
    }
    // A02: 已完成订单默认临时置顶 60 秒（可手动清除），不做收藏/重复下单/自动合并
    aeDoneCards = aeDoneCards.filter(d => now - d.at < 60000);

    const jobs = snap.jobs || [];
    const byCpu = new Map();
    for (const j of jobs) {
      const c = j.cpu || 0;
      if (!byCpu.has(c)) byCpu.set(c, []);
      byCpu.get(c).push(j);
    }

    const cacheLvl = snap.aeCacheLvl || 0;
    const cacheCap = snap.aeCacheCap || AE_CACHE_CAPS[cacheLvl] || 4096;
    const cacheUsed = snap.aeCacheUsed || 0;
    const cachePct = Math.min(100, (cacheUsed / Math.max(1, cacheCap)) * 100);
    if (!byCpu.size && !aeDoneCards.length && !pendingAeBuilds.length && cacheUsed < 0.001 && !aeCacheByIdx.size) {
      if (!hud.classList.contains('hidden')) {
        hud.classList.add('hidden');
        hud.innerHTML = '';
        __lastAeHudHtml = '';
      }
      return;
    }
    hud.classList.remove('hidden');

    const cacheHtml = `<button type="button" class="ae-hud-cache ${cachePct >= 90 ? 'full' : ''}" data-ae-hud-cache="1" title="点击管理 AE2 合成缓存 / 升级容量">
      <div class="ae-hud-sub mono tnum">
        <span>缓存 ${AE_CACHE_LABELS[cacheLvl] || '4k'}${cachePct >= 90 ? ' · 将满' : ''}</span>
        <span>${fmt(cacheUsed)} / ${fmt(cacheCap)} B</span>
      </div>
      <div class="ae-hud-bar"><span style="width:${cachePct}%;background:${cachePct >= 90 ? 'var(--warn)' : '#38bdf8'};"></span></div>
    </button>`;

    const buildsHtml = pendingAeBuilds.map((b, bi) => {
      const m = catalog.machineById[b.mId];
      const tObj = catalog.tiers[Math.min(b.tier || 0, catalog.tiers.length - 1)];
      const kind = b.kind || 'place';
      const cnt = Math.max(1, Number(b.count) || 1);
      const ready = !!b.crafted || canAffordMap(b.cost);
      const miss = ready ? [] : missingEntriesOf(b.cost);
      const readyBtnLabel = kind === 'stack' ? `堆叠+${cnt}` : (kind === 'craft' ? `入库×${cnt}` : '放置');
      const titleSuffix = kind === 'stack' ? ` (叠+${cnt})` : (kind === 'craft' ? ` ×${cnt}` : '');
      const hasActiveJob = Array.isArray(b.jobIds) && b.jobIds.some(jid => jobs.some(j => (j.cpu || 0) === (b.cpu || 0) && j.id === jid));
      const missSub = b.crafted
        ? '机器已自动合成入库，点击放置'
        : (b.autoMsg
          ? b.autoMsg
          : (ready
            ? (kind === 'stack' ? `材料已齐，即将自动为 #${b.nodeId} 堆叠` : (kind === 'craft' ? '材料已齐，即将自动制造入库' : '材料已齐，即将自动合成机器'))
            : (hasActiveJob
              ? `补料中 · 尚缺 ${miss.length} 项（齐后自动合成机器）`
              : `待补 ${miss.length} 项（点「补料」继续，齐后自动合成）`)));
      return `<div class="ae-hud-build ${ready ? 'ready' : ''}">
        <img class="ae-hud-ic" src="${GTSprites.getMachineThumbUrl(m, tObj?.color)}" alt="" />
        <div class="ae-hud-bmain">
          <div class="ae-hud-top">
            <span class="ae-hud-tier mono" style="color:${tObj?.color};">${tObj?.code}</span>
            <span class="ae-hud-name">${esc(displayMachineName(m, b.tier))}${titleSuffix}</span>
          </div>
          <div class="ae-hud-sub" style="opacity:0.9;"><span>${esc(missSub)}</span></div>
        </div>
        <div class="ae-hud-bacts">
          ${ready
            ? `<button type="button" class="ae-hud-place" data-ae-place="${bi}">${readyBtnLabel}</button>`
            : `<button type="button" class="ae-hud-retry" data-ae-place="${bi}">补料</button>`}
          <button type="button" class="pin-unpin" data-ae-brm="${bi}" title="取消自动制造或移除提醒，已提交的补料任务会保留" aria-label="取消自动制造或移除提醒">×</button>
        </div>
      </div>`;
    }).join('');

    const activeHtml = [...byCpu.entries()].sort((a, b) => a[0] - b[0]).map(([c, list]) => {
      const j = list[0];
      const it = catalog.items[j.item];
      const tc = it ? catalog.tiers[it.tier]?.color : 'var(--accent)';
      const pct = Math.max(0, Math.min(100, Math.round((typeof j.prog === 'number' ? j.prog : (j.done / Math.max(1, j.done + j.remaining))) * 100)));
      const head = j.steps && j.steps[0];
      const recName = head ? (catalog.recipeById[head[1]]?.name || head[1]) : '';
      const leftTxt = head ? `余 ${fmt(head[2])} 次` : '';
      const workers = j.workers || 0;
      return `<button type="button" class="ae-hud-card" data-ae-hud-jobs="1" title="点击打开 AE2 任务队列">
        <div class="ae-hud-top">
          <span class="ae-hud-cpu mono">C${c + 1}</span>
          ${it ? `<img class="ae-hud-ic" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />` : ''}
          <span class="ae-hud-name">${esc(it ? it.name : j.item)} ${it?.fluid ? fmtAeQty(it, j.qty) : '×' + fmt(j.qty)}</span>
          ${workers > 1 ? `<span class="ae-hud-par mono">${workers}机</span>` : ''}
          <span class="ae-hud-pct mono tnum">${pct}%</span>
        </div>
        <div class="ae-hud-bar"><span style="width:${pct}%;"></span></div>
        <div class="ae-hud-sub mono tnum">
          <span>步 ${j.done + 1}/${j.done + j.remaining} · ${esc(recName)}</span>
          <span>${leftTxt}${list.length > 1 ? ` · +${list.length - 1}排队` : ''}</span>
        </div>
      </button>`;
    }).join('');

    const doneHtml = aeDoneCards.slice(0, 4).map(d => {
      const it = catalog.items[d.itemIdx];
      const tc = it ? catalog.tiers[it.tier]?.color : 'var(--ok)';
      return `<div class="ae-hud-done">
        <span class="ae-hud-check">✓</span>
        ${it ? `<img class="ae-hud-ic" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />` : ''}
        <span class="ae-hud-name">完成 · ${esc(it ? it.name : d.itemIdx)} ${it?.fluid ? fmtAeQty(it, d.qty) : '×' + fmt(d.qty)}</span>
        <span class="ae-hud-cpu mono">C${d.cpu + 1}</span>
      </div>`;
    }).join('');

    const fullHtml = `
      <div class="ae-hud-head mono">
        <span>AE2 合成监控</span>
        <b>${byCpu.size ? `进行中 ${jobs.length}` : (pendingAeBuilds.length ? `待放 ${pendingAeBuilds.length}` : ((cacheUsed >= 0.001 || aeCacheByIdx.size) ? `缓存 ${aeCacheByIdx.size} 种` : '已完成'))}</b>
      </div>
      ${cacheHtml}${buildsHtml}${doneHtml}${activeHtml}
    `;
    if (fullHtml === __lastAeHudHtml) return;
    __lastAeHudHtml = fullHtml;
    hud.innerHTML = fullHtml;
    hud.querySelectorAll('[data-ae-hud-cache]').forEach(b => b.onclick = () => openAeCacheSheet());
    hud.querySelectorAll('[data-ae-hud-jobs]').forEach(b => b.onclick = () => showJobs());
    hud.querySelectorAll('[data-ae-place]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      triggerPendingPlace(Number(b.dataset.aePlace));
    });
    hud.querySelectorAll('[data-ae-brm]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      removePendingBuild(Number(b.dataset.aeBrm));
    });
  }

  function renderHUD() {
    if (!snap) return;
    const tObj = catalog.tiers[Math.min(snap.tier, catalog.tiers.length - 1)];
    const pill = document.getElementById('hudTierPill');
    pill.textContent = tObj.code;
    pill.style.color = tObj.color;
    pill.style.background = '#141517';
    pill.style.borderColor = themeLight ? '#141517' : 'rgba(236,236,230,0.28)';

    const { tps, mspt } = calcTps(snap.tickUs);
    const perfEl = document.getElementById('hudPerf');
    if (perfEl) {
      const alertSuffix = __diagCounts.total > 0 ? ` · ⚠${__diagCounts.total}` : '';
      const tpsTxt = `${tps.toFixed(1)} TPS${alertSuffix}`;
      if (perfEl.textContent !== tpsTxt) perfEl.textContent = tpsTxt;
      perfEl.classList.toggle('has-p1', __diagCounts.p1 > 0);
      perfEl.classList.toggle('has-p2', __diagCounts.p1 === 0 && __diagCounts.p2 > 0);
      perfEl.style.color = __diagCounts.p1 > 0 ? '' : (tps >= 18 ? 'var(--ok)' : (tps >= 12 ? 'var(--warn)' : 'var(--err)'));
      perfEl.title = `MSPT: ${mspt.toFixed(2)} ms · 告警 ${__diagCounts.total} 组（P1:${__diagCounts.p1} / P2:${__diagCounts.p2}）\n点击打开性能与诊断中心`;
    }
    const pBtn = document.getElementById('pauseBtn');
    const wantIcon = snap.paused ? 'play' : 'pause';
    if (pBtn.dataset.icon !== wantIcon) {
      pBtn.dataset.icon = wantIcon;
      pBtn.innerHTML = ic(wantIcon, 13);
    }

    const euSup = Number(snap.euSup) || 0;
    const euCap = Number(snap.euCap) || euSup;
    const euDem = Number(snap.euDem) || 0;
    const euNet = typeof snap.euNet === 'number' ? snap.euNet : (euSup - euDem);
    const euBuf = Number(snap.euBuf) || 0;
    const euBufCap = Number(snap.euBufCap) || 0;
    const euPct = euBufCap > 0 ? Math.min(100, (euBuf / euBufCap) * 100) : (euDem <= 0 ? 0 : Math.min(100, (euDem / Math.max(1, euSup)) * 100));
    const etaTxt = snap.euEtaSec >= 0 ? (euNet >= 0 ? (euPct >= 99.5 ? '已满' : `满 ${fmtEta(snap.euEtaSec)}`) : `余 ${fmtEta(snap.euEtaSec)}`) : '';
    const netTxt = Math.abs(euNet) >= 0.5 ? ` ${euNet > 0 ? '+' : ''}${fmtEu(euNet)}/t` : '';
    const capTxt = euCap > euSup + 0.5 ? ` · 装机${fmtEu(euCap)}` : '';
    const bufTxt = euBufCap > 0 ? ` · ${Math.round(euPct)}%${etaTxt ? '(' + etaTxt + ')' : ''}` : '';
    const powerBtn = document.getElementById('hudPowerBtn');
    if (powerBtn) {
      powerBtn.title = `输出 ${fmtEu(euSup)} EU/t · 装机 ${fmtEu(euCap)} EU/t · 需求 ${fmtEu(euDem)} EU/t${netTxt}${bufTxt}${capTxt}\n储能 ${fmtEu(euBuf)} / ${fmtEu(euBufCap)} EU（公共 ${fmtEu(snap.euGridBuf || 0)} + 节点电池箱 ${fmtEu(snap.euNodeBuf || 0)}）\n点击打开 GTL 电网监视终端`;
    }
    // E02: 按 GTL 电网监视终端交互，外层仅显示简洁 I/O
    document.getElementById('hudEuText').textContent = `+${fmtEu(euSup)} / -${fmtEu(euDem)} EU/t`;
    const euFill = document.getElementById('hudEuFill');
    euFill.style.width = `${euBufCap > 0 ? euPct : (euDem > euSup ? 100 : euPct)}%`;
    euFill.style.background = snap.euScale < 0.98
      ? 'var(--err)'
      : (euNet < -0.5 ? 'var(--warn)' : (euBufCap > 0 || euSup > 0 ? 'var(--ok)' : 'var(--line-strong)'));

    const stPct = snap.stDem <= 0 ? 0 : Math.min(100, (snap.stDem / Math.max(1, snap.stSup)) * 100);
    document.getElementById('hudStText').textContent = `${fmt(snap.stSup)}/${fmt(snap.stDem)} mB/s`;
    const stFill = document.getElementById('hudStFill');
    stFill.style.width = `${snap.stDem > snap.stSup ? 100 : stPct}%`;
    stFill.style.background = snap.stScale < 0.98 ? 'var(--warn)' : 'var(--accent-ink)';

    let zCount = 0, occupied = 0, alerts = 0;
    nodesById.forEach(n => {
      if (n.zone === currentZone) {
        const mach=catalog.machines[n.mIdx];
        zCount++;
        occupied+=mach.w*mach.h;
      }
      if (n.en && (n.status === 2 || n.status === 3 || n.status === 4 || n.status === 5 || n.status === 6)) alerts++;
    });
    const dim = snap.zSz[currentZone] || 24;
    const expand=document.getElementById('expandZoneBtn');
    expand.disabled=dim>=40;
    expand.textContent=expand.disabled?'已满级':'+ 扩建';
    expand.title=expand.disabled?'已达 40×40':'边长增加 2 格，需 '+((dim-23)*24)+' 钢锭';
    document.getElementById('zoneInfoBadge').textContent = `${dim}x${dim} · ${zCount}组 · 空${dim*dim-occupied}格`;
    document.getElementById('dot-lines').classList.toggle('hidden', alerts === 0);

    let claimable = false;
    for (let i = 0; i < catalog.quests.length; i++) {
      if (evalQuestState(catalog.quests[i], i).ready) { claimable = true; break; }
    }
    document.getElementById('dot-quests').classList.toggle('hidden', !claimable);
  }

  function matchesMachChain(startIdx, targetId) {
    let cur = catalog.machines[startIdx];
    let hops = 0;
    while (cur && hops++ < 6) {
      if (cur.id === targetId) return true;
      cur = cur.replaces ? catalog.machineById[cur.replaces] : null;
    }
    return false;
  }

  function hasMachineOrUpgrade(mId) {
    const target = catalog.machineById[mId];
    if (!target) return false;
    for (const n of nodesById.values()) {
      if (matchesMachChain(n.mIdx, mId)) return true;
    }
    if (Array.isArray(snap?.mBuilt)) {
      for (const mi of snap.mBuilt) {
        if (matchesMachChain(mi, mId)) return true;
      }
    }
    return false;
  }

  function evalQuestState(q, idx) {
    const done = snap && snap.qDone[idx] === 1;
    const deps = q.deps || [];
    const missingDeps = [];
    for (const did of deps) {
      const dq = catalog.questById[did];
      if (dq && (!snap || snap.qDone[dq.idx] !== 1)) missingDeps.push(dq);
    }
    const depsOk = missingDeps.length === 0;
    const reqEntries = Object.entries(q.req || {});
    const itemsOk = reqEntries.every(([id, qty]) => totalProdOf(catalog.itemById[id].idx) + 1e-6 >= qty);
    const reqMach = q.reqMach || [];
    const machOk = reqMach.every(mid => hasMachineOrUpgrade(mid));
    const sp = q.reqSpec || {};
    let specOk = true;
    const tunedW = snap ? snap.wTuned.reduce((a, b) => a + (b ? 1 : 0), 0) : 0;
    const eohSum = snap ? (snap.eoh[0] + snap.eoh[1] + snap.eoh[2]) : 3;
    if (sp.coil && (!snap || snap.coil < sp.coil)) specOk = false;
    if (sp.water && tunedW < sp.water) specOk = false;
    if (sp.bee && (!snap || snap.bee < sp.bee)) specOk = false;
    if (sp.crop && (!snap || snap.crop < sp.crop)) specOk = false;
    if (sp.gf && (!snap || snap.gf < sp.gf)) specOk = false;
    if (sp.eoh && eohSum < sp.eoh) specOk = false;
    return { done, unlocked: depsOk, ready: !done && depsOk && itemsOk && machOk && specOk, depsOk, itemsOk, machOk, specOk, missingDeps, tunedW, eohSum };
  }

  function clearBrush() {
    brushMachineId = brushRecipeId = movingNodeId = preview = null;
    syncBrushBanner();
  }

  function syncBrushBanner() {
    document.getElementById('confirmTile').classList.toggle('hidden', !preview);
    const contBtn = document.getElementById('contBuildBtn');
    if (contBtn) {
      contBtn.classList.toggle('hidden', !brushMachineId);
      contBtn.textContent = __contBuild ? '连续建造: 开' : '连续建造: 关';
      contBtn.classList.toggle('active', __contBuild);
    }
    const banner = document.getElementById('brushBanner');
    const quick = document.getElementById('gridQuickBuild');
    const modeTag = document.getElementById('brushModeTag');
    const activeBrush = !!(brushMachineId || movingNodeId);
    document.getElementById('app')?.classList.toggle('has-brush', activeBrush);
    if(tutActive)renderTutorial();
    if (brushMachineId) {
      const m = catalog.machineById[brushMachineId];
      const held = machStockOf(brushMachineId, brushTier);
      banner.classList.remove('hidden');
      quick.classList.add('hidden');
      if (modeTag) modeTag.textContent = held > 0 ? `DEPLOY // STOCK ×${held}` : 'DEPLOY';
      document.getElementById('brushTitle').textContent = `${catalog.tiers[brushTier].code} · ${m.name} (${m.w}×${m.h})`;
      document.getElementById('brushSub').textContent = held > 0 ? `免费消耗库存 · 剩余 ×${held}（可连放，右键/Esc退出）` : '选位置后点确认';
    } else if (movingNodeId) {
      const n = nodesById.get(movingNodeId);
      const m = n ? catalog.machines[n.mIdx] : null;
      banner.classList.remove('hidden');
      quick.classList.add('hidden');
      if (modeTag) modeTag.textContent = 'RELOCATE // UNIT';
      document.getElementById('brushTitle').textContent = `搬迁: ${m ? m.name : ''}`;
      document.getElementById('brushSub').textContent = '选位置后点确认';
    } else {
      banner.classList.add('hidden');
      quick.classList.remove('hidden');
    }
  }

  /* ---------- Bottom Sheet Helpers ---------- */
  const SHEET_CODES = {
    build: 'BUILD // CATALOG',
    buildQty: 'BUILD // BATCH ORDER',
    stack: 'STACK // BULK EXPAND',
    power: 'GRID // POWER & STORAGE',
    node: 'UNIT // INSPECTOR',
    item: 'ITEM // INDEX',
    save: 'DATA // ARCHIVE',
    victory: 'SYS // COMPLETE',
    manual: 'OPS // MANUAL',
    cpu: 'AE2 // CRAFTING TERMINAL',
    jobs: 'AE2 // CPU QUEUE',
    missing: 'AE2 // AUTO-CRAFT PARTS',
    ae_cache: 'AE2 // CRAFT STORAGE',
    upgrade: 'SYS // UPGRADE COST',
    program: 'UNIT // CIRCUIT PATTERN',
    order: 'UNIT // STOCK ORDER',
    patterns: 'AE2 // PATTERN MANAGER',
    ore: 'UNIT // ORE ROTATION',
    stockRequest: 'AE2 // STOCK REQUESTS',
    registry: 'GTNH 2.9.2 // INDEX',
  };
  let sheetOpenedAt = 0;
  function openSheet(title, kind, deferReveal = false) {
    refreshUpgrade = null;
    sheetKind = kind;
    const active = document.activeElement;
    if (active && typeof active.blur === 'function' && !active.closest?.('#sheetPanel')) {
      active.blur();
    }
    document.getElementById('aeHud')?.classList.add('hidden');
    const panel = document.getElementById('sheetPanel');
    const scrimEl = document.getElementById('sheetScrim');
    if (panel) panel.dataset.kind = kind || '';
    if (scrimEl) scrimEl.dataset.kind = kind || '';
    const codeEl = document.getElementById('sheetCode');
    if (codeEl) codeEl.textContent = SHEET_CODES[kind] || 'PANEL';
    document.getElementById('sheetTitle').textContent = title;
    const bodyEl = document.getElementById('sheetBody');
    if (bodyEl) {
      if (kind !== 'node') { delete bodyEl.dataset.nodeKey; delete bodyEl.dataset.nodeStructKey; delete bodyEl.dataset.alertKey; }
      bodyEl.scrollTop = 0;
    }
    const wasHidden = scrimEl.classList.contains('hidden');
    if (deferReveal) {
      if (wasHidden) sheetOpenedAt = performance.now();
    } else {
      if (wasHidden) sheetOpenedAt = performance.now();
      scrimEl.classList.remove('hidden');
    }
    if (tutActive) renderTutorial();
  }
  function revealSheet() {
    const scrimEl = document.getElementById('sheetScrim');
    if (scrimEl && scrimEl.classList.contains('hidden')) {
      sheetOpenedAt = performance.now();
      scrimEl.classList.remove('hidden');
    }
  }
  function closeSheet() {
    refreshUpgrade = null;
    sheetKind = null;
    sheetItemId = null;
    confirmRemoveNodeId = null;
    const panel = document.getElementById('sheetPanel');
    if (panel) panel.dataset.kind = '';
    const scrimEl = document.getElementById('sheetScrim');
    if (scrimEl) scrimEl.dataset.kind = '';
    const bodyEl = document.getElementById('sheetBody');
    if (bodyEl) { delete bodyEl.dataset.nodeKey; delete bodyEl.dataset.nodeStructKey; delete bodyEl.dataset.alertKey; delete bodyEl.dataset.perfSig; }
    scrimEl.classList.add('hidden');
    if (tutActive) renderTutorial();
  }

  /* ---------- Power Grid & Storage Overview Sheet ---------- */
  function openPowerSheet() {
    openSheet('GTL 电网监视终端', 'power', true);
    const body = document.getElementById('sheetBody');
    const tmp = document.createElement('div');
    tmp.innerHTML = `
      <div class="power-kpi-grid">
        <div class="power-kpi ok"><small class="mono">额定装机 / 可用 / 实发</small><b class="mono tnum" id="pwCapVal">—</b><small id="pwSupSub">—</small></div>
        <div class="power-kpi"><small class="mono">全厂实时耗电</small><b class="mono tnum" id="pwDemVal">—</b><small id="pwAmpSub">—</small></div>
        <div class="power-kpi info" id="pwNetCard"><small class="mono">电网净充放电</small><b class="mono tnum" id="pwNetVal">—</b><small id="pwEtaSub">—</small></div>
        <div class="power-kpi info"><small class="mono">总储能 / 续航</small><b class="mono tnum" id="pwBufVal">—</b><small id="pwBufPct">—</small></div>
      </div>

      <div class="card pw-trend-card">
        <div class="pw-trend-head">
          <span class="micro-code mono">E03 // POWER TREND & ENDURANCE</span>
          <div class="pw-trend-tabs" id="pwTrendTabs">
            <button type="button" class="chip ${__pwTrendRange==='1m'?'active':''}" data-pw-range="1m">1 分钟</button>
            <button type="button" class="chip ${__pwTrendRange==='10m'?'active':''}" data-pw-range="10m">10 分钟</button>
            <button type="button" class="chip ${__pwTrendRange==='1h'?'active':''}" data-pw-range="1h">1 小时</button>
          </div>
        </div>
        <svg id="pwTrendSvg" class="pw-trend-svg" viewBox="0 0 600 112" preserveAspectRatio="none"></svg>
        <div class="pw-trend-legend mono tnum">
          <span><b class="sup">●</b> 实发 EU/t</span>
          <span><b class="dem">●</b> 需求 EU/t</span>
          <span><b class="net">●</b> 净变化 EU/t</span>
          <span id="pwTrendMeta" style="margin-left:auto;"></span>
        </div>
      </div>

      <div class="card" style="gap:7px;">
        <div class="micro-code mono">ENERGY STORAGE BREAKDOWN // 三层储能架构</div>
        <div>
          <div class="card-row"><span class="sub">公共储能库（电池箱 / LSC / 超维电容库）</span><span class="mono tnum" id="pwGridTxt" style="font-size:11px;font-weight:800;"></span></div>
          <div class="bar-track" style="height:6px;margin-top:3px;"><div id="pwGridFill" class="bar-fill" style="background:#38bdf8;"></div></div>
        </div>
        <div>
          <div class="card-row"><span class="sub">各节点本地电池箱缓存汇总</span><span class="mono tnum" id="pwNodeTxt" style="font-size:11px;font-weight:800;"></span></div>
          <div class="bar-track" style="height:6px;margin-top:3px;"><div id="pwNodeFill" class="bar-fill" style="background:var(--ok);"></div></div>
        </div>
        <div class="grid-3">
          <button type="button" class="btn sm primary" id="pwBuildBatBtn">建造电池箱</button>
          <button type="button" class="btn sm" id="pwBuildLscBtn">建造电容库 (LSC)</button>
          <button type="button" class="btn sm" id="pwBuildGenBtn">建造发电设备</button>
        </div>
      </div>

      <div class="card" id="pwZoneBox" style="gap:5px;"></div>
      <div class="card" id="pwTopLoadBox" style="gap:3px;display:none;"></div>
      <div class="sub" id="pwExplain">发电余量先充满各节点本地电池箱，再注入公共储能库；缺电时先放本地电池箱，再放公共储能库，避免全厂瞬间掉电。</div>
      <div class="card" id="pwGenStatsBox" style="gap:6px;display:none;"></div>
      <div class="filter-strip" id="pwGroupJump"></div>
      <div id="pwListBox" class="pw-virt-wrap"><div id="pwVirtTop"></div><div id="pwVirtBody" class="stack-list"></div><div id="pwVirtBot"></div></div>
    `;
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    body.replaceChildren(frag);
    body.querySelector('#pwTrendTabs').onclick = e => {
      const btn = e.target.closest('[data-pw-range]');
      if (!btn) return;
      __pwTrendRange = btn.dataset.pwRange;
      body.querySelectorAll('[data-pw-range]').forEach(x => x.classList.toggle('active', x.dataset.pwRange === __pwTrendRange));
      renderPowerTrend();
    };
    body.querySelector('#pwTopLoadBox').onclick = e => {
      const row = e.target.closest('[data-pw-node]');
      if (row) openNodeSheet(Number(row.dataset.pwNode));
    };
    body.querySelector('#pwBuildBatBtn').onclick = () => { resetBuild(); buildQuery = '电池箱'; openBuildSheet(); };
    body.querySelector('#pwBuildLscBtn').onclick = () => { resetBuild(); buildQuery = '电容库'; openBuildSheet(); };
    body.querySelector('#pwBuildGenBtn').onclick = () => { resetBuild(); build.cat = 'power'; openBuildSheet(); };
    const listBox = body.querySelector('#pwListBox');
    listBox.onclick = e => {
      const row = e.target.closest('[data-pw-node]');
      if (row) openNodeSheet(Number(row.dataset.pwNode));
    };
    const jumpBar = body.querySelector('#pwGroupJump');
    jumpBar.onclick = e => {
      const mergeBtn = e.target.closest('[data-pw-merge]');
      if (mergeBtn) {
        __pwGroupSimilar = !__pwGroupSimilar;
        __lastPowerListKey = '';
        updatePowerSheetInPlace(true);
        return;
      }
      const btn = e.target.closest('[data-pw-jump]');
      if (!btn || !__pwVirt) return;
      const targetOff = __pwVirt.groupOffsets[btn.dataset.pwJump];
      if (typeof targetOff === 'number') {
        body.scrollTop = Math.max(0, (listBox.offsetTop - body.offsetTop) + targetOff);
        renderPowerWindow(true);
      }
    };
    if (!body.dataset.pwScrollBound) {
      body.dataset.pwScrollBound = '1';
      let pwRaf = 0;
      body.addEventListener('scroll', () => {
        if (sheetKind !== 'power' || pwRaf) return;
        pwRaf = requestAnimationFrame(() => { pwRaf = 0; renderPowerWindow(false); });
      }, { passive: true });
    }
    __pwVirt = null;
    __lastPowerListKey = '';
    updatePowerSheetInPlace(true);
    revealSheet();
  }

  let __lastPowerListKey = '';
  let __pwVirt = null;
  const PW_HEAD_H = 26;
  const PW_ROW_H = 60;
  const PW_GAP = 6;

  function pwRowFields(row) {
    const n = row.n;
    const m = catalog.machines[n.mIdx];
    const tObj = catalog.tiers[n.vTier];
    const cnt = row.count || 1;
    const totalStack = row.totalStack || n.stack || 1;
    const localEu = row.merged ? row.sumLocalEu : n.localEu;
    const localCap = row.merged ? row.sumLocalCap : n.localEuCap;
    const euFlow = row.merged ? row.sumEuFlow : n.euFlow;
    const pct = localCap > 0 ? Math.round((localEu / localCap) * 100) : 0;
    if (row.kind === 'stor') {
      return {
        tierColor: tObj?.color || '', tierCode: tObj?.code || '',
        title: row.merged && cnt > 1 ? `${m.name}（合并 ${cnt} 组）` : `${m.name} #${n.id}`,
        badge: `×${totalStack}`, badgeCls: 'tag mono',
        sub1: row.merged && cnt > 1 ? `合计堆叠 ×${totalStack} · 点此查看代表节点 #${n.id}` : `${STOR_SLOT_LABELS[n.batLvl] || STOR_SLOT_LABELS[0]} · ${ZONE_NAMES[n.zone]}`,
        sub2: '', val: '并网中', valColor: '#38bdf8',
      };
    }
    if (row.kind === 'gen') {
      const rated = row.merged ? row.sumRated : (n.rated || 0);
      const loadStr = rated > 0 ? ` · 负载 ${Math.round((Math.max(0, euFlow) / rated) * 100)}%` : '';
      return {
        tierColor: tObj?.color || '', tierCode: tObj?.code || '',
        title: row.merged && cnt > 1 ? `${m.name}（${cnt} 组）` : `${m.name} #${n.id}`,
        badge: totalStack > 1 ? `×${totalStack}` : '', badgeCls: 'tag mono',
        sub1: `${m.id === 'fission_reactor' ? (FISSION_MODES[n.mode]?.name || '') + ' · ' : ''}${row.merged && cnt > 1 ? `运行 ${row.runCnt || 0} / 异常 ${row.warnCnt || 0}` : machineStatus(n)}${loadStr}`,
        sub2: `缓存 ${fmtEu(localEu)}/${fmtEu(localCap)} EU (${pct}%)`,
        val: `+${fmtEu(euFlow)} EU/t`, valColor: 'var(--ok)',
      };
    }
    return {
      tierColor: tObj?.color || '', tierCode: tObj?.code || '',
      title: row.merged && cnt > 1 ? `${m.name}（${cnt} 组）` : `${m.name} #${n.id}`,
      badge: (row.merged ? (row.warnCnt || 0) > 0 : n.status === 4) ? (row.merged && row.warnCnt > 1 ? `欠压×${row.warnCnt}` : '欠压') : '',
      badgeCls: 'tag warn',
      sub1: row.merged && cnt > 1 ? `总堆叠 ×${totalStack} · 本地缓存 ${fmtEu(localEu)}/${fmtEu(localCap)} EU (${pct}%)` : `本地电池箱 ${fmtEu(localEu)}/${fmtEu(localCap)} EU (${pct}%) · ${BAT_SLOT_LABELS[n.batLvl] || ''}`,
      sub2: '', val: `${fmtEu(euFlow)} EU/t`, valColor: ((row.merged ? (row.warnCnt || 0) > 0 : n.status === 4) ? 'var(--err)' : 'var(--fg)'),
    };
  }

  function renderPowerWindow(force = false) {
    if (sheetKind !== 'power' || !__pwVirt) return;
    const body = document.getElementById('sheetBody');
    const listBox = document.getElementById('pwListBox');
    const topEl = document.getElementById('pwVirtTop');
    const virtBody = document.getElementById('pwVirtBody');
    const botEl = document.getElementById('pwVirtBot');
    if (!body || !listBox || !topEl || !virtBody || !botEl) return;
    const { rows, offsets, totalH } = __pwVirt;
    if (!rows.length) {
      topEl.style.height = '0px';
      botEl.style.height = '0px';
      const emptyHtml = '<div class="sub" style="padding:10px 0;">当前尚未部署 LV 及以上电力节点。建造蒸汽涡轮/燃气轮机与电池箱后即可在此总览全厂电网。</div>';
      if (virtBody.dataset.winSig !== 'empty') { virtBody.dataset.winSig = 'empty'; virtBody.innerHTML = emptyHtml; }
      return;
    }
    const listTop = Math.max(0, listBox.offsetTop - body.offsetTop);
    const viewTop = Math.max(0, body.scrollTop - listTop);
    const viewH = Math.max(320, body.clientHeight || 600);
    const viewBot = viewTop + viewH;
    const overscan = 420;
    const loY = Math.max(0, viewTop - overscan);
    const hiY = viewBot + overscan;
    let lo = 0, hi = rows.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid + 1] <= loY) lo = mid + 1; else hi = mid; }
    const start = lo;
    hi = rows.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid] < hiY) lo = mid + 1; else hi = mid; }
    const end = Math.min(rows.length, Math.max(start + 1, lo));
    const padTop = offsets[start];
    const padBot = Math.max(0, totalH - offsets[end]);
    topEl.style.height = `${padTop}px`;
    botEl.style.height = `${padBot}px`;

    const winSig = `${start}:${end}:` + rows.slice(start, end).map(r => r.kind === 'head' ? `H${r.key}` : `${r.kind[0]}${r.n.id}`).join(',');
    if (virtBody.dataset.winSig !== winSig) {
      virtBody.dataset.winSig = winSig;
      let html = '';
      for (let i = start; i < end; i++) {
        const row = rows[i];
        if (row.kind === 'head') {
          html += `<div class="micro-code mono pw-group-head">${row.title} (${row.count})</div>`;
        } else {
          const f = pwRowFields(row);
          html += `<div class="power-row" data-pw-node="${row.n.id}">
            <div class="power-row-main">
              <div class="power-row-name"><span class="tier-chip" data-pf="tier" style="color:${f.tierColor};">${f.tierCode}</span><span data-pf="title">${esc(f.title)}</span><span data-pf="badge" class="${f.badgeCls}"${f.badge ? '' : ' style="display:none;"'}>${esc(f.badge)}</span></div>
              <div class="sub" data-pf="sub1">${esc(f.sub1)}</div>
              <div class="sub" data-pf="sub2"${f.sub2 ? '' : ' style="display:none;"'}>${esc(f.sub2)}</div>
            </div>
            <div class="power-row-val mono" data-pf="val" style="color:${f.valColor};">${f.val}</div>
          </div>`;
        }
      }
      virtBody.innerHTML = html;
      return;
    }
    if (!force) {
      // Same visible slice -> update only changed text/styles in place
    }
    const children = virtBody.children;
    for (let i = start, ci = 0; i < end && ci < children.length; i++, ci++) {
      const row = rows[i];
      if (row.kind === 'head') continue;
      const el = children[ci];
      const f = pwRowFields(row);
      const q = k => el.querySelector(`[data-pf="${k}"]`);
      const tierEl = q('tier');
      if (tierEl) { if (tierEl.textContent !== f.tierCode) tierEl.textContent = f.tierCode; if (tierEl.style.color !== f.tierColor) tierEl.style.color = f.tierColor; }
      const titleEl = q('title');
      if (titleEl && titleEl.textContent !== f.title) titleEl.textContent = f.title;
      const badgeEl = q('badge');
      if (badgeEl) {
        if (badgeEl.textContent !== f.badge) badgeEl.textContent = f.badge;
        if (badgeEl.className !== f.badgeCls) badgeEl.className = f.badgeCls;
        const disp = f.badge ? '' : 'none';
        if (badgeEl.style.display !== disp) badgeEl.style.display = disp;
      }
      const sub1El = q('sub1');
      if (sub1El && sub1El.textContent !== f.sub1) sub1El.textContent = f.sub1;
      const sub2El = q('sub2');
      if (sub2El) {
        if (sub2El.textContent !== f.sub2) sub2El.textContent = f.sub2;
        const disp = f.sub2 ? '' : 'none';
        if (sub2El.style.display !== disp) sub2El.style.display = disp;
      }
      const valEl = q('val');
      if (valEl) {
        if (valEl.textContent !== f.val) valEl.textContent = f.val;
        if (valEl.style.color !== f.valColor) valEl.style.color = f.valColor;
      }
    }
  }

  function renderPowerTrend() {
    const svg = document.getElementById('pwTrendSvg');
    const meta = document.getElementById('pwTrendMeta');
    if (!svg) return;
    const pts = __pwHistory[__pwTrendRange] || [];
    const last = pts[pts.length - 1];
    const sig = `${__pwTrendRange}|${pts.length}|${last ? `${Math.round(last.sup)}_${Math.round(last.dem)}_${Math.round(last.net)}` : '0'}`;
    if (svg.dataset.trendSig === sig) return;
    svg.dataset.trendSig = sig;
    if (pts.length < 2) {
      svg.innerHTML = `<line x1="0" y1="56" x2="600" y2="56" stroke="#333" stroke-dasharray="4 4"/><text x="300" y="60" text-anchor="middle" fill="#888" font-size="11" font-family="monospace">采样中（已采集 ${pts.length} 点）…</text>`;
      if (meta) meta.textContent = `样本 ${pts.length}/60`;
      return;
    }
    const vals = [];
    for (const p of pts) vals.push(p.sup, p.dem, p.net);
    const minV = Math.min(0, ...vals);
    const maxV = Math.max(10, ...vals);
    const span = Math.max(1, maxV - minV);
    const toX = i => (i / Math.max(1, pts.length - 1)) * 590 + 5;
    const toY = v => 104 - ((v - minV) / span) * 94;
    const zeroY = toY(0);
    const poly = (fn) => pts.map((p, i) => `${toX(i).toFixed(1)},${toY(fn(p)).toFixed(1)}`).join(' ');
    svg.innerHTML = `
      <line x1="0" y1="${zeroY.toFixed(1)}" x2="600" y2="${zeroY.toFixed(1)}" stroke="#3f4347" stroke-width="1" stroke-dasharray="3 3"/>
      <polyline fill="none" stroke="#4ade80" stroke-width="2" points="${poly(p => p.sup)}"/>
      <polyline fill="none" stroke="#f87171" stroke-width="2" points="${poly(p => p.dem)}"/>
      <polyline fill="none" stroke="#facc15" stroke-width="1.6" stroke-dasharray="4 2" points="${poly(p => p.net)}"/>
      <text x="6" y="13" fill="#aaa" font-size="10" font-family="monospace">${fmtEu(maxV)} EU/t</text>
      <text x="6" y="109" fill="#aaa" font-size="10" font-family="monospace">${fmtEu(minV)} EU/t</text>`;
    const avgNet = pts.reduce((a, p) => a + p.net, 0) / pts.length;
    if (meta) meta.textContent = `样本 ${pts.length}/60 · 均值净 ${avgNet >= 0 ? '+' : ''}${fmtEu(avgNet)} EU/t`;
  }

  function updatePowerSheetInPlace(force = false) {
    if (!snap || sheetKind !== 'power') return;
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el && el.textContent !== txt) el.textContent = txt; };
    const euSup = Number(snap.euSup) || 0;
    const euCap = Number(snap.euCap) || euSup;
    const euDem = Number(snap.euDem) || 0;
    const euNet = typeof snap.euNet === 'number' ? snap.euNet : (euSup - euDem);
    const euBuf = Number(snap.euBuf) || 0;
    const euBufCap = Number(snap.euBufCap) || 0;
    const gBuf = Number(snap.euGridBuf) || 0;
    const gCap = Number(snap.euGridCap) || 0;
    const nBuf = Number(snap.euNodeBuf) || 0;
    const nCap = Number(snap.euNodeCap) || 0;
    const bufPct = euBufCap > 0 ? Math.min(100, (euBuf / euBufCap) * 100) : 0;
    const gPct = gCap > 0 ? Math.min(100, (gBuf / gCap) * 100) : 0;
    const nPct = nCap > 0 ? Math.min(100, (nBuf / nCap) * 100) : 0;

    setTxt('pwCapVal', `${fmtEu(euCap)} EU/t`);
    setTxt('pwSupSub', `当前实发 ${fmtEu(euSup)} EU/t`);
    setTxt('pwDemVal', `${fmtEu(euDem)} EU/t`);
    setTxt('pwAmpSub', `${fmt(snap.euAmpsDem || 0)} A · 供电效率 ${Math.round((snap.euScale || 1) * 100)}%`);
    setTxt('pwNetVal', `${euNet >= 0 ? '+' : ''}${fmtEu(euNet)} EU/t`);
    const netCard = document.getElementById('pwNetCard');
    if (netCard) netCard.className = `power-kpi ${euNet < -0.5 ? 'err' : (euNet > 0.5 ? 'ok' : 'info')}`;
    const etaStr = snap.euEtaSec >= 0 ? (euNet >= 0 ? (bufPct >= 99.5 ? '已满' : `预计 ${fmtEta(snap.euEtaSec)} 充满`) : `预计 ${fmtEta(snap.euEtaSec)} 耗尽`) : '供需平衡';
    setTxt('pwEtaSub', etaStr);
    setTxt('pwBufVal', `${fmtEu(euBuf)} EU`);
    setTxt('pwBufPct', `总容量 ${fmtEu(euBufCap)} EU (${Math.round(bufPct)}%)`);
    setTxt('pwGridTxt', `${fmtEu(gBuf)} / ${fmtEu(gCap)} EU (${Math.round(gPct)}%) · ${snap.euStorCount || 0} 台`);
    setTxt('pwNodeTxt', `${fmtEu(nBuf)} / ${fmtEu(nCap)} EU (${Math.round(nPct)}%)`);
    const gf = document.getElementById('pwGridFill'); if (gf) gf.style.width = `${gPct}%`;
    const nf = document.getElementById('pwNodeFill'); if (nf) nf.style.width = `${nPct}%`;

    const allNodes = [...nodesById.values()];
    const storNodes = allNodes.filter(n => isStorageMach(catalog.machines[n.mIdx]));
    const genNodes = allNodes.filter(n => !isStorageMach(catalog.machines[n.mIdx]) && (n.euFlow > 0.1 || catalog.recipes[n.rIdx]?.eu < 0)).sort((a, b) => b.euFlow - a.euFlow);
    const loadNodes = allNodes.filter(n => !isStorageMach(catalog.machines[n.mIdx]) && n.vTier >= 2 && (n.euFlow < -0.1 || n.status === 4)).sort((a, b) => a.euFlow - b.euFlow);
    const availGenCap = genNodes.reduce((s, n) => s + (n.status === 1 || n.status === 0 ? (n.rated || 0) : 0), 0);
    setTxt('pwSupSub', `可用 ${fmtEu(availGenCap)} · 实发 ${fmtEu(euSup)} EU/t`);
    renderPowerTrend();

    // E02: 按车间汇总
    const zBox = document.getElementById('pwZoneBox');
    if (zBox) {
      const zStats = [0, 1, 2, 3].map(z => ({ z, sup: 0, dem: 0, cnt: 0 }));
      for (const n of allNodes) {
        const zs = zStats[n.zone];
        if (!zs) continue;
        zs.cnt++;
        if (n.euFlow > 0) zs.sup += n.euFlow;
        else if (n.euFlow < 0) zs.dem += -n.euFlow;
      }
      const zHtml = `<div class="micro-code mono">WORKSHOP POWER // 按车间汇总</div><div class="pw-zone-grid">` +
        zStats.map(zs => {
          const zn = zs.sup - zs.dem;
          return `<div class="pw-zone-card mono tnum"><strong>${ZONE_NAMES[zs.z]} (${zs.cnt})</strong>
            <div>实发 +${fmtEu(zs.sup)}</div><div>耗电 -${fmtEu(zs.dem)}</div>
            <div style="color:${zn < -0.5 ? 'var(--err)' : (zn > 0.5 ? 'var(--ok)' : 'var(--muted)')};font-weight:700;">净 ${zn >= 0 ? '+' : ''}${fmtEu(zn)} EU/t</div></div>`;
        }).join('') + `</div>`;
      if (zBox.dataset.html !== zHtml) { zBox.dataset.html = zHtml; zBox.innerHTML = zHtml; }
    }

    // E02: 耗电排行 Top 8
    const topBox = document.getElementById('pwTopLoadBox');
    if (topBox) {
      const topLoads = loadNodes.filter(n => n.euFlow < -0.1).slice(0, 8);
      if (!topLoads.length) {
        topBox.style.display = 'none';
      } else {
        const tHtml = `<div class="micro-code mono">TOP CONSUMERS // 耗电排行 Top ${topLoads.length}</div>` +
          topLoads.map((n, i) => {
            const m = catalog.machines[n.mIdx];
            const pct = euDem > 0 ? Math.min(100, (-n.euFlow / euDem) * 100) : 0;
            return `<div class="pw-rank-row mono tnum" data-pw-node="${n.id}">
              <span>${i + 1}. #${n.id} ${esc(m?.name || '')}${n.stack > 1 ? ` ×${n.stack}` : ''} <small class="sub">(${ZONE_NAMES[n.zone]})</small></span>
              <span style="color:var(--err);font-weight:700;">${fmtEu(n.euFlow)} EU/t · ${pct.toFixed(1)}%</span>
            </div>`;
          }).join('');
        topBox.style.display = '';
        if (topBox.dataset.html !== tHtml) { topBox.dataset.html = tHtml; topBox.innerHTML = tHtml; }
      }
    }

    // Generator group & load statistics summary
    const statsBox = document.getElementById('pwGenStatsBox');
    if (statsBox) {
      if (!genNodes.length) {
        statsBox.style.display = 'none';
      } else {
        const gMap = new Map();
        for (const n of genNodes) {
          const m = catalog.machines[n.mIdx];
          const r = catalog.recipes[n.rIdx];
          const k = `${m.id}|${r ? r.id : ''}`;
          let g = gMap.get(k);
          if (!g) { g = { name: m.name, rName: r ? r.name : '未选配方', units: 0, stacks: 0, flow: 0, rated: 0, run: 0, idle: 0, warn: 0 }; gMap.set(k, g); }
          g.units++; g.stacks += (n.stack || 1); g.flow += Math.max(0, n.euFlow); g.rated += (n.rated || 0);
          if (n.status === 1) g.run++; else if (n.status >= 2 && n.status <= 6) g.warn++; else g.idle++;
        }
        const gArr = [...gMap.values()].sort((a, b) => b.rated - a.rated || b.flow - a.flow);
        const sHtml = `<div class="micro-code mono">GENERATOR LOAD // 发电机分组与负载统计 (${gArr.length} 类)</div>` +
          gArr.map(g => {
            const pct = g.rated > 0 ? Math.min(100, Math.round((g.flow / g.rated) * 100)) : 0;
            return `<div class="pw-gen-stat">
              <div class="card-row" style="gap:6px;">
                <span style="font-size:11.5px;font-weight:800;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(g.name)} <span class="sub">· ${esc(g.rName)}</span></span>
                <span class="mono tnum" style="font-size:11px;flex-shrink:0;">${fmtEu(g.flow)} / ${fmtEu(g.rated)} EU/t (${pct}%)</span>
              </div>
              <div class="bar-track" style="height:4px;margin:2px 0;"><div class="bar-fill" style="width:${pct}%;background:${pct > 90 ? 'var(--warn)' : 'var(--ok)'};"></div></div>
              <div class="sub mono">${g.units} 组（堆叠 ×${g.stacks}） · 运行 ${g.run} · 待机 ${g.idle}${g.warn ? ` · 异常 ${g.warn}` : ''}</div>
            </div>`;
          }).join('');
        statsBox.style.display = '';
        if (statsBox.dataset.html !== sHtml) { statsBox.dataset.html = sHtml; statsBox.innerHTML = sHtml; }
      }
    }

    const mergeRows = (kind, arr) => {
      if (!__pwGroupSimilar) return arr.map(n => ({ kind, n, merged: false }));
      const map = new Map();
      for (const n of arr) {
        const key = `${n.mIdx}|${n.vTier}|${n.rIdx}|${kind === 'gen' ? n.mode : 0}`;
        let g = map.get(key);
        if (!g) {
          g = { kind, n, merged: true, count: 0, totalStack: 0, sumEuFlow: 0, sumRated: 0, sumLocalEu: 0, sumLocalCap: 0, runCnt: 0, warnCnt: 0 };
          map.set(key, g);
        }
        g.count++; g.totalStack += (n.stack || 1); g.sumEuFlow += n.euFlow; g.sumRated += (n.rated || 0);
        g.sumLocalEu += n.localEu; g.sumLocalCap += n.localEuCap;
        if (n.status === 1) g.runCnt++;
        if (kind === 'load' ? n.status === 4 : (n.status >= 2 && n.status <= 6)) g.warnCnt++;
      }
      return [...map.values()].sort((a, b) => kind === 'gen' ? b.sumEuFlow - a.sumEuFlow : (kind === 'load' ? a.sumEuFlow - b.sumEuFlow : b.totalStack - a.totalStack));
    };

    const rows = [];
    const offsets = [0];
    const groupOffsets = {};
    const pushGroup = (key, title, arr) => {
      if (!arr.length) return;
      const merged = mergeRows(key, arr);
      groupOffsets[key] = offsets[offsets.length - 1];
      rows.push({ kind: 'head', key, title, count: __pwGroupSimilar ? `${merged.length}类/${arr.length}组` : arr.length });
      offsets.push(offsets[offsets.length - 1] + PW_HEAD_H + PW_GAP);
      for (const r of merged) {
        rows.push(r);
        offsets.push(offsets[offsets.length - 1] + PW_ROW_H + PW_GAP);
      }
    };
    pushGroup('stor', 'STORAGE // 公共储能建筑', storNodes);
    pushGroup('gen', 'GENERATORS // 发电机组', genNodes);
    pushGroup('load', 'CONSUMERS // 耗电与欠压节点', loadNodes);
    __pwVirt = { rows, offsets, totalH: offsets[offsets.length - 1], groupOffsets };

    const jumpBar = document.getElementById('pwGroupJump');
    if (jumpBar) {
      const jSig = `${__pwGroupSimilar ? 1 : 0}:${storNodes.length}:${genNodes.length}:${loadNodes.length}`;
      if (jumpBar.dataset.sig !== jSig) {
        jumpBar.dataset.sig = jSig;
        jumpBar.innerHTML = [
          `<button type="button" class="chip ${__pwGroupSimilar ? 'active' : ''}" data-pw-merge="1">合并同类: ${__pwGroupSimilar ? '开' : '关'}</button>`,
          storNodes.length ? `<button type="button" class="chip" data-pw-jump="stor">储能 ${storNodes.length}</button>` : '',
          genNodes.length ? `<button type="button" class="chip" data-pw-jump="gen">发电 ${genNodes.length}</button>` : '',
          loadNodes.length ? `<button type="button" class="chip" data-pw-jump="load">耗电 ${loadNodes.length}</button>` : '',
        ].join('');
      }
    }
    const listKey = `${__pwGroupSimilar ? 1 : 0}:${storNodes.length}:${genNodes.length}:${loadNodes.length}:${snap.tick || ''}`;
    if (!force && listKey === __lastPowerListKey) return;
    __lastPowerListKey = listKey;
    renderPowerWindow(force);
  }

  /* ---------- Build Picker Sheet ---------- */
  function openBuildSheet() {
    clearBrush();
    __lastBuildListKey = '';
    openSheet('机器建造目录', 'build', true);
    const body = document.getElementById('sheetBody');
    const picker = (key,label,entries) => `<select class="search-input" aria-label="${label}" data-filter="${key}">
      <option value="">全部${label}</option>${entries.map(([v,t]) => `<option value="${v}" ${String(v)===build[key]?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
    const values = key => [...new Set(catalog.machines.map(m => m[key]))];
    const wrap = document.createDocumentFragment();
    const tmp = document.createElement('div');
    tmp.innerHTML = `<div class="card build-options">
      <input type="search" id="buildSearchInput" class="search-input" placeholder="机器、配方或产物" value="${esc(buildQuery)}">
      <div class="grid-2">
        ${picker('tier','电压',catalog.tiers.map(t=>[t.id,t.code]))}
        ${picker('cat','用途',values('cat').map(v=>[v,LINE_LABELS[v] || (v==='basic'?'基础加工':v)]))}
        ${picker('mod','模组',values('mod').map(v=>[v,v]))}
        ${picker('kind','结构',[['single','单方块'],['multi','多方块']])}
      </div>
      <div class="card-row">
        <label><input type="checkbox" id="buildReady" ${build.ready?'checked':''}> 仅可建造/有库存</label>
        <label><input type="checkbox" id="buildStockOnly" ${build.stockOnly?'checked':''}> 仅看库存</label>
      </div>
      <div class="card-row">
        <span class="sub mono tnum" id="buildStockSum"></span>
        <span class="sub" id="buildCount"></span>
        <button class="btn sm" id="openBpBtn">蓝图库</button>
        <button class="btn sm" id="clearBuild">重置</button>
      </div>
      <div id="buildRecentStrip" class="filter-strip"></div>
      <div class="sub">有库存与收藏机器置顶（机器不计入 ME 库存）。点「批量」可一次下单多台。</div>
    </div><div id="buildList" class="build-grid"></div>`;
    while (tmp.firstChild) wrap.appendChild(tmp.firstChild);
    body.replaceChildren(wrap);
    body.querySelector('#buildSearchInput').oninput = e => { buildQuery = e.target.value; renderBuildSheet(); };
    body.querySelectorAll('[data-filter]').forEach(el => el.onchange = () => {
      build[el.dataset.filter] = el.value;
      saveBuildPrefs();
      renderBuildSheet();
    });
    body.querySelector('#buildReady').onchange = e => { build.ready = e.target.checked; saveBuildPrefs(); renderBuildSheet(); };
    body.querySelector('#buildStockOnly').onchange = e => { build.stockOnly = e.target.checked; saveBuildPrefs(); renderBuildSheet(); };
    body.querySelector('#clearBuild').onclick = () => { resetBuild(); saveBuildPrefs(); openBuildSheet(); };
    body.querySelector('#openBpBtn').onclick = () => openBlueprintSheet();
    renderBuildSheet();
    revealSheet();
  }

  function resetBuild() {
    Object.assign(build,{tier:'',cat:'',mod:'',kind:'',ready:false,stockOnly:false});
    buildQuery = '';
  }

  function renderBuildSheet(fromPoll = false) {
    const body = document.getElementById('buildList');
    if (!body) return;
    if (!fromPoll) body.scrollTop = 0;
    const sum = totalMachStockSummary();
    const sumEl = document.getElementById('buildStockSum');
    if (sumEl) sumEl.textContent = sum.total > 0 ? `库存 ${sum.kinds} 种 / ${sum.total} 台` : '暂无库存机器';

    const q = buildQuery.trim().toLowerCase();
    const matchCommon = (m, tier) => {
      if (tier < m.minTier || tier > m.maxTier) return false;
      if (['cat','mod','kind'].some(k => build[k] && m[k] !== build[k])) return false;
      return !q || q.split(/\s+/).every(k=>m.search.includes(k));
    };

    const entries = [];
    const seen = new Set();
    const ms = snap?.machStock || {};
    const stockedRows = Object.entries(ms)
      .filter(([, cnt]) => cnt > 0)
      .map(([k, cnt]) => {
        const [mId, tStr] = k.split('|');
        return { m: catalog.machineById[mId], tier: Number(tStr), held: cnt };
      })
      .filter(x => x.m && (build.tier === '' || x.tier === Number(build.tier)) && matchCommon(x.m, x.tier))
      .sort((a, b) => (b.held - a.held) || (a.tier - b.tier));

    for (const row of stockedRows) {
      const key = machKey(row.m.id, row.tier);
      seen.add(key);
      entries.push({ m: row.m, tier: row.tier, held: row.held });
    }

    if (!build.stockOnly) {
      const tierOf = m => build.tier === '' ? m.minTier : Number(build.tier);
      const normal = catalog.machines.filter(m => {
        const tier = tierOf(m);
        if (!matchCommon(m, tier)) return false;
        const key = machKey(m.id, tier);
        if (seen.has(key)) return false;
        if (build.ready && !canAffordMap(modelCost(m, tier))) return false;
        return true;
      }).sort((a, b) => (Number(__buildFavs.has(b.id)) - Number(__buildFavs.has(a.id))) || (a.minTier - b.minTier));
      for (const m of normal) {
        entries.push({ m, tier: tierOf(m), held: 0 });
      }
    }

    const recentBox = document.getElementById('buildRecentStrip');
    if (recentBox) {
      const rHtml = __buildRecent.filter(k => catalog.machineById[k.split('|')[0]]).slice(0, 8).map(k => {
        const [id, tStr] = k.split('|');
        const m = catalog.machineById[id];
        return `<button type="button" class="chip" data-recent-m="${esc(id)}|${Number(tStr)}">最近:${esc(m.name)}</button>`;
      }).join('');
      if (recentBox.dataset.html !== rHtml) {
        recentBox.dataset.html = rHtml;
        recentBox.innerHTML = rHtml;
        recentBox.querySelectorAll('[data-recent-m]').forEach(btn => btn.onclick = () => {
          const [mId, tStr] = btn.dataset.recentM.split('|');
          brushMachineId = mId; brushTier = Number(tStr); brushRecipeId = movingNodeId = preview = null;
          syncBrushBanner(); closeSheet();
        });
      }
    }

    const countEl = document.getElementById('buildCount');
    if (countEl) countEl.textContent = entries.length + ' 种';

    const listKey = entries.map(e => {
      const ok = canAffordMap(modelCost(e.m, e.tier)) ? 1 : 0;
      const fav = __buildFavs.has(e.m.id) ? 1 : 0;
      return `${e.m.id}|${e.tier}|${e.held}|${ok}|${fav}`;
    }).join(',');
    if (fromPoll && listKey === __lastBuildListKey) return;
    __lastBuildListKey = listKey;

    const cards = entries.map(({ m, tier, held }) => {
      const tObj = catalog.tiers[tier];
      const cost = modelCost(m, tier);
      const ok = canAffordMap(cost);
      const fav = __buildFavs.has(m.id);
      const thumb = GTSprites.getMachineThumbUrl(m, tObj.color);
      const modTag = m.mod !== 'GTNH' ? `<span class="tag mod-${m.mod}">${m.mod}</span>` : '';
      const repTag = m.replaces ? `<span class="tag">替换 ${esc(catalog.machineById[m.replaces].name)}</span>` : '';
      const stockTag = held > 0 ? `<span class="mach-stock-badge mono tnum">库存 ×${held}</span>` : '';
      return `<div class="card model-card${held > 0 ? ' has-stock' : ''}${ok || held > 0 ? '' : ' is-locked'}" style="--model:${tObj.color};">
        <div class="card-row" style="align-items:flex-start;">
          <img class="machine-thumb" src="${thumb}" alt="" />
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;">
              <button type="button" class="btn sm build-fav-btn${fav ? ' active' : ''}" data-fav-m="${esc(m.id)}" title="收藏常用机器">${fav ? '★' : '☆'}</button>
              <span class="card-title" style="font-size:13px;">${esc(displayMachineName(m, tier))}</span>
              <span class="tier-chip" style="color:${tObj.color};">${tObj.code}</span>
              ${stockTag}
              <span class="tag mono">${m.w}×${m.h} · ${m.parallelBase * (m.id === 'ore_drill' ? oreDrillTierMult(tier) : 1)} 并行</span>
              ${modTag}${repTag}
            </div>
            <div class="sub" style="margin-top:2px;">${esc(m.desc)}</div>
          </div>
        </div>
        <div class="card-divider"></div>
        <div class="card-row">
          <div class="io-pills" style="flex:1;">${renderCostPills(cost)}</div>
          <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
            <button data-batch-m="${m.id}|${tier}" class="btn sm">批量</button>
            ${held > 0
              ? `<button data-pick-m="${m.id}|${tier}" class="btn sm primary">放置 (×${held})</button>`
              : (ok
                ? `<button data-pick-m="${m.id}|${tier}" class="btn sm primary">选用</button>`
                : `<button data-craft-miss="${m.id}|${tier}" class="btn sm btn-ae-miss">AE 补料</button>`)}
          </div>
        </div>
      </div>`;
    }).join('');

    const tmp = document.createElement('div');
    tmp.innerHTML = cards || `<div class="sub">${build.stockOnly ? '暂无匹配的库存机器。' : '无匹配机器，请调整筛选。'}</div>`;
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    body.replaceChildren(frag);
    body.querySelectorAll('[data-batch-m]').forEach(b => b.onclick = () => {
      const [mId, tStr] = b.dataset.batchM.split('|');
      openBuildQtySheet(mId, Number(tStr));
    });
    body.querySelectorAll('[data-craft-miss]').forEach(b => b.onclick = () => {
      const [mId, tStr] = b.dataset.craftMiss.split('|');
      const m = catalog.machineById[mId];
      if (!m) return;
      const t = Number(tStr);
      const cost = modelCost(m, t);
      openMissingCraftSheet(cost, `${catalog.tiers[t].code} · ${m.name}`, { kind: 'place', mId: m.id, tier: t, rId: '', cost, count: 1 });
    });
    body.querySelectorAll('[data-fav-m]').forEach(b => b.onclick = () => {
      const id = b.dataset.favM;
      if (__buildFavs.has(id)) __buildFavs.delete(id); else __buildFavs.add(id);
      saveBuildPrefs();
      renderBuildSheet();
    });
    body.querySelectorAll('[data-pick-m]').forEach(b => b.onclick = () => {
      const [mId, tStr] = b.dataset.pickM.split('|');
      brushMachineId = mId;
      brushTier = Number(tStr);
      __buildRecent = [`${mId}|${brushTier}`, ...__buildRecent.filter(k => k !== `${mId}|${brushTier}`)].slice(0, 8);
      saveBuildPrefs();
      brushRecipeId = movingNodeId = preview = null;
      syncBrushBanner();
      closeSheet();
    });
  }

  /* ---------- Build Batch Order Sub-Sheet ---------- */
  function openBuildQtySheet(mId, tier) {
    const m = catalog.machineById[mId];
    if (!m) return;
    const t = m.steamOnly ? m.minTier : Math.max(m.minTier, Math.min(m.maxTier, Number(tier) || 0));
    const tObj = catalog.tiers[t];
    const unitCost = modelCost(m, t);
    const thumb = GTSprites.getMachineThumbUrl(m, tObj.color);
    let qty = 1;

    openSheet(`批量建造 · ${tObj.code} ${displayMachineName(m, t)}`, 'buildQty', true);
    const body = document.getElementById('sheetBody');
    const tmp = document.createElement('div');
    tmp.innerHTML = `
      <div class="card qty-head-card">
        <div class="card-row" style="align-items:flex-start;">
          <img class="machine-thumb" src="${thumb}" alt="" style="width:46px;height:46px;" />
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;">
              <b style="font-size:14px;">${esc(displayMachineName(m, t))}</b>
              <span class="tier-chip" style="color:${tObj.color};">${tObj.code}</span>
              <span class="mach-stock-badge mono tnum" id="bqStockBadge">库存 ×${machStockOf(m.id, t)}</span>
            </div>
            <div class="sub" style="margin-top:3px;">机器作为独立物品存储，<b>不计入 ME 库存</b>；放置与堆叠时优先消耗库存。</div>
          </div>
        </div>
      </div>

      <div class="card qty-ctrl-card">
        <div class="micro-code mono">ORDER QUANTITY // 一次下单数量 (1–64)</div>
        <div class="qty-stepper">
          <button type="button" class="btn qty-step-btn" id="bqMinus">−</button>
          <input type="number" id="bqInput" class="search-input mono tnum qty-num-input" min="1" max="64" value="1" aria-label="建造数量">
          <button type="button" class="btn qty-step-btn" id="bqPlus">+</button>
        </div>
        <div class="qty-presets">
          <button type="button" class="btn sm" data-bq-set="1">1</button>
          <button type="button" class="btn sm" data-bq-add="1">+1</button>
          <button type="button" class="btn sm" data-bq-add="4">+4</button>
          <button type="button" class="btn sm" data-bq-add="8">+8</button>
          <button type="button" class="btn sm" data-bq-add="16">+16</button>
          <button type="button" class="btn sm" id="bqAllStockBtn">全库存</button>
          <button type="button" class="btn sm" id="bqMaxBtn">最大可造</button>
        </div>
      </div>

      <div class="card qty-cost-card">
        <div class="card-row">
          <span class="micro-code mono" id="bqCostTitle">TOTAL COST // 1 台总造价</span>
          <span class="sub tnum" id="bqAffordTag" style="font-weight:800;"></span>
        </div>
        <div class="io-pills" id="bqCostPills"></div>
      </div>

      <div class="qty-actions">
        <button type="button" class="btn" id="bqBackBtn">← 返回建造</button>
        <button type="button" class="btn" id="bqSalvageBtn">拆解 1 台</button>
        <button type="button" class="btn btn-ae-miss" id="bqAeBtn">AE 补料</button>
        <button type="button" class="btn primary" id="bqCraftBtn">制造入库 ×1</button>
      </div>
      <button type="button" class="btn ok" id="bqPlaceNowBtn" style="width:100%;">直接进入放置模式</button>
    `;
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    body.replaceChildren(frag);
    revealSheet();

    const clampQty = v => Math.max(1, Math.min(64, Math.floor(Number(v) || 1)));
    const inp = body.querySelector('#bqInput');
    const patch = () => {
      qty = clampQty(qty);
      if (String(qty) !== inp.value) inp.value = String(qty);
      const held = machStockOf(m.id, t);
      const totalCost = scaleCostMap(unitCost, qty);
      const ok = canAffordMap(totalCost);
      const maxBuy = maxAffordableCount(unitCost, 64);

      const sb = body.querySelector('#bqStockBadge');
      if (sb) sb.textContent = `库存 ×${held}`;
      const ct = body.querySelector('#bqCostTitle');
      if (ct) ct.textContent = `TOTAL COST // ${qty} 台总造价`;
      const at = body.querySelector('#bqAffordTag');
      if (at) {
        at.textContent = ok ? '材料齐全' : `缺 ${missingEntriesOf(totalCost).length} 项（可造 ${maxBuy} 台）`;
        at.style.color = ok ? 'var(--ok)' : 'var(--err)';
      }
      const cp = body.querySelector('#bqCostPills');
      if (cp) cp.innerHTML = renderCostPills(totalCost);

      const maxBtn = body.querySelector('#bqMaxBtn');
      if (maxBtn) { maxBtn.disabled = maxBuy < 1; maxBtn.textContent = maxBuy >= 1 ? `最大 (${maxBuy})` : '无足够料'; }

      const craftBtn = body.querySelector('#bqCraftBtn');
      if (craftBtn) { craftBtn.disabled = !ok; craftBtn.textContent = `制造入库 ×${qty}`; }

      const aeBtn = body.querySelector('#bqAeBtn');
      if (aeBtn) { aeBtn.classList.toggle('hidden', ok); aeBtn.textContent = `AE 补料 ×${qty}`; }

      const salvBtn = body.querySelector('#bqSalvageBtn');
      const salvN = Math.min(qty, held);
      if (salvBtn) {
        salvBtn.classList.toggle('hidden', held <= 0);
        salvBtn.textContent = salvN > 1 ? `批量拆解 ×${salvN}` : '拆解 1 台';
        salvBtn.title = `返还 ${salvN} 台 100% 建材至 ME`;
      }
      const allStBtn = body.querySelector('#bqAllStockBtn');
      if (allStBtn) {
        allStBtn.disabled = held <= 0;
        allStBtn.textContent = held > 0 ? `全库存 (${held})` : '无库存';
      }

      const placeBtn = body.querySelector('#bqPlaceNowBtn');
      if (placeBtn) {
        placeBtn.classList.toggle('hidden', held <= 0 && !canAffordMap(unitCost));
        placeBtn.textContent = held > 0 ? `免费放置 1 台（剩余库存 ×${held}，支持连放）` : '直接放置 1 台';
      }
    };

    inp.oninput = () => { qty = inp.value; patch(); };
    body.querySelector('#bqMinus').onclick = () => { qty = Math.max(1, qty - 1); patch(); };
    body.querySelector('#bqPlus').onclick = () => { qty = Math.min(64, qty + 1); patch(); };
    body.querySelectorAll('[data-bq-set]').forEach(b => b.onclick = () => { qty = Number(b.dataset.bqSet); patch(); });
    body.querySelectorAll('[data-bq-add]').forEach(b => b.onclick = () => { qty = Math.min(64, qty + Number(b.dataset.bqAdd)); patch(); });
    body.querySelector('#bqAllStockBtn').onclick = () => {
      const held = machStockOf(m.id, t);
      if (held > 0) { qty = Math.min(64, held); patch(); }
    };
    body.querySelector('#bqMaxBtn').onclick = () => { const mx = maxAffordableCount(unitCost, 64); if (mx >= 1) { qty = mx; patch(); } };
    body.querySelector('#bqBackBtn').onclick = openBuildSheet;
    body.querySelector('#bqSalvageBtn').onclick = () => {
      const held = machStockOf(m.id, t);
      const n = Math.min(qty, held);
      if (n <= 0) return;
      const res = bridgeCall('salvageMachine', m.id, t, n);
      toast(res.msg, res.ok ? 'warn' : 'err');
      if (res.ok) { pollSnapshot(); patch(); }
    };
    body.querySelector('#bqCraftBtn').onclick = () => {
      const res = bridgeCall('craftMachine', m.id, t, qty);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) { haptic(12); pollSnapshot(); patch(); }
    };
    body.querySelector('#bqAeBtn').onclick = () => {
      const totalCost = scaleCostMap(unitCost, qty);
      openMissingCraftSheet(totalCost, `制造 ×${qty} · ${tObj.code} ${m.name}`, { kind: 'craft', mId: m.id, tier: t, rId: '', count: qty, cost: totalCost });
    };
    body.querySelector('#bqPlaceNowBtn').onclick = () => {
      brushMachineId = m.id;
      brushTier = t;
      brushRecipeId = movingNodeId = preview = null;
      syncBrushBanner();
      closeSheet();
    };
    patch();
  }

  /* ---------- Stack Quantity Sub-Sheet ---------- */
  function openStackSheet(nodeId) {
    const n = nodesById.get(nodeId);
    if (!n) return;
    const m = catalog.machines[n.mIdx];
    const tObj = catalog.tiers[n.vTier];
    const unitCost = modelCost(m, n.vTier);
    function stackCost(cur,qty,held){
      const cost=qty>held?scaleCostMap(unitCost,qty-held):{};
      if(cur.dualHatch===2){
        const id=powerPort(m,energyHatchIdForTier(cur.vTier));
        cost[id]=(cost[id]||0)+qty;
      }
      return cost;
    }
    function maxStack(cur,avail,held){
      let lo=0,hi=avail;
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2);
        if(canAffordMap(stackCost(cur,mid,held)))lo=mid;else hi=mid-1;
      }
      return lo;
    }
    const thumb = GTSprites.getMachineThumbUrl(m, tObj.color);
    let qty = 1;

    openSheet(`堆叠与拆出 · ${displayMachineName(m, n.vTier)} #${n.id}`, 'stack', true);
    const body = document.getElementById('sheetBody');
    const tmp = document.createElement('div');
    tmp.innerHTML = `
      <div class="card qty-head-card">
        <div class="card-row" style="align-items:flex-start;">
          <img class="machine-thumb" src="${thumb}" alt="" style="width:46px;height:46px;" />
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;">
              <b style="font-size:14px;">${esc(displayMachineName(m, n.vTier))} #${n.id}</b>
              <span class="tier-chip" style="color:${tObj.color};">${tObj.code}</span>
              <span class="tag mono tnum" id="sqCurTag">当前 ×${n.stack} / 64</span>
              <span class="mach-stock-badge mono tnum" id="sqStockBadge">库存 ×${machStockOf(m.id, n.vTier)}</span>
            </div>
            <div class="sub" id="sqPreviewLine" style="margin-top:3px;"></div>
          </div>
        </div>
      </div>

      <div class="card qty-ctrl-card">
        <div class="micro-code mono" id="sqOrderTitle">STACK AMOUNT // 增减数量</div>
        <div class="qty-stepper">
          <button type="button" class="btn qty-step-btn" id="sqMinus">−</button>
          <input type="number" id="sqInput" class="search-input mono tnum qty-num-input" min="1" max="63" value="1" aria-label="堆叠数量">
          <button type="button" class="btn qty-step-btn" id="sqPlus">+</button>
        </div>
        <div class="qty-presets">
          <button type="button" class="btn sm" data-sq-add="1">+1</button>
          <button type="button" class="btn sm" data-sq-add="5">+5</button>
          <button type="button" class="btn sm" data-sq-add="10">+10</button>
          <button type="button" class="btn sm" id="sqUseStockBtn">用完库存</button>
          <button type="button" class="btn sm" id="sqMaxAffBtn">最大可堆</button>
          <button type="button" class="btn sm" id="sqFillBtn">拉满 (×64)</button>
        </div>
      </div>

      <div class="card qty-cost-card" id="sqCostCard">
        <div class="card-row">
          <span class="micro-code mono" id="sqSplitTitle"></span>
          <span class="sub tnum" id="sqAffordTag" style="font-weight:800;"></span>
        </div>
        <div class="io-pills" id="sqCostPills"></div>
      </div>

      <div class="card qty-unstack-card" id="sqUnstackCard">
        <div class="card-row">
          <span class="micro-code mono">UNSTACK // 拆出至独立机器库存（无损可重放）</span>
          <span class="sub tnum" id="sqUnstackHint"></span>
        </div>
        <div class="qty-actions">
          <button type="button" class="btn sm" id="sqUnstackOneBtn">拆出 1 台</button>
          <button type="button" class="btn sm" id="sqUnstackHalfBtn">拆出一半</button>
          <button type="button" class="btn sm danger" id="sqUnstackQtyBtn">批量拆出 ×1</button>
        </div>
      </div>

      <div class="qty-actions">
        <button type="button" class="btn" id="sqBackBtn">← 返回机器</button>
        <button type="button" class="btn btn-ae-miss" id="sqAeBtn">一键补料并堆叠</button>
        <button type="button" class="btn primary" id="sqDoBtn">一键堆叠 +1</button>
      </div>
    `;
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    body.replaceChildren(frag);
    revealSheet();

    const inp = body.querySelector('#sqInput');
    const getLive = () => nodesById.get(nodeId) || n;
    const patch = () => {
      const cur = getLive();
      const avail = Math.max(0, 64 - cur.stack);
      const maxTake = Math.max(0, cur.stack - 1);
      const upper = Math.max(1, avail, maxTake);
      qty = Math.max(1, Math.min(upper, Math.floor(Number(qty) || 1)));
      if (String(qty) !== inp.value) inp.value = String(qty);
      inp.max = String(upper);

      const addQty = Math.min(qty, avail);
      const held = machStockOf(m.id, cur.vTier);
      const fromStock = Math.min(addQty, held);
      const needBuy = Math.max(0, addQty - fromStock);
      const buyCost = stackCost(cur,addQty,held);
      const hasCost = Object.keys(buyCost).length>0;
      const ok = avail>0 && canAffordMap(buyCost);
      const maxTotal = maxStack(cur,avail,held);

      const ct = body.querySelector('#sqCurTag');
      if (ct) ct.textContent = `当前 ×${cur.stack} / 64`;
      const sb = body.querySelector('#sqStockBadge');
      if (sb) sb.textContent = `库存 ×${held}`;
      const pl = body.querySelector('#sqPreviewLine');
      if (pl) {
        pl.textContent = avail > 0
          ? `堆叠后：×${cur.stack + addQty}（产能约 ×${((cur.stack + addQty) / cur.stack).toFixed(2)}）· 优先消耗独立机器库存`
          : `已达单格上限 ×64，可从下方拆出至机器库存`;
      }
      const ot = body.querySelector('#sqOrderTitle');
      if (ot) ot.textContent = avail > 0
        ? `STACK AMOUNT // 增减数量 (可堆 ${avail} / 可拆 ${maxTake})`
        : `UNSTACK AMOUNT // 拆出数量 (1–${maxTake})`;

      const st = body.querySelector('#sqSplitTitle');
      if (st) {
        st.textContent = avail <= 0
          ? '已满级 ×64（无法继续堆叠）'
          : (needBuy > 0
            ? `COST // 库存 ×${fromStock} + 现造 ×${needBuy}`
            : `COST // 库存 ×${fromStock} · ${hasCost?'需补双仓':'免材料'}`);
      }

      const at = body.querySelector('#sqAffordTag');
      if (at) {
        at.textContent = avail <= 0 ? '满级' : (!hasCost ? '免材料' : (ok ? '材料齐全' : `缺 ${missingEntriesOf(buyCost).length} 项`));
        at.style.color = avail <= 0 ? 'var(--muted)' : (ok ? 'var(--ok)' : 'var(--err)');
      }

      const cp = body.querySelector('#sqCostPills');
      if (cp) cp.innerHTML = avail <= 0
        ? '<span class="io-pill">请先拆出或放置新网格</span>'
        : (hasCost ? renderCostPills(buyCost) : '<span class="io-pill out">无需消耗 ME 材料</span>');

      const usBtn = body.querySelector('#sqUseStockBtn');
      if (usBtn) { usBtn.disabled = held <= 0 || avail <= 0; usBtn.textContent = held > 0 && avail > 0 ? `用完库存 (${Math.min(held, avail)})` : '无库存'; }
      const maBtn = body.querySelector('#sqMaxAffBtn');
      if (maBtn) { maBtn.disabled = maxTotal <= 0; maBtn.textContent = maxTotal > 0 ? `最大可堆 (${maxTotal})` : '缺料'; }
      const flBtn = body.querySelector('#sqFillBtn');
      if (flBtn) { flBtn.disabled = avail <= 0; flBtn.textContent = avail > 0 ? `拉满 (+${avail})` : '已满'; }

      const unCard = body.querySelector('#sqUnstackCard');
      if (unCard) unCard.classList.toggle('hidden', maxTake <= 0);
      if (maxTake > 0) {
        const takeN = Math.min(qty, maxTake);
        const halfN = Math.max(1, Math.floor(cur.stack / 2));
        const uh = body.querySelector('#sqUnstackHint');
        if (uh) uh.textContent = `最多可拆 ${maxTake} 台`;
        const hBtn = body.querySelector('#sqUnstackHalfBtn');
        if (hBtn) hBtn.textContent = `拆出一半 (${halfN})`;
        const qBtn = body.querySelector('#sqUnstackQtyBtn');
        if (qBtn) qBtn.textContent = `批量拆出 ×${takeN}`;
      }

      const doBtn = body.querySelector('#sqDoBtn');
      if (doBtn) {
        doBtn.disabled = !ok || avail <= 0;
        doBtn.textContent = avail <= 0 ? '已达上限 ×64' : (needBuy === 0 ? `用库存堆叠 +${addQty}` : `一键堆叠 +${addQty}`);
      }
      const aeBtn = body.querySelector('#sqAeBtn');
      if (aeBtn) {
        aeBtn.classList.toggle('hidden', ok || avail <= 0);
        aeBtn.textContent = `AE 补料并自动堆叠 (+${addQty})`;
      }
    };

    const doUnstack = (take) => {
      const res = bridgeCall('unstackNode', nodeId, take);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) { haptic(10); pollSnapshot(); patch(); }
    };

    inp.oninput = () => { qty = inp.value; patch(); };
    body.querySelector('#sqMinus').onclick = () => { qty = Math.max(1, qty - 1); patch(); };
    body.querySelector('#sqPlus').onclick = () => {
      const cur = getLive();
      const upper = Math.max(1, 64 - cur.stack, cur.stack - 1);
      qty = Math.min(upper, qty + 1);
      patch();
    };
    body.querySelectorAll('[data-sq-add]').forEach(b => b.onclick = () => {
      const cur = getLive();
      const upper = Math.max(1, 64 - cur.stack, cur.stack - 1);
      qty = Math.min(upper, qty + Number(b.dataset.sqAdd));
      patch();
    });
    body.querySelector('#sqUseStockBtn').onclick = () => {
      const cur = getLive();
      const held = machStockOf(m.id, cur.vTier);
      if (held > 0) { qty = Math.min(held, 64 - cur.stack); patch(); }
    };
    body.querySelector('#sqMaxAffBtn').onclick = () => {
      const cur = getLive();
      const avail = Math.max(0, 64 - cur.stack);
      const held = machStockOf(m.id, cur.vTier);
      const mx = maxStack(cur,avail,held);
      if (mx >= 1) { qty = mx; patch(); }
    };
    body.querySelector('#sqFillBtn').onclick = () => {
      qty = Math.max(1, 64 - getLive().stack);
      patch();
    };
    body.querySelector('#sqUnstackOneBtn').onclick = () => doUnstack(1);
    body.querySelector('#sqUnstackHalfBtn').onclick = () => doUnstack(Math.max(1, Math.floor(getLive().stack / 2)));
    body.querySelector('#sqUnstackQtyBtn').onclick = () => {
      const maxTake = Math.max(0, getLive().stack - 1);
      if (maxTake > 0) doUnstack(Math.min(qty, maxTake));
    };
    body.querySelector('#sqBackBtn').onclick = () => openNodeSheet(nodeId);
    body.querySelector('#sqDoBtn').onclick = () => {
      const cur = getLive();
      const addQty = Math.min(qty, Math.max(0, 64 - cur.stack));
      if (addQty <= 0) return;
      const res = bridgeCall('addStackN', nodeId, addQty);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) {
        haptic(12);
        pollSnapshot();
        openNodeSheet(nodeId);
      } else {
        patch();
      }
    };
    body.querySelector('#sqAeBtn').onclick = () => {
      const cur = getLive();
      const addQty = Math.min(qty, Math.max(0, 64 - cur.stack));
      const held = machStockOf(m.id, cur.vTier);
      const buyCost = stackCost(cur,addQty,held);
      if (canAffordMap(buyCost)) { patch(); return; }
      openMissingCraftSheet(buyCost, `堆叠 +${addQty} · ${tObj.code} ${m.name}`, {
        kind: 'stack',
        nodeId,
        mId: m.id,
        tier: cur.vTier,
        rId: '',
        count: addQty,
        cost: buyCost,
        autoCraft: true,
      });
    };
    patch();
  }

  function orderLabel(n) {
    if(n.oreAuto)return oreLabels[n.oreStage]+' · '+(n.activeIdx>=0?catalog.recipes[n.activeIdx].name:'等待可用原料或输出空间');
    if(n.cpu) {
      return n.activeIdx>=0 ? 'ME 执行 · '+catalog.recipes[n.activeIdx].name :
        (n.plock?'ME 待命 · 仅手选样板':'ME 待命 · 已接入全部兼容样板');
    }
    if (n.order < 0) return '连续生产';
    const it = catalog.items[n.order];
    const qty = n.batch ? Math.ceil(n.target) : n.target;
    return `${n.batch ? (qty ? '订单剩余' : '订单完成') : '补货至'} · ${it.name} ${it.fluid ? fmtQtyMb(it, qty) : '× ' + fmt(qty)}`;
  }

  function matchesPattern(r,circuit,slots) {
    return (r.circuit ?? -1) === circuit && Object.keys(slots).length === Object.keys(r.in).length &&
      Object.entries(r.in).every(([id,q])=>Number.isFinite(slots[id]) && slots[id]>=q);
  }

  function openProgram(n,allowed,current) {
    openSheet('编程电路与输入槽','program');
    const body = document.getElementById('sheetBody');
    const inputs = [...new Set(allowed.flatMap(r=>Object.keys(r.in)))];
    const slots = {...current?.in};
    const options = [...new Set(allowed.map(r=>r.circuit ?? -1))].sort((a,b)=>a-b);
    body.innerHTML = `<div class="card">
      <div class="sub">设置虚拟输入槽，数量表示每批可用上限。电路不消耗，实际生产从 ME 取料。</div>
      <select id="circuit" class="search-input" aria-label="编程电路">
        ${options.map(v=>`<option value="${v}" ${v===(current?.circuit??-1)?'selected':''}>${v===-1?'无电路':'编程电路 '+v}</option>`).join('')}
      </select>
      <div id="slots"></div>
      <div class="card-row"><select id="ingredient" class="search-input" aria-label="添加输入">
        <option value="">＋ 添加输入物品或流体</option>
        ${inputs.map(id=>`<option value="${id}">${esc(catalog.itemById[id].name)}</option>`).join('')}
      </select><button class="btn sm" id="clearSlots">清空</button></div>
      <div id="patternResult"></div>
      <button class="btn" id="returnMachine">返回机器</button>
    </div>`;
    const circuit = body.querySelector('#circuit');
    const result = body.querySelector('#patternResult');
    function evaluate() {
      const matches = allowed.filter(r=>matchesPattern(r, Number(circuit.value), slots));
      const labels = obj=>Object.entries(obj).map(([id,q])=>esc(catalog.itemById[id].name)+' × '+q).join(' + ');
      result.innerHTML = `<div class="sub">${matches.length===1?'已识别配方':matches.length?'多个结果，请明确选择':'无匹配。检查电路、输入种类、每批数量与机器电压。'}</div>` +
        matches.map(r=>`<button class="rec-btn" data-apply="${r.id}">
        <strong>${esc(r.name)}</strong><div class="sub">${labels(r.in)||'无需输入'} → ${labels(r.out)||'发电 '+(-r.eu)+' EU/t'}</div>
        <div class="sub">${r.coilReq>snap.coil?'线圈不足 · ':''}${canAffordMap(r.in)?'原料充足':'待补原料'} · 点击应用${n.order>=0&&r.idx!==n.rIdx?'并取消旧订单':''}</div></button>`).join('');
      result.querySelectorAll('[data-apply]').forEach(b=>b.onclick=()=>{
        const res = matches.length===1 ? bridgeCall('program',n.id,Number(circuit.value),JSON.stringify(slots)) :
          bridgeCall('setRecipe',n.id,b.dataset.apply);
        toast(res.msg,res.ok?'ok':'err');
        if (res.ok) { pollSnapshot(); openNodeSheet(n.id); }
      });
    }
    function drawSlots() {
      const box = body.querySelector('#slots');
      box.innerHTML = Object.entries(slots).map(([id,q])=>`<div class="card-row">
        <label for="slot-${id}">${esc(catalog.itemById[id].name)}</label>
        <input type="number" min="0" inputmode="decimal" class="search-input" style="width:32%" id="slot-${id}" data-slot="${id}" value="${q}">
        <button class="btn sm" data-drop="${id}">移除</button>
      </div>`).join('');
      box.querySelectorAll('[data-slot]').forEach(el=>el.oninput=()=>{slots[el.dataset.slot]=Number(el.value); evaluate();});
      box.querySelectorAll('[data-drop]').forEach(el=>el.onclick=()=>{delete slots[el.dataset.drop];drawSlots();});
      evaluate();
    }
    body.querySelector('#ingredient').onchange = e=>{
      const id=e.target.value;
      if (id) slots[id] = Math.max(...allowed.map(r=>r.in[id]||0));
      e.target.value='';drawSlots();
    };
    body.querySelector('#clearSlots').onclick=()=>{for(const id of Object.keys(slots))delete slots[id];drawSlots();};
    body.querySelector('#returnMachine').onclick=()=>openNodeSheet(n.id);
    circuit.onchange=evaluate;
    drawSlots();
  }

  function nodeKey(n) {
    return [n.id,n.mIdx,n.rIdx,n.en,n.pCores,n.stack,n.vTier,n.order,n.batch,n.cpu,n.limit,n.mode,n.pri,n.hatch,n.plock,Math.floor(n.mnt/10),n.waitReason||0,n.advMask||0,snap.tier].join('/');
  }

  function nodeStructKey(n) {
    // Structural keys that require rebuilding sheetBody DOM (everything else updates in place with zero flicker!)
    const m = catalog.machines[n.mIdx];
    const next = catalog.tiers[n.vTier + 1];
    const canUp = !!(next && !m.steamOnly && n.vTier < m.maxTier);
    const upMap = canUp ? upgradeCostMap(m, n.vTier + 1) : null;
    const upCanCraft = canUp ? !canAffordMap(Object.fromEntries(Object.entries(upMap).map(([k, v]) => [k, v * n.stack]))) : false;
    const upOk = canUp ? (snap.tier > n.vTier && !upCanCraft) : false;
    const repOkSig = catalog.machines.filter(c => c.replaces === m.id)
      .map(c => canAffordMap(Object.fromEntries(Object.entries(c.cost).map(([id, q]) => [id, q * n.stack]))) ? 1 : 0).join('');
    const batId = n.vTier >= 2 ? batteryItemForTier(n.vTier) : '';
    const batNeed = (n.vTier >= 2 && n.batLvl < 4) ? BAT_UPGRADE_STEP[n.batLvl + 1] : 0;
    const batCanUp = batNeed > 0 && stockOf(catalog.itemById[batId]?.idx) >= batNeed;
    const hId = (m.kind === 'multi' && !isStorageMach(m) && n.vTier >= 2 && n.vTier < 11) ? powerPort(m,energyHatchIdForTier(n.vTier)) : '';
    const hNeed = Math.max(1, n.stack || 1);
    const hCanUp = hId && stockOf(catalog.itemById[hId]?.idx) >= hNeed;
    return [n.id, n.mIdx, n.vTier, (m.generator||m.boiler)?n.rIdx:0, n.oreAuto, n.cpu ? 1 : 0, n.stack > 1 ? 1 : 0, n.batLvl || 0, batCanUp ? 1 : 0, n.dualHatch || 0, hCanUp ? 1 : 0, confirmRemoveNodeId === n.id ? 1 : 0, canUp ? 1 : 0, upCanCraft ? 1 : 0, upOk ? 1 : 0, repOkSig].join('/');
  }

  function updateNodeSheetInPlace(n) {
    const body = document.getElementById('sheetBody');
    if (!body) return;
    const m = catalog.machines[n.mIdx];
    const r = n.rIdx >= 0 ? catalog.recipes[n.rIdx] : null;
    const modes = modesFor(m);
    const safeMode = Math.max(0, Math.min(modes.length - 1, Number(n.mode) || 0));
    const drillMult = m.id === 'ore_drill' ? oreDrillTierMult(effectiveTierOf(n, m)) : 1;
    const parallelTotal = Math.round(m.parallelBase * drillMult * (1 + n.pCores * 2) * n.stack);
    body.dataset.nodeKey = nodeKey(n);

    if (body.dataset.alertKey !== alertKey(n) && !confirmRemoveNodeId) refreshAlert(n);

    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el && el.textContent !== txt) el.textContent = txt; };
    setTxt('liveRate', rateLabel(n));
    if(m.generator||m.boiler)updateGeneration(n,m,r);
    setTxt('liveOrder', orderLabel(n));
    setTxt('liveStatus', machineStatus(n));
    const m5El = document.getElementById('m5StatusBar');
    if (m5El) {
      const m5Txt = m5DetailText(n, r);
      const m5Lbl = m5El.querySelector('.m5-lbl');
      if (m5Lbl && m5Lbl.textContent !== m5Txt.label) m5Lbl.textContent = m5Txt.label;
      const m5Sub = m5El.querySelector('.m5-sub');
      if (m5Sub && m5Sub.textContent !== m5Txt.sub) m5Sub.textContent = m5Txt.sub;
      const advBtn = m5El.querySelector('#openAdvBtn');
      if (advBtn) advBtn.textContent = n.advMask ? '高级 · 已配' : '高级';
    }
    const dot = document.getElementById('liveDot');
    if (dot) {
      const cls = 'dot dot-' + n.status;
      if (dot.className !== cls) dot.className = cls;
    }
    setTxt('liveParallel', `并行 ${n.limit ? Math.min(n.limit, parallelTotal) + '/' : ''}${parallelTotal} (叠放x${n.stack} / 核心${n.pCores}/16) · ${m.steamOnly ? '固定蒸汽型号' : m.perfectOC ? '4/4 无损超频' : '2/4 标准超频'}`);

    const ordBtn = document.getElementById('orderBtn');
    if (ordBtn) ordBtn.disabled = !!(n.oreAuto || n.cpu || !r || !Object.keys(r.out).length);
    const stBtn = document.getElementById('actStackBtn');
    if (stBtn) {
      const held = machStockOf(m.id, n.vTier);
      const want = held > 0 ? `堆叠×${n.stack}·库${held}` : `堆叠 ×${n.stack}`;
      if (stBtn.dataset.stackLabel !== want) {
        stBtn.dataset.stackLabel = want;
        stBtn.innerHTML = `${ic('plus', 11)}${want}`;
      }
    }
    const togBtn = document.getElementById('actToggleBtn');
    if (togBtn) {
      const wantEn = n.en ? '1' : '0';
      if (togBtn.dataset.enState !== wantEn) {
        togBtn.dataset.enState = wantEn;
        togBtn.className = `btn ${n.en ? 'warn' : 'ok'}`;
        togBtn.innerHTML = `${ic(n.en ? 'pause' : 'play', 10)}${n.en ? '暂停' : '启动'}`;
      }
    }
    const plBtn = document.getElementById('patternLockBtn');
    if (plBtn) {
      plBtn.className = `btn ${n.plock ? 'warn' : ''}`;
      plBtn.textContent = n.plock ? '样板锁：仅手选配方（点此解锁）' : '样板锁：全兼容自动（点此锁定）';
    }
    if (n.vTier >= 2 && !isStorageMach(m)) {
      const cap = Math.max(1, n.localEuCap || 0);
      const cur = Math.max(0, n.localEu || 0);
      const pct = Math.min(100, (cur / cap) * 100);
      setTxt('liveBatVal', `${fmtEu(cur)} / ${fmtEu(cap)} EU (${Math.round(pct)}%)`);
      const bf = document.getElementById('liveBatFill');
      if (bf) {
        bf.style.width = `${pct}%`;
        bf.style.background = pct < 20 ? 'var(--err)' : (pct >= 99 ? 'var(--ok)' : '#38bdf8');
      }
      const bc = document.getElementById('liveBatCard');
      if (bc) bc.className = `bat-card${pct < 20 ? ' low' : (pct >= 99 ? ' full' : '')}`;
    }
    setTxt('livePriLabel', `PRIORITY // ${PRI_LABELS[n.pri]}优先级（稀缺资源与电力先供给高优）`);
    body.querySelectorAll('[data-set-pri]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.setPri) === n.pri);
    });
    if (m.kind === 'multi') {
      setTxt('liveModeLabel', `WORK MODE // ${modes[safeMode].name}`);
      setTxt('liveModeDesc', modes[safeMode].desc);
      body.querySelectorAll('[data-set-mode]').forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.setMode) === safeMode);
      });
      setTxt('liveMntLabel', `MAINTENANCE // ${(n.mnt / 10).toFixed(0)}%${n.mnt < 600 ? '（效率略降）' : ''}`);
      const mntFill = document.getElementById('liveMntFill');
      if (mntFill) {
        mntFill.style.width = `${n.mnt / 10}%`;
        mntFill.style.background = n.mnt < 600 ? 'var(--warn)' : 'var(--ok)';
      }
      const mntBtn = document.getElementById('maintainBtn');
      if (mntBtn) mntBtn.className = `btn sm ${n.mnt < 990 ? 'primary' : ''}`;
      const hBtn = document.getElementById('hatchBtn');
      if (hBtn) {
        hBtn.disabled = n.hatch >= 2;
        hBtn.textContent = n.hatch >= 2 ? '仓口已满级' : `升级仓口 Lv.${n.hatch + 1}`;
      }
      setTxt('liveHatchDesc', `当前结构：${HATCH_LABELS[n.hatch] || HATCH_LABELS[0]}（升级材料拆除时返还）`);
      const capEl = document.getElementById('parallelCap');
      if (capEl && capEl.value !== String(n.limit)) capEl.value = String(n.limit);
    }
    setTxt('programBtn', `电路与输入槽 · ${r?.circuit != null ? '电路 ' + r.circuit : '无电路'} · ${r ? r.name : '未设置'}`);

    // Update active recipe card highlight in place without destroying DOM or scrolling!
    body.querySelectorAll('[data-set-rec]').forEach(btn => {
      const rec = catalog.recipeById[btn.dataset.setRec];
      const isCur = rec && rec.idx === n.activeIdx;
      const wasCur = btn.classList.contains('active');
      if (isCur !== wasCur) {
        btn.classList.toggle('active', isCur);
        const titleEl = btn.querySelector('.ef-rec-title');
        if (titleEl) {
          const oldTag = titleEl.querySelector('.ef-run-tag');
          if (isCur && !oldTag) {
            const sp = document.createElement('span');
            sp.className = 'ef-run-tag';
            sp.textContent = '当前进行中 ▸▸▸';
            titleEl.appendChild(sp);
          } else if (!isCur && oldTag) {
            oldTag.remove();
          }
        }
      }
    });
  }

  function rateLabel(n) {
    if(catalog.machines[n.mIdx].id==='fission_reactor'){
      const recipe=catalog.recipes[n.rIdx];
      const fuel=Object.keys(recipe?.in||{})[0];
      const count=fuel?freeStockOf(catalog.itemById[fuel].idx):0;
      const rate=n.cps*(recipe?.in[fuel]||1);
      const left=rate>0?' · 按当前负载约 '+Math.ceil(count/rate)+' 秒':'';
      return fmtEu(n.euFlow)+' EU/t · 可用 '+fmt(count)+' 棒 · '+Number(rate.toFixed(3))+' 棒/秒'+left;
    }
    return `${fmt(n.cps)} 次/秒 · ${fmt(n.euFlow)} EU/t · ${fmt(n.steam)} mB/s`;
  }

  const oreLabels={ore:'矿石研磨',raw:'粗矿研磨',fine:'精磨',process:'矿物处理'};
  function orePanel(n,allowed){
    const stages=Object.keys(oreLabels).filter(k=>allowed.some(r=>r.oreStage===k));
    let stage=stages.includes(n.oreStage)?n.oreStage:stages[0];
    let feeds=[];
    const blocked=new Set(n.pullBlock);
    openSheet('矿物处理 · #'+n.id,'ore');
    const body=document.getElementById('sheetBody');
    body.innerHTML=`<div class="card">
      <label><input type="checkbox" id="oreOn" ${n.oreAuto?'checked':''}> 自动轮换矿物配方</label>
      <div class="sub">在线每 10 tick（0.5 秒）轮换有料的矿物，缺水或产物满仓会跳过。相同原料优先使用手选配方。手动切换配方会退出自动模式。</div>
      <label>每种矿物保底量 <input type="number" id="oreKeep" min="0" max="100000000" step="1" style="width:8em" value="${n.oreKeep}"></label>
      <div class="sub">显示可拉取库存，不含锁定缓存。保底仅限本机，不含水。黑名单仅对本机自动拉取生效。接入 ME 或绑定库存订单前需先关闭轮换。</div>
      </div>
      <div id="oreStages" class="filter-strip"></div>
      <div class="sub" id="oreHint"></div>
      <div class="grid-2"><button id="allowFeeds" class="btn">全部允许</button><button id="blockFeeds" class="btn">全部禁用</button></div>
      <div class="grid-2" id="feedList"></div>
      <div class="grid-2"><button id="oreBack" class="btn">返回</button><button id="oreApply" class="btn primary">应用</button></div>`;
    const el=id=>body.querySelector('#'+id);
    function refresh(){
      feeds=[...new Set(allowed.filter(r=>r.oreStage===stage).map(r=>r.oreFeed))];
      el('oreStages').innerHTML=stages.map(k=>`<button class="chip ${stage===k?'active':''}" data-stage="${k}">${oreLabels[k]}</button>`).join('');
      el('oreStages').querySelectorAll('[data-stage]').forEach(b=>b.onclick=()=>{
        stage=b.dataset.stage;el('oreOn').checked=true;refresh();
      });
      el('oreHint').textContent=({ore:'1 矿石 → 4 粉碎矿 · 采集时间为粗矿的 2 倍',raw:'1 粗矿 → 2 粉碎矿。原料供应站电路 21 供铁铜锡，22 供金镍。',fine:'仅拉取洗净矿或离心矿 → 金属粉',process:'仅处理下方列出的矿物，辅助原料按配方消耗。'})[stage];
      el('feedList').innerHTML=feeds.map(k=>{
        const it=catalog.itemById[k],deny=blocked.has(k);
        return `<button class="btn ${deny?'danger':''}" style="height:auto;min-height:46px;white-space:normal" data-feed="${k}" aria-pressed="${deny}">
          <img class="item-icon sm" src="${GTSprites.getItemIconUrl(it,catalog.tiers[it.tier]?.color)}">
          <span>${esc(it.name)} × <b data-ore-stock="${it.idx}">${fmt(freeStockOf(it.idx))}</b><br>${deny?'禁止拉取':'允许拉取'}</span></button>`;
      }).join('');
      el('feedList').querySelectorAll('[data-feed]').forEach(b=>b.onclick=()=>{
        const k=b.dataset.feed;blocked.has(k)?blocked.delete(k):blocked.add(k);refresh();
      });
      el('oreApply').textContent='应用 · 允许 '+(feeds.filter(k=>!blocked.has(k)).length)+'/'+feeds.length;
    }
    el('allowFeeds').onclick=()=>{feeds.forEach(k=>blocked.delete(k));refresh();};
    el('blockFeeds').onclick=()=>{feeds.forEach(k=>blocked.add(k));refresh();};
    el('oreBack').onclick=()=>openNodeSheet(n.id);
    el('oreApply').onclick=()=>{
      const keep=el('oreKeep').valueAsNumber;
      if(!Number.isSafeInteger(keep)||keep<0||keep>100000000)return toast('保底量请输入 0 到 1 亿之间的整数','err');
      const res=bridgeCall('craft','ore',JSON.stringify({stage,keep,enabled:el('oreOn').checked,blocked:[...blocked]}),n.id);
      toast(res.msg,res.ok?'ok':'err');
      if(res.ok){pollSnapshot();openNodeSheet(n.id);}
    };
    refresh();
  }

  function openNodeSheet(nodeId) {
    selectedNodeId = nodeId;
    confirmRemoveNodeId = null;
    const n = nodesById.get(nodeId);
    if (!n) return;
    const m = catalog.machines[n.mIdx];
    openSheet(`${displayMachineName(m, n.vTier)}  #${n.id}`, 'node');
    renderNodeSheet(nodeId, true);
  }

  function alertKey(n) {
    return [n.status,n.bItem].join('/');
  }

  function refreshAlert(n) {
    const body = document.getElementById('liveAlert');
    document.getElementById('sheetBody').dataset.alertKey = alertKey(n);
    let alertHtml = '';
    if (n.status === 2 && n.bItem >= 0) {
      const bi = catalog.items[n.bItem];
      alertHtml = `<div class="card alert-err">
        <div class="card-row">
          <span style="color:var(--err);font-weight:700;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">${ic('warn', 12)} 缺料停滞: ${esc(bi.name)} (${esc(bi.formula)})</span>
          <button data-jump-item="${bi.id}" class="btn sm danger">查上游</button>
        </div>
      </div>`;
    } else if (n.status === 3 && n.bItem >= 0) {
      const bi = catalog.items[n.bItem];
      alertHtml = `<div class="card alert-warn">
        <div class="card-row">
          <span style="color:var(--warn);font-weight:700;font-size:11.5px;display:inline-flex;align-items:center;gap:5px;">${ic('warn', 12)} 副产满仓: ${esc(bi.name)}</span>
          <button data-void-item="${bi.id}" class="btn sm warn">开溢流阀</button>
        </div>
      </div>`;
    } else if (n.status === 4) {
      alertHtml = `<div class="card alert-warn" style="font-size:11.5px;color:var(--warn);flex-direction:row;align-items:center;gap:6px;">
        ${ic('warn', 12)} <span>供电/蒸汽不足，当前按比例降频运行</span>
      </div>`;
    } else if (n.status === 5) {
      alertHtml = `<div class="card alert-err">
        <div class="card-row">
          <span style="color:var(--err);font-size:11.5px;font-weight:700;display:inline-flex;align-items:center;gap:5px;">${ic('warn', 12)} 工业高炉线圈温度不足</span>
          <button id="goCoilBtn" class="btn sm danger">升级线圈</button>
        </div>
      </div>`;
    }

    body.innerHTML = alertHtml;
    const gcb = document.getElementById('goCoilBtn');
    if (gcb) gcb.onclick = () => { closeSheet(); switchTab('special'); };

    body.querySelectorAll('[data-void-item]').forEach(b => b.onclick = () => {
      const res = bridgeCall('toggleVoid', b.dataset.voidItem);
      toast(res.msg, 'warn');
      pollSnapshot();
    });
    body.querySelectorAll('[data-jump-item]').forEach(b => b.onclick = () => openItemSheet(b.dataset.jumpItem));
  }

  function updateGeneration(n,m,r) {
    const panel=document.getElementById('genPanel');
    if(!panel)return;
    const show=(id,v)=>{
      const el=panel.querySelector('#'+id);
      if(el && el.textContent!==v)el.textContent=v;
    };
    const out=Math.max(0,m.boiler?n.steam:n.euFlow);
    const format=m.boiler?fmt:fmtEu;
    const load=n.rated>0?Math.min(100,out/n.rated*100):0;
    show('genOutput',format(out));
    show('genRated',n.rated?format(n.rated):'—');
    show('genLoad',n.rated?Number(load.toFixed(1))+'%':'—');
    panel.style.setProperty('--load',load+'%');
    let remaining=Infinity;
    for(const [id,q] of Object.entries(r?.in||{})){
      const it=catalog.itemById[id], stock=freeStockOf(it.idx), rate=q*n.cps;
      show('fuel'+it.idx,fmtAeQty(it,stock));
      show('burn'+it.idx,rate>0?(it.fluid?fmtQtyMb(it,rate):Number(rate.toPrecision(3)))+'/秒':'—');
      if(rate>0)remaining=Math.min(remaining,stock/rate);
    }
    show('genTime',Number.isFinite(remaining)?fmtDur(remaining):'—');
  }

  function mountGeneration(body,n,m,r,allowed){
    const card=body.firstElementChild, head=card.firstElementChild;
    const panel=document.createElement('section');
    panel.id='genPanel';
    panel.className='gen-panel'+(m.boiler?' gen-steam':'');
    const inputs=Object.keys(r?.in||{}), outputs=Object.entries(r?.out||{}).filter(([id])=>id!=='steam');
    panel.innerHTML=`
      <div class="gen-line"><strong>${m.boiler?'STEAM / 蒸汽供应':'POWER / 并网发电'}</strong><span id="genStatus"></span></div>
      <div class="gen-line gen-meter"><div><b id="genOutput"></b> ${m.boiler?'mB/s':'EU/t'}</div>
        <div>额定 <b id="genRated"></b><br>负载 <b id="genLoad"></b></div></div>
      <div class="gen-track"></div>
      <div class="gen-line"><span>${esc(r?.name||'未选配方')}</span>${inputs.length?'<span>本机续航 <b id="genTime"></b></span>':''}</div>
      ${inputs.length?'<div class="gen-feed"><span>原料</span><span>可用库存</span><span>实时消耗</span></div>':r?'光能输入 · 无需燃料':''}
      ${inputs.map(id=>{
        const it=catalog.itemById[id];
        return `<div class="gen-feed"><b>${esc(it.name)}</b><span id="fuel${it.idx}"></span><span id="burn${it.idx}"></span></div>`;
      }).join('')}
      ${outputs.length?'<div class="gen-co">每轮联产 · '+outputs.map(([id,q])=>esc(catalog.itemById[id].name)+' ×'+fmt(q)).join(' / ')+'</div>':''}`;
    panel.querySelector('#genStatus').append(head.querySelector('#liveDot'),head.querySelector('#liveStatus'));
    panel.querySelector('.gen-meter>div').prepend(head.querySelector('img'));
    head.classList.add('hidden');
    card.prepend(panel);
    const strip=document.createElement('div');
    strip.className='gen-line gen-info';
    strip.append(head.querySelector('.tier-chip'),head.querySelector('#liveParallel'));
    panel.after(strip);
    const cpu=card.querySelector('#linkCpu').parentElement;
    cpu.classList.add('hidden');
    cpu.nextElementSibling.classList.add('hidden');
    body.querySelector('#programBtn').classList.add('hidden');
    const mode=card.querySelector('#liveModeLabel')?.closest('.mode-wrap');
    if(m.id==='fission_reactor')panel.after(mode);
    else mode?.classList.add('hidden');
    card.querySelectorAll('.mnt-row,#liveHatchDesc').forEach(el=>el.classList.add('hidden'));
    const grid=document.createElement('button');
    grid.className='btn primary';
    grid.textContent='电网监视终端';
    grid.onclick=()=>openPowerSheet();
    const order=card.querySelector('#orderBtn');
    order.before(grid);
    order.classList.add('hidden');
    const advBtn=document.createElement('button');
    advBtn.className='btn';
    advBtn.textContent=n.advMask?'燃料/高级 · 已配':'燃料切换 / 高级';
    advBtn.onclick=()=>openNodeAdvSheet(n.id);
    grid.after(advBtn);
    if(outputs.length || m.boiler){
      order.className='btn sm';
      strip.after(order,head.querySelector('#liveOrder'));
      order.textContent=m.boiler?'蒸汽库存订单':'联产库存订单';
    }
    strip.before(body.querySelector('#liveAlert'));
    const options=body.querySelectorAll('[data-set-rec]');
    if(options.length){
      const label=options[0].previousElementSibling;
      label.classList.add('hidden');
      const fuels=document.createElement('div');
      fuels.className='gen-options';
      fuels.append(...options);
      if(allowed.length>1)strip.before(fuels);
    }
    updateGeneration(n,m,r);
  }

  function renderNodeSheet(nodeId, resetScroll = false) {
    const n = nodesById.get(nodeId);
    if (!n) { closeSheet(); return; }
    const m = catalog.machines[n.mIdx];
    const r = n.rIdx >= 0 ? catalog.recipes[n.rIdx] : null;
    const tObj = catalog.tiers[Math.min(n.vTier, catalog.tiers.length - 1)];
    const thumb = GTSprites.getMachineThumbUrl(m, tObj.color);
    const modes = modesFor(m);
    const safeMode = Math.max(0, Math.min(modes.length - 1, Number(n.mode) || 0));
    const bodyElPrev = document.getElementById('sheetBody');
    const prevScrollTop = resetScroll ? 0 : (bodyElPrev ? bodyElPrev.scrollTop : 0);

    document.getElementById('sheetTitle').textContent = `${m.name} #${n.id}`;
    const replacers = catalog.machines.filter(cand => cand.replaces === m.id);

    const repHtml = replacers.map(rep => {
      const repCost = Object.fromEntries(Object.entries(rep.cost).map(([id,qty])=>[id,qty*n.stack]));
      const repOk = canAffordMap(repCost);
      return `<div class="card accent-panel">
        <div class="card-row">
          <div style="min-width:0;">
            <div class="micro-code mono" style="color:var(--accent-ink);">UPGRADE // ${rep.mod}</div>
            <div style="font-size:12.5px;font-weight:800;color:var(--fg);">原地替换为 ${esc(rep.name)} (${rep.w}x${rep.h})</div>
            <div class="sub">${esc(rep.desc)}</div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0;">
            ${repOk ? '' : `<button data-craft-rep="${rep.id}" class="btn sm btn-ae-miss">AE 补料</button>`}
            <button data-replace-to="${rep.id}" class="btn primary">替换</button>
          </div>
        </div>
        <div class="io-pills">${renderCostPills(repCost)}</div>
      </div>`;
    }).join('');

    const effTier = effectiveTierOf(n, m);
    const allowed = catalog.recipes.filter(rec => rec.machines.includes(m.id) && supports(rec, effTier));
    allowed.sort((a,b)=>Number(b.idx===n.rIdx)-Number(a.idx===n.rIdx));
    const recHtml = allowed.map(rec => {
      const cur = rec.idx === n.activeIdx;
      if(m.generator||m.boiler)return `<button data-set-rec="${rec.id}" class="mode-btn ${cur?'active':''}">${esc(rec.name)}<small>${m.boiler?fmt(rec.out.steam/rec.dur)+' mB/s':fmtEu(-rec.eu)+' EU/t'} · 基础</small></button>`;
      const rt = catalog.tiers[Math.min(rec.tier, catalog.tiers.length - 1)];
      const baseSec = fmt(rec.eu<0 || rec.steam<0 ? rec.dur : Math.min(rec.dur,Math.sqrt(2*rec.dur)));
      const inIcons = Object.entries(rec.in).map(([id, q]) => {
        const it = catalog.itemById[id];
        return `<span class="rc-slot"><img src="${GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color)}" alt=""><b>${fmt(q)}</b></span>`;
      }).join('') || '<span class="rc-slot empty">—</span>';
      const outIcons = Object.entries(rec.out).map(([id, q]) => {
        const it = catalog.itemById[id];
        const ct = chanceText(rec, id, n.mode);
        return `<span class="rc-slot ${ct?'chance':'out'}"><img src="${GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color)}" alt=""><b>${fmt(q)}</b>${ct?`<em>${ct.replace(/[ ()]/g,'')}</em>`:''}</span>`;
      }).join('') || `<span class="rc-slot out"><b>${rec.eu<0?'+'+fmt(-rec.eu)+'EU':'蒸汽'}</b></span>`;
      return `<button data-set-rec="${rec.id}" class="rec-btn ef-rec ${cur ? 'active' : ''}">
        <div class="card-row">
          <span class="ef-rec-title">${rec.circuit!=null?`<span class="tag mono">C${rec.circuit}</span> `:''}${esc(rec.name)}${cur?' <span class="ef-run-tag">当前进行中 ▸▸▸</span>':''}</span>
          <span class="tier-chip" style="color:${rt.color};">${n.vTier < 2 && rec.steam > 0 ? '蒸汽 ' + rec.steam + ' mB/s' : rt.code}${rec.eu > 0 && !(n.vTier < 2 && rec.steam > 0) ? ' · ' + fmt(rec.eu) + 'EU/t' : ''}</span>
        </div>
        <div class="ef-rec-flow">
          <div class="ef-rec-slots">${inIcons}</div>
          <div class="ef-rec-mid mono tnum"><span>▸▸▸</span><small>${baseSec}s</small></div>
          <div class="ef-rec-slots">${outIcons}</div>
        </div>
        ${rec.sourceMap || rec.outChance || rec.die ? `<div class="sub tnum">${rec.sourceMap?'2.9.2 · ':''}${rec.outChance?'概率副产 · ':''}${rec.die?esc(rec.die):''}</div>`:''}
      </button>`;
    }).join('');

    const next=catalog.tiers[n.vTier+1];
    const canUpgrade=next && !m.steamOnly && n.vTier<m.maxTier;
    const drillMult = m.id === 'ore_drill' ? oreDrillTierMult(effectiveTierOf(n, m)) : 1;
    const parallelTotal = Math.round(m.parallelBase * drillMult * (1 + n.pCores * 2) * n.stack);
    const body = document.getElementById('sheetBody');
    body.dataset.nodeKey = nodeKey(n);
    body.dataset.nodeStructKey = nodeStructKey(n);
    body.innerHTML = `
      <div class="card">
        <div class="card-row" style="align-items:flex-start;">
          <img class="machine-thumb" src="${thumb}" alt="" />
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;">
              <span id="liveDot" class="dot dot-${n.status}"></span>
              <span id="liveStatus" class="card-title" style="font-size:13px;">${machineStatus(n)}</span>
              <span class="tier-chip" style="color:${tObj.color};">${effTier > n.vTier ? `${tObj.code}→${catalog.tiers[effTier]?.code} (4A)` : tObj.code}</span>
              ${n.ws ? '<span class="tag active mono">WS +15%</span>' : ''}
            </div>
            <div class="sub tnum" id="liveParallel" style="margin-top:3px;">
              并行 ${n.limit?Math.min(n.limit,parallelTotal)+"/":""}${parallelTotal} (叠放x${n.stack} / 核心${n.pCores}/16) · ${m.steamOnly?'固定蒸汽型号':m.perfectOC ? '4/4 无损超频' : '2/4 标准超频'}
            </div>
            <div class="sub tnum" id="liveRate">${rateLabel(n)}</div>
            <div class="sub" id="liveOrder">${esc(orderLabel(n))}</div>
          </div>
        </div>
        <div class="card-divider"></div>
        <div class="grid-3">
          <button id="orderBtn" class="btn primary" ${n.oreAuto || n.cpu || !r || !Object.keys(r.out).length?'disabled':''}>库存订单</button>
          <button id="actCoreBtn" class="btn">${ic('plus', 11)}并行核心</button>
          <button id="actStackBtn" class="btn" data-stack-label="">${ic('plus', 11)}${machStockOf(m.id, n.vTier) > 0 ? `堆叠×${n.stack}·库${machStockOf(m.id, n.vTier)}` : `堆叠 ×${n.stack}`}</button>
          <button id="actCloneBtn" class="btn">${ic('copy', 11)}克隆</button>
          <button id="actMoveBtn" class="btn">${ic('move', 11)}搬迁</button>
          <button id="actToggleBtn" class="btn ${n.en ? 'warn' : 'ok'}" data-en-state="${n.en ? '1' : '0'}">${ic(n.en ? 'pause' : 'play', 10)}${n.en ? '暂停' : '启动'}</button>
        </div>
        <div class="grid-2">
          <button id="linkCpu" class="btn ${n.cpu?'ok':''}" ${allowed.some(x=>!(x.eu<0||x.steam<0))?'':'disabled'}>${n.cpu?'断开 ME':'接入 ME 合成'}</button>
          <button id="cpuJobs" class="btn">合成终端</button>
        </div>
        <div class="m5-status-bar" id="m5StatusBar">
          <span class="m5-lbl">${esc(m5DetailText(n, r).label)}</span>
          <span class="sub m5-sub" style="flex:1;min-width:120px;">${esc(m5DetailText(n, r).sub)}</span>
          <button type="button" id="openAdvBtn" class="btn sm ${n.advMask ? 'primary' : ''}">${n.advMask ? '高级 · 已配' : '高级'}</button>
        </div>
        ${n.cpu?`<button id="patternLockBtn" class="btn ${n.plock?'warn':''}">${n.plock?'样板锁：仅手选配方（点此解锁）':'样板锁：全兼容自动（点此锁定）'}</button>`:''}
        <div class="sub">${n.vTier<2?'全厂蒸汽分配':(n.vTier>=11?'UEV+ 无线能源仓直连':(n.vTier>=7?`激光靶仓 (${LASER_AMPS[n.vTier]||'1024A'}) + 电容缓冲`:(n.vTier>=5?'AE2 能源 P2P + 电容缓冲':'分层电网 · 电容缓冲')))} · ${n.cpu?(n.plock?'仅提供当前手选样板':'下单时自动换配方，手选优先'):'接入后仅按 ME 任务生产'}</div>
        <div class="mode-wrap">
          <div class="micro-code mono" id="livePriLabel">PRIORITY // ${PRI_LABELS[n.pri]}优先级（稀缺资源与电力先供给高优）</div>
          <div class="pri-bar" role="group" aria-label="供电抢料优先级">
            ${PRI_LABELS.map((lbl, idx) => `<button data-set-pri="${idx}" class="mode-btn ${n.pri===idx?'active':''}">${lbl}</button>`).join('')}
          </div>
        </div>
        ${m.kind==='multi'?`
          <div class="mode-wrap">
            <div class="micro-code mono" id="liveModeLabel">WORK MODE // ${modes[safeMode].name}</div>
            <div class="mode-bar" style="grid-template-columns:repeat(${modes.length},1fr)" role="group" aria-label="多方块工作模式">
              ${modes.map((mm, idx) => `<button data-set-mode="${idx}" class="mode-btn ${safeMode===idx?'active':''}">${mm.name}</button>`).join('')}
            </div>
            <div class="sub tnum" id="liveModeDesc">${modes[safeMode].desc}</div>
          </div>
          <div class="card-row mnt-row">
            <div style="flex:1;min-width:0;">
              <div class="micro-code mono" id="liveMntLabel">MAINTENANCE // ${(n.mnt/10).toFixed(0)}%${n.mnt<600?'（效率略降）':''}</div>
              <div class="bar-track" style="height:4px;margin-top:3px;"><div id="liveMntFill" class="bar-fill" style="width:${n.mnt/10}%;background:${n.mnt<600?'var(--warn)':'var(--ok)'};"></div></div>
            </div>
            <button id="maintainBtn" class="btn sm ${n.mnt<990?'primary':''}">检修</button>
            <button id="hatchBtn" class="btn sm" ${n.hatch>=2?'disabled':''}>${n.hatch>=2?'仓口已满级':`升级仓口 Lv.${n.hatch+1}`}</button>
          </div>
          <div class="sub" id="liveHatchDesc">当前结构：${HATCH_LABELS[n.hatch] || HATCH_LABELS[0]}（升级材料拆除时返还）</div>
          <select id="parallelCap" class="search-input" aria-label="并行上限">${[0,1,4,16].map(v=>`<option value="${v}" ${n.limit===v?'selected':''}>并行上限 · ${v||'全部'}${v?' 路':''}</option>`).join('')}</select>`:''}
        ${m.kind === 'multi' && n.vTier >= 2 && !isStorageMach(m) ? (() => {
          const tCode = catalog.tiers[n.vTier]?.code || '';
          const hId = n.vTier >= 11 ? powerPort(m,wirelessHatchIdForTier(n.vTier)) : powerPort(m,energyHatchIdForTier(n.vTier));
          const hIt = catalog.itemById[hId];
          const needDual = Math.max(1, n.stack || 1);
          const haveH = hIt ? stockOf(hIt.idx) : 0;
          const canDual = haveH >= needDual;
          const nextTierObj = catalog.tiers[n.vTier + 1];
          const gridModeDesc = m.generator
            ? (n.vTier>=11?'无线动力仓直连电网':tCode+' 动力仓输出'+(n.vTier>=7 && (n.vTier>m.minTier || Object.keys(m.cost).some(k=>k.startsWith('hatch_source')))?' · 激光源仓':''))
            : n.vTier >= 11
            ? `无线能源仓直连（${tCode} 无限传电，无需双仓升压）`
            : (n.vTier >= 7 ? `激光靶仓 ${LASER_AMPS[n.vTier] || '1024A'} + ${tCode} 能源仓`
              : (n.vTier >= 5 ? `AE2 能源 P2P + ${tCode} 能源仓` : `${tCode} 常规能源仓`));
          const showDualBtn = n.vTier < 11 && n.vTier < m.maxTier && !n.dualHatch;
          return `<div class="bat-card${n.dualHatch ? ' full' : ''}" id="liveDualCard">
            <div class="card-row">
              <span class="micro-code mono">${m.generator?'DYNAMO // 动力仓':'POWER HATCH // 能源仓'}</span>
              <span class="mono tnum" style="font-size:10.5px;font-weight:800;color:${n.dualHatch || n.vTier >= 11 ? 'var(--ok)' : 'var(--fg)'};">${n.vTier >= 11 ? 'WIRELESS' : (n.dualHatch ? `双仓 4A → ${nextTierObj?.code || ''}` : '单仓 2A')}</span>
            </div>
            <div class="sub">${gridModeDesc}${n.dualHatch ? ` · 已开启双仓升压（${n.dualHatch === 1 ? '造价内置' : '后装拆机/升压可退'}）` : ''}</div>
            ${showDualBtn ? `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span class="sub tnum" style="flex:1;min-width:140px;">加装 ${esc(hIt ? hIt.name : hId)} ×${needDual}（现有 ${fmt(haveH)}）→ 等效 ${nextTierObj?.code || ''}</span>
              ${!canDual ? '<button type="button" id="dualAeBtn" class="btn sm btn-ae-miss">AE 补仓</button>' : ''}
              <button type="button" id="dualUpBtn" class="btn sm ${canDual ? 'primary' : ''}" ${canDual ? '' : 'disabled'}>加装双仓 (4A)</button>
            </div>` : ''}
          </div>`;
        })() : ''}
        ${n.vTier >= 2 ? (() => {
          const isStor = isStorageMach(m);
          const batId = batteryItemForTier(n.vTier);
          const batIt = catalog.itemById[batId];
          const nextLvl = (n.batLvl || 0) + 1;
          const need = nextLvl <= 4 ? BAT_UPGRADE_STEP[nextLvl] : 0;
          const haveBat = batIt ? stockOf(batIt.idx) : 0;
          const canBatUp = need > 0 && haveBat >= need;
          const cap = Math.max(0, n.localEuCap || 0);
          const cur = Math.max(0, n.localEu || 0);
          const pct = cap > 0 ? Math.min(100, (cur / cap) * 100) : 0;
          const lbl = isStor ? (STOR_SLOT_LABELS[n.batLvl || 0] || '') : (BAT_SLOT_LABELS[n.batLvl || 0] || '');
          return `<div class="bat-card${!isStor && pct < 20 ? ' low' : (!isStor && pct >= 99 ? ' full' : '')}" id="liveBatCard">
            <div class="card-row">
              <span class="micro-code mono">${isStor ? 'STORAGE BANK // 公共电容核心' : 'LOCAL BATTERY // 节点电池箱缓存'}</span>
              <span class="mono tnum" style="font-size:11px;font-weight:800;" id="liveBatVal">${isStor ? lbl : `${fmtEu(cur)} / ${fmtEu(cap)} EU (${Math.round(pct)}%)`}</span>
            </div>
            ${isStor ? `<div class="sub">当前已并入全厂公共储能库，升级槽位可大幅提升电容库容量（拆机返还全部电池）。</div>`
              : `<div class="bar-track" style="height:5px;"><div id="liveBatFill" class="bar-fill" style="width:${pct}%;background:${pct < 20 ? 'var(--err)' : (pct >= 99 ? 'var(--ok)' : '#38bdf8')};"></div></div>
                 <div class="sub">当前：${lbl} · 断电/断燃料时自动放电维持本机满速（拆机返还全部电池）</div>`}
            ${need > 0 ? `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span class="sub tnum" style="flex:1;min-width:140px;">升级需 ${esc(batIt ? batIt.name : batId)} ×${need}（现有 ${fmt(haveBat)}）</span>
              ${!canBatUp ? `<button type="button" id="batAeBtn" class="btn sm btn-ae-miss">AE 补电池</button>` : ''}
              <button type="button" id="batUpBtn" class="btn sm ${canBatUp ? 'primary' : ''}" ${canBatUp ? '' : 'disabled'}>升级电池箱</button>
            </div>` : '<div class="sub" style="color:var(--ok);font-weight:700;">已升至最高 16 槽缓存</div>'}
          </div>`;
        })() : ''}
        ${canUpgrade?(() => {
          const upMap = Object.fromEntries(Object.entries(upgradeCostMap(m, n.vTier + 1)).map(([k, v]) => [k, v * n.stack]));
          const upOk = snap.tier > n.vTier && canAffordMap(upMap);
          const upCanCraft = !canAffordMap(upMap);
          return `<div class="card" style="padding:7px 9px;gap:5px;">
            <div class="micro-code mono">UPGRADE TO ${next.code}（替换返还原阶部件）</div>
            <div class="io-pills">${renderCostPills(upMap)}</div>
            <div style="display:flex;gap:6px;">
              ${upCanCraft ? '<button id="craftUpgradeMiss" class="btn sm btn-ae-miss" style="flex:1;">AE 补料</button>' : ''}
              <button id="raiseTier" class="btn sm ${upOk ? 'primary' : ''}" style="flex:1;" ${snap.tier<=n.vTier?'disabled':''}>升至 ${next.code}</button>
            </div>
          </div>`;
        })():''}
        ${confirmRemoveNodeId === n.id
          ? `<div class="card alert-err" style="padding:8px 10px;gap:6px;">
              <div style="font-size:11.5px;font-weight:700;color:var(--err);">确认回收 ${esc(m.name)} (#${n.id}) ×${n.stack} 至独立机器库存？（不占 ME）</div>
              <div class="grid-2">
                <button id="cancelRemoveBtn" class="btn sm">取消</button>
                <button id="confirmRemoveBtn" class="btn sm danger">确认回收</button>
              </div>
            </div>`
          : (n.stack > 1
            ? `<div class="grid-2">
                <button id="actUnstackOneBtn" class="btn">拆出 1 台至库存</button>
                <button id="actRemoveBtn" class="btn danger">整格回收 (×${n.stack})</button>
              </div>`
            : `<button id="actRemoveBtn" class="btn danger" style="width:100%;">拆除回收至机器库存（无损可重放）</button>`)}
      </div>
      ${allowed.some(x=>x.oreFeed)?`<button class="btn ${n.oreAuto?'ok':''}" id="oreMode">矿物处理 · ${n.oreAuto?oreLabels[n.oreStage]:'手动'} · 拉取黑名单 ${n.pullBlock.length}</button>`:''}
      <button class="btn primary" id="programBtn">电路与输入槽 · ${r?.circuit != null ? '电路 '+r.circuit : '无电路'} · ${r ? esc(r.name) : '未设置'}</button>
      <div id="liveAlert"></div>
      ${repHtml}
      <div class="micro-code mono" style="padding-top:4px;">RECIPES // ${allowed.length} AVAILABLE</div>
      ${allowed.length>8?'<input type="search" id="findRecipe" class="search-input" placeholder="筛选配方、原料、产物或电路编号">':''}
      ${recHtml}
    `;

    if(m.generator||m.boiler)mountGeneration(body,n,m,r,allowed);
    refreshAlert(n);
    if (resetScroll) {
      body.scrollTop = 0;
    } else {
      body.scrollTop = prevScrollTop;
    }
    const change=(action,value='')=>{
      const res=bridgeCall('craft',action,value,n.id);
      if(!res)return toast('操作失败，请重试','err');
      toast(res.msg || '请使用 Android 版',res.ok?'ok':'err');
      if(res.ok) pollSnapshot();
    };
    const cap=body.querySelector('#parallelCap');
    if(cap)cap.onchange=()=>change('parallel',cap.value);
    body.querySelectorAll('[data-set-mode]').forEach(btn=>{
      btn.onclick=()=>change('mode',btn.dataset.setMode);
    });
    body.querySelectorAll('[data-set-pri]').forEach(btn=>{
      btn.onclick=()=>change('priority',btn.dataset.setPri);
    });
    const mntBtn=body.querySelector('#maintainBtn');
    if(mntBtn)mntBtn.onclick=()=>change('maintain');
    const hBtn=body.querySelector('#hatchBtn');
    if(hBtn)hBtn.onclick=()=>change('hatch');
    const plBtn=body.querySelector('#patternLockBtn');
    if(plBtn)plBtn.onclick=()=>change('pattern',n.plock?'0':'1');
    if(n.oreAuto)body.querySelector('#linkCpu').disabled=true;
    body.querySelector('#linkCpu').onclick=()=>change('link');
    body.querySelector('#cpuJobs').onclick=()=>terminal();
    const openAdvBtn = body.querySelector('#openAdvBtn');
    if (openAdvBtn) openAdvBtn.onclick = () => openNodeAdvSheet(n.id);
    const dualUpBtn = body.querySelector('#dualUpBtn');
    if (dualUpBtn) dualUpBtn.onclick = () => change('dualhatch');
    const dualAeBtn = body.querySelector('#dualAeBtn');
    if (dualAeBtn) dualAeBtn.onclick = () => {
      const hId = powerPort(m,energyHatchIdForTier(n.vTier));
      openMissingCraftSheet({ [hId]: Math.max(1, n.stack || 1) }, `双仓升压 · ${m.name}`, null);
    };
    const batUpBtn = body.querySelector('#batUpBtn');
    if (batUpBtn) batUpBtn.onclick = () => change('battery');
    const batAeBtn = body.querySelector('#batAeBtn');
    if (batAeBtn) batAeBtn.onclick = () => {
      const batId = batteryItemForTier(n.vTier);
      const need = BAT_UPGRADE_STEP[Math.min(4, (n.batLvl || 0) + 1)];
      openMissingCraftSheet({ [batId]: need }, `电池箱升级 · ${m.name}`, null);
    };
    const raise=body.querySelector('#raiseTier');
    if(raise)raise.onclick=()=>{
      raise.textContent='再次点击确认升压至 '+next.code;
      raise.onclick=()=>change('upgrade');
    };
    const oreButton=body.querySelector('#oreMode');
    if(oreButton)oreButton.onclick=()=>orePanel(n,allowed);
    document.getElementById('programBtn').onclick = () => openProgram(n,allowed,r);
    document.getElementById('orderBtn').onclick = () => {
      const latest=nodesById.get(n.id);
      openSheet('绑定 ME 库存订单','order');
      body.innerHTML = `<div class="card">
        <div class="sub">一次性订单只计算本机新增产量，完成后停机。常备库存按 ME 余量自动补货。新订单覆盖旧订单，切换配方解除绑定。</div>
        <select class="search-input" id="orderItem">${Object.keys(r.out).map(id=>{
          const it=catalog.itemById[id];
          return `<option value="${id}" ${it.idx===n.order?'selected':''}>${esc(it.name)} · 现有 ${fmt(stockOf(it.idx))}</option>`;
        }).join('')}</select>
        <input class="search-input" id="orderQty" type="number" inputmode="numeric" min="1" value="${Math.ceil(latest.target)||64}" aria-label="订单数量或目标库存">
        <button class="btn primary" id="batchOrder">下单 · 仅生产本次数量</button>
        <button class="btn" id="bindOrder">常备 · 自动补至目标库存</button>
        <button class="btn" id="unbindOrder">恢复连续生产</button>
        <button class="btn" id="backNode">返回机器</button></div>`;
      const submit = (clear,batch=false) => {
        const qty = Number(body.querySelector('#orderQty').value);
        if (!clear && (!Number.isSafeInteger(qty) || qty < 1)) return toast('请填写正整数','err');
        const res = bridgeCall('setOrder',n.id,body.querySelector('#orderItem').value,clear ? 0 : qty,batch);
        toast(res.msg,res.ok?'ok':'err');
        if (res.ok) { pollSnapshot(); openNodeSheet(n.id); }
      };
      body.querySelector('#batchOrder').onclick = () => submit(false,true);
      body.querySelector('#bindOrder').onclick = () => submit(false);
      body.querySelector('#unbindOrder').onclick = () => submit(true);
      body.querySelector('#backNode').onclick = () => openNodeSheet(n.id);
    };
    document.getElementById('actCoreBtn').onclick = () => { const res = bridgeCall('addCore', n.id); toast(res.msg, res.ok ? 'accent' : 'err'); if (res.ok) { haptic(10); pollSnapshot(); } };
    document.getElementById('actStackBtn').onclick = () => openStackSheet(n.id);
    document.getElementById('actToggleBtn').onclick = () => { const res = bridgeCall('toggleNode', n.id); toast(res.msg); pollSnapshot(); };
    document.getElementById('actCloneBtn').onclick = () => {
      preview = null;
      brushTier = n.vTier;
      brushMachineId = m.id;
      brushRecipeId = r ? r.id : null;
      movingNodeId = null;
      closeSheet();
      syncBrushBanner();
      toast(`已载入 ${m.name} 蓝图`, 'accent');
    };
    document.getElementById('actMoveBtn').onclick = () => {
      preview = null;
      movingNodeId = n.id;
      brushMachineId = null;
      closeSheet();
      syncBrushBanner();
      toast('选择位置，再确认搬迁', 'accent');
    };
    const unstackOneBtn = document.getElementById('actUnstackOneBtn');
    if (unstackOneBtn) unstackOneBtn.onclick = () => {
      const res = bridgeCall('unstackNode', n.id, 1);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) { haptic(10); pollSnapshot(); }
    };
    const remBtn = document.getElementById('actRemoveBtn');
    if (remBtn) remBtn.onclick = () => {
      confirmRemoveNodeId = n.id;
      renderNodeSheet(n.id);
    };
    const cancelRemBtn = document.getElementById('cancelRemoveBtn');
    if (cancelRemBtn) cancelRemBtn.onclick = () => {
      confirmRemoveNodeId = null;
      renderNodeSheet(n.id);
    };
    const confirmRemBtn = document.getElementById('confirmRemoveBtn');
    if (confirmRemBtn) confirmRemBtn.onclick = () => {
      confirmRemoveNodeId = null;
      const res = bridgeCall('remove', n.id);
      toast(res.msg, 'warn');
      selectedNodeId = null;
      closeSheet();
      pollSnapshot();
    };
    const searchRecipe=body.querySelector('#findRecipe');
    if(searchRecipe)searchRecipe.oninput=()=>{
      const q=searchRecipe.value.trim().toLowerCase();
      for(const b of body.querySelectorAll('[data-set-rec]')){
        const rec=catalog.recipeById[b.dataset.setRec];
        b.style.display=(/^\d+$/.test(q)?rec.circuit===Number(q):b.textContent.toLowerCase().includes(q))?'':'none';
      }
    };
    body.querySelectorAll('[data-set-rec]').forEach(b => b.onclick = () => {
      if(n.oreAuto && !b.dataset.warned){
        b.dataset.warned='1';
        b.textContent='将退出矿物轮换，再点确认 · '+catalog.recipeById[b.dataset.setRec].name;
        return;
      }
      if (n.order >= 0 && catalog.recipeById[b.dataset.setRec].idx !== n.rIdx && !b.dataset.warned) {
        b.dataset.warned='1';
        b.textContent = '切换将取消当前订单，再点确认 · ' + catalog.recipeById[b.dataset.setRec].name;
        return;
      }
      const res = bridgeCall('setRecipe', n.id, b.dataset.setRec);
      toast(res.msg, 'accent');
      pollSnapshot();
    });
    const craftUpBtn = body.querySelector('#craftUpgradeMiss');
    if (craftUpBtn && next) {
      craftUpBtn.onclick = () => {
        const upMap = Object.fromEntries(Object.entries(upgradeCostMap(m, n.vTier + 1)).map(([k, v]) => [k, v * n.stack]));
        openMissingCraftSheet(upMap, `${m.name} → ${next.code} 升压`);
      };
    }
    body.querySelectorAll('[data-craft-rep]').forEach(b => b.onclick = () => {
      const rep = catalog.machineById[b.dataset.craftRep];
      if (!rep) return;
      const repCost = Object.fromEntries(Object.entries(rep.cost).map(([id, qty]) => [id, qty * n.stack]));
      openMissingCraftSheet(repCost, `替换为 ${rep.name}`);
    });
    body.querySelectorAll('[data-replace-to]').forEach(b => b.onclick = () => {
      if (!b.dataset.confirmed) {
        b.dataset.confirmed='yes';
        b.textContent='确认整组替换 ×'+n.stack;
        return;
      }
      const res = bridgeCall('replaceNode', n.id, b.dataset.replaceTo);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) { haptic(18); pollSnapshot(); }
    });

  }

  /* ---------- Item Recipe Lookup Sheet ---------- */
  function refreshRequests(){
    const box=document.getElementById('requestRows');
    if(!box)return;
    const rows=(snap.requests||[]).map(r=>{
      const it=catalog.itemById[r.item];
      if(!it)return '';
      return `<button class="btn" data-request-id="${esc(it.id)}" style="text-align:left;width:100%;height:auto;white-space:normal">
        ${esc(it.name)} · ${fmtAeQty(it, freeStockOf(it.idx))} / ${fmtAeQty(it, r.target)} · 在途 ${fmtAeQty(it, r.incoming)}
        <br>并行 ${r.limit} · ${esc(r.status)}</button>`;
    }).join('')||'<div class="sub">暂未设置库存请求</div>';
    if(box._rows!==rows){box.innerHTML=rows;box._rows=rows;}
  }

  function openRequests(itemId){
    openSheet('ME · 库存请求','stockRequest');
    const body=document.getElementById('sheetBody');
    body.innerHTML=`<div class="card">
      <div class="sub">按可用库存和在途量补差，成品直接供产线使用。锁定缓存不计入目标。流体优先按 <b>B</b> 设置与显示（1 B = 1000 mB）。</div>
      <input id="reqSearch" type="search" class="search-input" placeholder="搜索物品、ID 或化学式">
      <select id="reqItem" class="search-input" aria-label="请求物品"></select>
      <div class="grid-2">
        <label><span id="reqTargetLbl">目标库存</span><input id="reqTarget" class="search-input" type="number" step="any" min="0.001" max="100000000"></label>
        <label>并行机组 1–64<input id="reqLimit" class="search-input" type="number" min="1" max="64"></label>
      </div>
      <div class="sub">修改目标或停止会取消本次自动订单并返还余料。仅改并行数可继续生产。</div>
      <div class="grid-2"><button class="btn primary" id="reqApply">保存请求</button><button class="btn danger" id="reqStop">停止请求</button></div>
      </div><div class="stack-list" id="requestRows"></div>`;
    const el=id=>body.querySelector('#'+id),pick=el('reqItem');
    function sync(){
      const it=catalog.itemById[pick.value];
      const isFluid=!!it?.fluid;
      const lbl=el('reqTargetLbl');
      if(lbl)lbl.textContent=isFluid?'目标库存 (B)':'目标库存 (件)';
      const inp=el('reqTarget');
      inp.min=isFluid?'0.001':'1';
      inp.max=isFluid?'2000000':'100000000';
      inp.step=isFluid?'any':'1';
      const rule=snap.requests?.find(r=>r.item===pick.value);
      inp.value=rule?(isFluid?Number((rule.target/1000).toFixed(3)):rule.target):(isFluid?64:64);
      el('reqLimit').value=rule?.limit??1;
      el('reqStop').disabled=!rule;
      el('reqApply').disabled=!pick.value;
    }
    function filter(id){
      const words=el('reqSearch').value.trim().toLowerCase().split(/\s+/);
      const items=catalog.items.filter(it=>words.every(k=>[it.name,it.id,it.formula].join(' ').toLowerCase().includes(k)));
      pick.replaceChildren(...items.map(it=>new Option(it.name+' · '+it.id+(it.fluid?' (B, 1B=1000mB)':''),it.id)));
      if(id)pick.value=id;
      sync();
    }
    function apply(stop){
      const it=catalog.itemById[pick.value];
      const isFluid=!!it?.fluid;
      const raw=el('reqTarget').valueAsNumber;
      const target=stop?0:(isFluid?Math.round(raw*1000):raw);
      const limit=stop?1:el('reqLimit').valueAsNumber;
      const maxT=isFluid?2000000000:100000000;
      if(!pick.value||(!stop&&(!Number.isFinite(raw)||(isFluid&&Math.abs(raw*1000-target)>1e-6)||!Number.isInteger(target)||target<1||target>maxT))||!Number.isInteger(limit)||limit<1||limit>64)
        return toast(isFluid?'目标为 0.001–2,000,000 B，最多三位小数，并行数 1–64':'请输入有效目标和 1–64 的整数并行数','err');
      const result=bridgeCall('craft','restock:'+limit,pick.value,target);
      toast(result.msg,result.ok?'ok':'err');
      if(result.ok){pollSnapshot();sync();refreshRequests();}
    }
    el('reqSearch').oninput=()=>filter();
    pick.onchange=sync;
    el('reqApply').onclick=()=>apply(false);
    el('reqStop').onclick=()=>apply(true);
    el('requestRows').onclick=e=>{
      const row=e.target.closest('[data-request-id]');
      if(row){el('reqSearch').value='';filter(row.dataset.requestId);body.scrollTop=0;}
    };
    filter(itemId||snap.requests?.[0]?.item);
    refreshRequests();
  }

  function openItemSheet(itemId) {
    const it = catalog.itemById[itemId];
    if (!it) return;
    sheetItemId = itemId;
    openSheet(`${it.name}  ${it.formula}`, 'item', true);
    const row = itemStateByIdx.get(it.idx);
    const cached = cacheOf(it.idx);
    const st = stockOf(it.idx), net = row ? row[2] : 0, vf = row ? row[6] === 1 : false;

    const deployedByMach = new Map();
    for (const n of nodesById.values()) {
      if (!deployedByMach.has(n.mIdx)) deployedByMach.set(n.mIdx, []);
      deployedByMach.get(n.mIdx).push(n);
    }

    const producers = catalog.recipes.filter(r => r.out[itemId] !== undefined).sort((a, b) => {
      const aDet = a.outChance?.[itemId] ? 0 : 1;
      const bDet = b.outChance?.[itemId] ? 0 : 1;
      if (aDet !== bDet) return bDet - aDet;
      const aHas = a.machines.some(mid => (deployedByMach.get(catalog.machineById[mid]?.idx)?.length || 0) > 0) ? 1 : 0;
      const bHas = b.machines.some(mid => (deployedByMach.get(catalog.machineById[mid]?.idx)?.length || 0) > 0) ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return (a.tier || 0) - (b.tier || 0);
    });
    const consumers = catalog.recipes.filter(r => r.in[itemId] !== undefined);
    const relatedNodes = [...nodesById.values()].filter(n => {
      const m = catalog.machines[n.mIdx];
      const r = catalog.recipes[n.rIdx];
      return (r && r.out[itemId] !== undefined) || (n.cpu && !n.plock && producers.some(pr => pr.machines.includes(m.id) && supports(pr, effectiveTierOf(n, m))));
    });
    const tc = catalog.tiers[it.tier]?.color;

    const renderRecList = (arr, isProd) => arr.map(r => {
      const machActions = isProd ? r.machines.map(mid => {
        const m = catalog.machineById[mid];
        if (!m) return '';
        const tier = supports(r, m.minTier) ? m.minTier : r.tier;
        const held = machStockOf(m.id, tier);
        const cost = modelCost(m, tier);
        const ok = held > 0 || canAffordMap(cost);
        const existing = (deployedByMach.get(m.idx) || []).filter(n => supports(r, effectiveTierOf(n, m)));
        const meNode = existing.find(n => n.cpu && n.en);
        const firstNode = meNode || existing[0];
        if (firstNode) {
          return `<button type="button" class="item-mach-btn ${meNode ? 'me' : 'built'}" data-jump-node="${firstNode.id}" title="跳转至已部署的 #${firstNode.id} ${esc(m.name)}">
            <span>${esc(m.name)}</span>
            <b class="mono">${meNode ? 'ME' : '已建'} #${firstNode.id}</b>
          </button>`;
        }
        return `<div class="item-mach-pair">
          <button type="button" class="item-mach-btn ${ok ? 'ready' : 'miss'}" data-quick-brush="${m.id}|${r.id}" title="${held > 0 ? `免费消耗机器库存 ×${held}` : (ok ? '点击直接部署该机器并预设本配方' : '点击查看缺料或用 AE 补齐')}">
            <span>${esc(m.name)} <small class="mono">${catalog.tiers[tier]?.code || ''}</small></span>
            <b>${held > 0 ? `库×${held}` : (ok ? '部署' : '缺料')}</b>
          </button>
          ${ok ? '' : `<button type="button" class="btn sm btn-ae-miss item-mach-ae" data-item-ae="${m.id}|${tier}|${r.id}">AE补齐</button>`}
        </div>`;
      }).join('') : `<div class="sub">${r.circuit!=null?'电路 '+r.circuit+' · ':''}${esc(r.machines.map(mid => catalog.machineById[mid].name).join(' / '))}</div>`;

      return `<div class="card item-rec-card">
        <div class="card-row">
          <span style="font-weight:700;font-size:12.5px;">${r.circuit != null ? `<span class="tag mono">C${r.circuit}</span> ` : ''}${esc(r.name)}</span>
          <span class="tier-chip" style="color:${catalog.tiers[r.tier]?.color};">${catalog.tiers[r.tier]?.code || ''}</span>
        </div>
        <div class="io-pills" style="margin-top:2px;">
          ${Object.entries(r.in).map(([id,q]) => `<button type="button" class="io-pill io-link" data-chain-item="${esc(id)}">${esc(catalog.itemById[id].name)}×${fmt(q)}</button>`).join('') || '<span class="io-pill">无原料</span>'}
          <span class="sub">→</span>
          ${Object.entries(r.out).map(([id,q]) => {
            const ct = chanceText(r, id, 0);
            return `<button type="button" class="io-pill io-link ${ct?'chance':'out'}" data-chain-item="${esc(id)}">${esc(catalog.itemById[id].name)}×${fmt(q)}${ct}</button>`;
          }).join('')}
        </div>
        ${isProd ? `<div class="item-mach-grid">${machActions}</div>` : machActions}
      </div>`;
    }).join('') || '<div class="sub">暂无相关配方</div>';

    const body = document.getElementById('sheetBody');
    const locks = hasNative ? bridgeCall('craft', 'itemLocks', itemId, 0) : null;
    const freeSt = locks?.ok ? locks.free : (row ? row[1] : 0);
    const lockCache = locks?.ok ? locks.cache : cached;
    const heldJob = locks?.ok ? locks.held : 0;
    const incJob = locks?.ok ? locks.incoming : 0;
    // S02: 统计当前运行节点对该物品的实际实时产/耗速率
    const liveProds = [], liveCons = [];
    for (const n of nodesById.values()) {
      if (n.status !== 1 || n.cps <= 0) continue;
      const r = catalog.recipes[n.activeIdx >= 0 ? n.activeIdx : n.rIdx];
      if (!r) continue;
      const m = catalog.machines[n.mIdx];
      if (r.out[itemId] !== undefined) {
        const ch = r.outChance?.[itemId] != null ? Math.min(1, (r.outChance[itemId] / 10000) * (MODE_META[n.mode]?.chanceMult || 1)) : 1;
        liveProds.push({ n, m, rate: r.out[itemId] * ch * n.cps });
      }
      if (r.in[itemId] !== undefined) {
        liveCons.push({ n, m, rate: r.in[itemId] * n.cps });
      }
    }
    liveProds.sort((a, b) => b.rate - a.rate);
    liveCons.sort((a, b) => b.rate - a.rate);
    const sm = __itemRateSmooth.get(it.idx);
    const sNet = sm ? sm.net : net;
    const etaTxt = sNet < -1e-4 && freeSt > 0 ? ` · 预计 ${fmtDur(freeSt / (-sNet))} 耗尽` : (sNet > 1e-4 ? ` · 增产趋势 ↑` : '');

    body.innerHTML = `
      <div class="card">
        <div class="card-row">
          <div style="display:flex;align-items:center;gap:8px;">
            <img class="item-icon" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />
            <div>
              <div class="card-title tnum">${esc(it.name)} · 总仓 ${fmtAeQty(it, freeSt + lockCache)}</div>
              <div class="sub tnum" style="color:${sNet < -1e-4 ? 'var(--err)' : 'var(--ok)'};">平滑净流速 ${sNet >= 0 ? '+' : ''}${fmtAeQty(it, sNet)}/s${etaTxt}</div>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <button id="itemRequest" class="btn">库存请求</button>
            <button id="itemNeiBtn" class="btn">NEI 查表</button>
            <button id="itemPinBtn" class="btn ${isPinned(itemId) ? 'primary' : ''}">${isPinned(itemId) ? '★ 已收藏' : '☆ 收藏到左上角'}</button>
            <button id="itemVoidBtn" class="btn ${vf ? 'warn' : ''}">${vf ? '溢流阀: 开' : '溢流阀: 关'}</button>
          </div>
        </div>
        <div class="s4-ledger mono tnum">
          <div class="s4-cell"><span>普通库存 (自由)</span><b>${fmtAeQty(it, freeSt)}</b></div>
          <div class="s4-cell"><span>AE 保护缓存</span><b style="color:#38bdf8;">${fmtAeQty(it, lockCache)}</b></div>
          <div class="s4-cell"><span>当前可用量 (普通机)</span><b>${fmtAeQty(it, freeSt)}</b></div>
          <div class="s4-cell"><span>任务锁定 (已扣出)</span><b style="color:var(--warn);">${fmtAeQty(it, heldJob)}</b></div>
          <div class="s4-cell"><span>在途量 (待交付)</span><b style="color:var(--ok);">${fmtAeQty(it, incJob)}</b></div>
        </div>
        <div class="sub">关系说明：总仓 = 普通库存 + AE 保护缓存（互斥）；任务锁定已从库存扣出，在途量尚未入库，二者不重复计入可用量。</div>
      </div>
      ${(liveProds.length || liveCons.length) ? `<div class="card" style="gap:4px;">
        <div class="micro-code mono">S02 // LIVE FLOW · 主要生产者 (${liveProds.length}) / 消费者 (${liveCons.length})</div>
        ${liveProds.slice(0, 5).map(x => `<div class="s2-flow-row mono tnum"><span>▲ #${x.n.id} ${esc(x.m?.name || '')} (${ZONE_NAMES[x.n.zone]})</span><span><b style="color:var(--ok);">+${fmtAeQty(it, x.rate)}/s</b> <button type="button" class="btn sm" data-jump-node="${x.n.id}">定位</button></span></div>`).join('')}
        ${liveCons.slice(0, 5).map(x => `<div class="s2-flow-row mono tnum"><span>▼ #${x.n.id} ${esc(x.m?.name || '')} (${ZONE_NAMES[x.n.zone]})</span><span><b style="color:var(--err);">-${fmtAeQty(it, x.rate)}/s</b> <button type="button" class="btn sm" data-jump-node="${x.n.id}">定位</button></span></div>`).join('')}
      </div>` : ''}
      <div class="micro-code mono">EXISTING UNITS // 已部署可用机器 (${relatedNodes.length})</div>
      <div class="item-existing-list">
        ${relatedNodes.map(n=>{
          const m = catalog.machines[n.mIdx];
          const isCur = catalog.recipes[n.rIdx]?.out[itemId] !== undefined;
          return `<button class="btn sm ${n.cpu?'ok':''}" data-order-machine="${n.id}" data-is-cpu="${n.cpu?1:0}">#${n.id} ${esc(m.name)} (${ZONE_NAMES[n.zone]}) · ${n.cpu?'ME 兼容':(isCur?esc(orderLabel(n)):'可设配方')}</button>`;
        }).join('') || '<div class="sub">暂无已部署的可用机器，可在下方直接选择机器部署或 AE 补齐。</div>'}
      </div>
      <div class="micro-code mono" style="padding-top:2px;">PRODUCERS // ${producers.length}（已优先置顶确定产出与已建机器）</div>
      ${renderRecList(producers, true)}
      <div class="micro-code mono" style="padding-top:4px;">CONSUMERS // ${consumers.length}</div>
      ${renderRecList(consumers, false)}
      <div class="micro-code mono">建造用途 · 基础型号</div>
      ${catalog.machines.filter(m=>m.cost[itemId]).map(m=>`<div class="card">${esc(m.name)} × ${fmt(m.cost[itemId])}</div>`).join('') || '<div class="sub">无基础型号消耗</div>'}
      ${itemId==='steel'?'<div class="sub">ME 扩容消耗钢锭，详见特殊升级。</div>':''}
    `;

    if(catalog.recipes.some(r=>r.out[itemId] !== undefined && !(r.eu < 0 || r.steam < 0))){
      const btn=document.createElement('button');
      btn.className='btn primary';btn.textContent='ME 自动合成 · '+it.name;
      btn.onclick=()=>terminal(it);
      body.prepend(btn);
    }
    body.querySelectorAll('[data-chain-item]').forEach(b => b.onclick = () => {
      if (b.dataset.chainItem && b.dataset.chainItem !== itemId) openItemSheet(b.dataset.chainItem);
    });
    body.querySelectorAll('[data-jump-node]').forEach(b => b.onclick = () => {
      const n = nodesById.get(Number(b.dataset.jumpNode));
      if (!n) return;
      currentZone = n.zone;
      syncZoneTabs();
      closeSheet();
      switchTab('grid');
      GTGrid.focusNode(n, catalog.machines[n.mIdx]);
      openNodeSheet(n.id);
    });
    body.querySelectorAll('[data-order-machine]').forEach(b => b.onclick = () => {
      const nid = Number(b.dataset.orderMachine);
      const isCpu = b.dataset.isCpu === '1';
      openNodeSheet(nid);
      if (!isCpu && document.getElementById('orderBtn') && !document.getElementById('orderBtn').disabled) {
        document.getElementById('orderBtn').click();
        const ordSel = document.getElementById('orderItem');
        if (ordSel) ordSel.value = itemId;
      }
    });
    document.getElementById('itemNeiBtn').onclick = () => {
      closeSheet();
      openInNei(itemId, 'recipe');
    };
    document.getElementById('itemRequest').onclick=()=>openRequests(itemId);
    document.getElementById('itemPinBtn').onclick = () => {
      togglePin(itemId);
    };
    document.getElementById('itemVoidBtn').onclick = () => {
      const res = bridgeCall('toggleVoid', itemId);
      toast(res.msg, 'warn');
      pollSnapshot();
      openItemSheet(itemId);
    };
    body.querySelectorAll('[data-item-ae]').forEach(b => b.onclick = () => {
      const [mId, tierStr, rId] = b.dataset.itemAe.split('|');
      const m = catalog.machineById[mId];
      if (!m) return;
      const t = Number(tierStr);
      const cost = modelCost(m, t);
      openMissingCraftSheet(cost, `${catalog.tiers[t].code} · ${m.name}`, { kind: 'place', mId, tier: t, rId, cost });
    });
    body.querySelectorAll('[data-quick-brush]').forEach(b => b.onclick = () => {
      const [mId, rId] = b.dataset.quickBrush.split('|');
      const m = catalog.machineById[mId], r = catalog.recipeById[rId];
      const tier = supports(r,m.minTier) ? m.minTier : r.tier;
      const cost = modelCost(m, tier);
      if (machStockOf(mId, tier) <= 0 && !canAffordMap(cost)) {
        openMissingCraftSheet(cost, `${catalog.tiers[tier].code} · ${m.name}`, { kind: 'place', mId, tier: tier, rId, cost });
        return;
      }
      brushTier = tier;
      preview = null;
      brushMachineId = mId;
      brushRecipeId = rId;
      movingNodeId = null;
      closeSheet();
      switchTab('grid');
      syncBrushBanner();
      toast(`已选 ${catalog.machineById[mId].name}，选址后点确认`, 'accent');
    });
    revealSheet();
  }

  /* ---------- TAB 2: Production Lines Overview (Virtualized) ---------- */
  let __linesFiltered = [];
  const LINE_CARD_H = 78;

  function lineCardFields(n) {
    const m = catalog.machines[n.mIdx];
    const r = n.activeIdx >= 0 ? catalog.recipes[n.activeIdx] : null;
    const tObj = catalog.tiers[Math.min(n.vTier, catalog.tiers.length - 1)];
    const bItem = n.bItem >= 0 ? catalog.items[n.bItem] : null;
    const stCol = n.status === 1 ? 'var(--ok)' : (n.status >= 2 && n.status <= 6 ? 'var(--warn)' : 'var(--muted)');
    const borderCol = n.status === 2 || n.status === 5 || n.status === 6 ? 'var(--err)' : (n.status === 3 || n.status === 4 ? 'var(--warn)' : (n.status === 1 ? 'var(--ok)' : 'var(--line)'));
    const ord = (n.oreAuto || n.cpu || n.order >= 0) ? orderLabel(n) : '';
    return {
      m, tObj, stCol, borderCol,
      title: `${m.name}${n.stack > 1 ? ' x' + n.stack : ''}`,
      sub: `${r ? r.name : '未选配方'} · ${ZONE_NAMES[n.zone]} (${n.x},${n.y})`,
      ord,
      st: machineStatus(n).slice(0, 4),
      rate: bItem && [2, 3].includes(n.status) ? (n.status === 2 ? '缺 ' : '满 ') + bItem.name : fmt(n.cps) + '/s',
      me: !!n.cpu,
    };
  }

  function renderLinesWindow() {
    const box = document.getElementById('linesList');
    if (!box) return;
    const scroller = box.closest('.scroll-view');
    if (!scroller) return;
    if (!box.dataset.lineBound) {
      box.dataset.lineBound = '1';
      box.onclick = e => {
        const gb = e.target.closest('[data-grp-batch]');
        if (gb) {
          e.stopPropagation();
          const [zStr, mId, enStr] = gb.dataset.grpBatch.split('|');
          const res = bridgeCall('craft', 'batchEnable', `${zStr}|${mId}`, Number(enStr));
          toast(res.msg, res.ok ? 'ok' : 'err');
          if (res.ok) pollSnapshot();
          return;
        }
        const gt = e.target.closest('[data-grp-toggle]');
        if (gt) {
          e.stopPropagation();
          const gk = gt.dataset.grpToggle;
          if (__lineExpandedGroups.has(gk)) __lineExpandedGroups.delete(gk);
          else __lineExpandedGroups.add(gk);
          renderLines();
          return;
        }
        const loc = e.target.closest('[data-locate-node]');
        if (loc) {
          e.stopPropagation();
          const n = nodesById.get(parseInt(loc.dataset.locateNode, 10));
          if (!n) return;
          currentZone = n.zone;
          selectedNodeId = n.id;
          syncZoneTabs();
          switchTab('grid');
          GTGrid.focusNode(n, catalog.machines[n.mIdx]);
          return;
        }
        const card = e.target.closest('[data-line-node]');
        if (card) {
          const n = nodesById.get(parseInt(card.dataset.lineNode, 10));
          if (!n) return;
          currentZone = n.zone;
          syncZoneTabs();
          switchTab('grid');
          GTGrid.focusNode(n, catalog.machines[n.mIdx]);
          openNodeSheet(n.id);
        }
      };
      let lineRaf = 0;
      scroller.addEventListener('scroll', () => {
        if (currentTab !== 'lines' || lineRaf) return;
        lineRaf = requestAnimationFrame(() => { lineRaf = 0; renderLinesWindow(); });
      }, { passive: true });
      window.addEventListener('resize', () => {
        if (currentTab === 'lines') renderLinesWindow();
      }, { passive: true });
    }

    const all = __linesFiltered;
    if (all.length === 0) {
      if (box.dataset.winSig !== 'empty') {
        box.dataset.winSig = 'empty';
        box.innerHTML = `<div class="card" style="grid-column:1 / -1;"><div class="sub" style="text-align:center;padding:18px;">当前筛选下无机器记录</div></div>`;
      }
      return;
    }

    const cs = getComputedStyle(box);
    const colsRaw = cs.gridTemplateColumns;
    const cols = Math.max(1, colsRaw && colsRaw !== 'none' ? colsRaw.split(/\s+/).filter(Boolean).length : 1);
    const rowGap = parseFloat(cs.rowGap) || 6;
    const rowStep = LINE_CARD_H + rowGap;
    const totalRows = Math.ceil(all.length / cols);
    const listTop = Math.max(0, box.offsetTop - scroller.offsetTop);
    const viewTop = Math.max(0, scroller.scrollTop - listTop);
    const viewH = Math.max(360, scroller.clientHeight || 640);
    const startRow = Math.max(0, Math.floor(viewTop / rowStep) - 2);
    const endRow = Math.min(totalRows, Math.ceil((viewTop + viewH) / rowStep) + 3);
    const startIdx = startRow * cols;
    const endIdx = Math.min(all.length, endRow * cols);
    const topH = startRow * rowStep;
    const botH = Math.max(0, (totalRows - endRow) * rowStep);

    const winSig = `${cols}:${startIdx}:${endIdx}:` + all.slice(startIdx, endIdx).map(it => it.__grp ? `G${it.key}:${it.exp ? 1 : 0}` : it.id).join(',');
    const topSp = box.querySelector('[data-line-sp="top"]');
    const botSp = box.querySelector('[data-line-sp="bot"]');
    if (box.dataset.winSig !== winSig || !topSp || !botSp) {
      box.dataset.winSig = winSig;
      let html = `<div data-line-sp="top" style="grid-column:1 / -1;height:${topH}px;${topH > 0 ? '' : 'display:none;'}"></div>`;
      for (let i = startIdx; i < endIdx; i++) {
        const item = all[i];
        if (item.__grp) {
          const m = catalog.machines[item.mIdx];
          const tObj = catalog.tiers[Math.min(item.maxTier, catalog.tiers.length - 1)];
          html += `<div class="card line-card line-group-card" data-grp-toggle="${esc(item.key)}" style="padding:8px 10px;border-left:3px solid ${item.warn ? 'var(--warn)' : 'var(--accent)'};">
            <div class="card-row">
              <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                <img class="machine-thumb sm" src="${GTSprites.getMachineThumbUrl(m, tObj.color)}" alt="" />
                <div style="min-width:0;">
                  <div class="card-title line-ellipsis" style="font-size:12.5px;">${item.exp ? '▾ ' : '▸ '}${esc(item.label || m.name)}（${item.count} 组 · ×${item.stacks}）</div>
                  <div class="sub line-ellipsis">${ZONE_NAMES[item.zone]} · 运行 ${item.run} · 停用 ${item.off}${item.warn ? ` · 异常 ${item.warn}` : ''}</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                <button type="button" class="btn sm" data-grp-batch="${item.zone}|${esc(m.id)}|1">启</button>
                <button type="button" class="btn sm danger" data-grp-batch="${item.zone}|${esc(m.id)}|0">停</button>
              </div>
            </div>
          </div>`;
          continue;
        }
        const n = item;
        const f = lineCardFields(n);
        html += `<div class="card tappable line-card" data-line-node="${n.id}" style="padding:8px 10px;border-left:3px solid ${f.borderCol};">
          <div class="card-row">
            <div style="display:flex;align-items:center;gap:8px;min-width:0;">
              <img class="machine-thumb sm" data-lf-img src="${GTSprites.getMachineThumbUrl(f.m, f.tObj.color)}" alt="" />
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:nowrap;overflow:hidden;">
                  <span class="card-title line-ellipsis" data-lf-title style="font-size:12.5px;">${esc(f.title)}</span>
                  <span class="tier-chip" data-lf-tier style="color:${f.tObj.color};flex-shrink:0;">${f.tObj.code}</span>
                  <span class="tag active mono" data-lf-me style="flex-shrink:0;${f.me ? '' : 'display:none;'}">ME</span>
                </div>
                <div class="sub line-ellipsis" data-lf-sub>${esc(f.sub)}</div>
                <div class="sub line-ellipsis" data-lf-ord style="${f.ord ? '' : 'display:none;'}">${esc(f.ord)}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
              <div style="text-align:right;flex-shrink:0;" class="tnum">
                <div data-lf-st style="font-size:11px;font-weight:800;color:${f.stCol};">${f.st}</div>
                <div class="sub mono" data-lf-rate style="font-size:10.5px;">${esc(f.rate)}</div>
              </div>
              <button type="button" class="btn sm line-locate-btn" data-locate-node="${n.id}" title="在工厂画布中定位">定位</button>
            </div>
          </div>
        </div>`;
      }
      html += `<div data-line-sp="bot" style="grid-column:1 / -1;height:${botH}px;${botH > 0 ? '' : 'display:none;'}"></div>`;
      box.innerHTML = html;
      return;
    }

    topSp.style.height = `${topH}px`;
    topSp.style.display = topH > 0 ? '' : 'none';
    botSp.style.height = `${botH}px`;
    botSp.style.display = botH > 0 ? '' : 'none';

    // Same visible slice -> update only changed fields in place by node ID
    const children = box.children;
    for (let i = startIdx, ci = 1; i < endIdx && ci < children.length - 1; i++, ci++) {
      const item = all[i];
      if (item.__grp) continue;
      const n = item;
      const el = children[ci];
      const f = lineCardFields(n);
      if (el.style.borderLeftColor !== f.borderCol) el.style.borderLeftColor = f.borderCol;
      const tEl = el.querySelector('[data-lf-title]'); if (tEl && tEl.textContent !== f.title) tEl.textContent = f.title;
      const tierEl = el.querySelector('[data-lf-tier]');
      if (tierEl) { if (tierEl.textContent !== f.tObj.code) tierEl.textContent = f.tObj.code; if (tierEl.style.color !== f.tObj.color) tierEl.style.color = f.tObj.color; }
      const meEl = el.querySelector('[data-lf-me]');
      if (meEl) { const d = f.me ? '' : 'none'; if (meEl.style.display !== d) meEl.style.display = d; }
      const subEl = el.querySelector('[data-lf-sub]'); if (subEl && subEl.textContent !== f.sub) subEl.textContent = f.sub;
      const ordEl = el.querySelector('[data-lf-ord]');
      if (ordEl) { if (ordEl.textContent !== f.ord) ordEl.textContent = f.ord; const d = f.ord ? '' : 'none'; if (ordEl.style.display !== d) ordEl.style.display = d; }
      const stEl = el.querySelector('[data-lf-st]');
      if (stEl) { if (stEl.textContent !== f.st) stEl.textContent = f.st; if (stEl.style.color !== f.stCol) stEl.style.color = f.stCol; }
      const rateEl = el.querySelector('[data-lf-rate]'); if (rateEl && rateEl.textContent !== f.rate) rateEl.textContent = f.rate;
    }
  }

  function renderLines() {
    if (!snap) return;
    const fBox = document.getElementById('lineFilters');
    if (!fBox.children.length) {
      fBox.innerHTML = Object.entries(LINE_LABELS).map(([k, lbl]) =>
        `<button data-lf="${k}" class="chip">${lbl}</button>`
      ).join('');
      fBox.querySelectorAll('[data-lf]').forEach(b => b.onclick = () => { lineFilter = b.dataset.lf; renderLines(); });
    }
    fBox.querySelectorAll('[data-lf]').forEach(b => b.classList.toggle('active', b.dataset.lf === lineFilter));

    const lq = lineQuery.trim().toLowerCase();
    let runCnt = 0, warnCnt = 0;
    const tokens = lq ? lq.split(/\s+/) : null;
    const all = [];
    for (const n of nodesById.values()) {
      if (lineFilter === 'oreAuto' && !n.oreAuto) continue;
      if (lineFilter === 'orders' && !(n.cpu || n.order >= 0)) continue;
      else if (lineFilter === 'alert' && !(n.en && n.status >= 2 && n.status <= 6)) continue;
      else if (!['all', 'orders', 'alert', 'oreAuto'].includes(lineFilter)) {
        const r = n.activeIdx >= 0 ? catalog.recipes[n.activeIdx] : null;
        if (!r || r.line !== lineFilter) continue;
      }
      if (tokens) {
        const m = catalog.machines[n.mIdx];
        const r = n.activeIdx >= 0 ? catalog.recipes[n.activeIdx] : null;
        const outs = r ? Object.keys(r.out).map(id => catalog.itemById[id]?.name || '').join(' ') : '';
        const ins = r ? Object.keys(r.in).map(id => catalog.itemById[id]?.name || '').join(' ') : '';
        const hay = `${m.name} ${m.id} ${ZONE_NAMES[n.zone]} ${r ? r.name : ''} ${outs} ${ins}`.toLowerCase();
        const feeds = n.oreAuto ? catalog.recipes.filter(x => x.oreStage === n.oreStage && x.machines.includes(m.id) && supports(x, effectiveTierOf(n, m)) && !n.pullBlock.includes(x.oreFeed)).map(x => catalog.itemById[x.oreFeed]?.name).join(' ') : '';
        const terms = [hay, feeds, n.oreAuto ? oreLabels[n.oreStage] : ''].join(' ').toLowerCase();
        if (!tokens.every(k => /^#\d+$/.test(k) ? Number(k.slice(1)) === n.id : terms.includes(k))) continue;
      }
      all.push(n);
      if (n.status === 1) runCnt++;
      if (n.en && n.status >= 2 && n.status <= 6) warnCnt++;
    }
    const grpSel = document.getElementById('lineGroupBy');
    if (grpSel && !grpSel.dataset.bound) {
      grpSel.dataset.bound = '1';
      grpSel.value = __lineGroupBy;
      grpSel.onchange = () => { __lineGroupBy = grpSel.value; __lineFoldMode = !!__lineGroupBy; renderLines(); };
      const zSel = document.getElementById('lineZoneSel');
      const runBatch = on => {
        const z = zSel ? Number(zSel.value) : -1;
        const res = bridgeCall('craft', 'batchEnable', `${z}|`, on ? 1 : 0);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) pollSnapshot();
      };
      const onB = document.getElementById('lineBatchOnBtn');
      const offB = document.getElementById('lineBatchOffBtn');
      if (onB) onB.onclick = () => runBatch(true);
      if (offB) offB.onclick = () => runBatch(false);
    }

    if (__lineGroupBy) {
      const grpMap = new Map();
      for (const n of all) {
        let gk, label;
        if (__lineGroupBy === 'tier') {
          gk = `T|${n.vTier}|${n.zone}`;
          label = `${catalog.tiers[n.vTier]?.code || ('T' + n.vTier)} · ${ZONE_NAMES[n.zone]}`;
        } else if (__lineGroupBy === 'recipe') {
          const r = n.activeIdx >= 0 ? catalog.recipes[n.activeIdx] : null;
          gk = `R|${n.rIdx}|${n.zone}`;
          label = `${r ? r.name : '未选配方'}`;
        } else {
          gk = `${n.zone}|${n.mIdx}`;
          label = '';
        }
        let g = grpMap.get(gk);
        if (!g) { g = { __grp: true, key: gk, label, zone: n.zone, mIdx: n.mIdx, maxTier: n.vTier, count: 0, stacks: 0, run: 0, off: 0, warn: 0, nodes: [], exp: __lineExpandedGroups.has(gk) }; grpMap.set(gk, g); }
        g.count++; g.stacks += (n.stack || 1); g.maxTier = Math.max(g.maxTier, n.vTier);
        if (!n.en) g.off++; else if (n.status === 1) g.run++; else if (n.status >= 2 && n.status <= 6) g.warn++;
        if (g.exp) g.nodes.push(n);
      }
      const flat = [];
      for (const g of grpMap.values()) {
        flat.push(g);
        if (g.exp) for (const n of g.nodes) flat.push(n);
      }
      __linesFiltered = flat;
    } else {
      __linesFiltered = all;
    }

    const summaryTxt = `共 ${all.length} 台　运行 ${runCnt}　异常 ${warnCnt}`;
    const sumEl = document.getElementById('lineSummary');
    if (sumEl.textContent !== summaryTxt) sumEl.textContent = summaryTxt;
    renderLinesWindow();
  }

  /* ---------- TAB 3: ME Storage Network ---------- */
  function openPatternManager(){
    openSheet('AE2 样板编码与锁管理','patterns');
    const body=document.getElementById('sheetBody');
    const linked=[...nodesById.values()].filter(n=>n.cpu);
    body.innerHTML=`<div class="card">
      <div class="sub">开启「仅手选样板锁」后，该机器在 ME 递归规划中只会提供当前手选配方，防止被误征用作其他副线加工。</div>
      <button class="btn primary" id="backToAe">返回合成终端</button>
    </div>
    <div class="stack-list">${linked.map(n=>{
      const m=catalog.machines[n.mIdx], r=catalog.recipes[n.rIdx];
      return `<div class="card"><div class="card-row">
        <div style="min-width:0;"><b>#${n.id} ${esc(m.name)}</b><div class="sub">${r?esc(r.name):'未选配方'} · 优先级${PRI_LABELS[n.pri]}</div></div>
        <button class="btn sm ${n.plock?'warn':'primary'}" data-toggle-plock="${n.id}|${n.plock?0:1}">${n.plock?'已锁定':'自动兼容'}</button>
      </div></div>`;
    }).join('')||'<div class="card"><div class="sub">尚未有接入 ME 的机器，请在机器详情面板点击「接入 ME 合成」。</div></div>'}</div>`;
    body.querySelector('#backToAe').onclick=()=>terminal();
    body.querySelectorAll('[data-toggle-plock]').forEach(b=>b.onclick=()=>{
      const [id,v]=b.dataset.togglePlock.split('|');
      const res=bridgeCall('craft','pattern',v,+id);
      toast(res.msg,res.ok?'ok':'err');
      if(res.ok){pollSnapshot();openPatternManager();}
    });
  }

  function locateNodeOnGrid(nodeId) {
    const n = nodesById.get(Number(nodeId));
    if (!n) { toast('未找到该设备', 'err'); return false; }
    currentZone = n.zone;
    syncZoneTabs();
    closeSheet();
    switchTab('grid');
    requestAnimationFrame(() => {
      if (window.GTGrid && GTGrid.jumpToTile) GTGrid.jumpToTile(n.x, n.y);
    });
    const m = catalog.machines[n.mIdx];
    toast(`已定位 #${n.id} ${m?.name || ''}（车间${n.zone + 1} · ${n.x},${n.y}）`, 'ok');
    return true;
  }

  function m5DetailText(n, r) {
    const bi = n.bItem >= 0 ? catalog.items[n.bItem] : null;
    const wLbl = WAIT_REASON_LABELS[n.waitReason || 0] || (n.status === 1 ? '运行中' : '待命');
    const rName = r ? r.name : (n.cpu ? 'AE 动态配方' : '未选配方');
    let src = n.cpu ? (n.plock ? '手选样板锁' : 'AE 智能分配') : (n.oreAuto ? '矿物轮换' : '手动选择');
    let wait = wLbl;
    if (n.waitReason === 1 && bi) wait = `无料：${bi.name}`;
    else if (n.waitReason === 2 && bi) wait = `拉取受限：${bi.name}`;
    else if (n.waitReason === 3 && bi) wait = `输出堵塞：${bi.name}`;
    else if (n.waitReason === 5) wait = '条件停机（滞回待命）';
    else if (n.waitReason === 9) wait = '等待 AE 任务分派';
    return { label: `状态 · ${wait}`, sub: `配方：${rName}（${src}）` };
  }

  function renderDoneStripHtml() {
    const now = Date.now();
    aeDoneCards = aeDoneCards.filter(d => now - d.at < 60000);
    if (!aeDoneCards.length) return '';
    return `<div class="ae-done-strip" id="aeDoneStrip">
      <div class="ae-done-head">
        <span>已完成 · 临时置顶（${aeDoneCards.length} 条 · 60s 自动移除）</span>
        <button type="button" class="btn sm" data-ae-clear-done="0" style="min-height:20px;padding:1px 6px;font-size:10px;">清除全部</button>
      </div>
      <div class="ae-done-items">
        ${aeDoneCards.map(d => {
          const it = catalog.items[d.itemIdx];
          const sec = Math.max(0, Math.round((60000 - (now - d.at)) / 1000));
          return `<span class="ae-done-pill mono tnum">✓ C${d.cpu + 1} ${esc(it ? it.name : d.itemIdx)} ${it?.fluid ? fmtAeQty(it, d.qty) : '×' + fmt(d.qty)} <small style="opacity:.7;">${sec}s</small><button type="button" data-ae-clear-done="${d.seq}" aria-label="清除">×</button></span>`;
        }).join('')}
      </div>
    </div>`;
  }

  function bindDoneStrip(root, onAfter) {
    if (!root) return;
    root.querySelectorAll('[data-ae-clear-done]').forEach(btn => btn.onclick = () => {
      const seq = Number(btn.dataset.aeClearDone) || 0;
      if (hasNative) bridgeCall('craft', 'clearDone', '', seq);
      if (seq <= 0) aeDoneCards = [];
      else aeDoneCards = aeDoneCards.filter(d => d.seq !== seq);
      if (onAfter) onAfter();
      renderAeHud();
    });
  }

  function getTreeState(key) {
    if (!aeTreeStates.has(key)) {
      aeTreeStates.set(key, { tx: 0, ty: 0, zoom: 1, collapsed: new Set(), filter: 'all', highlight: 'none', fitted: false });
    }
    return aeTreeStates.get(key);
  }

  /** A08/A09: 可拖动/缩放/折叠/筛选/高亮/记忆视野的交互式合成树 */
  function mountAeTree(container, opts) {
    const { key, plan, missing, targetId, targetQty, stepMeta, etaSec, isLiveJob, onAfterMutate } = opts;
    const st = getTreeState(key);
    const heldMap = new Map((plan.held || []).map(([i, q]) => [i, q]));
    const missMap = new Map((missing || []).map(([i, q]) => [i, q]));
    const metaByKey = new Map();
    if (Array.isArray(stepMeta)) {
      stepMeta.forEach(sm => { metaByKey.set(`${sm[0]}:${sm[1]}`, sm); });
    }
    const stepByOut = new Map();
    (plan.steps || []).forEach(arr => {
      const [nid, rid, rounds] = arr;
      const r = catalog.recipeById[rid];
      if (!r) return;
      Object.keys(r.out).forEach(ok => {
        const idx = catalog.itemById[ok]?.idx;
        if (idx != null && !r.outChance?.[ok] && !stepByOut.has(idx)) {
          stepByOut.set(idx, { nid, r, rounds });
        }
      });
    });

    const maxEta = Math.max(1e-6, ...(Array.isArray(stepMeta) ? stepMeta.map(s => s[5] || 0) : [0]));
    const maxEu = Math.max(1e-6, ...(Array.isArray(stepMeta) ? stepMeta.map(s => s[4] || 0) : [0]));

    const hasMissingInSubtree = (idx, depth, seen) => {
      if ((missMap.get(idx) || 0) > 0) return true;
      const step = depth < 24 ? stepByOut.get(idx) : null;
      if (!step) return false;
      const sk = step.nid + ':' + step.r.id;
      if (seen.has(sk)) return false;
      seen.add(sk);
      return Object.keys(step.r.in).some(ik => {
        const cIdx = catalog.itemById[ik]?.idx;
        return cIdx != null && hasMissingInSubtree(cIdx, depth + 1, seen);
      });
    };

    const renderNode = (idx, qty, depth, usedSteps) => {
      const it = catalog.items[idx];
      if (!it) return '';
      const tc = catalog.tiers[it.tier]?.color;
      const miss = missMap.get(idx) || 0;
      const held = heldMap.get(idx) || 0;
      const step = depth < 28 ? stepByOut.get(idx) : null;
      const isDone = isLiveJob && !step && miss <= 0 && held <= 0;
      const matchFilter = st.filter === 'all'
        || (st.filter === 'miss' && (miss > 0 || (step && hasMissingInSubtree(idx, depth, new Set()))))
        || (st.filter === 'active' && (!!step || miss > 0));
      const dimCls = !matchFilter ? ' is-dim' : '';

      let children = '';
      if (step && !usedSteps.has(step.nid + ':' + step.r.id)) {
        const sk = step.nid + ':' + step.r.id;
        usedSteps.add(sk);
        const sm = metaByKey.get(sk);
        const initLeft = sm ? (sm[3] || step.rounds) : step.rounds;
        const stepEu = sm ? (sm[4] || 0) : Math.max(0, step.r.eu || 0);
        const stepEta = sm ? (sm[5] || 0) : ((step.rounds * Math.min(step.r.dur || 1, Math.sqrt(2 * Math.max(0.01, step.r.dur || 1)))));
        const n = nodesById.get(step.nid);
        const m = n ? catalog.machines[n.mIdx] : catalog.machineById[step.r.machines[0]];
        const mThumb = m ? GTSprites.getMachineThumbUrl(m, catalog.tiers[n?.vTier ?? m.minTier]?.color) : '';
        const collapsed = st.collapsed.has(sk);
        const hlCls = st.highlight === 'time' && stepEta >= maxEta * 0.35 ? ' hl-time'
          : (st.highlight === 'power' && stepEu >= maxEu * 0.35 ? ' hl-power' : '');
        const ins = collapsed ? '' : Object.entries(step.r.in).map(([ik, iq]) => {
          const cIdx = catalog.itemById[ik]?.idx;
          return cIdx != null ? renderNode(cIdx, iq * step.rounds, depth + 1, usedSteps) : '';
        }).join('');
        const extraStat = st.highlight === 'time' ? ` · ${fmtDur(stepEta)}` : (st.highlight === 'power' ? ` · ${fmtEu(stepEu)}EU/t` : '');
        children = `<div class="ae-branch">
          <div class="ae-tree-branch-head">
            <button type="button" class="ae-tree-node mach${hlCls}${dimCls}" data-ae-locate="${step.nid}" title="点击定位/打开 #${step.nid} ${esc(m?.name || '')} · ${esc(step.r.name)}${sm?.[6] ? ' (' + esc(sm[6]) + ')' : ''}">
              ${mThumb ? `<img src="${mThumb}" alt="">` : ''}
              <span>${esc(m?.name || step.r.name)}</span>
              <small>#${step.nid} · 余 ${fmt(step.rounds)}${isLiveJob && initLeft > step.rounds ? '/' + fmt(initLeft) : ''} 次${extraStat}</small>
            </button>
            <button type="button" class="ae-tree-fold" data-tree-fold="${esc(sk)}" title="${collapsed ? '展开子节点' : '折叠子节点'}">${collapsed ? '+' : '−'}</button>
          </div>
          ${ins ? `<div class="ae-tree-children">${ins}</div>` : ''}
        </div>`;
      } else if (miss > 0) {
        children = `<div class="ae-branch"><button type="button" class="ae-tree-node miss" data-part="${idx}"><span>缺</span><small>${fmtAeQty(it, miss)}</small></button></div>`;
      } else if (held > 0) {
        children = `<div class="ae-branch"><button type="button" class="ae-tree-node stock${dimCls}" data-part="${idx}"><span>↓</span><small>${fmtAeQty(it, Math.min(held, qty))}</small></button></div>`;
      }
      return `<div class="ae-tree-col">
        <button type="button" class="ae-tree-node item${miss > 0 ? ' is-miss' : ''}${isDone ? ' is-done' : ''}${dimCls}" data-part="${idx}" title="${esc(it.name)} ${it.fluid ? fmtAeQty(it, qty) : '× ' + fmt(qty)}">
          <img src="${GTSprites.getItemIconUrl(it, tc)}" alt="">
          <span>${esc(it.name)}</span>
          <small>${it.fluid ? fmtAeQty(it, qty) : '× ' + fmt(qty)} · ${esc(catalog.tiers[it.tier]?.code || '')}</small>
        </button>
        ${children}
      </div>`;
    };

    const rootIdx = catalog.itemById[targetId]?.idx ?? plan.item;
    const totalEta = Number.isFinite(etaSec) ? etaSec
      : (Array.isArray(stepMeta) ? stepMeta.reduce((acc, sm) => acc + (sm[5] || 0), 0) : 0);

    const existingWrap = container.querySelector(`[data-tree-key="${CSS.escape(key)}"]`);
    const buildInner = () => renderNode(rootIdx, targetQty, 0, new Set());
    const bindNodeClicks = (scope, rootElFn) => {
      scope.querySelectorAll('[data-part]').forEach(b => b.onclick = e => {
        e.stopPropagation();
        openItemSheet(catalog.items[+b.dataset.part].id);
      });
      scope.querySelectorAll('[data-ae-locate]').forEach(b => b.onclick = e => {
        e.stopPropagation();
        const nid = +b.dataset.aeLocate;
        if (isLiveJob) locateNodeOnGrid(nid);
        else openNodeSheet(nid);
      });
      scope.querySelectorAll('[data-tree-fold]').forEach(b => b.onclick = e => {
        e.stopPropagation();
        const sk = b.dataset.treeFold;
        if (st.collapsed.has(sk)) st.collapsed.delete(sk);
        else st.collapsed.add(sk);
        const rEl = rootElFn ? rootElFn() : scope.querySelector('.ae-tree-root');
        if (rEl) rEl.innerHTML = buildInner();
        bindNodeClicks(scope, rootElFn);
        if (onAfterMutate) onAfterMutate();
      });
    };
    const applyTransform = (stage) => {
      stage.style.transform = `translate(${st.tx}px, ${st.ty}px) scale(${st.zoom})`;
    };
    const fitToViewport = (vp, stage) => {
      const vw = vp.clientWidth || 640;
      const vh = vp.clientHeight || 360;
      const sw = Math.max(120, stage.scrollWidth || stage.offsetWidth || 300);
      const sh = Math.max(80, stage.scrollHeight || stage.offsetHeight || 200);
      const z = Math.max(0.28, Math.min(1.15, Math.min((vw - 24) / sw, (vh - 24) / sh)));
      st.zoom = Number(z.toFixed(3));
      st.tx = Math.round((vw - sw * st.zoom) / 2);
      st.ty = Math.round(Math.max(12, (vh - sh * st.zoom) / 2));
      st.fitted = true;
      applyTransform(stage);
      const zl = vp.parentElement?.querySelector('[data-tree-zoom-lbl]');
      if (zl) zl.textContent = `${Math.round(st.zoom * 100)}%`;
    };

    if (existingWrap) {
      // 原地更新树内容与 ETA；内容签名未变时零 innerHTML 重建，杜绝图标闪白与丢点击！
      const etaEl = existingWrap.querySelector('.ae-tree-eta');
      const nextEta = totalEta > 0 ? `预计 ${fmtDur(totalEta)}` : (isLiveJob ? '即将完成' : '');
      if (etaEl && etaEl.textContent !== nextEta) etaEl.textContent = nextEta;
      const rootEl = existingWrap.querySelector('.ae-tree-root');
      const treeSig = [
        st.filter, st.highlight, [...st.collapsed].sort().join(','),
        (plan.steps || []).map(a => `${a[0]}:${a[1]}:${Math.round((a[2] || 0) * 10)}`).join(';'),
        (missing || []).map(a => `${a[0]}:${Math.round(a[1] || 0)}`).join(','),
      ].join('|');
      if (rootEl && rootEl.dataset.treeSig !== treeSig) {
        rootEl.dataset.treeSig = treeSig;
        rootEl.innerHTML = buildInner();
        bindNodeClicks(existingWrap, () => existingWrap.querySelector('.ae-tree-root'));
      }
      return;
    }

    container.innerHTML = `<div class="ae-tree-wrap" data-tree-key="${esc(key)}">
      <div class="ae-tree-toolbar">
        <button type="button" class="chip ${st.filter === 'all' ? 'active' : ''}" data-tree-filter="all">全部</button>
        <button type="button" class="chip ${st.filter === 'miss' ? 'active' : ''}" data-tree-filter="miss">仅缺料</button>
        <button type="button" class="chip ${st.filter === 'active' ? 'active' : ''}" data-tree-filter="active">未完成</button>
        <button type="button" class="chip ${st.highlight === 'time' ? 'active' : ''}" data-tree-hl="time">高亮耗时</button>
        <button type="button" class="chip ${st.highlight === 'power' ? 'active' : ''}" data-tree-hl="power">高亮功耗</button>
        <button type="button" class="chip" data-tree-act="foldAll">折叠子项</button>
        <button type="button" class="chip" data-tree-act="unfoldAll">展开全部</button>
        <button type="button" class="chip" data-tree-act="zoomOut">−</button>
        <span class="mono tnum" data-tree-zoom-lbl style="font-size:10px;min-width:34px;text-align:center;">${Math.round(st.zoom * 100)}%</span>
        <button type="button" class="chip" data-tree-act="zoomIn">+</button>
        <button type="button" class="chip active" data-tree-act="fit">适应屏幕</button>
        <span class="ae-tree-eta mono tnum">${totalEta > 0 ? `预计 ${fmtDur(totalEta)}` : ''}</span>
      </div>
      <div class="ae-tree-viewport">
        <div class="ae-tree-stage"><div class="ae-tree-root">${buildInner()}</div></div>
      </div>
    </div>`;

    const wrap = container.querySelector('.ae-tree-wrap');
    const vp = wrap.querySelector('.ae-tree-viewport');
    const stage = wrap.querySelector('.ae-tree-stage');

    bindNodeClicks(wrap, () => wrap.querySelector('.ae-tree-root'));

    if (!st.fitted) requestAnimationFrame(() => fitToViewport(vp, stage));
    else applyTransform(stage);

    wrap.querySelectorAll('[data-tree-filter]').forEach(b => b.onclick = () => {
      st.filter = b.dataset.treeFilter;
      wrap.querySelectorAll('[data-tree-filter]').forEach(x => x.classList.toggle('active', x.dataset.treeFilter === st.filter));
      wrap.querySelector('.ae-tree-root').innerHTML = buildInner();
      bindNodeClicks(wrap);
    });
    wrap.querySelectorAll('[data-tree-hl]').forEach(b => b.onclick = () => {
      const next = b.dataset.treeHl;
      st.highlight = st.highlight === next ? 'none' : next;
      wrap.querySelectorAll('[data-tree-hl]').forEach(x => x.classList.toggle('active', x.dataset.treeHl === st.highlight));
      wrap.querySelector('.ae-tree-root').innerHTML = buildInner();
      bindNodeClicks(wrap);
    });
    wrap.querySelectorAll('[data-tree-act]').forEach(b => b.onclick = () => {
      const act = b.dataset.treeAct;
      if (act === 'fit') fitToViewport(vp, stage);
      else if (act === 'zoomIn' || act === 'zoomOut') {
        const oldZ = st.zoom;
        st.zoom = Number(Math.max(0.25, Math.min(2.2, oldZ * (act === 'zoomIn' ? 1.2 : 1 / 1.2))).toFixed(3));
        const vw = vp.clientWidth / 2, vh = vp.clientHeight / 2;
        st.tx = Math.round(vw - (vw - st.tx) * (st.zoom / oldZ));
        st.ty = Math.round(vh - (vh - st.ty) * (st.zoom / oldZ));
        applyTransform(stage);
        wrap.querySelector('[data-tree-zoom-lbl]').textContent = `${Math.round(st.zoom * 100)}%`;
      } else if (act === 'foldAll') {
        (plan.steps || []).forEach(arr => st.collapsed.add(`${arr[0]}:${arr[1]}`));
        wrap.querySelector('.ae-tree-root').innerHTML = buildInner();
        bindNodeClicks(wrap);
      } else if (act === 'unfoldAll') {
        st.collapsed.clear();
        wrap.querySelector('.ae-tree-root').innerHTML = buildInner();
        bindNodeClicks(wrap);
      }
    });

    // 平移拖动（不抢点击按钮，不触发滚动条重排）
    let drag = null;
    vp.onpointerdown = e => {
      if (e.target.closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, tx: st.tx, ty: st.ty, id: e.pointerId };
      vp.classList.add('panning');
      try { vp.setPointerCapture(e.pointerId); } catch {}
    };
    vp.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      st.tx = Math.round(drag.tx + (e.clientX - drag.x));
      st.ty = Math.round(drag.ty + (e.clientY - drag.y));
      applyTransform(stage);
    };
    const endDrag = e => {
      if (drag && (!e || e.pointerId === drag.id)) {
        drag = null;
        vp.classList.remove('panning');
      }
    };
    vp.onpointerup = endDrag;
    vp.onpointercancel = endDrag;
    vp.onwheel = e => {
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const oldZ = st.zoom;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      st.zoom = Number(Math.max(0.25, Math.min(2.2, oldZ * factor)).toFixed(3));
      st.tx = Math.round(mx - (mx - st.tx) * (st.zoom / oldZ));
      st.ty = Math.round(my - (my - st.ty) * (st.zoom / oldZ));
      applyTransform(stage);
      const zl = wrap.querySelector('[data-tree-zoom-lbl]');
      if (zl) zl.textContent = `${Math.round(st.zoom * 100)}%`;
    };
  }

  openJobTreeSheet = function(cpu, jobId) {
    const fetchTree = () => bridgeCall('craft', 'jobTree:' + cpu, '', jobId);
    const res = fetchTree();
    if (!res || !res.ok || !res.job) {
      toast(res?.msg || '该订单已完成或不存在', 'warn');
      return;
    }
    const j = res.job;
    const it = catalog.items[j.item];
    openSheet(`在途合成树 · CPU #${cpu + 1} #${jobId} · ${it?.name || ''}`, 'jobtree');
    const body = document.getElementById('sheetBody');
    body.innerHTML = `<div class="card-row" style="margin-bottom:4px;flex-shrink:0;">
      <span class="sub mono tnum" id="jtMeta">进度 ${Math.round((j.prog || 0) * 100)}% · 剩 ${j.remaining} 步 · ${j.workers || 0} 机协作 · 预计 ${fmtDur(j.etaSec || 0)}</span>
      <button type="button" class="btn sm" id="jtBackBtn">返回队列</button>
    </div><div id="jtTreeHost" style="flex:1;min-height:0;display:flex;flex-direction:column;"></div>`;
    body.querySelector('#jtBackBtn').onclick = () => { __activeJobTreeCtx = null; showJobs(); };
    const host = body.querySelector('#jtTreeHost');
    const renderTree = (jobObj) => {
      const targetIt = catalog.items[jobObj.item];
      const metaEl = body.querySelector('#jtMeta');
      if (metaEl) metaEl.textContent = `进度 ${Math.round((jobObj.prog || 0) * 100)}% · 剩 ${jobObj.remaining} 步 · ${jobObj.workers || 0} 机协作 · 预计 ${fmtDur(jobObj.etaSec || 0)}`;
      mountAeTree(host, {
        key: `job:${cpu}:${jobId}`,
        plan: jobObj,
        missing: [],
        targetId: targetIt?.id || '',
        targetQty: jobObj.qty,
        stepMeta: jobObj.stepMeta || [],
        etaSec: jobObj.etaSec || 0,
        isLiveJob: true,
      });
    };
    renderTree(j);
    __activeJobTreeCtx = {
      refresh: () => {
        if (sheetKind !== 'jobtree') { __activeJobTreeCtx = null; return; }
        const cur = fetchTree();
        if (!cur || !cur.ok || !cur.job) {
          toast('该订单已完成', 'ok');
          __activeJobTreeCtx = null;
          showJobs();
          return;
        }
        renderTree(cur.job);
      },
    };
  };

  /** A06/A07/M02/M03/M04/M05: 机器「高级」设置面板 */
  openNodeAdvSheet = function(nodeId) {
    const n = nodesById.get(nodeId);
    if (!n) return;
    const m = catalog.machines[n.mIdx];
    const effTier = effectiveTierOf(n, m);
    const allowed = catalog.recipes.filter(rec => rec.machines.includes(m.id) && supports(rec, effTier) && !(rec.eu < 0 || rec.steam < 0));
    const genFuels = m.generator ? catalog.recipes.filter(rec => rec.machines.includes(m.id) && supports(rec, effTier) && rec.eu < 0) : [];
    const loadAdv = () => bridgeCall('craft', 'nodeAdv', '', nodeId);
    let adv = loadAdv();
    if (!adv || !adv.ok) { toast(adv?.msg || '读取高级设置失败', 'err'); return; }
    let tab = m.generator ? 'fuel' : 'route';
    let lastPreviewHtml = '';

    openSheet(`高级设置 · ${displayMachineName(m, n.vTier)} #${n.id}`, 'nodeadv');
    const body = document.getElementById('sheetBody');

    const saveAdv = (patch) => {
      const res = bridgeCall('craft', 'setNodeAdv', JSON.stringify(patch), nodeId);
      toast(res?.msg || '保存失败', res?.ok ? 'ok' : 'err');
      if (res?.ok) { adv = loadAdv(); pollSnapshot(); render(); }
    };

    const render = () => {
      const curRecObj = adv.curRec ? catalog.recipeById[adv.curRec] : null;
      const bnIt = adv.bottleneck ? catalog.itemById[adv.bottleneck] : null;
      const prefSet = new Set(adv.prefRec || []);
      const banSet = new Set(adv.banRec || []);
      const loopSet = new Set(adv.loopRecs || []);
      const unreachSet = new Set(adv.unreachableRecs || []);
      const allSameModel = [...nodesById.values()].filter(x => x.mIdx === n.mIdx && x.id !== n.id);
      const itemOptions = catalog.items.map(it => `<option value="${esc(it.id)}">${esc(it.name)}</option>`).join('');

      let content = '';
      if (tab === 'fuel' && m.generator) {
        const isFission = m.id === 'fission_reactor';
        const curOrder = Array.isArray(adv.fuelOrder) ? [...adv.fuelOrder] : [];
        const fuelKeepMap = adv.fuelKeep || {};
        // 排序：已启用的按顺序在前，未启用的在后
        const sortedFuels = [
          ...curOrder.map(id => genFuels.find(x => x.id === id)).filter(Boolean),
          ...genFuels.filter(x => !curOrder.includes(x.id)),
        ];
        content = `<div class="card">
          <div class="micro-code mono">E05 // GENERATOR FUEL SWITCH & RESERVE</div>
          ${isFission ? `<div class="card alert-warn" style="padding:5px 8px;font-size:11px;color:var(--warn);">核燃料默认手选！仅在你显式勾选允许并开启自动切换后，裂变堆才会消耗对应燃料棒。</div>` : ''}
          <label class="adv-check-item" style="font-weight:700;">
            <input type="checkbox" id="advFuelAuto" ${adv.fuelAuto ? 'checked' : ''}>
            启用自动燃料切换（按以下顺序优先消耗满足保留量的燃料）
          </label>
          <div style="max-height:290px;overflow:auto;border:1px solid var(--line);" id="advFuelList">
            ${sortedFuels.map((fr, idx) => {
              const inList = curOrder.includes(fr.id);
              const fInId = Object.keys(fr.in || {})[0] || '';
              const fInName = fInId ? (catalog.itemById[fInId]?.name || fInId) : '无燃料';
              const keepVal = fInId ? (fuelKeepMap[fInId] || 0) : 0;
              return `<div class="adv-fuel-row" data-fuel-id="${esc(fr.id)}" data-fuel-in="${esc(fInId)}">
                <input type="checkbox" data-fuel-en="${esc(fr.id)}" ${inList ? 'checked' : ''}>
                <div style="flex:1;min-width:120px;"><b>${esc(fr.name)}</b><div class="sub mono">${fmtEu(-fr.eu)} EU/t · ${esc(fInName)}</div></div>
                ${fInId ? `<label class="sub" style="display:inline-flex;align-items:center;gap:3px;">保留≥<input type="number" min="0" step="1" data-fuel-keep="${esc(fInId)}" value="${keepVal}"></label>` : ''}
                <button type="button" class="btn sm" data-fuel-mv="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="btn sm" data-fuel-mv="dn" data-idx="${idx}" ${idx === sortedFuels.length - 1 ? 'disabled' : ''}>↓</button>
              </div>`;
            }).join('') || '<div class="sub" style="padding:10px;">当前电压无可用燃料配方。</div>'}
          </div>
          <div class="card-row">
            <span class="sub">当前允许 ${curOrder.length} 种燃料（默认关闭，旧档零影响）</span>
            <button type="button" class="btn primary" id="advSaveFuel">保存燃料策略</button>
          </div>
        </div>`;
      } else if (tab === 'route') {
        content = `<div class="card">
          <div class="micro-code mono">A06 // ROUTE POLICY & RECIPE PREFERENCE</div>
          <div class="sub">首选配方在 AE 递归中优先使用；禁用配方不会被本机选中。AE 会优先消耗已有中间品。</div>
          <select id="advRoutePolicy" class="search-input">
            ${ROUTE_POLICY_LABELS.map((lbl, i) => `<option value="${i}" ${adv.routePolicy === i ? 'selected' : ''}>${lbl}</option>`).join('')}
          </select>
          <div class="card-row"><span class="sub">检测到自循环 ${loopSet.size} 条 · 不可达/禁用 ${unreachSet.size} 条</span>
            <button type="button" class="btn sm primary" id="advSaveRoute">保存路线设置</button>
          </div>
          <div style="max-height:280px;overflow:auto;border:1px solid var(--line);">
            ${allowed.length ? allowed.map(rec => {
              const isPref = prefSet.has(rec.id), isBan = banSet.has(rec.id);
              const flags = [];
              if (loopSet.has(rec.id)) flags.push('<span class="tag warn mono">循环</span>');
              if (unreachSet.has(rec.id)) flags.push('<span class="tag mono">不可达</span>');
              return `<div class="adv-rec-row">
                <div class="adv-rname"><b>${esc(rec.name)}</b> ${flags.join(' ')}<div class="sub mono">${rec.eu > 0 ? fmtEu(rec.eu) + 'EU/t' : (rec.steam > 0 ? '蒸汽' : '')} · ${fmt(rec.dur)}s</div></div>
                <label class="sub" style="display:inline-flex;align-items:center;gap:2px;"><input type="checkbox" data-adv-pref="${esc(rec.id)}" ${isPref ? 'checked' : ''}>首选</label>
                <label class="sub" style="display:inline-flex;align-items:center;gap:2px;"><input type="checkbox" data-adv-ban="${esc(rec.id)}" ${isBan ? 'checked' : ''}>禁用</label>
              </div>`;
            }).join('') : '<div class="sub" style="padding:10px;">该机型在当前电压暂无加工配方。</div>'}
          </div>
        </div>`;
      } else if (tab === 'lists') {
        const minEntries = Object.entries(adv.minKeep || {});
        content = `<div class="card">
          <div class="micro-code mono">M02 // DEVICE PULL LISTS & MIN INPUT KEEP</div>
          <div class="sub">仅作用于<b>本台设备</b>，不修改全局库存保护。白名单非空时只允许拉取名单内原料。</div>
          <div class="sub" style="font-weight:700;">拉取白名单（${(adv.pullAllow || []).length}）</div>
          <div class="adv-list-chips">${(adv.pullAllow || []).map(id => `<span class="adv-chip">${esc(catalog.itemById[id]?.name || id)}<button type="button" data-rm-allow="${esc(id)}">×</button></span>`).join('') || '<span class="sub">不限制</span>'}</div>
          <div style="display:flex;gap:4px;"><select id="advAllowSel" class="search-input" style="flex:1;">${itemOptions}</select><button type="button" class="btn sm" id="advAddAllow">加入白名单</button></div>

          <div class="sub" style="font-weight:700;margin-top:4px;">拉取黑名单（${(adv.pullBlock || []).length}）</div>
          <div class="adv-list-chips">${(adv.pullBlock || []).map(id => `<span class="adv-chip">${esc(catalog.itemById[id]?.name || id)}<button type="button" data-rm-block="${esc(id)}">×</button></span>`).join('') || '<span class="sub">无</span>'}</div>
          <div style="display:flex;gap:4px;"><select id="advBlockSel" class="search-input" style="flex:1;">${itemOptions}</select><button type="button" class="btn sm" id="advAddBlock">加入黑名单</button></div>

          <div class="sub" style="font-weight:700;margin-top:4px;">原料最低保留库存（设备级）</div>
          <div class="adv-list-chips">${minEntries.map(([id, q]) => `<span class="adv-chip">${esc(catalog.itemById[id]?.name || id)} ≥ ${fmt(q)}<button type="button" data-rm-keep="${esc(id)}">×</button></span>`).join('') || '<span class="sub">未设置</span>'}</div>
          <div style="display:flex;gap:4px;"><select id="advKeepSel" class="search-input" style="flex:1;">${itemOptions}</select><input id="advKeepQty" class="search-input" type="number" min="1" value="64" style="width:90px;"><button type="button" class="btn sm" id="advAddKeep">设置</button></div>

          <div class="card-divider"></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn sm" id="advPrevLists">预览应用至同型号 (${allSameModel.length})</button>
            <button type="button" class="btn sm primary" id="advApplyLists">确认覆盖同型号</button>
          </div>
          ${lastPreviewHtml ? `<div class="adv-preview-box">${lastPreviewHtml}</div>` : ''}
        </div>`;
      } else if (tab === 'cond') {
        content = `<div class="card">
          <div class="micro-code mono">M03 // SINGLE-CONDITION START / STOP</div>
          <div class="sub">独立设置启动阈值与停止阈值（滞回避免闪烁）。若「启动 ≤ 停止」则为低启高停（补货/充电）；若「启动 &gt; 停止」则为高启低停（消耗/放电）。</div>
          <select id="advCondType" class="search-input">
            <option value="0" ${adv.condType === 0 ? 'selected' : ''}>关闭条件启停（保持常规运行）</option>
            <option value="1" ${adv.condType === 1 ? 'selected' : ''}>按指定物品库存</option>
            <option value="2" ${adv.condType === 2 ? 'selected' : ''}>按本机电池电量 (%)</option>
            <option value="3" ${adv.condType === 3 ? 'selected' : ''}>按本机输出目标</option>
          </select>
          <select id="advCondItem" class="search-input" ${adv.condType === 2 || adv.condType === 0 ? 'disabled' : ''}>
            ${catalog.items.map(it => `<option value="${esc(it.id)}" ${adv.condItem === it.id ? 'selected' : ''}>${esc(it.name)}</option>`).join('')}
          </select>
          <div class="grid-2">
            <label class="sub">启动阈值<input id="advCondOn" class="search-input" type="number" min="0" step="any" value="${adv.condStart || 0}"></label>
            <label class="sub">停止阈值<input id="advCondOff" class="search-input" type="number" min="0" step="any" value="${adv.condStop || 0}"></label>
          </div>
          <div class="card-row">
            <span class="sub">当前状态：${adv.condHold ? '已触发停机待命' : '允许运行'}</span>
            <button type="button" class="btn primary" id="advSaveCond">保存条件启停</button>
          </div>
        </div>`;
      } else if (tab === 'batch') {
        content = `<div class="card">
          <div class="micro-code mono">A07 // MODEL-WIDE AE & PATTERN LOCK</div>
          <div class="sub">先预览同型号设备兼容情况与不兼容原因，再执行批量接入或锁样板。</div>
          <div class="grid-2">
            <button type="button" class="btn sm" data-model-ae="link">预览批量接入 ME</button>
            <button type="button" class="btn sm" data-model-ae="unlink">预览批量断开 ME</button>
            <button type="button" class="btn sm" data-model-ae="lock">预览批量锁样板</button>
            <button type="button" class="btn sm" data-model-ae="unlock">预览批量解锁样板</button>
          </div>
        </div>
        <div class="card">
          <div class="micro-code mono">M04 // COPY SETTINGS TO OTHER MACHINES</div>
          <div class="sub">仅复制勾选项；不兼容的目标项将自动跳过并给出原因。</div>
          <div class="adv-check-grid" id="advCopyFlags">
            ${[
              ['recipe', '配方'], ['circuit', '电路'], ['mode', '工作模式'], ['limit', '并行上限'],
              ['cpu', 'AE 接入/锁'], ['priority', '优先级'], ['lists', '拉取名单/保留'], ['order', '库存目标'], ['adv', '路线/条件启停']
            ].map(([k, lbl]) => `<label class="adv-check-item"><input type="checkbox" value="${k}" ${['recipe', 'mode', 'priority', 'lists'].includes(k) ? 'checked' : ''}>${lbl}</label>`).join('')}
          </div>
          <div class="sub">目标：同型号其他设备（${allSameModel.length} 台）</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn sm" id="advCopyPrev" ${allSameModel.length ? '' : 'disabled'}>预览跳过项</button>
            <button type="button" class="btn sm primary" id="advCopyApply" ${allSameModel.length ? '' : 'disabled'}>确认复制设置</button>
          </div>
          ${lastPreviewHtml ? `<div class="adv-preview-box">${lastPreviewHtml}</div>` : ''}
        </div>`;
      }

      body.innerHTML = `<div class="m5-status-bar" style="margin-bottom:6px;">
        <span class="m5-lbl">M05 · ${esc(adv.waitLabel || '')}</span>
        <span class="sub" style="flex:1;min-width:140px;">当前配方：${esc(curRecObj?.name || '无')}（${esc(adv.recipeReason || '待命')}）${bnIt ? ` · 关键物品：${esc(bnIt.name)}` : ''}</span>
        <button type="button" class="btn sm" id="advBackNode">返回机器</button>
      </div>
      <div class="adv-tabs${m.generator ? ' cols-5' : ''}">
        ${m.generator ? `<button type="button" class="btn ${tab === 'fuel' ? 'active' : ''}" data-adv-tab="fuel">燃料切换</button>` : ''}
        <button type="button" class="btn ${tab === 'route' ? 'active' : ''}" data-adv-tab="route">配方路线</button>
        <button type="button" class="btn ${tab === 'lists' ? 'active' : ''}" data-adv-tab="lists">拉取名单</button>
        <button type="button" class="btn ${tab === 'cond' ? 'active' : ''}" data-adv-tab="cond">条件启停</button>
        <button type="button" class="btn ${tab === 'batch' ? 'active' : ''}" data-adv-tab="batch">批量与复制</button>
      </div>
      ${content}`;

      body.querySelector('#advBackNode').onclick = () => openNodeSheet(nodeId);
      body.querySelectorAll('[data-adv-tab]').forEach(b => b.onclick = () => {
        tab = b.dataset.advTab; lastPreviewHtml = ''; render();
      });

      const saveFuelBtn = body.querySelector('#advSaveFuel');
      if (saveFuelBtn) saveFuelBtn.onclick = () => {
        const autoOn = !!body.querySelector('#advFuelAuto')?.checked;
        const order = [];
        const keep = {};
        body.querySelectorAll('#advFuelList [data-fuel-id]').forEach(row => {
          const rid = row.dataset.fuelId;
          const cb = row.querySelector('[data-fuel-en]');
          if (cb?.checked) order.push(rid);
          const inp = row.querySelector('[data-fuel-keep]');
          if (inp && Number(inp.value) > 0) keep[inp.dataset.fuelKeep] = Number(inp.value);
        });
        saveAdv({ fuelAuto: autoOn, fuelOrder: order, fuelKeep: keep });
      };
      body.querySelectorAll('[data-fuel-mv]').forEach(b => b.onclick = () => {
        const dir = b.dataset.fuelMv === 'up' ? -1 : 1;
        const rows = [...body.querySelectorAll('#advFuelList [data-fuel-id]')];
        const i = Number(b.dataset.idx), j = i + dir;
        if (j < 0 || j >= rows.length) return;
        const order = rows.map(r => r.dataset.fuelId);
        const enSet = new Set(rows.filter(r => r.querySelector('[data-fuel-en]')?.checked).map(r => r.dataset.fuelId));
        [order[i], order[j]] = [order[j], order[i]];
        adv.fuelOrder = order.filter(id => enSet.has(id));
        if (!adv.fuelOrder.length) adv.fuelOrder = order;
        const keep = {};
        rows.forEach(r => { const inp = r.querySelector('[data-fuel-keep]'); if (inp && Number(inp.value) > 0) keep[inp.dataset.fuelKeep] = Number(inp.value); });
        adv.fuelKeep = keep;
        render();
      });
      const saveRouteBtn = body.querySelector('#advSaveRoute');
      if (saveRouteBtn) saveRouteBtn.onclick = () => {
        const pref = [...body.querySelectorAll('[data-adv-pref]:checked')].map(el => el.dataset.advPref);
        const ban = [...body.querySelectorAll('[data-adv-ban]:checked')].map(el => el.dataset.advBan);
        const rp = Number(body.querySelector('#advRoutePolicy').value) || 0;
        saveAdv({ prefRec: pref, banRec: ban, routePolicy: rp });
      };
      const addAllow = body.querySelector('#advAddAllow');
      if (addAllow) addAllow.onclick = () => {
        const id = body.querySelector('#advAllowSel').value;
        saveAdv({ pullAllow: [...new Set([...(adv.pullAllow || []), id])] });
      };
      body.querySelectorAll('[data-rm-allow]').forEach(b => b.onclick = () => {
        saveAdv({ pullAllow: (adv.pullAllow || []).filter(x => x !== b.dataset.rmAllow) });
      });
      const addBlock = body.querySelector('#advAddBlock');
      if (addBlock) addBlock.onclick = () => {
        const id = body.querySelector('#advBlockSel').value;
        saveAdv({ pullBlock: [...new Set([...(adv.pullBlock || []), id])] });
      };
      body.querySelectorAll('[data-rm-block]').forEach(b => b.onclick = () => {
        saveAdv({ pullBlock: (adv.pullBlock || []).filter(x => x !== b.dataset.rmBlock) });
      });
      const addKeep = body.querySelector('#advAddKeep');
      if (addKeep) addKeep.onclick = () => {
        const id = body.querySelector('#advKeepSel').value;
        const q = Math.max(1, Number(body.querySelector('#advKeepQty').value) || 0);
        saveAdv({ minKeep: { ...(adv.minKeep || {}), [id]: q } });
      };
      body.querySelectorAll('[data-rm-keep]').forEach(b => b.onclick = () => {
        const next = { ...(adv.minKeep || {}) }; delete next[b.dataset.rmKeep];
        saveAdv({ minKeep: next });
      });
      const prevLists = body.querySelector('#advPrevLists');
      if (prevLists) prevLists.onclick = () => {
        const r = bridgeCall('craft', 'batchModelAdv', JSON.stringify({ nodeId }), 0);
        const list = (r?.conflicts || []).map(c => `<div>#${c.id}（车间${c.zone + 1}）：${esc(c.reason)}</div>`).join('');
        lastPreviewHtml = `<b>${esc(r?.msg || '')}</b>${list ? `<div style="color:var(--warn);margin-top:4px;">冲突提醒：<br>${list}</div>` : '<div style="color:var(--ok);margin-top:4px;">未发现冲突。</div>'}`;
        render();
      };
      const applyLists = body.querySelector('#advApplyLists');
      if (applyLists) applyLists.onclick = () => {
        const r = bridgeCall('craft', 'batchModelAdv', JSON.stringify({ nodeId }), 1);
        toast(r?.msg || '应用失败', r?.ok ? 'ok' : 'err');
        if (r?.ok) { lastPreviewHtml = ''; pollSnapshot(); render(); }
      };
      const condTypeSel = body.querySelector('#advCondType');
      if (condTypeSel) condTypeSel.onchange = () => {
        const ct = Number(condTypeSel.value) || 0;
        body.querySelector('#advCondItem').disabled = (ct === 0 || ct === 2);
      };
      const saveCond = body.querySelector('#advSaveCond');
      if (saveCond) saveCond.onclick = () => {
        const onV = Number(body.querySelector('#advCondOn').value);
        const offV = Number(body.querySelector('#advCondOff').value);
        if (!Number.isFinite(onV) || !Number.isFinite(offV) || onV < 0 || offV < 0) {
          toast('阈值须为非负有限数字', 'err');
          return;
        }
        saveAdv({
          condType: Number(body.querySelector('#advCondType').value) || 0,
          condItem: body.querySelector('#advCondItem').value,
          condStart: onV,
          condStop: offV,
        });
      };
      body.querySelectorAll('[data-model-ae]').forEach(b => b.onclick = () => {
        const op = b.dataset.modelAe;
        const r = bridgeCall('craft', 'batchModelAe', JSON.stringify({ nodeId, op, preview: true }), 0);
        const inc = (r?.incompat || []).map(x => `<div>#${x.id}（车间${x.zone + 1}）：${esc(x.reason)}</div>`).join('');
        lastPreviewHtml = `<div><b>${esc(r?.msg || '')}</b></div>
          ${inc ? `<div style="color:var(--warn);margin-top:4px;">不兼容设备（将跳过）：<br>${inc}</div>` : '<div style="color:var(--ok);margin-top:4px;">全部同型号设备均兼容。</div>'}
          <button type="button" class="btn sm primary" id="advConfirmModelAe" style="margin-top:6px;">确认执行（影响 ${r?.changed || 0} 台）</button>`;
        render();
        const cf = body.querySelector('#advConfirmModelAe');
        if (cf) cf.onclick = () => {
          const r2 = bridgeCall('craft', 'batchModelAe', JSON.stringify({ nodeId, op, preview: false }), 0);
          toast(r2?.msg || '执行失败', r2?.ok ? 'ok' : 'err');
          if (r2?.ok) { lastPreviewHtml = ''; pollSnapshot(); render(); }
        };
      });
      const collectFlags = () => {
        const fl = {};
        body.querySelectorAll('#advCopyFlags input[type="checkbox"]').forEach(cb => { fl[cb.value] = cb.checked; });
        return fl;
      };
      const copyPrev = body.querySelector('#advCopyPrev');
      if (copyPrev) copyPrev.onclick = () => {
        const r = bridgeCall('craft', 'copyNodeSettings', JSON.stringify({
          srcId: nodeId, targets: allSameModel.map(x => x.id), flags: collectFlags(),
        }), 0);
        const sk = (r?.skips || []).map(x => `<div>#${x.id} · ${esc(x.field)}：${esc(x.reason)}</div>`).join('');
        lastPreviewHtml = `<b>${esc(r?.msg || '')}</b>${sk ? `<div style="color:var(--warn);margin-top:4px;">将跳过：<br>${sk}</div>` : '<div style="color:var(--ok);margin-top:4px;">全部勾选项均可复制。</div>'}`;
        render();
      };
      const copyApply = body.querySelector('#advCopyApply');
      if (copyApply) copyApply.onclick = () => {
        const r = bridgeCall('craft', 'copyNodeSettings', JSON.stringify({
          srcId: nodeId, targets: allSameModel.map(x => x.id), flags: collectFlags(),
        }), 1);
        toast(r?.msg || '复制失败', r?.ok ? 'ok' : 'err');
        if (r?.ok) { lastPreviewHtml = ''; pollSnapshot(); render(); }
      };
    };
    render();
    revealSheet();
  };

  function showJobs(){
    __activeJobTreeCtx = null;
    openSheet(`ME ${snap?.numCpus || 4}-CPU 并发任务队列`,'jobs');
    const body=document.getElementById('sheetBody');
    body.innerHTML='<button class="btn primary">新建合成任务</button><div id="jobsDoneBox"></div><div id="tasks" class="stack-list"></div>';
    body.firstChild.onclick=()=>terminal();
    refreshJobs();
  }
  function refreshJobs(){
    const doneBox=document.getElementById('jobsDoneBox');
    if(doneBox){
      const dHtml=renderDoneStripHtml();
      if(doneBox.dataset.sig!==dHtml){
        doneBox.dataset.sig=dHtml;
        doneBox.innerHTML=dHtml;
        bindDoneStrip(doneBox,refreshJobs);
      }
    }
    const list=document.getElementById('tasks');
    if(!list)return;
    const jobs=snap.jobs||[];
    const ids=jobs.map(j=>`${j.cpu||0}:${j.id}`).join(',');
    if(list.dataset.ids!==ids){
      list.dataset.ids=ids;
      list.innerHTML=jobs.map(j=>`<div class="card">
        <div class="card-row">
          <b><span class="tag mono active">CPU #${(j.cpu||0)+1}</span> #${j.id} · ${esc(catalog.items[j.item].name)} ${catalog.items[j.item]?.fluid ? fmtAeQty(catalog.items[j.item], j.qty) : '× ' + fmt(j.qty)}</b>
          <span class="sub mono tnum" id="jpct${j.cpu||0}_${j.id}">0%</span>
        </div>
        <div class="bar-track" style="height:4px;"><div class="bar-fill" id="jbar${j.cpu||0}_${j.id}" style="width:0%;"></div></div>
        <div style="display:flex;gap:4px;">
          <button class="btn" style="flex:1;" id="step${j.cpu||0}_${j.id}"></button>
          <button class="btn sm" data-job-tree="${j.cpu||0}:${j.id}">树</button>
        </div>
        <button class="btn danger" data-cancel="${j.id}" data-cpu="${j.cpu||0}">${j.workerLimit?'停止库存请求并返还余料':'取消并返还余料'}</button></div>`).join('')||'<div class="card">当前没有未完成的订单</div>';
      list.querySelectorAll('[data-job-tree]').forEach(b=>b.onclick=()=>{
        const [c,id]=b.dataset.jobTree.split(':').map(Number);
        openJobTreeSheet(c,id);
      });
      list.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>{
        if(!b.dataset.ask){b.dataset.ask=1;b.textContent='再次点击确认取消';return;}
        const res=bridgeCall('craft','cancel:'+(b.dataset.cpu||'0'),'',Number(b.dataset.cancel));
        if(!res.ok)toast(res.msg,'err');
        if(res.ok){
          const cancelId=Number(b.dataset.cancel);
          let touched=false;
          for(const x of pendingAeBuilds){
            if(x.cpu===res.cpu && Array.isArray(x.jobIds) && x.jobIds.includes(cancelId)){
              x.jobIds=x.jobIds.filter(id=>id!==cancelId);
              touched=true;
            }
          }
          if(touched){
            savePendingBuilds();
            toast('已取消该子订单；待建自动合成仍保留，可继续补料或点卡片 × 取消','accent');
          }
        }
        pollSnapshot();
      });
    }
    const headByCpu=new Set();
    jobs.forEach(j=>{
      const cIdx=j.cpu||0;
      const isHead=!headByCpu.has(cIdx);
      headByCpu.add(cIdx);
      const [id,r,left]=j.steps[0],n=nodesById.get(id);
      const pct=Math.max(0,Math.min(100,Math.round((typeof j.prog==='number'?j.prog:(j.done/Math.max(1,j.done+j.remaining)))*100)));
      const pEl=document.getElementById(`jpct${cIdx}_${j.id}`);
      const barEl=document.getElementById(`jbar${cIdx}_${j.id}`);
      if(pEl) pEl.textContent=`${pct}%${j.workers>1?` · ${j.workers}机并行`:''}`;
      if(barEl) barEl.style.width=`${pct}%`;
      const b=document.getElementById(`step${cIdx}_${j.id}`);
      if(!b)return;
      b.textContent=`${isHead?(STATUS_TEXT[n?.status]||'运行中'):'排队'} · ${j.done+1}/${j.done+j.remaining} · #${id} ${catalog.recipeById[r].name} · 余 ${fmt(left)} 次`;
      b.onclick=()=>openNodeSheet(id);
    });
  }
  function missingEntriesOf(costMap) {
    const out = [];
    for (const [id, rawQty] of Object.entries(costMap || {})) {
      const it = catalog.itemById[id];
      if (!it) continue;
      const need = Number(rawQty) || 0;
      const have = stockOf(it.idx);
      const miss = need - have;
      if (miss > 1e-6) out.push([id, Math.max(1, Math.ceil(miss - 1e-6))]);
    }
    return out;
  }

  function openMissingCraftSheet(costMap, title, context = null) {
    const entries = missingEntriesOf(costMap);
    if (!entries.length) { toast('当前材料已齐全，无需补料', 'ok'); return; }
    const chainedSet = new Set(); // Track items added via AE2 prerequisite chaining
    const numCpus = snap?.numCpus || 4;
    const allJobs = snap?.jobs || [];
    const cpuCount = c => allJobs.filter(j => (j.cpu || 0) === c).length;
    if (cpuCount(aeSelectedCpu) >= 16) {
      let best = 0;
      for (let c = 1; c < numCpus; c++) if (cpuCount(c) < cpuCount(best)) best = c;
      aeSelectedCpu = best;
    }
    const checked = new Set(entries.map(([id]) => id));
    const hasCraftableRecipe = (itemId) => catalog.recipes.some(r => r.out[itemId] !== undefined && !(r.eu < 0 || r.steam < 0));
    const computePlan = () => {
      const activePairs = entries.filter(([id]) => checked.has(id));
      const plan = activePairs.length > 0
        ? bridgeCall('craft', 'planBatch:' + aeSelectedCpu, JSON.stringify(activePairs), 0)
        : { ok: false, cpu: aeSelectedCpu, ready: 0, total: 0, items: [], msg: '未勾选任何缺料项' };
      return { activePairs, plan };
    };
    const collectChainPrereqs = (plan) => {
      const existing = new Set(entries.map(([id]) => id));
      const acc = new Map();
      for (const info of (plan?.items || [])) {
        if (info.ok || !Array.isArray(info.missing)) continue;
        for (const [subIdx, subQty] of info.missing) {
          const it = catalog.items[subIdx];
          if (!it || existing.has(it.id)) continue;
          const q = Math.max(1, Math.ceil((Number(subQty) || 0) - 1e-6));
          acc.set(it.id, (acc.get(it.id) || 0) + q);
        }
      }
      const list = [...acc.entries()].map(([id, qty]) => ({ id, qty, craftable: hasCraftableRecipe(id) }));
      return list;
    };

    const init = computePlan();
    const initPlanById = new Map((init.plan?.items || []).map(x => [x.id, x]));
    const initReady = init.plan?.ready || 0;

    openSheet(`AE 补齐缺料 · ${title}`, 'missing', true);
    const body = document.getElementById('sheetBody');

    const cpuBtns = Array.from({ length: numCpus }, (_, c) => {
      const cnt = cpuCount(c);
      return `<button type="button" class="miss-cpu-btn ${aeSelectedCpu === c ? 'active' : ''}" data-miss-cpu="${c}">
        <span>CPU #${c + 1}</span>
        <small class="mono tnum">${cnt}/16</small>
      </button>`;
    }).join('');

    const rowMeta = (id, missQty, info, on) => {
      const missText = info?.missing?.length
        ? '缺：' + info.missing.slice(0, 3).map(([i, q]) => {
          const mi = catalog.items[i];
          return `${mi?.name || i}${mi?.fluid ? ' ' + fmtAeQty(mi, q) : '×' + fmt(q)}`;
        }).join('、') + (info.missing.length > 3 ? ' 等' : '')
        : '';
      return {
        cls: !on ? 'off' : (info?.ok ? 'ok' : 'err'),
        tagCls: !on ? '' : (info?.ok ? 'ok' : 'warn'),
        tagTxt: !on ? '跳过' : (info?.ok ? '可合成' : '缺前置'),
        statusColor: !on ? 'var(--muted)' : (info?.ok ? 'var(--ok)' : 'var(--err)'),
        statusLine: !on
          ? '已跳过（不占用共享原料）'
          : (info?.ok
            ? `可自动合成 · ${info.steps} 步`
            : (info?.msg || '无法自动合成') + (missText ? ` · ${missText}` : '')),
      };
    };

    const buildRowEl = (id, missQty, info) => {
      const it = catalog.itemById[id];
      const tc = catalog.tiers[it.tier]?.color;
      const need = Number(costMap[id]) || missQty;
      const have = stockOf(it.idx);
      const on = checked.has(id);
      const isChain = chainedSet.has(id);
      const meta = rowMeta(id, missQty, on ? info : null, on);
      const row = document.createElement('div');
      row.className = `miss-row ${meta.cls}${isChain ? ' chained' : ''}`;
      row.dataset.missRow = id;
      row.innerHTML = `
        <input type="checkbox" class="miss-check" data-miss-toggle="${esc(id)}" ${on ? 'checked' : ''} aria-label="勾选 ${esc(it.name)}">
        <img class="item-icon" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />
        <div class="miss-info">
          <div class="miss-head">
            ${isChain ? '<span class="tag chain-tag mono">串联</span>' : ''}
            <span class="miss-name">${esc(it.name)}</span>
            <span class="tag ${meta.tagCls} mono tnum" data-miss-tag="${esc(id)}">${meta.tagTxt}</span>
          </div>
          <div class="sub tnum">${isChain ? `前置补量 <b>${fmtAeQty(it, missQty)}</b>` : `现有 ${fmtAeQty(it, have)} / 需要 ${fmtAeQty(it, need)} · <b>补 ${fmtAeQty(it, missQty)}</b>`}${it.fluid ? ` (${fmt(missQty)} mB)` : ''}</div>
          <div class="sub" data-miss-status="${esc(id)}" style="color:${meta.statusColor};">${esc(meta.statusLine)}</div>
        </div>
        <div class="miss-acts">
          <button type="button" class="btn sm" data-miss-detail="${esc(id)}" data-miss-qty="${missQty}">树</button>
          <button type="button" class="btn sm" data-miss-src="${esc(id)}">源</button>
          <button type="button" class="btn sm" data-miss-nei="${esc(id)}">NEI</button>
        </div>
      `;
      row.querySelector('[data-miss-toggle]').onchange = e => {
        if (e.target.checked) checked.add(id);
        else checked.delete(id);
        patch();
      };
      row.querySelector('[data-miss-detail]').onclick = () => terminal(it, Number(missQty) || 1);
      row.querySelector('[data-miss-src]').onclick = () => openItemSheet(id);
      row.querySelector('[data-miss-nei]').onclick = () => { closeSheet(); openInNei(id, 'recipe'); };
      return row;
    };

    const autoHint = context?.kind === 'stack'
      ? `补料齐后引擎将自动为 #${context.nodeId} 堆叠 +${context.count || 1}`
      : (context?.kind === 'craft'
        ? `补料齐后引擎将自动合成 ×${context.count || 1} 存入独立机器库存（不散在缓存）`
        : (context?.kind === 'place' ? '补料齐后引擎将自动合成目标机器入库（不散在缓存），并提示一键放置' : ''));

    const tmp = document.createElement('div');
    tmp.innerHTML = `
      <div class="card">
        <div class="micro-code mono">AE2 // SHARED-STOCK BATCH PLAN</div>
        <div class="sub">按勾选顺序共享核算库存原料，支持一键串联补齐前置。${autoHint ? `<br><b style="color:var(--ok);">✓ ${esc(autoHint)}</b>` : ''}</div>
        <div class="miss-cpu-strip">${cpuBtns}</div>
        <div class="card-row">
          <span class="sub tnum" id="missTotalLine">缺料 ${entries.length} 项 · 勾选 ${init.activePairs.length} 项</span>
          <span class="sub tnum" id="missReadyLine" style="font-weight:800;color:${initReady > 0 ? 'var(--ok)' : 'var(--warn)'};">可合成 ${initReady} 项</span>
        </div>
      </div>
      <div class="card miss-chain-box hidden" id="missChainBox">
        <div class="card-row" style="align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="flex:1;min-width:160px;">
            <div class="micro-code mono">AE2 // AUTO-CHAIN PREREQUISITES</div>
            <div class="sub" id="missChainText"></div>
          </div>
          <button type="button" class="btn sm btn-ae-miss" id="missChainBtn">串联展开前置</button>
        </div>
      </div>
      <div class="miss-list" id="missListBox"></div>
      <div class="miss-foot">
        <button type="button" class="btn" id="missCancelBtn">关闭</button>
        <button type="button" class="btn" id="missSubmitBtn" ${initReady > 0 ? '' : 'disabled'}>提交 (${initReady})</button>
        <button type="button" class="btn primary" id="missTrackBtn" ${initReady > 0 ? '' : 'disabled'}>提交并追踪 (${initReady})</button>
      </div>
    `;
    const listBox = tmp.querySelector('#missListBox');
    for (const [id, missQty] of entries) {
      listBox.appendChild(buildRowEl(id, missQty, initPlanById.get(id)));
    }
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    body.replaceChildren(frag);
    revealSheet();

    const syncChainBox = (plan) => {
      const prereqs = collectChainPrereqs(plan);
      const craftable = prereqs.filter(x => x.craftable);
      const box = body.querySelector('#missChainBox');
      if (!box) return;
      if (!prereqs.length) { box.classList.add('hidden'); return; }
      box.classList.remove('hidden');
      const txt = body.querySelector('#missChainText');
      if (txt) {
        txt.textContent = `缺少前置：${prereqs.slice(0, 4).map(x => {
          const pi = catalog.itemById[x.id];
          return `${pi?.name || x.id}${pi?.fluid ? ' ' + fmtAeQty(pi, x.qty) : '×' + fmt(x.qty)}`;
        }).join('、')}${prereqs.length > 4 ? '…' : ''}（${craftable.length} 项可自动串联）`;
      }
      const btn = body.querySelector('#missChainBtn');
      if (btn) {
        btn.disabled = craftable.length === 0;
        btn.textContent = craftable.length > 0 ? `串联补齐前置 (+${craftable.length})` : '前置无可用配方';
        btn.onclick = () => {
          const lb = body.querySelector('#missListBox');
          const added = [];
          for (const item of craftable) {
            entries.unshift([item.id, item.qty]);
            checked.add(item.id);
            chainedSet.add(item.id);
            added.push(item);
          }
          if (lb && added.length) {
            const addFrag = document.createDocumentFragment();
            for (const item of added) addFrag.appendChild(buildRowEl(item.id, item.qty, null));
            lb.prepend(addFrag);
          }
          toast(`已自动串联前置 ${added.length} 项`, 'ok');
          patch();
        };
      }
    };

    // In-place patch on CPU / checkbox / chain changes — zero DOM teardown, zero icon flicker
    const patch = () => {
      const { activePairs, plan } = computePlan();
      const planById = new Map((plan?.items || []).map(x => [x.id, x]));
      const readyCount = plan?.ready || 0;

      body.querySelectorAll('[data-miss-cpu]').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.missCpu) === aeSelectedCpu);
      });
      const totalEl = body.querySelector('#missTotalLine');
      if (totalEl) totalEl.textContent = `缺料 ${entries.length} 项 · 勾选 ${activePairs.length} 项`;
      const readyEl = body.querySelector('#missReadyLine');
      if (readyEl) {
        readyEl.textContent = `可合成 ${readyCount} 项`;
        readyEl.style.color = readyCount > 0 ? 'var(--ok)' : 'var(--warn)';
      }
      for (const [id, missQty] of entries) {
        const on = checked.has(id);
        const meta = rowMeta(id, missQty, on ? planById.get(id) : null, on);
        const rowEl = body.querySelector(`[data-miss-row="${CSS.escape(id)}"]`);
        if (rowEl) rowEl.className = `miss-row ${meta.cls}${chainedSet.has(id) ? ' chained' : ''}`;
        const tagEl = body.querySelector(`[data-miss-tag="${CSS.escape(id)}"]`);
        if (tagEl) {
          tagEl.className = `tag ${meta.tagCls} mono tnum`;
          tagEl.textContent = meta.tagTxt;
        }
        const stEl = body.querySelector(`[data-miss-status="${CSS.escape(id)}"]`);
        if (stEl) {
          stEl.style.color = meta.statusColor;
          stEl.textContent = meta.statusLine;
        }
      }
      const subBtn = body.querySelector('#missSubmitBtn');
      const trkBtn = body.querySelector('#missTrackBtn');
      if (subBtn) { subBtn.disabled = readyCount <= 0; subBtn.textContent = `提交 (${readyCount})`; }
      if (trkBtn) { trkBtn.disabled = readyCount <= 0; trkBtn.textContent = `提交并追踪 (${readyCount})`; }
      syncChainBox(plan);
    };

    syncChainBox(init.plan);
    body.querySelectorAll('[data-miss-cpu]').forEach(b => b.onclick = () => {
      const next = Number(b.dataset.missCpu);
      if (next === aeSelectedCpu) return;
      aeSelectedCpu = next;
      patch();
    });
    body.querySelector('#missCancelBtn').onclick = closeSheet;

    const doSubmit = (track) => {
      if (!hasNative) return toast('自动合成需要 Android 模拟引擎', 'err');
      const pairs = entries.filter(([id]) => checked.has(id));
      if (!pairs.length) return;
      const res = bridgeCall('craft', 'submitBatch:' + aeSelectedCpu, JSON.stringify(pairs), 0);
      toast(res?.msg || '提交失败', res?.ok ? 'ok' : 'err');
      if (res?.ok) {
        if (context && ['place', 'craft', 'stack'].includes(context.kind)) addPendingBuild({ ...context, autoCraft: true,
          cpu:res.cpu,jobIds:res.items.filter(x=>x.ok&&x.jobId).map(x=>x.jobId) });
        haptic(14);
        pollSnapshot();
        if (track) showJobs();
        else closeSheet();
      } else {
        patch();
      }
    };
    body.querySelector('#missSubmitBtn').onclick = () => doSubmit(false);
    body.querySelector('#missTrackBtn').onclick = () => doSubmit(true);
  }

  function terminal(it, initialQty){
    __activeJobTreeCtx = null;
    openSheet('AE 合成计划终端','cpu');
    const body=document.getElementById('sheetBody');
    const linked=[...nodesById.values()].filter(n=>n.cpu&&n.en).length;
    const allJobs=snap.jobs||[];
    const numCpus=snap.numCpus||4;
    const aeParMult=snap.aeParMult||8;
    // A01: 自动选空闲 CPU（若无空则选队列最短），并保留玩家手选
    const pickIdleCpu=()=>{
      for(let c=0;c<numCpus;c++){ if(!allJobs.some(j=>(j.cpu||0)===c)) return c; }
      let best=0, bestLen=Infinity;
      for(let c=0;c<numCpus;c++){ const l=allJobs.filter(j=>(j.cpu||0)===c).length; if(l<bestLen){bestLen=l;best=c;} }
      return best;
    };
    if(aeSelectedCpu>=numCpus || allJobs.some(j=>(j.cpu||0)===aeSelectedCpu)) aeSelectedCpu=pickIdleCpu();
    const estKb=Math.max(0.05,((allJobs.length*0.32)+(linked*0.08))).toFixed(2);
    let viewMode='grid', sortAsc=true, lastResult=null, lastTargetId=null, lastQty=1, maxCraftInfo=null;

    const cpuCardsHtml=()=>{
      let h='';
      for(let c=0;c<numCpus;c++){
        const q=allJobs.filter(j=>(j.cpu||0)===c);
        const kb=(Math.max(0.08,q.length*0.32)).toFixed(2);
        h+=`<button class="ae-cpu-card ${aeSelectedCpu===c?'active':''}" data-select-cpu="${c}">
          <div class="ae-cpu-title">CPU #${c+1} <span>${q.length?'运行中':'空闲'}</span></div>
          <div class="ae-cpu-meta mono tnum"><span>${kb} KB</span><span>队列 ${q.length}/16</span></div>
        </button>`;
      }
      return h;
    };

    body.innerHTML=`<div class="ae-shell">
      <aside class="ae-cpu-rail">
        <div class="ae-rail-head">
          <button class="ae-mini-btn" id="aeSortBtn" title="切换排序">AZ</button>
          <button class="ae-mini-btn" id="aeAutoCpuBtn" title="自动选空闲 CPU">空</button>
          <button class="ae-mini-btn" id="queue" title="查看全队列">队列 ${allJobs.length}</button>
        </div>
        <div class="ae-cpu-list" id="aeCpuList">${cpuCardsHtml()}</div>
        <div class="ae-rail-note">${numCpus} 核 / ${aeParMult}x 并行。流体按 B 下单（1 B = 1000 mB）。</div>
      </aside>
      <section class="ae-main">
        <div class="ae-topbar">
          <div class="ae-title mono tnum" id="aePlanTitle">合成计划 · CPU #${aeSelectedCpu+1} · ${estKb} KB</div>
          <div id="aeStats" class="mono"></div><div class="ae-tools">
            <button class="ae-icon-btn" id="aeUpgJump" title="升级 AE2 核心与并行" aria-label="升级AE2">升级</button>
            <button class="ae-icon-btn" id="aeExpand" aria-pressed="false" aria-label="展开合成计划">展开</button>
            <button class="ae-icon-btn" id="aeViewToggle" title="切换网格/树状图" aria-label="切换树状图">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="3" width="6" height="5"/><rect x="3" y="16" width="6" height="5"/><rect x="15" y="16" width="6" height="5"/><path d="M12 8v4M6 16v-4h12v4"/></svg>
            </button>
            <button class="ae-icon-btn" id="aeOptBtn" title="样板编码与锁定管理" aria-label="样板优化">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 4v6c0 5-3.5 7.5-8 8-4.5-.5-8-3-8-8V7l8-4z"/><path d="M9 12l2 2 4-4"/></svg>
            </button>
          </div>
        </div>
        <div id="aeTermDone">${renderDoneStripHtml()}</div>
        <div class="ae-query-row">
          <input class="search-input" id="patternQuery" placeholder="搜索目标物品或 ID">
          <select id="pattern" class="search-input"></select>
          <input id="count" class="search-input ae-qty" type="text" inputmode="decimal" value="1" placeholder="1 / 1k / 2.5M" aria-label="追加数量">
          <button class="btn" id="aeMaxBtn" title="纯预览估算最大可合成数量">上限</button>
          <button class="btn primary" id="preview">预览追加生产</button>
        </div>
        <div class="ae-qty-bar">
          ${[['1','×1'],['16','×16'],['64','×64'],['1024','×1024'],['1M','×1M']].map(([v,lbl])=>`<button type="button" class="chip mono" data-ae-q="${v}">${lbl}</button>`).join('')}
          <span class="ae-max-hint mono tnum" id="aeMaxHint">支持后缀 1k / 2.5M / 1G</span>
        </div>
        <div id="previewBody" class="ae-plan-area">
          <div class="ae-empty">选择目标物品与数量后点击「预览追加生产」。<br>支持 <b>${numCpus}-CPU 并发 · ${aeParMult}x 并行</b> · 多台同配方机器自动协作分担 · 右上角切换 <b>树状图</b>。</div>
        </div>
        <div class="ae-footer">
          <button class="ae-cpu-strip mono tnum" id="aeCpuCycle" type="button">
            <span>合成CPU: #${aeSelectedCpu+1}（点击轮换）</span>
            <span>${numCpus} 核 · ${aeParMult}x 并行 · 已接入 ${linked} 台</span>
          </button>
          <div class="ae-actions">
            <button class="btn" id="aeCancelBtn">取消</button>
            <button class="btn" id="submitDirect" disabled>开始</button>
            <button class="btn primary" id="submitJob" disabled>开始并追踪</button>
          </div>
        </div>
      </section>
    </div>`;

    const el=id=>document.getElementById(id);
    const refreshTermDone=()=>{
      const box=el('aeTermDone');
      if(!box)return;
      box.innerHTML=renderDoneStripHtml();
      bindDoneStrip(box,refreshTermDone);
    };
    refreshTermDone();
    const syncCpuUi=()=>{
      el('aeCpuList').innerHTML=cpuCardsHtml();
      el('aeCpuList').querySelectorAll('[data-select-cpu]').forEach(b=>b.onclick=()=>{
        aeSelectedCpu=+b.dataset.selectCpu;
        syncCpuUi();
      });
      el('aeCpuCycle').firstElementChild.textContent=`合成CPU: #${aeSelectedCpu+1}（点击轮换）`;
      el('aePlanTitle').textContent=`合成计划 · CPU #${aeSelectedCpu+1}${lastResult?' · '+(Math.max(64,lastResult.plan.steps.length*240+lastResult.plan.held.length*96)/1024).toFixed(2)+' KB':''}`;
    };
    syncCpuUi();
    el('aeAutoCpuBtn').onclick=()=>{ aeSelectedCpu=pickIdleCpu(); syncCpuUi(); toast(`已选择最空闲 CPU #${aeSelectedCpu+1}`,'ok'); };
    el('aeCpuCycle').onclick=()=>{ aeSelectedCpu=(aeSelectedCpu+1)%numCpus; syncCpuUi(); };
    el('queue').onclick=showJobs;
    el('aeUpgJump').onclick=()=>{ closeSheet(); switchTab('special'); };
    el('aeCancelBtn').onclick=closeSheet;
    const shell=body.querySelector('.ae-shell');
    const expand=el('aeExpand');
    expand.onclick=()=>{
      const wide=shell.classList.toggle('expanded');
      expand.textContent=wide?'收起':'展开';
      expand.setAttribute('aria-pressed',String(wide));
      expand.setAttribute('aria-label',expand.textContent+'合成计划');
    };
    el('aeOptBtn').onclick=openPatternManager;
    const dest=el('previewBody'),select=el('pattern');
    const products=new Set(catalog.recipes.filter(r=>!(r.eu<0||r.steam<0)).flatMap(r=>Object.keys(r.out)));
    const filter=()=>{
      lastResult=null; maxCraftInfo=null;
      el('submitJob').disabled=el('submitDirect').disabled=true;
      const query=el('patternQuery').value.trim().toLowerCase();
      select.innerHTML=catalog.items.filter(x=>products.has(x.id)&&(x.name+x.id).toLowerCase().includes(query))
        .map(x=>`<option value="${x.id}">${esc(x.name)} · ${x.fluid?'B (1000mB)':'件'}</option>`).join('');
      el('preview').disabled=!select.value;
    };
    const syncQtyUnit=()=>{
      const curIt=catalog.itemById[select.value];
      const inp=el('count');
      if(!inp)return;
      inp.title=curIt?.fluid?'流体按 B 计算（支持 0.5 / 1k / 2.5M）':'固体按件数输入（支持 1k / 2.5M / 1G）';
      inp.setAttribute('aria-label',curIt?.fluid?'追加数量 (B)':'追加数量 (件)');
    };
    el('patternQuery').oninput=()=>{filter();syncQtyUnit();select.onchange();};filter();
    if(it&&products.has(it.id))select.value=it.id;
    syncQtyUnit();
    if(initialQty && Number.isFinite(Number(initialQty)) && Number(initialQty) >= 1) {
      const selIt=catalog.itemById[select.value];
      el('count').value=selIt?.fluid?String(Number((Number(initialQty)/1000).toFixed(3))):String(Math.max(1, Math.ceil(Number(initialQty))));
    }
    select.onchange=el('count').oninput=()=>{
      syncQtyUnit();
      el('aeStats').textContent='';
      el('aePlanTitle').textContent='合成计划 · CPU #'+(aeSelectedCpu+1);
      lastResult=null;
      el('submitJob').disabled=el('submitDirect').disabled=true;
      const curIt=catalog.itemById[select.value];
      dest.innerHTML=`<div class="ae-empty">参数已变更，请重新点击「预览追加生产」。${curIt?.fluid?'<br>提示：当前为流体，数量单位为 <b>B</b>（1 B = 1000 mB）。':''}</div>`;
    };
    body.querySelectorAll('[data-ae-q]').forEach(b=>b.onclick=()=>{
      el('count').value=b.dataset.aeQ;
      select.onchange();
    });
    el('aeMaxBtn').onclick=()=>{
      if(!hasNative||!select.value)return toast('请先选择目标物品','err');
      const res=bridgeCall('craft','maxCraft:'+aeSelectedCpu,select.value,0);
      if(!res||!res.ok)return toast(res?.msg||'计算失败','err');
      maxCraftInfo=res;
      const curIt=catalog.itemById[select.value];
      const maxTxt=curIt?.fluid?`${fmt(res.max/1000)} B`:fmt(res.max);
      const limMap={stock:'原料库存限制',cap:'ME 仓容上限',machine:'缺兼容或已接入机器',tier:'电压/阶段/线圈不足',loop:'存在循环依赖',budget:'递归规模过大'};
      el('aeMaxHint').innerHTML=`最大可合 <b>${maxTxt}</b>（${esc(limMap[res.limitedBy]||res.limitedBy)}）`;
      if(res.max>0){
        el('count').value=curIt?.fluid?String(Number((res.max/1000).toFixed(3))):String(res.max);
        select.onchange();
      } else {
        toast(`当前无法合成：${limMap[res.limitedBy]||res.limitedBy}`,'warn');
      }
    };

    const renderDiagHtml=(r)=>{
      const d=r.diag||{};
      const raw=d.raw||[], noMach=d.noMachine||[], tierBlk=d.tierBlocked||[], loops=d.loopItems||[], bans=d.bannedItems||[];
      const hasAny=raw.length||noMach.length||tierBlk.length||loops.length||bans.length;
      if(!hasAny)return '';
      const rawCostMap={};
      raw.forEach(([idx,q])=>{ const id=catalog.items[idx]?.id; if(id) rawCostMap[id]=Math.max(1,Math.ceil(q)); });
      const cards=[];
      if(raw.length) cards.push(`<div class="ae-diag-card">
        <div class="ae-diag-title"><span>原料缺口 (${raw.length})</span><button type="button" class="btn sm" id="diagPreviewMiss">预览补料</button></div>
        ${raw.slice(0,6).map(([i,q])=>{const pi=catalog.items[i];return `<div class="ae-diag-row"><span>${esc(pi?.name||i)} ${pi?.fluid?fmtAeQty(pi,q):'×'+fmt(q)}</span><span class="ae-diag-acts"><button type="button" class="btn sm" data-diag-nei="${esc(pi?.id||'')}">NEI</button><button type="button" class="btn sm" data-part="${i}">源</button></span></div>`;}).join('')}
      </div>`);
      if(noMach.length) cards.push(`<div class="ae-diag-card mach">
        <div class="ae-diag-title"><span>缺失/未接入设备 (${noMach.length})</span></div>
        ${noMach.slice(0,6).map(([i,mid])=>{
          const pi=catalog.items[i], mObj=catalog.machineById[mid];
          const unlinked=mObj?[...nodesById.values()].find(x=>x.mIdx===mObj.idx&&!x.cpu):null;
          return `<div class="ae-diag-row"><span>${esc(pi?.name||i)} ← ${esc(mObj?.name||mid)}</span><span class="ae-diag-acts">
            ${unlinked?`<button type="button" class="btn sm" data-diag-loc="${unlinked.id}">定位#${unlinked.id}</button>`:''}
            ${mObj?`<button type="button" class="btn sm" data-diag-build="${esc(mid)}">造价预览</button>`:''}
          </span></div>`;
        }).join('')}
      </div>`);
      if(tierBlk.length) cards.push(`<div class="ae-diag-card tier">
        <div class="ae-diag-title"><span>阶段/电压/线圈限制 (${tierBlk.length})</span></div>
        ${tierBlk.slice(0,6).map(([i,mid,reqT,reqC])=>{
          const pi=catalog.items[i], mObj=catalog.machineById[mid], tc=catalog.tiers[reqT]?.code||reqT;
          return `<div class="ae-diag-row"><span>${esc(pi?.name||i)} · 需 ${esc(tc)}${reqC>0?` / 线圈 Lv.${reqC}`:''} (${esc(mObj?.name||mid)})</span><button type="button" class="btn sm" data-diag-nei="${esc(pi?.id||'')}">NEI</button></div>`;
        }).join('')}
      </div>`);
      if(loops.length||bans.length) cards.push(`<div class="ae-diag-card loop">
        <div class="ae-diag-title"><span>循环依赖 / 已禁用 (${loops.length+bans.length})</span></div>
        ${loops.slice(0,4).map(i=>`<div class="ae-diag-row"><span>循环：${esc(catalog.items[i]?.name||i)}</span><button type="button" class="btn sm" data-part="${i}">查</button></div>`).join('')}
        ${bans.slice(0,4).map(i=>`<div class="ae-diag-row"><span>配方被禁：${esc(catalog.items[i]?.name||i)}</span><button type="button" class="btn sm" data-diag-nei="${esc(catalog.items[i]?.id||'')}">NEI</button></div>`).join('')}
      </div>`);
      return `<div class="ae-diag-grid" data-raw-cost="${esc(JSON.stringify(rawCostMap))}">${cards.join('')}</div>`;
    };

    const bindDiag=(scope)=>{
      scope.querySelectorAll('[data-diag-nei]').forEach(b=>b.onclick=()=>{ closeSheet(); openInNei(b.dataset.diagNei,'recipe'); });
      scope.querySelectorAll('[data-diag-loc]').forEach(b=>b.onclick=()=>locateNodeOnGrid(+b.dataset.diagLoc));
      scope.querySelectorAll('[data-diag-build]').forEach(b=>b.onclick=()=>{
        const mObj=catalog.machineById[b.dataset.diagBuild];
        if(mObj){ toast(`待建成本预览：${mObj.name}（未扣料）`,'ok'); openMissingCraftSheet(mObj.cost, `待建预览 · ${mObj.name}`, null); }
      });
      const pm=scope.querySelector('#diagPreviewMiss');
      if(pm) pm.onclick=()=>{
        const g=scope.querySelector('.ae-diag-grid');
        try{
          const cmap=JSON.parse(g?.dataset.rawCost||'{}');
          if(Object.keys(cmap).length) openMissingCraftSheet(cmap,'AE 缺料补齐预览',null);
        }catch{}
      };
    };

    function renderPlan(){
      el('aeViewToggle').classList.toggle('active',viewMode==='tree');
      el('aeViewToggle').setAttribute('aria-pressed',String(viewMode==='tree'));
      if(!lastResult){
        dest.innerHTML='<div class="ae-empty">请先点击「预览追加生产」生成合成计划。</div>';
        return;
      }
      const r=lastResult, p=r.plan;
      const stepBytes=p.steps.length*240 + p.held.length*96;
      const kb=(Math.max(64,stepBytes)/1024).toFixed(2);
      el('aePlanTitle').textContent=`CPU #${aeSelectedCpu+1} · ${kb} KB`;
      el('aeStats').textContent=`${p.steps.length} 步 · 预留 ${p.held.length} 种 · 缺料 ${r.missing.length} 种${p.etaSec?` · 预计 ${fmtDur(p.etaSec)}`:''}`;
      el('submitJob').disabled=el('submitDirect').disabled=!r.ok;

      if(viewMode==='tree'){
        const wrapHtml=r.ok?'':renderDiagHtml(r);
        if(wrapHtml){
          dest.innerHTML=`${wrapHtml}<div id="planTreeHost" style="flex:1;min-height:220px;display:flex;flex-direction:column;"></div>`;
          bindDiag(dest);
          mountAeTree(dest.querySelector('#planTreeHost'), { key:'plan:'+lastTargetId, plan:p, missing:r.missing, targetId:lastTargetId, targetQty:lastQty, stepMeta:p.stepMeta||[], etaSec:p.etaSec||0, isLiveJob:false });
        } else {
          mountAeTree(dest, { key:'plan:'+lastTargetId, plan:p, missing:r.missing, targetId:lastTargetId, targetQty:lastQty, stepMeta:p.stepMeta||[], etaSec:p.etaSec||0, isLiveJob:false });
        }
      } else {
        const cells=[];
        const stepAgg=new Map();
        p.steps.forEach(([nid,rid,rounds])=>{
          const rec=catalog.recipeById[rid];
          if(!rec)return;
          Object.entries(rec.out).forEach(([ok,oq])=>{
            const itObj=catalog.itemById[ok];
            if(!itObj)return;
            const prev=stepAgg.get(itObj.idx)||{qty:0,rounds:0,chance:!!rec.outChance?.[ok]};
            prev.qty+=oq*rounds;
            prev.rounds+=rounds;
            stepAgg.set(itObj.idx,prev);
          });
        });
        stepAgg.forEach((v,idx)=>{
          const obj=catalog.items[idx];
          cells.push({kind:'craft',idx,name:obj.name,color:catalog.tiers[obj.tier]?.color,obj,line1:`合成数量: ${fmtAeQty(obj,v.qty)}`,line2:`轮数: ${fmt(v.rounds)}${v.chance?' (含概率)':''}`});
        });
        p.held.forEach(([idx,qty])=>{
          const obj=catalog.items[idx];
          const cur=Math.max(qty,stockOf(idx));
          const pct=cur>0?Math.min(100,(qty/cur)*100):100;
          const pctTxt=pct<0.01?'<0.01%':pct.toFixed(pct%1===0?0:1)+'%';
          cells.push({kind:'held',idx,name:obj.name,color:catalog.tiers[obj.tier]?.color,obj,line1:`可用数量: ${fmtAeQty(obj,cur)}`,line2:`使用: ${pctTxt}`});
        });
        r.missing.forEach(([idx,qty])=>{
          const obj=catalog.items[idx];
          cells.push({kind:'miss',idx,name:obj.name,color:catalog.tiers[obj.tier]?.color,obj,line1:`缺料: ${fmtAeQty(obj,qty)}`,line2:'点击查上游'});
        });
        if(sortAsc) cells.sort((a,b)=>a.name.localeCompare(b.name,'zh'));
        else cells.sort((a,b)=>b.name.localeCompare(a.name,'zh'));

        const pairs=arr=>arr.map(([id,q])=>{
          const pi=catalog.items[id];
          return `<button class="btn sm" data-part="${id}">${esc(pi.name)} ${pi.fluid?fmtAeQty(pi,q):'× '+fmt(q)}</button>`;
        }).join(' ');
        dest.innerHTML=`
          ${r.ok?'':renderDiagHtml(r)}
          <div class="ae-grid">
            ${cells.map(c=>`<button class="ae-cell ${c.kind}" data-part="${c.idx}">
              <div class="ae-cell-text tnum">
                <div class="ae-cell-name">${esc(c.name)}</div>
                <div>${esc(c.line1)}</div>
                <div class="ae-cell-sub">${esc(c.line2)}</div>
              </div>
              <img class="item-icon" src="${GTSprites.getItemIconUrl(c.obj,c.color)}" alt="">
            </button>`).join('') || '<div class="ae-empty">无合成步骤</div>'}
          </div>
          ${r.ok?`<div class="ae-summary">
            <div><span class="micro-code mono">DELIVERY</span> ${pairs(r.delivery)}</div>
            <div class="sub">加工步骤 · ${p.steps.length}${p.etaSec?` · 预计 ${fmtDur(p.etaSec)}`:''}</div>
            <div class="stack-list tight">${p.steps.map(([id,rId,q])=>`<div class="ae-step-row">#${id} · ${esc(catalog.recipeById[rId].name)} × ${fmt(q)}${catalog.recipeById[rId].outChance?'<span class="sub"> · 概率副产按期望计入</span>':''}</div>`).join('')}</div>
          </div>`:''}`;
        bindDiag(dest);
      }
      dest.scrollTop=0;
      dest.querySelectorAll('[data-part]').forEach(b=>b.onclick=()=>openItemSheet(catalog.items[+b.dataset.part].id));
      dest.querySelectorAll('[data-ae-node]').forEach(b=>b.onclick=()=>openNodeSheet(+b.dataset.aeNode));
    }

    function plan(submit,track=true){
      if(!hasNative)return toast('自动合成需要 Android 模拟引擎','err');
      const curIt=catalog.itemById[select.value];
      const isFluid=!!curIt?.fluid;
      const qty=parseQtyInput(el('count').value,isFluid);
      if(!Number.isInteger(qty)||qty<1)
        return toast(isFluid?'流体请输入 0.001 至 2,000,000 B（支持 k/M/G 后缀）':'请输入 1 至 1 亿的正数（支持 k/M/G 后缀）','err');
      const result=bridgeCall('craft',(submit?'submit':'plan')+':'+aeSelectedCpu,select.value,qty);
      if(submit&&result.ok){
        pollSnapshot();
        if(track) showJobs();
        else { toast(`已提交至 CPU #${aeSelectedCpu+1} 队列`,'ok'); select.onchange(); renderPlan(); syncCpuUi(); }
        return;
      }
      if(!result.plan){select.onchange();dest.innerHTML=`<div class="card alert-err">${esc(result.msg||'规划失败')}</div>`;return;}
      lastResult=result; lastTargetId=select.value; lastQty=qty;
      renderPlan();
    }
    el('preview').onclick=()=>plan(false);
    el('submitJob').onclick=()=>plan(true,true);
    el('submitDirect').onclick=()=>plan(true,false);
    el('aeViewToggle').onclick=()=>{ viewMode=viewMode==='grid'?'tree':'grid'; renderPlan(); };
    el('aeSortBtn').onclick=()=>{ sortAsc=!sortAsc; el('aeSortBtn').textContent=sortAsc?'AZ':'ZA'; if(lastResult)renderPlan(); };
  }

  function renderME() {
    if (!snap) return;
    const fBox = document.getElementById('meFilters');
    if (!fBox.children.length) {
      fBox.innerHTML = Object.entries(CAT_LABELS).map(([k, lbl]) =>
        `<button data-mf="${k}" class="chip">${lbl}</button>`
      ).join('');
      fBox.querySelectorAll('[data-mf]').forEach(b => b.onclick = () => { meFilter = b.dataset.mf; renderME(); });
    }
    const tierSel = document.getElementById('meTierSel');
    if (tierSel && tierSel.options.length <= 1) {
      tierSel.innerHTML = '<option value="">全部电压</option>' + catalog.tiers.map((t, i) => `<option value="${i}">${esc(t.code)}</option>`).join('');
      tierSel.onchange = () => { meTierFilter = tierSel.value; renderME(); };
    }
    const formSel = document.getElementById('meFormSel');
    if (formSel && !formSel.dataset.bound) {
      formSel.dataset.bound = '1';
      formSel.onchange = () => { meFormFilter = formSel.value; renderME(); };
    }
    const modSel = document.getElementById('meModSel');
    if (modSel && modSel.options.length <= 1) {
      const mods = [...new Set(catalog.items.map(x => x.mod).filter(Boolean))].sort();
      modSel.innerHTML = '<option value="">全部模组</option>' + mods.map(md => `<option value="${esc(md)}">${esc(md)}</option>`).join('');
      modSel.onchange = () => { meModFilter = modSel.value; renderME(); };
    }
    const recBtn = document.getElementById('meRecentBtn');
    if (recBtn && !recBtn.dataset.bound) {
      recBtn.dataset.bound = '1';
      recBtn.onclick = () => { meRecentOnly = !meRecentOnly; recBtn.classList.toggle('active', meRecentOnly); renderME(); };
    }
    const pinChip = fBox.querySelector('[data-mf="pinned"]');
    if (pinChip) pinChip.textContent = pinnedIds.length ? `已收藏 ${pinnedIds.length}` : '已收藏';
    fBox.querySelectorAll('[data-mf]').forEach(b => b.classList.toggle('active', b.dataset.mf === meFilter));

    const q = meQuery.trim().toLowerCase();
    const qTokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const list = catalog.items.filter(it => {
      const row = itemStateByIdx.get(it.idx);
      if (meFilter === 'pinned' && !isPinned(it.id)) return false;
      if (meFilter === 'active' && !row && !q && !meRecentOnly) return false;
      if (meFilter === 'short' && (!row || row[2] >= -1e-4)) return false;
      if (!['all','pinned','active','short'].includes(meFilter) && it.cat !== meFilter) return false;
      if (meTierFilter !== '' && String(it.tier) !== meTierFilter) return false;
      if (meFormFilter && itemFormOf(it) !== meFormFilter) return false;
      if (meModFilter && it.mod !== meModFilter) return false;
      if (meRecentOnly && !__recentGained.has(it.idx)) return false;
      if (qTokens.length) {
        const hay = [it.name, it.formula, it.id, it.mod || ''].join(' ');
        const matched = window.GTPinyin && window.GTPinyin.matchAll
          ? window.GTPinyin.matchAll(hay, qTokens)
          : qTokens.every(k => hay.toLowerCase().includes(k));
        if (!matched) return false;
      }
      return true;
    }).sort((a, b) => {
      const pDiff = Number(isPinned(b.id)) - Number(isPinned(a.id));
      if (pDiff !== 0) return pDiff;
      if (meRecentOnly) return (__recentGained.get(b.idx) || 0) - (__recentGained.get(a.idx) || 0);
      return 0;
    });

    const box = document.getElementById('meList');
    const meSumTxt = `${list.length} 种　收藏 ${pinnedIds.length}　净消耗 ${list.filter(x=>itemStateByIdx.get(x.idx)?.[2]<-1e-4).length} 种`;
    const meSumEl = document.getElementById('meSummary');
    if (meSumEl.textContent !== meSumTxt) meSumEl.textContent = meSumTxt;

    const structSig = list.length === 0
      ? `EMPTY:${meFilter}`
      : list.map(it => {
          const r = itemStateByIdx.get(it.idx);
          const hasC = cacheOf(it.idx) >= 0.01 ? 1 : 0;
          const vf = r && r[6] === 1 ? 1 : 0;
          return `${it.idx}:${isPinned(it.id)?1:0}${vf}${hasC}`;
        }).join(',');

    // 结构未变时原地更新数值与进度条，绝不摧毁重绘 <img> 导致闪屏！
    if (box.dataset.structSig === structSig && list.length > 0 && box.children.length === list.length) {
      const children = box.children;
      for (let i = 0; i < list.length; i++) {
        const it = list[i], el = children[i];
        const row = itemStateByIdx.get(it.idx);
        const cached = cacheOf(it.idx);
        const freeSt = row ? row[1] : 0;
        const st = freeSt + cached, vf = row ? row[6] === 1 : false, cap = row ? row[7] : (it.fluid ? 200000 : 5000);
        const sm = __itemRateSmooth.get(it.idx);
        const prod = sm ? sm.prod : (row ? row[3] : 0);
        const cons = sm ? sm.cons : (row ? row[4] : 0);
        const net = sm ? sm.net : (row ? row[2] : 0);
        const trend = !sm ? '' : (sm.net - sm.prevNet > 0.05 ? ' ↑' : (sm.net - sm.prevNet < -0.05 ? ' ↓' : ' →'));
        const eta = net < -1e-4 && freeSt > 0 ? ` · 余${fmtDur(freeSt / (-net))}` : (net > 1e-4 && cap > st ? ` · 满${fmtDur((cap - st) / net)}` : '');
        const pct = Math.min(100, (st / Math.max(1, cap)) * 100);
        const totalFlow = Math.max(1e-6, prod + cons);
        const prodPct = prod > 0 ? Math.min(100, (prod / totalFlow) * 100) : 0;
        const consPct = cons > 0 ? Math.min(100, (cons / totalFlow) * 100) : 0;
        const wantCls = `me-row ef-brief ${(net < -1e-4 ? 'short' : (vf ? 'voiding' : '')) + (isPinned(it.id) ? ' pinned' : '')}`;
        if (el.className !== wantCls) el.className = wantCls;
        const topB = el.querySelector('.stock-top b');
        const topTxt = `${net>0?'+':''}${fmtAeQty(it,net)}/s${trend}`;
        if (topB && topB.textContent !== topTxt) topB.textContent = topTxt;
        const lockEl = el.querySelector('.ae-lock-tag');
        if (lockEl) { const lt = `锁 ${fmtAeQty(it, cached)}`; if (lockEl.textContent !== lt) lockEl.textContent = lt; }
        const stLine = el.querySelector('[data-me-st]');
        const stTxt = `${fmtAeQty(it, st)} · ${pct.toFixed(0)}%${eta}`;
        if (stLine && stLine.textContent !== stTxt) stLine.textContent = stTxt;
        const pBar = el.querySelector('.ef-flow-bar .p'); if (pBar) pBar.style.width = `${prodPct}%`;
        const cBar = el.querySelector('.ef-flow-bar .c'); if (cBar) cBar.style.width = `${consPct}%`;
        const fBar = el.querySelector('.bar-fill');
        if (fBar) { fBar.style.width = `${pct}%`; fBar.style.background = pct > 95 ? 'var(--warn)' : 'var(--accent-ink)'; }
        const rDivs = el.querySelectorAll('.ef-brief-rates > div');
        if (rDivs[0]) { const pt = `产 ${fmtAeQty(it, prod)}/s`; if (rDivs[0].textContent !== pt) rDivs[0].textContent = pt; rDivs[0].style.color = prod > 0 ? 'var(--accent-ink)' : 'var(--muted)'; }
        if (rDivs[1]) { const ct = `耗 ${fmtAeQty(it, cons)}/s`; if (rDivs[1].textContent !== ct) rDivs[1].textContent = ct; rDivs[1].style.color = net < -1e-4 ? 'var(--err)' : 'var(--muted)'; }
      }
      return;
    }

    const html = list.length === 0
      ? (() => {
        const emptyMsg = meFilter === 'pinned'
          ? '尚未收藏任何物品。在物品右上角点击 ★ 即可固定到工厂区左上角实时监控 I/O。'
          : '无匹配物品（切换「全部」或清空筛选可浏览全部物品与零件）';
        return `<div class="card"><div class="sub" style="text-align:center;padding:16px;">${emptyMsg}</div></div>`;
      })()
      : list.map(it => {
      const row = itemStateByIdx.get(it.idx);
      const cached = cacheOf(it.idx);
      const freeSt = row ? row[1] : 0;
      const st = freeSt + cached, vf = row ? row[6] === 1 : false, cap = row ? row[7] : (it.fluid ? 200000 : 5000);
      const sm = __itemRateSmooth.get(it.idx);
      const prod = sm ? sm.prod : (row ? row[3] : 0);
      const cons = sm ? sm.cons : (row ? row[4] : 0);
      const net = sm ? sm.net : (row ? row[2] : 0);
      const trend = !sm ? '' : (sm.net - sm.prevNet > 0.05 ? ' ↑' : (sm.net - sm.prevNet < -0.05 ? ' ↓' : ' →'));
      const eta = net < -1e-4 && freeSt > 0 ? ` · 余${fmtDur(freeSt / (-net))}` : (net > 1e-4 && cap > st ? ` · 满${fmtDur((cap - st) / net)}` : '');
      const pct = Math.min(100, (st / Math.max(1, cap)) * 100);
      const totalFlow = Math.max(1e-6, prod + cons);
      const prodPct = prod > 0 ? Math.min(100, (prod / totalFlow) * 100) : 0;
      const consPct = cons > 0 ? Math.min(100, (cons / totalFlow) * 100) : 0;
      const tc = catalog.tiers[it.tier]?.color;
      const pinned = isPinned(it.id);
      const rowCls = (net < -1e-4 ? 'short' : (vf ? 'voiding' : '')) + (pinned ? ' pinned' : '');
      return `<div class="me-row ef-brief ${rowCls}" style="--material:${tc}" data-open-item="${it.id}">
        <div class="stock-top mono"><span>${esc(catalog.tiers[it.tier]?.code)}</span><b>${net>0?'+':''}${fmtAeQty(it,net)}/s${trend}</b></div>
        <button type="button" class="pin-btn ${pinned ? 'active' : ''}" data-pin-toggle="${it.id}" title="${pinned ? '取消收藏（移出工厂左上角）' : '收藏到工厂左上角监控 I/O'}" aria-label="${pinned ? '取消收藏' : '收藏'} ${esc(it.name)}">${pinned ? '★' : '☆'}</button>
        <div class="ef-brief-left">
          <img class="item-icon" src="${GTSprites.getItemIconUrl(it, tc)}" alt="" />
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:5px;min-width:0;">
              <span class="ef-brief-name">${esc(it.name)}</span>
              <span class="sub mono" style="font-size:9.5px;">${esc(it.formula)}</span>
              ${vf ? '<span class="tag warn mono">VOID</span>' : ''}
              ${cached >= 0.01 ? `<span class="tag mono ae-lock-tag" title="已锁入 AE2 合成缓存，防普通机器消耗">锁 ${fmtAeQty(it, cached)}</span>` : ''}
            </div>
            <div class="sub mono tnum" style="font-size:10px;"><span class="storage-label">仓储 </span><span data-me-st="1">${fmtAeQty(it, st)} · ${pct.toFixed(0)}%${eta}</span></div>
          </div>
        </div>
        <div class="ef-brief-meter" title="产耗对比">
          <div class="ef-flow-bar">
            <span class="p" style="width:${prodPct}%;"></span>
            <span class="c" style="width:${consPct}%;"></span>
          </div>
          <div class="bar-track" style="height:2px;"><div class="bar-fill" style="width:${pct}%;background:${pct > 95 ? 'var(--warn)' : 'var(--accent-ink)'};"></div></div>
        </div>
        <div class="ef-brief-rates mono tnum">
          <div style="color:${prod > 0 ? 'var(--accent-ink)' : 'var(--muted)'};">产 ${fmtAeQty(it, prod)}/s</div>
          <div style="color:${net < -1e-4 ? 'var(--err)' : 'var(--muted)'};">耗 ${fmtAeQty(it, cons)}/s</div>
        </div>
      </div>`;
    }).join('');
    box.dataset.structSig = structSig;
    if (box.dataset.lastHtml === html) return;
    box.dataset.lastHtml = html;
    box.innerHTML = html;
    box.querySelectorAll('[data-pin-toggle]').forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      togglePin(btn.dataset.pinToggle);
    });
    box.querySelectorAll('[data-open-item]').forEach(el => el.onclick = e => {
      if (e.target.closest('[data-pin-toggle]')) return;
      openItemSheet(el.dataset.openItem);
    });
  }

  openPerfSheet = function(inPlace = false) {
    if (!inPlace) openSheet('性能与诊断中心', 'perf', true);
    const body = document.getElementById('sheetBody');
    if (!body || sheetKind !== 'perf') return;
    // 静态骨架仅创建一次，轮询期间仅就地刷新数值与发生变化的告警列表，彻底杜绝闪屏与丢失下拉焦点！
    if (!inPlace || !body.querySelector('#perfDiagList')) {
      body.innerHTML = `
        <div class="power-kpi-grid">
          <div class="power-kpi" id="perfTpsCard"><small class="mono">模拟速率</small><b class="mono tnum" id="perfTpsVal">—</b><small id="perfMsptVal">—</small></div>
          <div class="power-kpi"><small class="mono">已部署设备</small><b class="mono tnum" id="perfNodeVal">—</b><small id="perfPollVal">—</small></div>
          <div class="power-kpi" id="perfAlertCard"><small class="mono">未静音告警</small><b class="mono tnum" id="perfAlertVal">—</b><small id="perfAlertSub">—</small></div>
          <div class="power-kpi info"><small class="mono">低性能模式</small><b class="mono" id="perfLowVal">—</b><button type="button" class="btn sm" id="perfLowToggle" style="margin-top:2px;">切换</button></div>
        </div>
        <div class="card">
          <div class="card-row" style="flex-wrap:wrap;gap:6px;">
            <span class="micro-code mono">D01–D03 // CENTRALIZED DIAGNOSTICS (不弹窗 · 恢复自动清除)</span>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              <select id="perfZoneSel" class="search-input" style="width:auto;min-height:26px;height:26px;font-size:11px;padding:1px 6px;">
                <option value="-1">全部车间</option>
                ${[0, 1, 2, 3].map(z => `<option value="${z}">${ZONE_NAMES[z]}</option>`).join('')}
              </select>
              <button type="button" class="btn sm hidden" id="perfUnmuteAll">全部解除静音</button>
            </div>
          </div>
          <div class="stack-list tight" id="perfDiagList"></div>
        </div>
      `;
      body.querySelector('#perfLowToggle').onclick = () => {
        document.getElementById('lowPerfBtn')?.click();
        openPerfSheet(true);
      };
      body.querySelector('#perfZoneSel').onchange = e => {
        __diagZoneFilter = Number(e.target.value);
        openPerfSheet(true);
      };
      body.querySelector('#perfUnmuteAll').onclick = () => {
        __diagMuted.clear();
        updateBatch5Telemetry(Date.now());
        renderHUD();
        openPerfSheet(true);
      };
      const listEl = body.querySelector('#perfDiagList');
      listEl.onclick = e => {
        const itBtn = e.target.closest('[data-diag-item]');
        if (itBtn) { openItemSheet(itBtn.dataset.diagItem); return; }
        const expBtn = e.target.closest('[data-diag-exp]');
        if (expBtn) {
          const k = expBtn.dataset.diagExp;
          if (__diagExpanded.has(k)) __diagExpanded.delete(k); else __diagExpanded.add(k);
          openPerfSheet(true);
          return;
        }
        const mBtn = e.target.closest('[data-diag-mute]');
        if (mBtn) {
          const k = mBtn.dataset.diagMute;
          if (__diagMuted.has(k)) __diagMuted.delete(k);
          else __diagMuted.set(k, Date.now() + 600000);
          updateBatch5Telemetry(Date.now());
          renderHUD();
          openPerfSheet(true);
          return;
        }
        const lBtn = e.target.closest('[data-diag-loc]');
        if (lBtn) locateNodeOnGrid(+lBtn.dataset.diagLoc);
      };
      if (!inPlace) revealSheet();
    }

    const { tps, mspt } = calcTps(snap?.tickUs || 0);
    const setT = (id, txt) => { const el = document.getElementById(id); if (el && el.textContent !== txt) el.textContent = txt; };
    setT('perfTpsVal', `${tps.toFixed(1)} TPS`);
    setT('perfMsptVal', `MSPT ${mspt.toFixed(2)} ms`);
    const tpsCard = document.getElementById('perfTpsCard');
    const tpsCls = `power-kpi ${tps >= 18 ? 'ok' : (tps >= 12 ? '' : 'err')}`;
    if (tpsCard && tpsCard.className !== tpsCls) tpsCard.className = tpsCls;
    setT('perfNodeVal', `${nodesById.size} 组`);
    setT('perfPollVal', `快照耗时 ${__lastPollCostMs.toFixed(1)} ms`);
    setT('perfAlertVal', `${__diagCounts.total} 组`);
    setT('perfAlertSub', `P1:${__diagCounts.p1} / P2:${__diagCounts.p2}`);
    const alCard = document.getElementById('perfAlertCard');
    const alCls = `power-kpi ${__diagCounts.p1 ? 'err' : (__diagCounts.p2 ? '' : 'ok')}`;
    if (alCard && alCard.className !== alCls) alCard.className = alCls;
    setT('perfLowVal', __lowPerfMode ? '已开启' : '关闭');
    const zSel = document.getElementById('perfZoneSel');
    if (zSel && zSel.value !== String(__diagZoneFilter)) zSel.value = String(__diagZoneFilter);
    const uAll = document.getElementById('perfUnmuteAll');
    if (uAll) uAll.classList.toggle('hidden', __diagMuted.size === 0);

    const listEl = document.getElementById('perfDiagList');
    const list = __diagActive.filter(d => __diagZoneFilter < 0 || d.zones.has(__diagZoneFilter));
    const diagSig = `${__diagZoneFilter}|${[...__diagExpanded].sort().join(',')}|${list.map(d => `${d.key}:${d.nodes.length}:${d.muted ? 1 : 0}`).join('|')}`;
    if (listEl.dataset.diagSig === diagSig) return;
    listEl.dataset.diagSig = diagSig;
    const sevLbl = s => s === 1 ? 'P1 严重' : (s === 2 ? 'P2 警告' : 'P3 提示');
    listEl.innerHTML = list.length ? list.map(d => {
      const exp = __diagExpanded.has(d.key);
      return `<div class="diag-item ${d.sev === 1 ? 'p1' : (d.sev === 3 ? 'p3' : '')}${d.muted ? ' muted' : ''}">
        <div class="diag-head">
          <div style="min-width:0;flex:1;">
            <span class="tag ${d.sev === 1 ? 'warn' : ''} mono">${sevLbl(d.sev)}</span>
            <b style="margin-left:4px;">${esc(d.title)}</b>
            <span class="sub mono"> · 影响 ${d.nodes.length} 台</span>
            <div class="sub">${esc(d.sub)}${d.muted ? ' · （已临时静音）' : ''}</div>
          </div>
          <div style="display:flex;gap:3px;flex-shrink:0;flex-wrap:wrap;">
            ${d.itemId ? `<button type="button" class="btn sm" data-diag-item="${esc(d.itemId)}">查上游</button>` : ''}
            <button type="button" class="btn sm" data-diag-exp="${esc(d.key)}">${exp ? '收起' : '展开'}</button>
            <button type="button" class="btn sm" data-diag-mute="${esc(d.key)}">${d.muted ? '解除静音' : '静音10m'}</button>
          </div>
        </div>
        ${exp ? `<div class="diag-nodes">${d.nodes.slice(0, 40).map(n => `<button type="button" class="btn sm" data-diag-loc="${n.id}">#${n.id} ${ZONE_NAMES[n.zone]}</button>`).join('')}${d.nodes.length > 40 ? `<span class="sub">…等 ${d.nodes.length} 台</span>` : ''}</div>` : ''}
      </div>`;
    }).join('') : '<div class="sub" style="padding:10px;text-align:center;">当前车间无活动异常（正常待命、满电停机、订单达标与 AE 待命已自动排除）。</div>';
  };

  /* ---------- TAB 4: Specialized Megastructures & Side Systems ---------- */
  function renderSpecial() {
    if (!snap) return;
    const curCoil = catalog.coils[snap.coil];
    const nextCoil = catalog.coils[snap.coil + 1];
    const sgHave = stockOf(catalog.itemById.stargate.idx);
    const box = document.getElementById('specialList');
    const aeCpuLvl = snap.aeCpuLvl || 0;
    const aeParLvl = snap.aeParLvl || 0;
    const aeCacheLvl = snap.aeCacheLvl || 0;
    const aeCacheCap = snap.aeCacheCap || AE_CACHE_CAPS[aeCacheLvl] || 4096;
    const aeCacheUsed = snap.aeCacheUsed || 0;
    const aeCachePct = Math.min(100, (aeCacheUsed / Math.max(1, aeCacheCap)) * 100);
    const aeCpus = snap.numCpus || AE_CPU_TIERS[aeCpuLvl] || 4;
    const aeParMult = snap.aeParMult || (8 << aeParLvl);
    const spKey = [snap.coil, snap.bee, snap.crop, snap.gf, aeCpuLvl, aeParLvl, aeCacheLvl, Math.round(aeCacheUsed), snap.eoh.join(','), fmt(snap.storMult), snap.wTuned.join(''), sgHave, ...['sg_chevron','sg_frame','sg_core','graviton_shard','circ_max'].map(id => fmt(stockOf(catalog.itemById[id].idx)))].join('|');
    if (box.dataset.lastKey === spKey) return;
    box.dataset.lastKey = spKey;

    const nextCpuCount = AE_CPU_TIERS[aeCpuLvl + 1];
    const nextParMult = aeParLvl < 11 ? (8 << (aeParLvl + 1)) : null;
    const nextCacheLbl = AE_CACHE_LABELS[aeCacheLvl + 1];
    const cpuTierTags = ['', 'MV', 'HV', 'EV', 'LuV', 'ZPM', 'UV', 'UHV', 'UEV'];
    const parTierTags = ['', 'LV', 'MV', 'HV', 'HV+', 'EV', 'IV', 'LuV', 'ZPM', 'UV', 'UHV', 'UEV'];
    const cacheTierTags = ['', 'LV', 'MV', 'HV', 'EV', 'IV', 'LuV', 'ZPM', 'UV', 'UHV', 'UEV', 'UIV'];

    box.innerHTML = `<div class="ops-head"><strong>专项升级</strong><span>AE2 ${aeCpus}核/${aeParMult}x/${AE_CACHE_LABELS[aeCacheLvl] || '4k'}　线圈 ×${curCoil.bonusSpeed}　蜂群 Lv.${snap.bee}</span></div>
      <div class="card accent-panel">
        <div class="micro-code mono" style="color:var(--accent-ink);">SYS-00 // AE2 CORE, PARALLEL & CRAFT CACHE</div>
        <div class="ae-spec-grid">
          <div style="display:flex;flex-direction:column;gap:4px;">
            <div class="card-title tnum">合成 CPU · ${aeCpus}/64 核</div>
            <div class="sub">并发调度多个合成任务，最高 UEV 阶 64 核。</div>
            <button data-spec="ae_cpu|0" class="btn ${nextCpuCount ? 'primary' : ''}" ${nextCpuCount ? '' : 'disabled'}>${nextCpuCount ? `升级至 ${nextCpuCount} 核 (${cpuTierTags[aeCpuLvl + 1]})` : '已满 64 核 (UEV)'}</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <div class="card-title tnum">AE2 并行 · ${aeParMult}x / 16384x</div>
            <div class="sub">提升接入 ME 机器的合成并行倍率，最高 UEV 阶 16384x。</div>
            <button data-spec="ae_parallel|0" class="btn ${nextParMult ? 'primary' : ''}" ${nextParMult ? '' : 'disabled'}>${nextParMult ? `升级至 ${nextParMult}x (${parTierTags[aeParLvl + 1]})` : '已满 16384x (UEV)'}</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <div class="card-title tnum">合成缓存 · ${AE_CACHE_LABELS[aeCacheLvl] || '4k'} (${fmt(aeCacheUsed)}/${fmt(aeCacheCap)} B)</div>
            <div class="sub">防抢料隔离仓（流体 1000 mB = 1 B），最高 UIV 16G。</div>
            <div class="bar-track" style="height:4px;"><div class="bar-fill" style="width:${aeCachePct}%;background:${aeCachePct >= 90 ? 'var(--warn)' : '#38bdf8'};"></div></div>
            <div style="display:flex;gap:4px;">
              <button type="button" id="openCacheSheetBtn" class="btn sm" style="flex:1;">查看/释放</button>
              <button data-spec="ae_cache|0" class="btn sm ${nextCacheLbl ? 'primary' : ''}" style="flex:1;" ${nextCacheLbl ? '' : 'disabled'}>${nextCacheLbl ? `升至 ${nextCacheLbl} (${cacheTierTags[aeCacheLvl + 1]})` : '已满 16G'}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-row">
          <div style="min-width:0;">
            <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;">${ic('flame', 10)} SYS-01 // COIL TIER</div>
            <div class="card-title">工业高炉线圈体系</div>
            <div class="sub">当前: ${esc(curCoil.name)} · EBF 速度 x${curCoil.bonusSpeed}</div>
          </div>
          ${nextCoil ? `<button data-spec="coil|0" class="btn primary">升至 ${esc(nextCoil.name.split(' ')[0])}</button>` : '<span class="tag ok mono">MAX</span>'}
        </div>
        ${nextCoil ? `<div class="card-divider"></div><div class="io-pills">${renderCostPills(nextCoil.cost)}</div>` : ''}
      </div>

      <div class="card">
        <div>
          <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;">${ic('drop', 10)} SYS-02 // WATERLINE</div>
          <div class="card-title">1-8 级超纯水线调谐</div>
          <div class="sub">每级累计产出 400 mB 后可校准参数，对应等级产出 x3</div>
        </div>
        <div class="grid-4">
          ${[0,1,2,3,4,5,6,7].map(i => {
            const done = snap.wTuned[i] === 1;
            return `<button data-spec="water|${i}" class="btn sm mono ${done ? 'ok' : ''}" ${done ? 'disabled' : ''}>G${i+1}${done ? ' OK' : ''}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;">${ic('hex', 10)} SYS-03 // BEE</div>
          <div class="card-title tnum">养蜂基因 Lv.${snap.bee}/5</div>
          <div class="sub">蜂箱/蜂房产出 x${1 + snap.bee}</div>
          <button data-spec="bee|0" class="btn primary" style="margin-top:auto;" ${snap.bee >= 5 ? 'disabled' : ''}>${snap.bee >= 5 ? '已满级' : '培育升级'}</button>
        </div>
        <div class="card">
          <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;">${ic('leaf', 10)} SYS-04 // CROP</div>
          <div class="card-title tnum">杂交 ${snap.crop}/${snap.crop}/${snap.crop}</div>
          <div class="sub">农田与伊甸园 x${(1 + (snap.crop - 1) * 0.15).toFixed(1)}</div>
          <button data-spec="crop|0" class="btn primary" style="margin-top:auto;" ${snap.crop >= 31 ? 'disabled' : ''}>${snap.crop >= 31 ? '已满基因' : '选育升级'}</button>
        </div>
      </div>

      <div class="card">
        <div class="card-row">
          <div style="min-width:0;">
            <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;">${ic('sun', 10)} SYS-05 // GODFORGE</div>
            <div class="card-title tnum">诸神之锻炉 Lv.${snap.gf}/5</div>
            <div class="sub">引力子碎片推进 充能→转化→催化→构成→END，神炉产出 x${(1 + snap.gf * 0.85).toFixed(2)}</div>
          </div>
          <button data-spec="godforge|0" class="btn primary" ${snap.gf >= 5 ? 'disabled' : ''}>${snap.gf >= 5 ? 'END' : '升级'}</button>
        </div>
      </div>

      <div class="card">
        <div>
          <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;">${ic('orbit', 10)} SYS-06 // EYE OF HARMONY</div>
          <div class="card-title tnum">鸿蒙之眼 ${snap.eoh[0]}/${snap.eoh[1]}/${snap.eoh[2]} · 阵列 x${snap.eoh[3]}</div>
          <div class="sub">升级三重力场发生器（时空流体）与星辰阵列（宇宙素）</div>
        </div>
        <div class="grid-2">
          <button data-spec="eoh_comp|0" class="btn" ${snap.eoh[0] >= 9 ? 'disabled' : ''}>压缩力场 ${snap.eoh[0]}/9</button>
          <button data-spec="eoh_dil|0" class="btn" ${snap.eoh[1] >= 9 ? 'disabled' : ''}>时间膨胀 ${snap.eoh[1]}/9</button>
          <button data-spec="eoh_stab|0" class="btn" ${snap.eoh[2] >= 9 ? 'disabled' : ''}>稳定力场 ${snap.eoh[2]}/9</button>
          <button data-spec="astral|0" class="btn primary" ${snap.eoh[3] >= 8 ? 'disabled' : ''}>+ 星辰阵列 ${snap.eoh[3]}/8</button>
        </div>
      </div>

      <div class="card">
        <div class="card-row">
          <div style="min-width:0;">
            <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;">${ic('db', 10)} SYS-07 // STORAGE</div>
            <div class="card-title tnum">ME 驱动器容量 x${fmt(snap.storMult)}</div>
            <div class="sub">降低高吞吐副产触顶堵机频率</div>
          </div>
          <button data-spec="storage|0" class="btn">容量 x4</button>
        </div>
      </div>

      <div class="card stargate-panel">
        <div class="micro-code mono" style="display:flex;align-items:center;gap:4px;color:var(--accent-ink);">${ic('ring', 11)} ENDGAME // STARGATE</div>
        <div class="card-title">终极目标: 星门总装</div>
        <div class="sub">${sgHave >= 1 ? '星门已完成激活，全部阶段通关。' : '在「聚变巨构」部署星门总装台，集齐 9 符文扣 / 16 框架 / 2 奇点核心 / 64 引力子碎片 / 8 普朗克电路。'}</div>
        <div class="io-pills">
          ${['sg_chevron','sg_frame','sg_core','graviton_shard','circ_max'].map(id => {
            const it = catalog.itemById[id];
            return `<span class="io-pill tnum mono">${esc(it.name)} ${fmt(stockOf(it.idx))}</span>`;
          }).join('')}
        </div>
      </div>
    `;

    const openCacheBtn = box.querySelector('#openCacheSheetBtn');
    if (openCacheBtn) openCacheBtn.onclick = () => openAeCacheSheet();
    box.querySelectorAll('[data-spec]').forEach(b => b.onclick = () => {
      const [k, p] = b.dataset.spec.split('|');
      const index = Number(p);
      const costs = {
        coil: nextCoil?.cost,
        water: {['water_g' + (index+1)]:400},
        bee: {honey:16*2**snap.bee, ...(snap.bee ? {frenzy_frame:snap.bee*2} : {})},
        crop: {seed_oil:200+80*snap.crop},
        godforge: {graviton_shard:16*2**snap.gf},
        eoh_comp:{spacetime:300*snap.eoh[0]}, eoh_dil:{spacetime:300*snap.eoh[1]},
        eoh_stab:{spacetime:300*snap.eoh[2]}, astral:{universium:300*(snap.eoh[3]+1)},
        storage: (() => {
          const stStep = Math.max(1, Math.round(Math.log(Math.max(1, snap.storMult || 1)) / Math.log(4)) + 1);
          return {
            ae_storage_cell: Math.min(64, stStep * 2),
            ae_fluix_cable: Math.min(128, stStep * 4),
            steel: Math.min(256, stStep * 16),
          };
        })(),
        ae_cpu: AE_CPU_COSTS[(snap.aeCpuLvl || 0) + 1],
        ae_parallel: AE_PAR_COSTS[(snap.aeParLvl || 0) + 1],
        ae_cache: AE_CACHE_COSTS[(snap.aeCacheLvl || 0) + 1],
      };
      const cost = costs[k];
      openSheet(k==='storage' ? 'ME 驱动器扩容 ×4' : b.textContent.trim() + ' · 升级需求','upgrade');
      const body = document.getElementById('sheetBody');
      body.innerHTML = `<div class="card">${Object.entries(cost).map(([id,qty])=>{
        const it=catalog.itemById[id];
        return `<button class="card-row" data-source="${id}"><strong>${esc(it.name)}</strong>
          <span data-have="${id}" class="tnum"></span></button>`;
      }).join('')}<div class="sub">点击材料查看来源。确认后扣除所需物品。</div>
      <div style="display:flex;gap:6px;">
        <button id="craftSpecMiss" class="btn btn-ae-miss hidden" style="flex:1;">AE 补齐缺料</button>
        <button id="doUpgrade" class="btn primary" style="flex:1;">确认升级</button>
      </div></div>`;
      const update = () => {
        for (const [id,qty] of Object.entries(cost)) {
          const it = catalog.itemById[id], have = stockOf(it.idx);
          const el=body.querySelector(`[data-have="${id}"]`);
          el.textContent = `现有 ${fmtQtyMb(it, have)} / 需要 ${fmtQtyMb(it, qty)} · ${have<qty?'缺 '+fmtQtyMb(it, qty-have):'足够'}`;
          el.style.color = have < qty ? 'var(--err)' : 'var(--ok)';
        }
        const ok = canAffordMap(cost);
        body.querySelector('#doUpgrade').disabled = !ok;
        const mBtn = body.querySelector('#craftSpecMiss');
        if (mBtn) mBtn.classList.toggle('hidden', ok);
      };
      update();
      refreshUpgrade = update;
      const specMissBtn = body.querySelector('#craftSpecMiss');
      if (specMissBtn) specMissBtn.onclick = () => openMissingCraftSheet(cost, b.textContent.trim());
      body.querySelectorAll('[data-source]').forEach(el=>el.onclick=()=>openItemSheet(el.dataset.source));
      body.querySelector('#doUpgrade').onclick = () => {
        const res = bridgeCall('upgradeSpecial', k, index);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { closeSheet(); haptic(14); pollSnapshot(); }
      };
    });
  }

  /* ---------- TAB 5: Authentic GTNH BetterQuesting Quest Book ---------- */
  let __lastQuestKey = '';
  let __lastQuestStripScroll = 0;
  const __questScrollByCh = new Map();
  function renderQuests(force = false) {
    if (!snap) return;
    const box = document.getElementById('questsList');
    const chapters = catalog.questChapters || [];
    if (!chapters.some(c => c.id === questChapterId) && chapters.length) {
      questChapterId = chapters[0].id;
    }
    const prevCanvas = box.querySelector('.bqt-canvas');
    if (prevCanvas && window.__lastRenderedQuestCh) {
      __questScrollByCh.set(window.__lastRenderedQuestCh, { l: prevCanvas.scrollLeft, t: prevCanvas.scrollTop });
    }
    const prevStrip = box.querySelector('.bq-chapters');
    if (prevStrip) __lastQuestStripScroll = prevStrip.scrollLeft;

    let totalDone = 0, totalReady = 0;
    const chStats = new Map();
    chapters.forEach(c => chStats.set(c.id, { total: 0, done: 0, ready: 0 }));
    const evals = catalog.quests.map((q, idx) => {
      const ev = evalQuestState(q, idx);
      const st = chStats.get(q.ch);
      if (st) {
        st.total++;
        if (ev.done) st.done++;
        if (ev.ready) st.ready++;
      }
      if (ev.done) totalDone++;
      if (ev.ready) totalReady++;
      return ev;
    });
    const qKey = [questChapterId, showSavePanel ? 1 : 0, window.__selQuestId || '', pinnedQuestIds.join(','), evals.map(e => (e.done ? 2 : e.ready ? 1 : 0)).join(''), (snap.mBuilt || []).length, snap.tier].join('|');
    if (!force && qKey === __lastQuestKey && box.querySelector('.bqt-canvas')) {
      // Refresh counters without rebuilding the task tree or losing touch focus.
      box.querySelectorAll('[data-quest-progress]').forEach(el=>{
        const it=catalog.itemById[el.dataset.questProgress],need=Number(el.dataset.need);
        const got=totalProdOf(it.idx);
        const label=questAmount(it,got,need);
        if(el.textContent!==label)el.textContent=label;
        el.parentElement.classList.toggle('ok',got+1e-6>=need);
      });
      return;
    }
    __lastQuestKey = qKey;
    window.__lastRenderedQuestCh = questChapterId;

    const totalPct = Math.round((totalDone / Math.max(1, catalog.quests.length)) * 100);
    const curCh = chapters.find(c => c.id === questChapterId) || chapters[0];
    const curChNum = String(chapters.indexOf(curCh) + 1).padStart(2, '0');
    const curSt = chStats.get(curCh.id) || { total: 0, done: 0, ready: 0 };
    const chPct = Math.round((curSt.done / Math.max(1, curSt.total)) * 100);

    // 1. Dossier Summary Header (clean non-wrapping layout at 390px)
    const summaryHtml = `
      <div class="bq-summary">
        <div class="card-row" style="align-items:flex-end;">
          <div>
            <div class="micro-code mono">BETTERQUESTING // ARCHIVE</div>
            <div class="card-title" style="font-size:15px;margin-top:2px;">GTNH 任务书</div>
            <div class="sub tnum">已完成 ${totalDone} / ${catalog.quests.length} 项${totalReady > 0 ? ` · <span style="color:var(--ok);font-weight:700;">${totalReady} 项待领取</span>` : ''}</div>
          </div>
          <div style="text-align:right;">
            <div class="bq-pct tnum">${totalPct}%</div>
            <div class="micro-code mono">PROGRESS</div>
          </div>
        </div>
        <div class="bar-track seg-bg" style="height:6px;">
          <div class="bar-fill" style="width:${totalPct}%;background:var(--accent-ink);"></div>
        </div>
        <div class="grid-3" style="padding-top:2px;">
          <button id="qOpenManualBtn" class="btn sm primary">${ic('book', 11)}操作手册</button>
          <button id="qReplayTutBtn" class="btn sm">引导/实践</button>
          <button id="qToggleSaveBtn" class="btn sm">${ic('gear', 11)}${showSavePanel ? '收起存档' : '存档管理'}</button>
        </div>
      </div>
      ${(() => {
        // N08: 按任务进度提示下一阶段材料、自动化与供电缺口（无硬性门槛）
        const nextQ = catalog.quests.find((qq, qi) => evals[qi]?.unlocked && !evals[qi]?.done);
        if (!nextQ) return '';
        const gaps = [];
        const missItems = Object.entries(nextQ.req || {}).filter(([id, q]) => totalProdOf(catalog.itemById[id]?.idx) + 1e-6 < q);
        if (missItems.length) gaps.push(`材料缺 ${missItems.length} 项`);
        const meCnt = [...nodesById.values()].filter(x => x.cpu && x.en).length;
        if ((nextQ.tier || 0) >= 3 && meCnt === 0) gaps.push('建议接入 ME 自动化');
        if ((nextQ.tier || 0) >= 2 && (snap.euScale || 1) < 0.99) gaps.push('供电不足');
        if ((nextQ.tier || 0) < 2 && (snap.stScale || 1) < 0.99) gaps.push('蒸汽不足');
        return `<div class="q-gap-banner"><span><b>下一阶段提示</b> · ${esc(nextQ.title)}${gaps.length ? '（' + gaps.join(' / ') + '）' : '（条件即将达成）'}</span><button type="button" class="btn sm" id="qJumpNextBtn" data-jump-ch="${esc(nextQ.ch)}" data-jump-q="${esc(nextQ.id)}">跳转任务</button></div>`;
      })()}
    `;

    const saveCard = showSavePanel ? (() => {
      const { tps, mspt } = calcTps(snap.tickUs);
      const isPc = typeof window.GTBridge?.saveMeta === 'function' && document.documentElement.classList.contains('is-desktop');
      let meta = null;
      if (isPc) { try { meta = JSON.parse(window.GTBridge.saveMeta()); } catch {} }
      const kbTxt = meta ? `${(meta.diskBytes / 1024).toFixed(1)} KB` : '—';
      const lastTxt = meta?.lastSaveOkMs ? new Date(meta.lastSaveOkMs).toLocaleTimeString() : '尚未写入';
      return `
      <div class="card">
        <div class="micro-code mono">F01–F04 // ENGINE & SAVE MANAGER</div>
        <div class="sub tnum">运行时长 ${fmtDur(snap.playSec)} · 已部署 ${snap.nodes.length} 台 · ${tps.toFixed(1)} TPS (MSPT ${mspt.toFixed(2)} ms)</div>
        ${meta ? `<div class="sub mono tnum">备份 ${meta.backups}/${meta.maxBackups} 份 · 占用 ${kbTxt} · 最近保存 ${lastTxt}${meta.unsaved ? ` · <b style="color:var(--err);">失败：${esc(meta.lastSaveErr || '写入异常')}</b>` : ''}</div>` : ''}
        <div class="grid-3">
          <button id="expSaveBtn" class="btn sm">导出存档</button>
          <button id="impSaveBtn" class="btn sm">导入/校验</button>
          <button id="saveNowBtn" class="btn sm primary">立即保存</button>
        </div>
        ${isPc ? `
          <div style="display:flex;gap:4px;margin-top:4px;flex-wrap:wrap;">
            <input id="slotNameInput" class="search-input" placeholder="新槽位名称（如 蒸汽期备份）" style="flex:1;min-width:120px;">
            <button type="button" id="saveSlotBtn" class="btn sm">存入槽位</button>
            <button type="button" id="openSavesDirBtn" class="btn sm">打开存档目录</button>
          </div>
          <div class="stack-list tight" style="margin-top:4px;">
            ${(meta?.slots || []).map(sl => `<div class="save-slot-row mono tnum">
              <span><b>${esc(sl.label)}</b> · ${esc(sl.tierCode || 'Steam')} · ${fmtDur(sl.playSec || 0)} · ${sl.nodes || 0}台 · ${(sl.size / 1024).toFixed(1)}KB</span>
              <span style="display:flex;gap:3px;">
                <button type="button" class="btn sm" data-load-slot="${esc(sl.id)}">读取</button>
                <button type="button" class="btn sm danger" data-del-slot="${esc(sl.id)}">删</button>
              </span>
            </div>`).join('') || '<div class="sub">暂无命名存档槽位。</div>'}
          </div>
        ` : ''}
        <button id="resetSaveBtn" class="btn sm danger" style="margin-top:2px;">重置存档</button>
      </div>
    `;
    })() : '';

    // 2. Horizontal 12-Chapter Sector Strip
    const CH_SHORT = {
      ch_steam: '蒸汽革命',
      ch_lv: '电气黎明',
      ch_mv: '铝业线圈',
      ch_hv: '石化钢材',
      ch_ev: '提钛铂源',
      ch_iv: '铂系稀土',
      ch_luv_zpm: '硅岩聚变',
      ch_uv_uhv: '太空纳米',
      ch_uev_uiv: '超维神炉',
      ch_endgame: '鸿蒙星门',
      ch_magic: '魔法支线',
      ch_bio: '生态支线',
    };
    const chStripHtml = `
      <div class="bq-chapters">
        ${chapters.map((c, ci) => {
          const st = chStats.get(c.id);
          const tObj = catalog.tiers[Math.min(c.tier, catalog.tiers.length - 1)];
          const active = c.id === curCh.id;
          const shortTitle = CH_SHORT[c.id] || c.name.replace(/^支线 · /, '').slice(0, 4);
          return `<button data-bq-ch="${c.id}" class="bq-ch-pill ${active ? 'active' : ''}">
            ${st.ready > 0 ? '<span class="bq-ch-dot"></span>' : ''}
            <div style="display:flex;align-items:center;gap:4px;">
              <span class="micro-code mono" style="font-size:8.5px;">CH${String(ci + 1).padStart(2, '0')}</span>
              <span class="tier-chip" style="color:${tObj.color};padding:0 4px;font-size:8.5px;">${esc(c.code)}</span>
            </div>
            <span style="font-size:11.5px;font-weight:800;color:var(--fg);white-space:nowrap;">${esc(shortTitle)}</span>
            <span class="sub mono tnum" style="font-size:9.5px;">${st.done}/${st.total}</span>
          </button>`;
        }).join('')}
      </div>
    `;

    // 3. Active Chapter Band
    const chHeadHtml = `
      <div class="card" style="padding:9px 11px;">
        <div class="card-row">
          <div style="min-width:0;">
            <div class="micro-code mono">CHAPTER ${curChNum} // ${esc(curCh.code)}</div>
            <div class="card-title" style="font-size:13.5px;">${esc(curCh.name)} <span class="sub mono tnum">(${curSt.done}/${curSt.total})</span></div>
            <div class="sub">${esc(curCh.subtitle)}</div>
          </div>
          ${curSt.ready > 0 ? `<button id="claimChBtn" class="btn sm primary">全部领取 (${curSt.ready})</button>` : ''}
        </div>
        <div class="bar-track seg-bg" style="height:4px;"><div class="bar-fill" style="width:${chPct}%;background:var(--ok);"></div></div>
      </div>
    `;

    // 4. Quest Dependency Tree Graph (Endfield Industrial Plan style)
    const chQuests = catalog.quests.map((q, idx) => ({ q, idx, ev: evals[idx] })).filter(x => x.q.ch === curCh.id);
    const chById = new Map(chQuests.map(x => [x.q.id, x]));
    const depthMemo = new Map();
    const getDepth = (qid, seen = new Set()) => {
      if (depthMemo.has(qid)) return depthMemo.get(qid);
      if (seen.has(qid)) return 0;
      const entry = chById.get(qid);
      if (!entry) return 0;
      seen.add(qid);
      let d = 0;
      for (const did of (entry.q.deps || [])) {
        if (chById.has(did)) d = Math.max(d, getDepth(did, seen) + 1);
      }
      seen.delete(qid);
      depthMemo.set(qid, d);
      return d;
    };
    const cols = new Map();
    chQuests.forEach(x => {
      const col = getDepth(x.q.id);
      if (!cols.has(col)) cols.set(col, []);
      cols.get(col).push(x);
    });
    const maxCol = Math.max(0, ...cols.keys());
    const maxRows = Math.max(1, ...[...cols.values()].map(arr => arr.length));
    const NODE_W = 98, NODE_H = 82, GAP_X = 36, GAP_Y = 20, PAD = 18;
    const posMap = new Map();
    for (let col = 0; col <= maxCol; col++) {
      const arr = cols.get(col) || [];
      const colHeight = arr.length * NODE_H + Math.max(0, arr.length - 1) * GAP_Y;
      const totalHeight = maxRows * NODE_H + Math.max(0, maxRows - 1) * GAP_Y;
      const startY = PAD + (totalHeight - colHeight) * 0.5;
      arr.forEach((x, r) => {
        posMap.set(x.q.id, { x: PAD + col * (NODE_W + GAP_X), y: startY + r * (NODE_H + GAP_Y), col });
      });
    }
    const svgW = PAD * 2 + (maxCol + 1) * NODE_W + maxCol * GAP_X;
    const svgH = PAD * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * GAP_Y;

    let selEntry = chQuests.find(x => x.q.id === window.__selQuestId);
    if (!selEntry) {
      selEntry = chQuests.find(x => x.ev.ready) || chQuests.find(x => x.ev.unlocked && !x.ev.done) || chQuests[0];
      if (selEntry) window.__selQuestId = selEntry.q.id;
    }

    const linesSvg = [];
    chQuests.forEach(({ q, ev }) => {
      const to = posMap.get(q.id);
      if (!to) return;
      (q.deps || []).forEach(did => {
        const from = posMap.get(did);
        if (!from) return;
        const x1 = from.x + NODE_W, y1 = from.y + NODE_H * 0.5;
        const x2 = to.x, y2 = to.y + NODE_H * 0.5;
        const mx = Math.round((x1 + x2) * 0.5);
        const done = snap.qDone[catalog.questById[did]?.idx] === 1;
        const colStroke = done ? '#ece000' : (ev.unlocked ? 'rgba(20,21,23,0.42)' : 'rgba(20,21,23,0.2)');
        linesSvg.push(`<path d="M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2} ${y2}" fill="none" stroke="${colStroke}" stroke-width="${done ? 3.5 : 2}" stroke-linejoin="miter"/>`);
      });
    });

    const nodesHtml = chQuests.map(({ q, idx, ev }, pos) => {
      const p = posMap.get(q.id);
      const tObj = catalog.tiers[Math.min(q.tier, catalog.tiers.length - 1)];
      const cls = ev.done ? 'done' : (ev.ready ? 'ready' : (!ev.unlocked ? 'locked' : 'active'));
      const sel = selEntry && selEntry.q.id === q.id ? 'selected' : '';
      const firstReq = Object.keys(q.req || {})[0];
      const iconIt = firstReq ? catalog.itemById[firstReq] : null;
      const iconUrl = iconIt ? GTSprites.getItemIconUrl(iconIt, catalog.tiers[iconIt.tier]?.color) : '';
      const badge = ev.done ? '✓' : (ev.ready ? '!' : (!ev.unlocked ? '×' : '·'));
      const qPinned = isQuestPinned(q.id);
      return `<button class="bqt-node ${cls} ${sel}" data-sel-q="${esc(q.id)}" style="left:${p.x}px;top:${p.y}px;width:${NODE_W}px;height:${NODE_H}px;">
        ${qPinned ? '<span class="bqt-pin-star" title="已追踪到工厂左上角">★</span>' : ''}
        <span class="bqt-tier mono" style="color:${cls==='ready'?'#141517':tObj.color};">${tObj.code}</span>
        ${iconUrl ? `<img class="bqt-icon" src="${iconUrl}" alt="">` : `<span class="bqt-code mono">Q${pos+1}</span>`}
        <span class="bqt-title">${esc(q.title)}</span>
        <span class="bqt-badge">${badge}</span>
      </button>`;
    }).join('');

    const SPEC_LABELS = {
      coil: v => `工业高炉线圈 >= Lv.${v} (${snap.coil}/${v})`,
      water: v => `超纯水调谐 >= ${v} 级 (${snap.wTuned.filter(Boolean).length}/${v})`,
      bee: v => `养蜂基因 >= Lv.${v} (${snap.bee}/${v})`,
      crop: v => `杂交基因 >= ${v}/${v}/${v} (${snap.crop}/${v})`,
      gf: v => `诸神之锻炉 >= Lv.${v} (${snap.gf}/${v})`,
      eoh: v => `鸿蒙力场总和 >= ${v} (${snap.eoh[0]+snap.eoh[1]+snap.eoh[2]}/${v})`,
    };

    let selCardHtml = '';
    if (selEntry) {
      const { q, idx, ev } = selEntry;
      const tObj = catalog.tiers[Math.min(q.tier, catalog.tiers.length - 1)];
      const reqEntries = Object.entries(q.req || {});
      const rewEntries = Object.entries(q.reward || {});
      const reqMach = q.reqMach || [];
      const reqSpec = Object.entries(q.reqSpec || {});
      const deps = q.deps || [];
      const stateCls = ev.done ? 'done' : (ev.ready ? 'ready' : (!ev.unlocked ? 'locked' : ''));
      const statusBadge = ev.done
        ? `<span class="tag ok mono">${ic('check', 10)}已完成</span>`
        : (ev.ready
          ? `<button data-claim-q="${idx}" class="btn sm primary">领取补给</button>`
          : (!ev.unlocked
            ? `<span class="tag locked mono">${ic('lock', 9)}待前置</span>`
            : `<span class="tag active mono">进行中</span>`));
      const depHtml = deps.length ? `<div class="bq-req-line">
        <span class="micro-code mono">前置</span>
        ${deps.map(did => {
          const dq = catalog.questById[did];
          const ok = dq && snap.qDone[dq.idx] === 1;
          return `<span class="bq-req-item ${ok ? 'ok' : ''}">${ok ? '✓' : '·'} ${esc(dq ? dq.title : did)}</span>`;
        }).join('')}
      </div>` : '';
      const itemPills = reqEntries.map(([id, qty]) => {
        const it = catalog.itemById[id];
        const got = totalProdOf(it.idx);
        const ok = got + 1e-6 >= qty;
        return `<span class="io-pill tnum ${ok ? 'ok' : ''}"><img class="item-icon sm" src="${GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color)}" alt="" /><span data-quest-progress="${esc(id)}" data-need="${qty}">${esc(questAmount(it,got,qty))}</span></span>`;
      }).join('');
      const machPills = reqMach.map(mid => {
        const m = catalog.machineById[mid];
        const ok = hasMachineOrUpgrade(mid);
        return `<span class="io-pill ${ok ? 'ok' : ''}" title="${ok ? '已曾放置达成（拆除不回退）' : '放置一次即可永久达成，拆除不回退'}"><span>${ok ? '✓ ' : '建造 '}${esc(m ? m.name : mid)}</span>${!ok && ev.unlocked && !ev.done ? `<button data-jump-build="${mid}" class="tag link-btn" style="margin-left:2px;">去建造</button>` : ''}</span>`;
      }).join('');
      const specPills = reqSpec.map(([sk, sv]) => {
        const ok = (sk === 'coil' && snap.coil >= sv) || (sk === 'water' && ev.tunedW >= sv) || (sk === 'bee' && snap.bee >= sv)
          || (sk === 'crop' && snap.crop >= sv) || (sk === 'gf' && snap.gf >= sv) || (sk === 'eoh' && ev.eohSum >= sv);
        return `<span class="io-pill tnum ${ok ? 'ok' : 'warn'}"><span>${ok ? '✓ ' : ''}${SPEC_LABELS[sk](sv)}</span>${!ok && ev.unlocked && !ev.done ? `<button data-jump-spec="1" class="tag link-btn" style="margin-left:2px;">查看</button>` : ''}</span>`;
      }).join('');
      const rewHtml = rewEntries.length ? `<div class="bq-rew-bar">
        <span class="micro-code mono">奖励</span>
        <div class="io-pills" style="align-items:center;">${rewEntries.map(([id, qty]) => {
          const it = catalog.itemById[id];
          return `<span style="display:inline-flex;align-items:center;gap:3px;font-size:11px;font-weight:700;color:var(--fg);" class="tnum"><img class="item-icon sm" src="${GTSprites.getItemIconUrl(it, catalog.tiers[it.tier]?.color)}" alt="" /><span>${esc(it.name)}×${fmt(qty)}</span></span>`;
        }).join('')}</div>
      </div>` : '';
      selCardHtml = `<div class="card bq-card ${stateCls}" style="margin-top:6px;">
        <div class="card-row" style="align-items:flex-start;">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:5px;margin-bottom:2px;">
              <span class="tier-chip" style="color:${tObj.color};padding:0 4px;font-size:8.5px;">${tObj.code}</span>
              <span class="card-title" style="font-size:13.5px;">${esc(q.title)}</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
            <button id="pinQuestBtn" class="btn sm ${isQuestPinned(q.id) ? 'primary' : ''}" data-pin-quest="${esc(q.id)}" title="追踪到工厂区左上角">${isQuestPinned(q.id) ? '★ 已追踪' : '☆ 追踪'}</button>
            ${statusBadge}
          </div>
        </div>
        ${depHtml}
        <div class="sub strong">${esc(q.desc)}</div>
        <div class="io-pills">${machPills}${specPills}${itemPills}</div>
        ${q.tip && !ev.done ? `<div class="bq-tip"><span>${esc(q.tip)}</span></div>` : ''}
        ${rewHtml}
      </div>`;
    }

    const qTreeHtml = `<div class="bqt-wrap">
      <div class="bqt-hint sub">左右滑动查看完整依赖树 · 点击节点查看目标与奖励</div>
      <div class="bqt-canvas">
        <div class="bqt-stage" style="width:${svgW}px;height:${svgH}px;">
          <svg class="bqt-lines" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">${linesSvg.join('')}</svg>
          ${nodesHtml}
        </div>
      </div>
      ${selCardHtml}
    </div>`;

    box.innerHTML = '<div class="quest-index">'+summaryHtml+saveCard+chStripHtml+'</div><div class="quest-map">'+chHeadHtml+qTreeHtml+'</div>';

    const newCanvas = box.querySelector('.bqt-canvas');
    const savedPos = __questScrollByCh.get(questChapterId);
    if (newCanvas && savedPos) {
      newCanvas.scrollLeft = savedPos.l;
      newCanvas.scrollTop = savedPos.t;
    }
    const newStrip = box.querySelector('.bq-chapters');
    if (newStrip && __lastQuestStripScroll) newStrip.scrollLeft = __lastQuestStripScroll;

    box.querySelectorAll('[data-sel-q]').forEach(b => b.onclick = () => {
      window.__selQuestId = b.dataset.selQ;
      renderQuests(true);
    });

    document.getElementById('qOpenManualBtn').onclick = () => openManualSheet('basic');
    document.getElementById('qReplayTutBtn').onclick = () => openPracticeSheet();
    const jumpNextBtn = document.getElementById('qJumpNextBtn');
    if (jumpNextBtn) jumpNextBtn.onclick = () => {
      questChapterId = jumpNextBtn.dataset.jumpCh;
      window.__selQuestId = jumpNextBtn.dataset.jumpQ;
      renderQuests(true);
    };
    document.getElementById('qToggleSaveBtn').onclick = () => { showSavePanel = !showSavePanel; renderQuests(); };

    box.querySelectorAll('[data-bq-ch]').forEach(b => b.onclick = () => {
      questChapterId = b.dataset.bqCh;
      renderQuests();
    });

    const claimChBtn = document.getElementById('claimChBtn');
    if (claimChBtn) {
      claimChBtn.onclick = () => {
        const res = bridgeCall('claimChapter', curCh.id);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { haptic(18); pollSnapshot(); }
      };
    }

    const pinQBtn = document.getElementById('pinQuestBtn');
    if (pinQBtn) pinQBtn.onclick = () => togglePinQuest(pinQBtn.dataset.pinQuest);

    box.querySelectorAll('[data-claim-q]').forEach(b => b.onclick = () => {
      const res = bridgeCall('claimQuest', parseInt(b.dataset.claimQ, 10));
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) { haptic(16); pollSnapshot(); notifyTutorialAction('claim_quest'); }
    });

    box.querySelectorAll('[data-jump-build]').forEach(b => b.onclick = () => {
      const m = catalog.machineById[b.dataset.jumpBuild];
      switchTab('grid');
      resetBuild();
      buildQuery = m ? m.name.slice(0, 6) : '';
      openBuildSheet();
    });

    box.querySelectorAll('[data-jump-spec]').forEach(b => b.onclick = () => switchTab('special'));

    if (showSavePanel) {
      document.getElementById('expSaveBtn').onclick = () => {
        const code = bridgeCall('exportBase64') || '';
        openSheet('导出存档码', 'save');
        document.getElementById('sheetBody').innerHTML = `
          <div class="sub">复制下方 Base64 存档码，用于备份或迁移设备:</div>
          <textarea id="expBox" class="textarea-box mono" readonly>${esc(code)}</textarea>
          <button id="copyCodeBtn" class="btn primary">复制到剪贴板</button>
        `;
        document.getElementById('copyCodeBtn').onclick = () => {
          if (hasNative) window.GTBridge.copyText(code);
          else try { navigator.clipboard.writeText(code); } catch {}
          toast('存档码已复制', 'ok');
          closeSheet();
        };
      };

      document.getElementById('impSaveBtn').onclick = () => {
        openSheet('导入存档码（含完整性校验预览）', 'save');
        document.getElementById('sheetBody').innerHTML = `
          <div class="sub">粘贴 Base64 存档码。点击「校验预览」确认版本与迁移影响后再导入，无效文件绝不会覆盖当前存档。</div>
          <textarea id="impBox" class="textarea-box mono" placeholder="粘贴 Base64 存档码"></textarea>
          <div id="impPreviewBox" class="adv-preview-box hidden"></div>
          <div style="display:flex;gap:6px;">
            <button id="prevImpBtn" class="btn" style="flex:1;">校验预览</button>
            <button id="doImpBtn" class="btn primary" style="flex:1;" disabled>确认导入</button>
          </div>
        `;
        let verifiedTxt = '';
        document.getElementById('impBox').oninput = () => {
          verifiedTxt = '';
          document.getElementById('doImpBtn').disabled = true;
          document.getElementById('impPreviewBox').classList.add('hidden');
        };
        document.getElementById('prevImpBtn').onclick = () => {
          const txt = document.getElementById('impBox').value.replace(/[\s\u200b\ufeff]/g,'');
          const pv = document.getElementById('impPreviewBox');
          if (!txt) return toast('请先粘贴存档码','err');
          let res = null;
          if (document.documentElement.classList.contains('is-desktop') && window.GTBridge?.previewImportBase64) {
            try { res = JSON.parse(window.GTBridge.previewImportBase64(txt)); } catch {}
          }
          if (!res) {
            try {
              const data = JSON.parse(atob(txt));
              if (!Array.isArray(data?.nd) || !data.st) res = { ok: false, msg: '存档缺少设备或库存数据' };
              else res = { ok: true, version: data.v || 1, nodes: data.nd.length, tierCode: catalog.tiers[data.tp?.tier || 0]?.code || 'Steam', playSec: data.tp?.play || 0, migrate: (data.v || 1) < 6 ? '旧版本将自动迁移（保留进度）' : '版本匹配' };
            } catch {
              res = { ok: false, msg: '存档码不完整或含无效字符' };
            }
          }
          pv.classList.remove('hidden');
          if (!res.ok) {
            pv.innerHTML = `<b style="color:var(--err);">校验未通过：${esc(res.msg || '未知错误')}</b><div class="sub">当前存档未被修改。</div>`;
            document.getElementById('doImpBtn').disabled = true;
            return;
          }
          verifiedTxt = txt;
          pv.innerHTML = `<b style="color:var(--ok);">校验通过 ✓</b><div class="mono tnum">版本 v${res.version} · 阶段 ${esc(res.tierCode)} · 机器 ${res.nodes} 台 · 时长 ${fmtDur(res.playSec || 0)}</div><div class="sub">${esc(res.migrate || '')}（导入前将自动单独备份当前档）</div>`;
          document.getElementById('doImpBtn').disabled = false;
        };
        document.getElementById('doImpBtn').onclick = () => {
          if (!verifiedTxt) return toast('请先校验预览','err');
          const ok = bridgeCall('importBase64', verifiedTxt);
          toast(ok ? '存档已导入' : '存档码格式无效', ok ? 'ok' : 'err');
          if (ok) { resetClientTelemetry(); tutActive=false;clearBrush();closeSheet();pollSnapshot();renderTutorial();startTutorial(false); }
        };
      };

      const saveNowBtn = document.getElementById('saveNowBtn');
      if (saveNowBtn) saveNowBtn.onclick = () => {
        const res = hasNative && window.GTBridge?.saveNow ? window.GTBridge.saveNow() : 'ok';
        if (res === 'ok') { toast('已保存至本地存档', 'ok'); renderQuests(true); }
        else toast(`保存失败：${window.__gtSaveState?.err || '请检查权限或磁盘空间'}`, 'err');
      };
      const saveSlotBtn = document.getElementById('saveSlotBtn');
      if (saveSlotBtn) saveSlotBtn.onclick = () => {
        const lbl = document.getElementById('slotNameInput')?.value.trim() || `槽位_${new Date().toLocaleTimeString().replace(/:/g,'')}`;
        const id = 's_' + Date.now();
        try {
          const r = JSON.parse(window.GTBridge.saveSlot(id, lbl));
          toast(r.msg || '已保存', r.ok ? 'ok' : 'err');
          if (r.ok) renderQuests(true);
        } catch { toast('保存槽位失败', 'err'); }
      };
      const openDirBtn = document.getElementById('openSavesDirBtn');
      if (openDirBtn) openDirBtn.onclick = () => {
        try {
          const r = JSON.parse(window.GTBridge.openSavesDir());
          toast(r.msg || '', r.ok ? 'ok' : 'warn');
        } catch { toast('无法打开存档目录', 'err'); }
      };
      box.querySelectorAll('[data-load-slot]').forEach(b => b.onclick = () => {
        try {
          const r = JSON.parse(window.GTBridge.loadSlot(b.dataset.loadSlot));
          toast(r.msg || '', r.ok ? 'ok' : 'err');
          if (r.ok) { resetClientTelemetry(); tutActive=false; clearBrush(); pollSnapshot(); renderQuests(true); }
        } catch { toast('切换槽位失败', 'err'); }
      });
      box.querySelectorAll('[data-del-slot]').forEach(b => b.onclick = () => {
        try {
          const r = JSON.parse(window.GTBridge.deleteSlot(b.dataset.delSlot));
          toast(r.msg || '', r.ok ? 'ok' : 'err');
          if (r.ok) renderQuests(true);
        } catch { toast('删除槽位失败', 'err'); }
      });

      document.getElementById('resetSaveBtn').onclick = () => {
        openSheet('确认重置存档', 'save');
        document.getElementById('sheetBody').innerHTML = `
          <div class="sub">将清空所有机器、库存与任务进度，回到蒸汽时代初始状态。</div>
          <button id="confirmResetBtn" class="btn danger">确认重置</button>
        `;
        document.getElementById('confirmResetBtn').onclick = () => {
          bridgeCall('hardReset');
          localStorage.removeItem('gtnh_tut_done');
          stargateAlertShown = false;
          resetClientTelemetry();
          closeSheet();
          toast('存档已重置', 'accent');
          pollSnapshot();
          startTutorial(false);
        };
      };
    }
  }

  function resetClientTelemetry() {
    __itemRateSmooth.clear();
    __itemPrevStock.clear();
    __recentGained.clear();
    __nodeIdleSince.clear();
    __diagMuted.clear();
    __diagExpanded.clear();
    __diagActive = [];
    __diagCounts = { p1: 0, p2: 0, total: 0 };
    __pwHistory['1m'].length = 0;
    __pwHistory['10m'].length = 0;
    __pwHistory['1h'].length = 0;
    __pwLastSample['1m'] = __pwLastSample['10m'] = __pwLastSample['1h'] = 0;
    aeDoneCards = [];
    aeTreeStates.clear();
    lastSeenAeDoneSeq = null;
    lastSeenPbDoneSeq = null;
    __lastAeHudHtml = '';
    __lastQuestKey = '';
  }

  /* ---------- F05 Offline Report & N09 Optional Practices ---------- */
  function openOfflineReportSheet(sec, totalGain, detail) {
    openSheet(`离线结算报告 · ${fmtDur(sec)}`, 'offline', true);
    const body = document.getElementById('sheetBody');
    const gains = Array.isArray(detail?.gains) ? detail.gains : [];
    const losses = Array.isArray(detail?.losses) ? detail.losses : [];
    body.innerHTML = `
      <div class="power-kpi-grid">
        <div class="power-kpi info"><small class="mono">离线时长</small><b class="mono tnum">${fmtDur(sec)}</b><small>已按离散步结算</small></div>
        <div class="power-kpi ok"><small class="mono">总产出累计</small><b class="mono tnum">${fmt(totalGain)}</b><small>完工订单 ${detail?.jobsDone || 0} 单</small></div>
        <div class="power-kpi ${detail?.powerOutSec > 0 ? 'err' : 'ok'}"><small class="mono">断电 / 缺汽</small><b class="mono tnum">${fmtDur(detail?.powerOutSec || 0)}</b><small>缺料 ${fmtDur(detail?.shortSec || 0)}</small></div>
        <div class="power-kpi ${detail?.fullSec > 0 ? '' : 'ok'}"><small class="mono">满仓堵塞</small><b class="mono tnum">${fmtDur(detail?.fullSec || 0)}</b><small>可在诊断中心排查</small></div>
      </div>
      <div class="card">
        <div class="micro-code mono">OFFLINE GAINS // 主要收益</div>
        <div class="io-pills">${gains.map(([i, q]) => { const it = catalog.items[i]; return `<span class="io-pill ok mono tnum">${esc(it?.name || i)} +${it ? fmtAeQty(it, q) : fmt(q)}</span>`; }).join('') || '<span class="sub">无显著产出</span>'}</div>
      </div>
      <div class="card">
        <div class="micro-code mono">OFFLINE CONSUMED // 主要净耗料</div>
        <div class="io-pills">${losses.map(([i, q]) => { const it = catalog.items[i]; return `<span class="io-pill mono tnum">${esc(it?.name || i)} -${it ? fmtAeQty(it, q) : fmt(q)}</span>`; }).join('') || '<span class="sub">无净消耗</span>'}</div>
      </div>
      <div class="grid-2">
        <button type="button" class="btn" id="offOpenPerfBtn">打开性能诊断</button>
        <button type="button" class="btn primary" id="offCloseBtn">确认返回</button>
      </div>
    `;
    body.querySelector('#offOpenPerfBtn').onclick = () => openPerfSheet(false);
    body.querySelector('#offCloseBtn').onclick = closeSheet;
    revealSheet();
  }

  function openPracticeSheet() {
    openSheet('新手引导与可选实践', 'practice', true);
    const body = document.getElementById('sheetBody');
    body.innerHTML = `
      <div class="card">
        <div class="micro-code mono">N09 // OPTIONAL PRACTICES（可跳过 · 可重看）</div>
        <div class="sub">点击下方实践卡片直接前往对应界面演练关键机制，不影响现有存档。</div>
        <div class="grid-2">
          <button type="button" class="btn primary" id="pracBaseTut">重看基础新手引导</button>
          <button type="button" class="btn" id="pracSkip">跳过关闭</button>
        </div>
      </div>
      <div class="card">
        <b>实践 1 · 蒸汽不足排查</b>
        <div class="sub">观察顶栏蒸汽 I/O，或点击 TPS 性能诊断按钮查看缺汽设备；补充高压/青铜锅炉或改用 8 并行蒸汽多方块即可缓解。</div>
        <button type="button" class="btn sm" id="pracGoPerf">打开性能与诊断中心</button>
      </div>
      <div class="card">
        <b>实践 2 · AE 保护缓存与普通仓储区别</b>
        <div class="sub">普通库存供流水线自由拉取；AE 保护缓存专门存放手动合成成品与待建缺料，防止被其他机器误消耗。两者互斥不重复相加。</div>
        <button type="button" class="btn sm" id="pracGoCache">打开 AE 合成缓存</button>
      </div>
      <div class="card">
        <b>实践 3 · 首次配置库存请求</b>
        <div class="sub">在 ME 仓储点击「库存请求」，选择目标物品、目标库存与并行机器上限（单请求最多占 1 个空闲 CPU，不改变保护缓存语义）。</div>
        <button type="button" class="btn sm" id="pracGoReq">打开库存请求</button>
      </div>
    `;
    body.querySelector('#pracBaseTut').onclick = () => { closeSheet(); startTutorial(true); };
    body.querySelector('#pracSkip').onclick = closeSheet;
    body.querySelector('#pracGoPerf').onclick = () => openPerfSheet(false);
    body.querySelector('#pracGoCache').onclick = () => openAeCacheSheet();
    body.querySelector('#pracGoReq').onclick = () => openRequests();
    revealSheet();
  }

  /* ---------- Player Field Manual (Comprehensive Mechanics Guide) ---------- */
  const MANUAL_TABS = [
    ['basic', '操作库存'],
    ['power', '电力储能'],
    ['ae', 'AE2 流体'],
    ['multi', '蒸汽多方块'],
    ['nei', 'NEI 图鉴'],
    ['spec', '进阶终局'],
  ];

  function openManualSheet(tab) {
    if (tab) manualTab = tab;
    openSheet('机制速查手册', 'manual');
    renderManualSheet();
  }

  function renderManualSheet() {
    const body = document.getElementById('sheetBody');
    const navHtml = `
      <div class="filter-strip" style="flex-shrink:0;">
        ${MANUAL_TABS.map(([k, lbl]) => `<button data-mtab="${k}" class="chip ${manualTab === k ? 'active' : ''}">${lbl}</button>`).join('')}
      </div>
      <div class="card-row" style="padding:2px 0;">
        <span class="sub">覆盖最新机制 · 随时查阅不影响产线运行。</span>
        <button id="manStartTutBtn" class="btn sm" style="flex-shrink:0;">重看新手引导</button>
      </div>
    `;

    let content = '';
    if (manualTab === 'basic') {
      content = `
        <div class="manual-card">
          <h4>画布、建造与机器库存</h4>
          <div class="manual-kv">
            <span class="manual-k">平移缩放</span><span>拖动画布（PC 支持鼠标中键）平移，双指捏合 / 滚轮围绕指针缩放。</span>
            <span class="manual-k">选址放置</span><span>左下角「建造机器」挑选设备，点击网格锁定落点（绿可放 / 红冲突），确认放置；PC 右键或 Esc 退出。</span>
            <span class="manual-k">机器库存</span><span>机器作为独立物品存储（<strong>不占 ME 库存</strong>），支持批量制造入库、一键堆叠（上限 ×64）与无损拆出，有库存机器在建造目录自动置顶。</span>
            <span class="manual-k">PIN 监控</span><span>ME 仓储/物品详情点 <strong>★</strong> 固定实时库存与 I/O；任务书点 <strong>☆ 追踪</strong> 可在工厂左上角看进度并一键领取。</span>
            <span class="manual-k">产线定位</span><span>产线监控支持关键词检索，点「定位」直达对应分区并居中聚焦。</span>
            <span class="manual-k">PC 快捷键</span><span><strong>1–6</strong> 切页（4 为 NEI），<strong>B</strong> 建造，<strong>P</strong> 暂停，<strong>F</strong> 居中，<strong>M</strong> 物流，<strong>G</strong> 折叠收藏，<strong>/</strong> 或 <strong>Ctrl+K</strong> 搜索，<strong>Ctrl+S</strong> 保存，<strong>F11</strong> 全屏。</span>
            <span class="manual-k">TPS 遥测</span><span>顶栏按 MC 标准公式显示实时 <strong>TPS</strong>（目标 20.0，悬停查看 MSPT 耗时）。</span>
            <span class="manual-k">横竖切换</span><span>移动端顶栏旋转按钮在 自动 / 横屏 / 竖屏 间切换。</span>
          </div>
        </div>
        <div class="manual-card">
          <h4>车间与贴墙加成 (WS)</h4>
          <ul>
            <li>四个车间共用同一份 ME 仓储与管网，每区初始 24×24，每次扩建边长增加 2 格，最大 <strong>40×40</strong>。</li>
            <li>同类机器或多方块紧邻摆放触发 <strong>WS</strong>：速度 +15%，能耗 -10%；鸿蒙之眼注入器紧邻鸿蒙之眼额外提速 45%。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>存档与跨端迁移</h4>
          <p>进度本地自动保存（v6 JSON），可在「任务书 → 存档管理」导出/导入 Base64 存档码实现 Android 与 PC 互通。</p>
        </div>
      `;
    } else if (manualTab === 'power') {
      content = `
        <div class="manual-card">
          <h4>16 阶电压与超频</h4>
          <p class="mono" style="font-size:10.5px;line-height:1.6;">Steam → ULV(8) → LV(32) → MV(128) → HV(512) → EV(2K) → IV(8K) → LuV(32K) → ZPM(131K) → UV(524K) → UHV(2M) → UEV(8M) → UIV(33M) → UMV(134M) → UXV(536M) → MAX(2.1G EU/t)</p>
          <ul>
            <li><strong>2/4 标准超频</strong>：每高一档，耗电 ×4，速度 ×2。</li>
            <li><strong>4/4 无损超频</strong>：每高一档，耗电 ×4，速度 ×4。</li>
            <li><strong>优先级</strong>：每台机器可设「低 / 普通 / 高」优先级；缺料或缺电时高优优先分配。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>三层储能与电池箱</h4>
          <ul>
            <li><strong>节点本地电池箱</strong>：LV+ 每个节点自带本地缓存，可消耗对应电压电池升至 <strong>1 / 4 / 9 / 16 槽</strong>（最高 600s 缓冲）。</li>
            <li><strong>公共储能库</strong>：建造标准电池箱、兰波顿电容库 (LSC) 或超维零点能电容库，可升级电容核心槽位大幅扩充全厂蓄电。</li>
            <li><strong>充放电顺序</strong>：发电富余先充节点本地电池箱再入公共库；缺电时先放本地再放公共。点击顶栏电网条可随时查看装机、净流与续航 ETA。</li>
            <li><strong>无损退还</strong>：拆机、升压或结构替换时，原电压电池箱中的电池 <strong>100% 退还至 ME</strong>。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>动力仓、能源仓与无线传电</h4>
          <p>发电机向电网输出。单方块内置输出，多方块使用动力仓，高阶机组可使用激光源仓和无线动力仓。用 24 号电路组装输出仓。裂变堆默认跟随负载，需要枯竭棒时可切换持续产棒。</p>
          <ul>
            <li><strong>发电输出</strong>：发电多方块使用动力仓、激光源仓和无线动力仓。用 24 号电路装配输出仓。单方块发电机内置输出，锅炉接入蒸汽网。</li>
            <li><strong>双仓升压 (4A)</strong>：LV–UHV 用电多方块安装 2 个同级能源仓（2×2A = 4A），可等效跨 1 级电压运行高阶配方（如 EBF 内置双 LV 仓直接熔炼 MV 铝锭）。</li>
            <li><strong>供电演进</strong>：LV–UHV 常规能源仓 → EV–IV 接入 AE2 能源 P2P → LuV–UHV 换装激光靶仓（1024A → 65536A）→ <strong>UEV–MAX 无线能源仓</strong>无限直连，无需双仓。</li>
          </ul>
        </div>
      `;
    } else if (manualTab === 'ae') {
      content = `
        <div class="manual-card">
          <h4>AE2 64 核并发与防抢料合成缓存</h4>
          <ul>
            <li><strong>三大终局升级</strong>（专项升级 SYS-00，全量采用 GTNH 原版 AE2 赛特斯石英水晶 / 福鲁伊克斯水晶 / 处理器 / 合成单元 / ME存储组件）：
              <ul>
                <li>合成 CPU：初始 <strong>4 核</strong>，最高 <strong>64 核 (UEV)</strong>，每核可排 16 单。</li>
                <li>AE2 并行：初始 <strong>8x</strong>，最高 <strong>16384x (UEV)</strong>；多台同配方机器自动协作分担。</li>
                <li>合成缓存：初始 <strong>4k</strong>，最高 <strong>16G (UIV)</strong>；固体 1 件 = 1 B，流体 <strong>1000 mB = 1 B</strong>。</li>
              </ul>
            </li>
            <li><strong>物理隔离防抢料</strong>：AE2 合成成品与待建材料自动锁入独立合成缓存，常驻普通机器<strong>绝不可偷料</strong>；AE 下单优先消耗自由库存，不足时可无缝接力消耗缓存前置产物。</li>
            <li><strong>右上角实时监控</strong>：显示缓存占用条、各 CPU 进度、完工提示以及「一键放置 / 堆叠 / 入库」快捷入口。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>毫桶 mB 与桶 B 单位规范</h4>
          <ul>
            <li>全游戏流体已统一升级为毫桶 <strong>mB</strong>，换算关系为 <strong>1000 mB = 1 B</strong>（原版蒸汽仓 64,000 mB = 64 B）。</li>
            <li><strong>AE 优先用 B 显示与计算</strong>：ME 仓储、AE2 合成终端、缺料补齐、合成缓存及 ME 库存请求中的流体均优先以 <strong>B</strong> 展示与输入（支持小数，如 <code>0.4</code> = 400 mB）。</li>
            <li>物品详情页同时显示 <strong>B</strong> 与 <strong>mB</strong> 双单位对照；单机蒸汽/流速遥测使用 <strong>mB/s</strong>。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>补料串联、样板锁与库存请求</h4>
          <ul>
            <li>建造、升压、替换或升级缺料时点「AE 补料」，按共享库存一次批量核算；若缺前置可点击「串联补齐前置」。</li>
            <li>打开机器「样板锁」后，该机器仅向 ME 提供当前手选配方。</li>
            <li>「ME 仓储 → 库存请求」按目标自动补差额（计入在途量，排除锁定缓存，补货成品可供普通机器使用）。</li>
          </ul>
        </div>
      `;
    } else if (manualTab === 'multi') {
      content = `
        <div class="manual-card">
          <h4>蒸汽多方块与结构替换</h4>
          <ul>
            <li><strong>GTNH 原生蒸汽多方块</strong>（磨粉/熔炉/压缩/合金/烤箱/挤压/净化等）：<strong>8x 并行</strong>，沿用轻便青铜结构造价。</li>
            <li><strong>GTNL 蒸汽巨构</strong>（16 台结构替换巨构）：<strong>64x 并行</strong>，忠实还原青铜结构造价，可在机器面板通过黄条原地无痛替换。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>模式、维护与仓口</h4>
          <ul>
            <li><strong>裂变堆</strong>：默认跟随负载，供电充足时节省燃料。为离心制钚可改用持续产棒，满电仍烧棒。电网总览中点击待机机组可切换。</li>
            <li><strong>工作模式</strong>：标准（均衡）、高速（160% 速 / 145% 耗 / 75% 并行）、节能（70% 速 / 65% 耗）、富集（85% 速 / 120% 耗 / 135% 副产概率）。</li>
            <li><strong>维护度</strong>：多方块运行会缓慢磨损；低于 60% 速度降至 85%、耗电升至 110%，点「检修」恢复 100%。</li>
            <li><strong>仓口等级</strong>：Lv.1 加 15% 并行与 5% 速度，Lv.2 加 35% 并行与 12% 速度（拆机返还）。</li>
            <li><strong>并行上限</strong>：供电紧张时可手动限制单机为 1 / 4 / 16 路。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>编程电路与矿物轮换</h4>
          <p>蒸馏、裂化、弯板等工艺在「电路与输入槽」调整电路号与原料；磨粉/洗矿设备支持开启「矿物轮换」，自动按保底量与黑名单切换矿石配方。</p>
        </div>
      `;
    } else if (manualTab === 'nei') {
      content = `
        <div class="manual-card">
          <h4>独立 NEI 物品与配方浏览器</h4>
          <div class="manual-kv">
            <span class="manual-k">快速开启</span><span>点击底栏/侧栏第 4 项「<strong>NEI</strong>」（PC 快捷键 <strong>4</strong>），或在物品详情点「NEI 查表」。</span>
            <span class="manual-k">查配方 / 用途</span><span><strong>左键 / R</strong> 查看合成配方，<strong>右键 / U</strong> 查看用途与机器建造消耗。</span>
            <span class="manual-k">书签与历史</span><span>悬停或详情按 <strong>A</strong> 收藏常用物品书签，按 <strong>Backspace</strong> 回退浏览历史。</span>
            <span class="manual-k">高级搜索</span><span>支持物品名、化学式、ID 与 <strong>@模组名</strong>（如 <code>@GTNL</code> / <code>@TST</code>）组合过滤。</span>
            <span class="manual-k">一键联动</span><span>配方卡片内可直接定位已建机器、免费消耗库存部署，或缺料时一键唤起 <strong>AE 补齐</strong>。</span>
          </div>
        </div>
      `;
    } else {
      content = `
        <div class="manual-card">
          <h4>14 阶加热线圈（16 块/阶）</h4>
          <p>工业高炉线圈覆盖完整 GTNH 14 阶（<strong>1800K 白铜 → 14400K 永恒线圈</strong>，最高 ×4.5 速度），每阶需 16 个对应线圈方块 + 电路。建工业高炉、裂化与热解炉同样需要 16 个线圈方块。</p>
        </div>
        <div class="manual-card">
          <h4>水泵与流体比例对齐</h4>
          <ul>
            <li><strong>高阶抽水</strong>：基础水泵提升至 1600 mB/s，并新增 <strong>LV (4 B/s) / HV (32 B/s) / IV (256 B/s)</strong> 三阶抽水配方。</li>
            <li><strong>原版热力与化工计量</strong>：锅炉水汽比严格对齐 <strong>1:160</strong>，蒸汽涡轮对齐 <strong>2:1 EU</strong> 与 <strong>160:1</strong> 冷凝水，氨 / 硝酸 / 氢氟酸与电解水均已对齐 GTNH 化学计量。</li>
          </ul>
        </div>
        <div class="manual-card">
          <h4>成长线与星门终局</h4>
          <ul>
            <li><strong>超纯水 (G1–G8)</strong>：每级产出 <strong>400 mB</strong> 后可调谐，产出 ×3。</li>
            <li><strong>养蜂与杂交</strong>：养蜂基因 Lv.5，CropsNH 杂交基因 31/31/31。</li>
            <li><strong>诸神之锻炉 / 鸿蒙之眼</strong>：提升神炉速度与终局宇宙物质产量。</li>
            <li><strong>任务书</strong>：共 12 章节 <strong>112 项任务</strong>，结合原版 BetterQuesting 扩写，绿点代表有可领补给。</li>
            <li><strong>星门总装提示</strong>：满配 <code>stargate_bay</code> 含 10 颗 <code>bat_max</code>（硬核 262,144× 电池递推），终局全链路自动合成建议先升级至 <strong>1G–16G</strong> AE2 合成缓存。</li>
          </ul>
        </div>
      `;
    }

    body.innerHTML = navHtml + content;
    body.querySelectorAll('[data-mtab]').forEach(b => b.onclick = () => {
      manualTab = b.dataset.mtab;
      renderManualSheet();
    });
    document.getElementById('manStartTutBtn').onclick = () => {
      closeSheet();
      startTutorial(true);
    };
  }

  // Optional shortcuts only open a view; building still requires confirmation.
  const TUT_STEPS = [
    {title:'先看焦炉', machine:'coke_oven', action:'定位焦炉',
      body:'开局已有 6 组机器。供水、烧汽、采矿和冶炼会自动运行。点焦炉看煤炭如何变成焦炭，关闭面板后继续。'},
    {title:'领取第一份补给', quest:'q_st_coke', action:'打开任务',
      body:'任务看累计产量，领取不会扣材料。焦炭达 16、铁达 24 后可以直接领取。暂停时请先恢复运行。'},
    {title:'给第二项任务准备红石矿', build:'ore_drill', recipe:'r_mine_red_sul', action:'放置采矿机',
      body:'保留原有供水和采矿。另建一台<b>原始虚空采矿机 (Steam)</b>，教程已预选「[主世界] 红石与宝石矿脉」。点空地后还需确认放置。'},
    {title:'把红石矿加工成红石', build:'steam_macerator', recipe:'r_smelt_extra', action:'放置研磨机',
      body:'建造<b>蒸汽研磨机</b>，已预选「红石/金/镍精炼」。每轮消耗红石矿、金矿和镍矿各 2，产出 6 红石。'},
    {title:'生产 8 份红色合金', build:'steam_furnace', recipe:'r_alloy_red', action:'放置合金炉',
      body:'新建一台<b>蒸汽合金炉</b>，已预选「冶炼红色合金」。共需 4 铜和 16 红石。初始青铜已够任务使用。'},
    {title:'领取补给，继续下一条产线', quest:'q_st_bronze', action:'打开任务',
      body:'在任务书点 ☆ 追踪查看进度。缺原料时到 NEI 查配方，机器停工时到「产线 → 仅看瓶颈」排查。右上角 ? 可重看教程。'},
  ];

  function tutorialShortcut(step){
    if(step.quest){
      const q=catalog.questById[step.quest];
      if(evalQuestState(q,q.idx).ready){
        const res=bridgeCall('claimQuest',q.idx);
        toast(res.msg,res.ok?'ok':'err');
        pollSnapshot();
        if(res.ok)notifyTutorialAction('claim_quest');
        return;
      }
      questChapterId=q.ch;window.__selQuestId=q.id;showSavePanel=false;
      switchTab('quests');
      return;
    }
    if(step.build){
      const m=catalog.machineById[step.build];
      if(!machStockOf(m.id,0)&&!canAffordMap(modelCost(m,0))){
        resetBuild();build.tier='0';buildQuery=m.name;openBuildSheet();return;
      }
      clearBrush();switchTab('grid');
      brushMachineId=m.id;brushTier=0;brushRecipeId=step.recipe;
      syncBrushBanner();
      return;
    }
    const n=[...nodesById.values()].find(n=>catalog.machines[n.mIdx].id===step.machine);
    if(!n){toast('未找到焦炉，可在建造目录中搜索','err');return;}
    currentZone=n.zone;syncZoneTabs();switchTab('grid');
    GTGrid.focusNode(n,catalog.machines[n.mIdx]);
    notifyTutorialAction('inspect_node',n);
    openNodeSheet(n.id);
  }

  function refreshTutorialProgress(){
    const step=TUT_STEPS[tutStep],el=document.getElementById('tutProgress');
    if(!el||!step?.quest)return;
    const q=catalog.questById[step.quest],state=evalQuestState(q,q.idx);
    const label=state.done?'已领取':Object.entries(q.req).map(([id,need])=>{
      const it=catalog.itemById[id];return questAmount(it,totalProdOf(it.idx),need);
    }).join(' · ');
    if(el.textContent!==label)el.textContent=label;
    const btn=document.getElementById('tutAction');
    const title=state.ready?'领取补给':step.action;
    if(btn.textContent!==title)btn.textContent=title;
  }

  function clearTutPulse() {
    document.querySelectorAll('.tut-pulse').forEach(el => el.classList.remove('tut-pulse'));
  }

  function startTutorial(force) {
    if(force)clearBrush();
    if (!force && (snap?.tut || (!hasNative && localStorage.getItem('gtnh_tut_done') === '1'))) return;
    tutActive = true;
    tutStep = 0;
    renderTutorial();
  }

  function finishTutorial(silent) {
    tutActive = false;
    clearTutPulse();
    document.getElementById('tutCoach').classList.add('hidden');
    document.getElementById('app')?.classList.remove('has-tut');
    localStorage.setItem('gtnh_tut_done', '1');
    bridgeCall('setTutorialDone', true);
    if (!silent) toast('右上角 ? 可随时查看速查', 'ok');
  }

  function notifyTutorialAction(event,n) {
    if(!tutActive)return;
    const step=TUT_STEPS[tutStep];
    if(event==='place_machine' && step.recipe && step.recipe===brushRecipeId && step.build===brushMachineId ||
       event==='inspect_node' && step.machine && catalog.machines[n.mIdx].id===step.machine ||
       event==='claim_quest' && step.quest && snap.qDone[catalog.questById[step.quest].idx]===1){
      if(++tutStep===TUT_STEPS.length)finishTutorial(false);
      else renderTutorial();
    }
  }

  function renderTutorial() {
    const coach = document.getElementById('tutCoach');
    clearTutPulse();
    if (!tutActive || sheetKind || brushMachineId || movingNodeId) {
      coach.classList.add('hidden');
      document.getElementById('app')?.classList.remove('has-tut');
      return;
    }
    const step = TUT_STEPS[tutStep];
    if (!step) { finishTutorial(true); return; }

    coach.classList.remove('hidden');
    document.getElementById('app')?.classList.add('has-tut');
    coach.classList.remove('pos-top');
    coach.innerHTML = `
      <div class="tut-head">
        <div>
          <span class="tut-badge tnum">TIP ${tutStep + 1}/${TUT_STEPS.length}</span>
          <div class="card-title" style="font-size:12.5px;margin-top:3px;">${esc(step.title)}</div>
        </div>
        <button id="tutSkipBtn" class="sub" style="font-size:11px;padding:2px 6px;">先自己逛</button>
      </div>
      <div class="tut-body">${step.body}</div>
      <div id="tutProgress" class="sub tnum"></div>
      <div class="tut-actions">
        <button id="tutPrevBtn" class="btn sm" ${tutStep === 0 ? 'disabled' : ''}>上一条</button>
        <button id="tutAction" class="btn sm">${esc(step.action)}</button>
        <button id="tutNextBtn" class="btn sm primary">${tutStep===TUT_STEPS.length-1?'完成':'下一条'}</button>
      </div>
    `;

    document.getElementById('tutAction').onclick=()=>tutorialShortcut(step);
    refreshTutorialProgress();
    document.getElementById('tutSkipBtn').onclick = () => finishTutorial(true);
    document.getElementById('tutPrevBtn').onclick = () => {
      if (tutStep > 0) { tutStep--; renderTutorial(); }
    };
    document.getElementById('tutNextBtn').onclick = () => {
      tutStep++;
      if (tutStep >= TUT_STEPS.length) finishTutorial(false);
      else renderTutorial();
    };
  }

  function openVictorySheet() {
    openSheet('星门已激活', 'victory');
    document.getElementById('sheetBody').innerHTML = `
      <div class="card stargate-panel" style="text-align:center;padding:18px 14px;">
        <div class="micro-code mono" style="color:var(--accent-ink);">STATUS // COMPLETED</div>
        <div class="mono" style="font-size:18px;font-weight:800;letter-spacing:0.06em;margin-top:4px;">STARGATE ACTIVATED</div>
        <div class="sub" style="margin-top:6px;">工坊已完成星门总装。可继续优化各条产线，并在任务书检查尚未完成的章节。</div>
        <div class="card-title mono tnum" style="margin-top:10px;">TOTAL TIME: ${fmtDur(snap.playSec)}</div>
      </div>
      <button id="contPlayBtn" class="btn primary">继续运行工坊</button>
    `;
    document.getElementById('contPlayBtn').onclick = closeSheet;
  }

  /* ---------- Navigation & Events ---------- */
  function getNeiCtx() {
    return {
      catalog,
      esc,
      fmt,
      fmtB: fmtBucketVal,
      fmtAeQty,
      getStock: idx => stockOf(idx),
      getTier: () => snap?.tier ?? 0,
      getNet: idx => { const row = itemStateByIdx.get(idx); return row ? row[2] : 0; },
      getNodes: () => [...nodesById.values()],
      getMachStock: (mId, tier) => machStockOf(mId, tier),
      supports,
      modelCost,
      canAfford: canAffordMap,
      isPinned,
      onTogglePin: togglePin,
      toast,
      onTerminal: it => terminal(it),
      onMissingCraft: (mId, tier, rId) => {
        const m = catalog.machineById[mId];
        if (!m) return;
        const cost = modelCost(m, tier);
        openMissingCraftSheet(cost, `${catalog.tiers[tier]?.code || ''} · ${m.name}`, { kind: 'place', mId, tier, rId: rId || '', cost });
      },
      onPlaceMachine: (mId, tier, rId) => {
        const m = catalog.machineById[mId];
        if (!m) return;
        const cost = modelCost(m, tier);
        if (machStockOf(mId, tier) <= 0 && !canAffordMap(cost)) {
          openMissingCraftSheet(cost, `${catalog.tiers[tier]?.code || ''} · ${m.name}`, { kind: 'place', mId, tier, rId: rId || '', cost });
          return;
        }
        brushMachineId = mId;
        brushTier = tier;
        brushRecipeId = rId || null;
        movingNodeId = preview = null;
        switchTab('grid');
        syncBrushBanner();
        toast(`已选 ${catalog.tiers[tier]?.code || ''} · ${m.name}，选址后点确认`, 'accent');
      },
      onJumpNode: nodeId => {
        const n = nodesById.get(nodeId);
        if (!n) return;
        currentZone = n.zone;
        syncZoneTabs();
        switchTab('grid');
        GTGrid.focusNode(n, catalog.machines[n.mIdx]);
        openNodeSheet(n.id);
      },
    };
  }

  function openInNei(itemId, mode = 'recipe') {
    switchTab('nei');
    if (window.GTNei && itemId) window.GTNei.openItem(itemId, mode);
  }

  function switchTab(tab, fromTut) {
    if (tab !== 'grid') clearBrush();
    if (currentTab === 'nei' && tab !== 'nei' && window.GTNei) window.GTNei.hide();
    currentTab = tab;
    ['grid','lines','me','nei','special','quests'].forEach(t => {
      document.getElementById(`view-${t}`)?.classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    renderAeHud();
    if (tab === 'grid') GTGrid.resize();
    if (tab === 'lines') renderLines();
    if (tab === 'me') { renderME(); if (!fromTut) notifyTutorialAction('visit_me'); }
    if (tab === 'nei' && window.GTNei) window.GTNei.open(getNeiCtx());
    if (tab === 'special') renderSpecial();
    if (tab === 'quests') { renderQuests(); if (!fromTut) notifyTutorialAction('visit_quests'); }
  }

  function syncZoneTabs() {
    document.querySelectorAll('.zone-chip').forEach(b => b.classList.toggle('active', parseInt(b.dataset.zone, 10) === currentZone));
  }

  window.__handleBack = () => {
    if (sheetKind) { closeSheet(); renderTutorial(); return true; }
    if (brushMachineId || movingNodeId) { clearBrush(); return true; }
    if (currentTab === 'nei' && window.GTNei && window.GTNei.goBack()) return true;
    if (currentTab !== 'grid') { switchTab('grid'); return true; }
    return false;
  };

  /* ---------- Boot ---------- */
  async function boot() {
    applyTheme();
    const [res] = await Promise.all([
      fetch('./catalog.json'),
      GTSprites.loadAtlases(),
    ]);
    catalog = await res.json();
    catalog.itemById = {};
    catalog.items.forEach(it => catalog.itemById[it.id] = it);
    catalog.machineById = {};
    catalog.machines.forEach((m, i) => { m.idx = i; catalog.machineById[m.id] = m; });
    catalog.recipeById = {};
    catalog.recipes.forEach((r, i) => { r.idx = i; catalog.recipeById[r.id] = r; });
    for (const m of catalog.machines) {
      const terms = catalog.recipes.filter(r=>r.machines.includes(m.id))
        .flatMap(r=>[r.name,...Object.keys(r.out).map(id=>catalog.itemById[id].name)]);
      m.search = [m.id,m.name,m.desc,m.mod,...terms].join(' ').toLowerCase();
    }
    catalog.questById = {};
    catalog.quests.forEach((q, i) => { q.idx = i; catalog.questById[q.id] = q; });

    if (!hasNative) initBrowserMock();

    GTGrid.init(document.getElementById('factoryCanvas'), {
      getState: () => ({
        catalog, snap, zone: currentZone, zoneSize: snap ? snap.zSz[currentZone] : 24, selectedNodeId, movingNodeId, brushMachineId, preview, isLight: themeLight,
        zoneNodes: [...nodesById.values()].filter(n => n.zone === currentZone),
      }),
      onSelectionChange: (ids) => syncSelToolbar(ids),
      onCellTap: (tx, ty) => {
        if (brushMachineId || movingNodeId) {
          preview = {tx, ty};
          syncBrushBanner();
          document.getElementById('brushSub').textContent = `目标 (${tx}, ${ty}) · 点击改选`;
          return;
        }
        // Browse mode: tapping empty grid clears selection only (never opens build/move!)
        selectedNodeId = null;
      },
      onNodeTap: (n) => {
        haptic(6);
        notifyTutorialAction('inspect_node',n);
        openNodeSheet(n.id);
      },
      onHover: (info) => renderGridTooltip(info),
    });

    document.querySelectorAll('.nav-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
    document.querySelectorAll('.zone-chip').forEach(b => b.onclick = () => {
      clearBrush();
      currentZone = parseInt(b.dataset.zone, 10);
      syncZoneTabs();
      GTGrid.centerView(snap ? snap.zSz[currentZone] : 24);
      renderHUD();
    });
    document.getElementById('expandZoneBtn').onclick = () => {
      const r = bridgeCall('expandZone', currentZone);
      toast(r.msg, r.ok ? 'ok' : 'err');
      if (r.ok) pollSnapshot();
    };
    document.getElementById('flowToggleBtn').onclick = () => {
      const next = !GTGrid.getShowFlows();
      GTGrid.setShowFlows(next);
      document.getElementById('flowToggleBtn').textContent = next ? '物流示意: 开' : '物流示意: 关';
    };
    const lowPerfBtn = document.getElementById('lowPerfBtn');
    const syncLowPerfUi = () => {
      GTGrid.setLowPerf(__lowPerfMode);
      if (lowPerfBtn) {
        lowPerfBtn.textContent = __lowPerfMode ? '低性能: 开' : '低性能: 关';
        lowPerfBtn.classList.toggle('active', __lowPerfMode);
      }
      const fb = document.getElementById('flowToggleBtn');
      if (fb) fb.textContent = GTGrid.getShowFlows() ? '物流示意: 开' : '物流示意: 关';
    };
    if (lowPerfBtn) {
      lowPerfBtn.onclick = () => {
        __lowPerfMode = !__lowPerfMode;
        try { localStorage.setItem('gtnh_low_perf', __lowPerfMode ? '1' : '0'); } catch {}
        syncLowPerfUi();
        toast(__lowPerfMode ? '已开启低性能模式（1x分辨率/动态降频）' : '已恢复标准渲染频率', 'accent');
      };
    }
    syncLowPerfUi();
    document.getElementById('openBuildBtn').onclick = () => openBuildSheet();
    document.getElementById('cancelBrushBtn').onclick = clearBrush;
    const contBuildBtn = document.getElementById('contBuildBtn');
    if (contBuildBtn) contBuildBtn.onclick = () => { __contBuild = !__contBuild; syncBrushBanner(); };

    // B01/B02/B06/B08/B10: Box select, minimap, named regions & blueprints
    const boxSelectBtn = document.getElementById('boxSelectBtn');
    const minimapToggleBtn = document.getElementById('minimapToggleBtn');
    const minimapPanel = document.getElementById('minimapPanel');
    const minimapCanvas = document.getElementById('minimapCanvas');
    const selToolbar = document.getElementById('selToolbar');

    function syncSelToolbar(ids) {
      const mode = GTGrid.getBoxSelectMode();
      if (boxSelectBtn) boxSelectBtn.classList.toggle('active', !!mode);
      const show = !!mode || (ids && ids.length > 0);
      if (selToolbar) selToolbar.classList.toggle('hidden', !show);
      const badge = document.getElementById('selCountBadge');
      if (badge) badge.textContent = `已选 ${ids ? ids.length : 0}`;
      selToolbar?.querySelectorAll('[data-sel-mode]').forEach(b => b.classList.toggle('active', b.dataset.selMode === mode));
    }

    function renderMinimap() {
      if (!__minimapOpen || !minimapCanvas || !snap) return;
      const mctx = minimapCanvas.getContext('2d');
      const sz = 144, dim = snap.zSz[currentZone] || 24, cell = sz / dim;
      mctx.fillStyle = '#111315';
      mctx.fillRect(0, 0, sz, sz);
      // Grid tint
      mctx.strokeStyle = 'rgba(255,255,255,0.06)';
      mctx.lineWidth = 0.5;
      for (let i = 0; i <= dim; i += 4) {
        mctx.beginPath(); mctx.moveTo(i * cell, 0); mctx.lineTo(i * cell, sz); mctx.stroke();
        mctx.beginPath(); mctx.moveTo(0, i * cell); mctx.lineTo(sz, i * cell); mctx.stroke();
      }
      // Machines
      for (const n of nodesById.values()) {
        if (n.zone !== currentZone) continue;
        const m = catalog.machines[n.mIdx];
        mctx.fillStyle = !n.en ? '#4b5563' : (n.status >= 2 && n.status <= 6 ? '#ef4444' : (catalog.recipes[n.rIdx]?.eu < 0 ? '#22d3ee' : '#22c55e'));
        mctx.fillRect(n.x * cell, n.y * cell, Math.max(2, m.w * cell), Math.max(2, m.h * cell));
      }
      // Named regions
      const regs = (snap.regions || []).filter(r => r.z === currentZone);
      for (const r of regs) {
        mctx.strokeStyle = r.color || '#ffea00';
        mctx.lineWidth = 1.2;
        mctx.strokeRect(r.x * cell, r.y * cell, r.w * cell, r.h * cell);
      }
      // Viewport rectangle
      const vp = GTGrid.getViewport();
      const vx = (-vp.camX / vp.tileSize) * cell;
      const vy = (-vp.camY / vp.tileSize) * cell;
      const vw = (vp.width / vp.tileSize) * cell;
      const vh = (vp.height / vp.tileSize) * cell;
      mctx.strokeStyle = '#ffea00';
      mctx.lineWidth = 1.5;
      mctx.strokeRect(vx, vy, vw, vh);
      // Region quick-jump chips
      const chipBox = document.getElementById('regionChipList');
      if (chipBox) {
        const sig = `${currentZone}:` + regs.map(r => `${r.name}@${r.x},${r.y}`).join('|');
        if (chipBox.dataset.sig !== sig) {
          chipBox.dataset.sig = sig;
          chipBox.innerHTML = regs.map((r, i) => `<button type="button" class="region-chip" data-reg-jump="${i}">${esc(r.name)}</button>`).join('')
            + `<button type="button" class="region-chip" data-reg-add="1">+ 区域</button>`;
          chipBox.querySelectorAll('[data-reg-jump]').forEach(b => b.onclick = () => {
            const rr = regs[Number(b.dataset.regJump)];
            if (rr) GTGrid.focusRect(rr);
          });
          chipBox.querySelector('[data-reg-add]')?.addEventListener('click', () => openRegionSheet());
        }
      }
    }

    openBatchUpgradeSheet = function(ids) {
      const csv = ids.join(',');
      const pv = bridgeCall('craft', 'batchUpgrade', csv, -99);
      openSheet(`批量升压预览（${ids.length} 组）`, 'batchUpgrade', true);
      const body = document.getElementById('sheetBody');
      if (!pv || !pv.preview) { body.innerHTML = `<div class="card"><div class="sub">${esc(pv?.msg || '预览失败')}</div></div>`; revealSheet(); return; }
      const missEntries = Object.entries(pv.miss || {});
      body.innerHTML = `<div class="card" style="gap:8px;">
        <div><b>拟升压 ${pv.count} 组</b>（跳过 ${pv.skipped} 组不可升压/已满级）</div>
        <div class="sub">消耗汇总（含堆叠倍率；不足 1 件将整批取消，不扣料）：</div>
        <div class="io-pills">${Object.keys(pv.cost || {}).length ? renderCostPills(pv.cost) : '<span class="sub">无额外材料</span>'}</div>
        ${Object.keys(pv.refund || {}).length ? `<div class="sub">拆解返还旧仓口/电池：</div><div class="io-pills">${renderCostPills(pv.refund)}</div>` : ''}
        ${missEntries.length ? `<div class="sub" style="color:var(--err);">缺口：${missEntries.map(([k, q]) => `${esc(catalog.itemById[k]?.name || k)} ×${fmt(q)}`).join('、')}</div>` : ''}
        <div class="grid-2">
          <button type="button" class="btn primary" id="confirmBatchUp" ${pv.canAfford ? '' : 'disabled'}>确认整批升压</button>
          <button type="button" class="btn" id="cancelBatchUp">取消</button>
        </div>
      </div>`;
      body.querySelector('#confirmBatchUp').onclick = () => {
        const res = bridgeCall('craft', 'batchUpgrade', csv, -1);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { pollSnapshot(); closeSheet(); }
      };
      body.querySelector('#cancelBatchUp').onclick = closeSheet;
      revealSheet();
    }

    openRegionSheet = function() {
      const lr = GTGrid.getLastSelectRect() || { z: currentZone, x: 0, y: 0, w: 6, h: 6 };
      const allRegs = Array.isArray(snap?.regions) ? [...snap.regions] : [];
      openSheet('命名区域管理（shapez 风格）', 'regions', true);
      const body = document.getElementById('sheetBody');
      body.innerHTML = `<div class="card" style="gap:6px;">
        <div class="micro-code mono">NEW REGION // 允许区域重叠</div>
        <div class="grid-2">
          <input id="regNameIn" class="search-input" placeholder="区域名（如 铂系产线）" maxlength="24">
          <input id="regCoordsIn" class="search-input mono" value="${lr.x},${lr.y},${lr.w},${lr.h}" placeholder="x,y,w,h">
        </div>
        <button type="button" class="btn primary" id="addRegBtn">在当前车间保存区域</button>
      </div>
      <div class="stack-list">${allRegs.map((r, i) => `<div class="card"><div class="card-row">
        <div><b>${esc(r.name)}</b><div class="sub mono">${ZONE_NAMES[r.z]} (${r.x},${r.y}) ${r.w}×${r.h}</div></div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="btn sm" data-rj="${i}">跳转</button>
          <button type="button" class="btn sm danger" data-rd="${i}">删</button>
        </div>
      </div></div>`).join('') || '<div class="sub">暂无命名区域，可框选后点「命名区」快速创建。</div>'}</div>`;
      body.querySelector('#addRegBtn').onclick = () => {
        const name = (body.querySelector('#regNameIn').value || '').trim();
        const [x, y, w, h] = (body.querySelector('#regCoordsIn').value || '').split(',').map(v => parseInt(v, 10));
        if (!name || ![x, y, w, h].every(Number.isFinite)) { toast('请填写有效名称与 x,y,w,h', 'err'); return; }
        allRegs.push({ z: currentZone, x, y, w, h, name, color: '#ffea00' });
        const res = bridgeCall('craft', 'setRegions', JSON.stringify(allRegs), 0);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { pollSnapshot(); openRegionSheet(); }
      };
      body.querySelectorAll('[data-rj]').forEach(b => b.onclick = () => {
        const r = allRegs[Number(b.dataset.rj)];
        if (!r) return;
        currentZone = r.z; syncZoneTabs(); closeSheet(); switchTab('grid'); GTGrid.focusRect(r);
      });
      body.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => {
        allRegs.splice(Number(b.dataset.rd), 1);
        const res = bridgeCall('craft', 'setRegions', JSON.stringify(allRegs), 0);
        if (res.ok) { pollSnapshot(); openRegionSheet(); }
      });
      revealSheet();
    }

    openBlueprintSheet = function(fromIds) {
      openSheet('工厂蓝图库', 'blueprints', true);
      const body = document.getElementById('sheetBody');
      const saveCard = (fromIds && fromIds.length) ? `<div class="card" style="gap:6px;">
        <div class="sub">从当前框选保存 <b>${fromIds.length}</b> 台（仅存相对坐标/机型/电压/配方/并行/模式，不存库存与进度）</div>
        <div class="grid-2"><input id="bpNameIn" class="search-input" placeholder="蓝图名称"><button type="button" class="btn primary" id="bpSaveBtn">保存蓝图</button></div>
      </div>` : '';
      body.innerHTML = `${saveCard}
        <div class="card" style="gap:6px;"><div class="grid-2"><input id="bpOriginIn" class="search-input mono" value="0,0" placeholder="落点 x,y"><input id="bpImpIn" class="search-input" placeholder="粘贴蓝图 JSON 导入"></div><button type="button" class="btn sm" id="bpImpBtn">导入蓝图</button></div>
        <div class="stack-list">${__blueprints.map((bp, i) => `<div class="card"><div class="card-row">
          <div><b>${esc(bp.name)}</b><div class="sub mono">${bp.items.length} 台</div></div>
          <div style="display:flex;gap:4px;">
            <button type="button" class="btn sm primary" data-bp-pv="${i}">预览/放置</button>
            <button type="button" class="btn sm" data-bp-exp="${i}">导出</button>
            <button type="button" class="btn sm danger" data-bp-del="${i}">删</button>
          </div>
        </div></div>`).join('') || '<div class="sub">暂无保存蓝图。框选机器后点击「蓝图」即可保存。</div>'}</div>
        <div id="bpPreviewBox"></div>`;
      if (fromIds && fromIds.length) {
        body.querySelector('#bpSaveBtn').onclick = () => {
          const name = (body.querySelector('#bpNameIn').value || '').trim() || `蓝图 ${__blueprints.length + 1}`;
          const nodes = fromIds.map(id => nodesById.get(id)).filter(Boolean);
          if (!nodes.length) return;
          const minX = Math.min(...nodes.map(n => n.x)), minY = Math.min(...nodes.map(n => n.y));
          const items = nodes.map(n => ({ dx: n.x - minX, dy: n.y - minY, m: catalog.machines[n.mIdx].id, vt: n.vTier, r: n.rIdx >= 0 ? catalog.recipes[n.rIdx].id : '', limit: n.limit || 0, mode: n.mode || 0 }));
          __blueprints.unshift({ name, items });
          saveBuildPrefs();
          toast(`已保存蓝图「${name}」`, 'ok');
          openBlueprintSheet();
        };
      }
      body.querySelector('#bpImpBtn').onclick = () => {
        try {
          const obj = JSON.parse(body.querySelector('#bpImpIn').value || '');
          if (!obj || !Array.isArray(obj.items) || !obj.items.length) throw new Error('格式无效');
          __blueprints.unshift({ name: String(obj.name || '导入蓝图').slice(0, 24), items: obj.items });
          saveBuildPrefs();
          toast('蓝图已导入', 'ok');
          openBlueprintSheet();
        } catch { toast('蓝图 JSON 无效', 'err'); }
      };
      body.querySelectorAll('[data-bp-exp]').forEach(b => b.onclick = () => {
        const bp = __blueprints[Number(b.dataset.bpExp)];
        const box = body.querySelector('#bpPreviewBox');
        if (bp && box) box.innerHTML = `<div class="card"><textarea class="search-input mono" rows="4" readonly>${esc(JSON.stringify(bp))}</textarea></div>`;
      });
      body.querySelectorAll('[data-bp-del]').forEach(b => b.onclick = () => {
        __blueprints.splice(Number(b.dataset.bpDel), 1); saveBuildPrefs(); openBlueprintSheet();
      });
      body.querySelectorAll('[data-bp-pv]').forEach(b => b.onclick = () => {
        const bp = __blueprints[Number(b.dataset.bpPv)];
        const [ox, oy] = (body.querySelector('#bpOriginIn').value || '0,0').split(',').map(v => parseInt(v, 10) || 0);
        const payload = JSON.stringify({ z: currentZone, x: ox, y: oy, items: bp.items });
        const pv = bridgeCall('craft', 'blueprint', payload, 0);
        const box = body.querySelector('#bpPreviewBox');
        if (!box) return;
        const miss = Object.entries(pv.miss || {});
        box.innerHTML = `<div class="card" style="gap:6px;">
          <div><b>预览：${esc(bp.name)} @ (${ox},${oy})</b> · 碰撞 ${pv.collides || 0} 处</div>
          <div class="io-pills">${Object.keys(pv.cost || {}).length ? renderCostPills(pv.cost) : '<span class="sub">库存充足或免费</span>'}</div>
          ${miss.length ? `<div class="sub" style="color:var(--err);">缺料：${miss.map(([k, q]) => `${esc(catalog.itemById[k]?.name || k)} ×${fmt(q)}`).join('、')}</div>` : ''}
          <button type="button" class="btn primary" id="bpPlaceConfirmBtn" ${pv.canPlace ? '' : 'disabled'}>确认整批部署</button>
        </div>`;
        box.querySelector('#bpPlaceConfirmBtn').onclick = () => {
          const res = bridgeCall('craft', 'blueprint', payload, 1);
          toast(res.msg, res.ok ? 'ok' : 'err');
          if (res.ok) { pollSnapshot(); closeSheet(); }
        };
      });
      revealSheet();
    }

    if (boxSelectBtn) boxSelectBtn.onclick = () => {
      const next = GTGrid.getBoxSelectMode() ? null : 'add';
      GTGrid.setBoxSelectMode(next);
      syncSelToolbar(GTGrid.getSelectedIds());
    };
    if (minimapToggleBtn) minimapToggleBtn.onclick = () => {
      __minimapOpen = !__minimapOpen;
      minimapPanel?.classList.toggle('hidden', !__minimapOpen);
      minimapToggleBtn.classList.toggle('active', __minimapOpen);
      renderMinimap();
    };
    if (minimapCanvas) minimapCanvas.onclick = e => {
      if (!snap) return;
      const r = minimapCanvas.getBoundingClientRect();
      const dim = snap.zSz[currentZone] || 24;
      const tx = ((e.clientX - r.left) / r.width) * dim;
      const ty = ((e.clientY - r.top) / r.height) * dim;
      GTGrid.jumpToTile(tx, ty);
      renderMinimap();
    };
    if (selToolbar) {
      selToolbar.querySelectorAll('[data-sel-mode]').forEach(b => b.onclick = () => {
        GTGrid.setBoxSelectMode(b.dataset.selMode);
        syncSelToolbar(GTGrid.getSelectedIds());
      });
      selToolbar.querySelector('#selClrBtn').onclick = () => { GTGrid.clearSelection(); GTGrid.setBoxSelectMode(null); syncSelToolbar([]); };
      selToolbar.querySelector('#selOnBtn').onclick = () => {
        const ids = GTGrid.getSelectedIds();
        if (!ids.length) return;
        let okCnt = 0;
        for (const id of ids) { const n = nodesById.get(id); if (n && !n.en) { bridgeCall('toggleNode', id); okCnt++; } }
        toast(`已启用 ${okCnt} 台`, 'ok'); pollSnapshot();
      };
      selToolbar.querySelector('#selOffBtn').onclick = () => {
        const ids = GTGrid.getSelectedIds();
        if (!ids.length) return;
        let okCnt = 0;
        for (const id of ids) { const n = nodesById.get(id); if (n && n.en) { bridgeCall('toggleNode', id); okCnt++; } }
        toast(`已暂停 ${okCnt} 台`, 'ok'); pollSnapshot();
      };
      selToolbar.querySelector('#selAeBtn').onclick = () => {
        const ids = GTGrid.getSelectedIds();
        if (!ids.length) return;
        const anyOff = ids.some(id => { const n = nodesById.get(id); return n && !n.cpu && !((catalog.recipes[n.rIdx]?.eu || 0) < 0); });
        const res = bridgeCall('craft', 'batchAe', ids.join(','), anyOff ? 1 : 0);
        toast(res.msg, res.ok ? 'ok' : 'err'); if (res.ok) pollSnapshot();
      };
      selToolbar.querySelector('#selMoveBtn').onclick = () => {
        const ids = GTGrid.getSelectedIds();
        if (!ids.length) return;
        const raw = window.prompt('输入整批平移格数（格式 dx,dy，如 2,0）：', '1,0');
        if (!raw) return;
        const res = bridgeCall('craft', 'batchMove', `${raw.trim()}|${ids.join(',')}`, 0);
        toast(res.msg, res.ok ? 'ok' : 'err'); if (res.ok) pollSnapshot();
      };
      selToolbar.querySelector('#selUpBtn').onclick = () => {
        const ids = GTGrid.getSelectedIds();
        if (ids.length) openBatchUpgradeSheet(ids);
      };
      selToolbar.querySelector('#selBpBtn').onclick = () => openBlueprintSheet(GTGrid.getSelectedIds());
      selToolbar.querySelector('#selRegBtn').onclick = () => openRegionSheet();
      selToolbar.querySelector('#selDelBtn').onclick = () => {
        const ids = GTGrid.getSelectedIds();
        if (!ids.length) return;
        const res = bridgeCall('craft', 'batchRemove', ids.join(','), 0);
        toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { GTGrid.clearSelection(); pollSnapshot(); }
      };
    }
    document.getElementById('confirmTile').onclick = () => {
      if (!preview || sheetKind || currentTab !== 'grid') return;
      const {tx,ty} = preview;
      const placing = !!brushMachineId;
      const prevM = brushMachineId, prevT = brushTier, prevR = brushRecipeId;
      const res = placing ? bridgeCall('place',currentZone,tx,ty,brushMachineId,brushRecipeId || '',brushTier)
        : bridgeCall('move',movingNodeId,tx,ty);
      toast(res.msg, res.ok ? 'ok' : 'err');
      if (res.ok) {
        haptic(10);
        const guided=placing && tutActive && TUT_STEPS[tutStep]?.recipe===prevR && TUT_STEPS[tutStep]?.build===prevM;
        if (placing) notifyTutorialAction('place_machine');
        pollSnapshot();
        if (placing && !guided && (__contBuild || machStockOf(prevM, prevT) > 0)) {
          brushMachineId = prevM;
          brushTier = prevT;
          brushRecipeId = prevR;
          movingNodeId = null;
          preview = null;
          syncBrushBanner();
        } else {
          clearBrush();
        }
      }
    };
    document.getElementById('zoomInBtn').onclick = () => GTGrid.zoomBy(1.18);
    document.getElementById('zoomOutBtn').onclick = () => GTGrid.zoomBy(0.84);
    document.getElementById('centerBtn').onclick = () => GTGrid.centerView(snap ? snap.zSz[currentZone] : 24);
    document.getElementById('helpBtn').onclick = () => openManualSheet('basic');
    document.getElementById('pauseBtn').onclick = () => { bridgeCall('togglePause'); pollSnapshot(); };
    const hudPerfBtn = document.getElementById('hudPerf');
    if (hudPerfBtn) hudPerfBtn.onclick = () => openPerfSheet(false);
    const hudPowerBtn = document.getElementById('hudPowerBtn');
    if (hudPowerBtn) {
      hudPowerBtn.onclick = () => openPowerSheet();
      hudPowerBtn.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPowerSheet(); } };
    }
    document.getElementById('themeBtn').onclick = () => { themeLight = !themeLight; applyTheme(); renderHUD(); };
    const ORIENT_CYCLE = ['auto', 'landscape', 'portrait'];
    const ORIENT_LABEL = { auto: '自动', landscape: '横屏', portrait: '竖屏' };
    let orientMode = localStorage.getItem('gtnh_orient') || 'auto';
    if (!ORIENT_CYCLE.includes(orientMode)) orientMode = 'auto';
    const applyOrient = (notify) => {
      const btn = document.getElementById('rotateBtn');
      if (btn) {
        btn.title = `屏幕方向：${ORIENT_LABEL[orientMode]}（点击切换）`;
        btn.dataset.mode = orientMode;
      }
      if (hasNative && window.GTBridge.setOrientation) window.GTBridge.setOrientation(orientMode);
      if (notify) toast(`屏幕方向：${ORIENT_LABEL[orientMode]}`, 'accent');
    };
    applyOrient(false);
    const rotBtn = document.getElementById('rotateBtn');
    if (rotBtn) rotBtn.onclick = () => {
      orientMode = ORIENT_CYCLE[(ORIENT_CYCLE.indexOf(orientMode) + 1) % ORIENT_CYCLE.length];
      localStorage.setItem('gtnh_orient', orientMode);
      applyOrient(true);
    };

    const openCustomSelect = (sel) => {
      if (!sel || sel.disabled || document.getElementById('efSelScrim')) return;
      const opts = [...sel.options];
      if (!opts.length) return;
      const scrim = document.createElement('div');
      scrim.id = 'efSelScrim';
      scrim.className = 'ef-sel-scrim';
      const title = sel.getAttribute('aria-label') || (opts[0] && !opts[0].value ? opts[0].text : '选择选项');
      const showSearch = opts.length > 10;
      scrim.innerHTML = `<div class="ef-sel-panel">
        <div class="ef-sel-head">
          <span class="ef-sel-title">${esc(title)}</span>
          <button class="icon-btn" id="efSelClose" aria-label="关闭">×</button>
        </div>
        ${showSearch ? '<input class="search-input ef-sel-search" id="efSelSearch" placeholder="搜索选项…">' : ''}
        <div class="ef-sel-list" id="efSelList"></div>
      </div>`;
      document.body.appendChild(scrim);
      const openedAt = Date.now();
      const list = scrim.querySelector('#efSelList');
      const render = (q = '') => {
        const ql = q.trim().toLowerCase();
        const filtered = ql ? opts.filter(o => o.text.toLowerCase().includes(ql) || o.value.toLowerCase().includes(ql)) : opts;
        list.innerHTML = filtered.map(o => `<button type="button" class="ef-sel-opt ${o.value === sel.value ? 'active' : ''}" data-val="${esc(o.value)}" ${o.disabled ? 'disabled' : ''}>
          <span>${esc(o.text)}</span>
          <b>${o.value === sel.value ? '✓' : ''}</b>
        </button>`).join('') || '<div class="sub" style="padding:14px;text-align:center;">无匹配项</div>';
        list.querySelectorAll('[data-val]').forEach(btn => {
          btn.onclick = () => {
            if (Date.now() - openedAt < 220) return;
            if (sel.value !== btn.dataset.val) {
              sel.value = btn.dataset.val;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
            }
            scrim.remove();
          };
        });
      };
      render();
      const sInp = scrim.querySelector('#efSelSearch');
      if (sInp) sInp.oninput = () => render(sInp.value);
      scrim.querySelector('#efSelClose').onclick = () => scrim.remove();
      scrim.onclick = e => { if (e.target === scrim && Date.now() - openedAt >= 220) scrim.remove(); };
    };
    const interceptSelect = (e) => {
      const sel = e.target && e.target.closest ? e.target.closest('select') : null;
      if (sel && e.isTrusted) {
        e.preventDefault();
        if (document.activeElement === sel) sel.blur();
        openCustomSelect(sel);
      }
    };
    document.addEventListener('pointerdown', interceptSelect, true);
    document.addEventListener('mousedown', e => {
      const sel = e.target && e.target.closest ? e.target.closest('select') : null;
      if (sel && e.isTrusted) e.preventDefault();
    }, true);
    document.addEventListener('click', interceptSelect, true);

    document.getElementById('sheetCloseBtn').onclick = () => { closeSheet(); renderTutorial(); };
    const scrim = document.getElementById('sheetScrim');
    // Swallow accidental ghost-clicks / residual finger lifts for 340ms after opening a machine sheet from canvas
    const shieldSheetTap = e => {
      const isClose = e.target && e.target.closest && e.target.closest('#sheetCloseBtn');
      if (sheetKind === 'node' && !scrim.classList.contains('hidden') && e.isTrusted && performance.now() - sheetOpenedAt < 340 && !isClose) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    scrim.addEventListener('pointerdown', shieldSheetTap, true);
    scrim.addEventListener('click', shieldSheetTap, true);
    let backdropPointer = null;
    scrim.onpointerdown = e => { backdropPointer = e.target === scrim ? e.pointerId : null; };
    scrim.onpointercancel = () => { backdropPointer = null; };
    scrim.onpointerup = e => {
      if (e.target === scrim && e.pointerId === backdropPointer && performance.now() - sheetOpenedAt >= 340) {
        closeSheet(); renderTutorial();
      }
      backdropPointer = null;
    };

    document.getElementById('stockRequests').onclick=()=>openRequests();
    const layout=document.getElementById('meLayout');
    const setTiles=tiles=>{
      document.getElementById('meList').classList.toggle('tiles',tiles);
      layout.textContent=tiles?'切换列表':'切换网格';
      layout.setAttribute('aria-pressed',String(tiles));
    };
    setTiles(localStorage.getItem('meDisplay')!=='list');
    layout.onclick=()=>{
      const tiles=layout.getAttribute('aria-pressed')!=='true';
      setTiles(tiles);localStorage.setItem('meDisplay',tiles?'grid':'list');
    };
    document.getElementById('terminal').onclick=()=>terminal();
    document.getElementById('jobs').onclick=showJobs;
    const legacyReg = document.getElementById('registry');
    if (legacyReg) legacyReg.onclick = () => switchTab('nei');
    const lineSearchEl = document.getElementById('lineSearch');
    if (lineSearchEl) lineSearchEl.oninput = (e) => { lineQuery = e.target.value; renderLines(); };
    document.getElementById('meSearch').oninput = (e) => { meQuery = e.target.value; renderME(); };

    let lastTipKey = '';
    let lastTipW = 180;
    let lastTipH = 64;
    let lastTipVis = false;
    let lastStageW = 0;
    let lastStageH = 0;
    function hideGridTooltip() {
      if (!lastTipVis) return;
      const tip = document.getElementById('gridTooltip');
      if (!tip) return;
      lastTipVis = false;
      tip.classList.remove('visible');
    }
    function renderGridTooltip(info) {
      const tip = document.getElementById('gridTooltip');
      if (!tip) return;
      if (!info || !snap || !catalog || sheetKind || currentTab !== 'grid') {
        hideGridTooltip();
        return;
      }
      const { sx, sy, tx, ty, node, valid, brushName } = info;
      let key = '';
      let html = '';
      if (brushName) {
        key = `b:${tx},${ty},${valid ? 1 : 0},${brushName}`;
        if (key !== lastTipKey) {
          html = `<div class="gt-head"><span class="mono">(${tx}, ${ty})</span><span class="gt-badge ${valid ? 'ok' : 'err'}">${valid ? '可放置' : '空间冲突'}</span></div><div class="gt-title">${esc(brushName)}</div>`;
        }
      } else if (node) {
        const rateStr = fmt(node.cps);
        key = `n:${node.id},${node.status},${node.activeIdx},${node.stack},${rateStr},${node.bItem},${node.cpu ? 1 : 0}`;
        if (key !== lastTipKey) {
          const m = catalog.machines[node.mIdx];
          const r = node.activeIdx >= 0 ? catalog.recipes[node.activeIdx] : null;
          const tObj = catalog.tiers[Math.min(node.vTier, catalog.tiers.length - 1)];
          const stCls = node.status === 1 ? 'ok' : (node.status === 2 || node.status === 5 || node.status === 6 ? 'err' : (node.status === 3 || node.status === 4 ? 'warn' : ''));
          const bItem = node.bItem >= 0 ? catalog.items[node.bItem] : null;
          html = `<div class="gt-head"><span class="mono">${esc(tObj.code)} · (${node.x},${node.y})</span><span class="gt-badge ${stCls}">${esc(machineStatus(node) || '')}</span></div>
            <div class="gt-title">${esc(m.name)}${node.stack > 1 ? ` ×${node.stack}` : ''}${node.cpu ? ' <span class="gt-me">ME</span>' : ''}</div>
            <div class="gt-sub">${r ? esc(r.name) : '未设置配方'} · <span class="mono tnum">${rateStr}/s</span></div>
            ${bItem && [2,3].includes(node.status) ? `<div class="gt-sub gt-alert">${node.status===2?'缺少':'满仓'}: ${esc(bItem.name)}</div>` : ''}`;
        }
      } else {
        hideGridTooltip();
        return;
      }
      if (key !== lastTipKey) {
        lastTipKey = key;
        tip.innerHTML = html;
        lastTipW = tip.offsetWidth || 180;
        lastTipH = tip.offsetHeight || 64;
        const stage = tip.parentElement;
        lastStageW = stage ? stage.clientWidth : window.innerWidth;
        lastStageH = stage ? stage.clientHeight : window.innerHeight;
      } else if (!lastStageW || !lastStageH) {
        const stage = tip.parentElement;
        lastStageW = stage ? stage.clientWidth : window.innerWidth;
        lastStageH = stage ? stage.clientHeight : window.innerHeight;
      }
      let left = Math.round(sx + 14);
      let top = Math.round(sy + 14);
      if (left + lastTipW > lastStageW - 8) left = Math.max(8, Math.round(sx - lastTipW - 12));
      if (top + lastTipH > lastStageH - 8) top = Math.max(8, Math.round(sy - lastTipH - 12));
      tip.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      if (!lastTipVis) {
        lastTipVis = true;
        tip.classList.add('visible');
      }
    }

    window.addEventListener('resize', () => {
      lastStageW = 0;
      lastStageH = 0;
      GTGrid.resize();
    });

    pollSnapshot();
    GTGrid.centerView(snap ? snap.zSz[0] : 24);

    if (!tutAutoChecked) {
      tutAutoChecked = true;
      startTutorial(false);
    }

    let pollTimer = 0;
    const nextPollMs = () => {
      let base = __lowPerfMode ? 900 : 350;
      if (currentTab === 'grid' && !sheetKind && nodesById.size > 1000) base = __lowPerfMode ? 1200 : 500;
      if ((snap && snap.tickUs > 15000) || __lastPollCostMs > 40) base = Math.round(base * 1.5);
      return Math.min(2000, Math.max(350, base));
    };
    const schedulePoll = () => {
      clearTimeout(pollTimer);
      pollTimer = setTimeout(() => {
        if (!document.hidden) pollSnapshot();
        schedulePoll();
      }, nextPollMs());
    };
    schedulePoll();
    let lastDraw = 0;
    const raf = (now) => {
      if (currentTab === 'grid' && !sheetKind) {
        const pausedIdle = !touchActive && snap && snap.paused;
        const minGap = pausedIdle ? 250 : (__lowPerfMode ? (touchActive ? 32 : 66) : (touchActive ? 0 : 32));
        if (now - lastDraw >= minGap) {
          lastDraw = now;
          GTGrid.draw(now);
          if (__minimapOpen) renderMinimap();
        }
      } else if (currentTab !== 'grid' || sheetKind) {
        hideGridTooltip();
      }
      requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
  }

  boot().catch(err => toast('初始化异常: ' + err.message, 'err'));
})();
