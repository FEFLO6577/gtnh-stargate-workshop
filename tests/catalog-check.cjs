const assert = require('node:assert/strict');
const c = require('../app/src/main/assets/catalog.json');
const index = rows => {
  const result = new Map(rows.map(r => [r.id,r]));
  assert.equal(result.size,rows.length,'Duplicate id');
  return result;
};
const items=index(c.items), machines=index(c.machines), recipes=index(c.recipes), quests=index(c.quests);
const uses=new Set(), patterns=new Map();
function checkMap(map, consumed=false) {
  for (const [id,qty] of Object.entries(map)) {
    assert(items.has(id) && Number.isFinite(qty) && qty>0, id);
    if (consumed) uses.add(id);
  }
}
c.items.forEach((item,i)=>assert.equal(item.idx,i,item.id));
for (const m of c.machines) {
  assert(m.minTier<=m.maxTier && m.maxTier<c.tiers.length,m.id);
  if (m.steamOnly) assert.equal(m.maxTier,0);
  checkMap(m.cost,true);
  assert(c.recipes.some(r=>r.machines.includes(m.id) && (r.tier<=m.minTier || m.minTier<2 && r.steam>0)),m.id);
  let x=m;
  const visited=new Set();
  while (x.replaces) {
    assert(!visited.has(x.id),x.id);
    visited.add(x.id);
    x=machines.get(x.replaces);
    assert(x,m.id);
  }
}
for (const r of c.recipes) {
  checkMap(r.in,true);checkMap(r.out);
  if (r.outChance) {
    for (const [id,bps] of Object.entries(r.outChance)) {
      assert(r.out[id] !== undefined && Number.isFinite(bps) && bps > 0 && bps <= 10000, r.id+' outChance '+id);
    }
  }
  assert(r.dur>0 && r.machines.length && new Set(r.machines).size===r.machines.length,r.id);
  assert(r.circuit==null || Number.isInteger(r.circuit) && r.circuit>=0 && r.circuit<=24,r.id);
  assert(r.eu<=c.tiers[r.tier].eu*(r.amps||1) || r.steam>0 && r.tier<2,r.id);
  for (const id of r.machines) {
    const m=machines.get(id);
    assert(m && (r.tier<=m.maxTier || m.minTier<2 && r.steam>0),r.id+' '+id);
    if (m.steamOnly && r.eu>0) assert(r.steam>0,r.id);
    const key=[id,r.circuit??-1,...Object.keys(r.in).sort()].join('/');
    if (!patterns.has(key)) patterns.set(key,[]);
    patterns.get(key).push(r.id);
  }
}
for (const q of c.quests) {
  checkMap(q.req);checkMap(q.reward);
  for (const id of q.reqMach) assert(machines.has(id),id);
  for (const id of q.deps) assert(quests.has(id),id);
}
for (const coil of c.coils) checkMap(coil.cost,true);
assert.deepEqual([...items.keys()].filter(id=>!uses.has(id)),['stargate']);
// Strict monotone reachability mirroring SimulationEngine upgradeCostMap + dualHatch + steamOnly + coil.
const tierCompId = (prefix, tier, fb) => {
  const codes = ['lv','lv','lv','mv','hv','ev','iv','luv','zpm','uv','uhv','uev'];
  const cand = prefix + '_' + codes[Math.max(2, Math.min(codes.length - 1, tier))];
  return items.has(cand) ? cand : (items.has(prefix + '_' + fb) ? prefix + '_' + fb : null);
};
const energyHatchId = t => t <= 2 ? 'hatch_energy' : 'hatch_energy_' + c.tiers[Math.min(10, t)].code.toLowerCase();
const laserHatchId = t => 'hatch_laser_' + c.tiers[Math.max(7, Math.min(10, t))].code.toLowerCase();
const wirelessHatchId = t => 'hatch_wireless_' + c.tiers[Math.max(11, Math.min(15, t))].code.toLowerCase();
const isStor = id => id === 'battery_buffer' || id === 'lsc' || id === 'mega_capacitor';
const upgradeCostMap = (m, t) => {
  const cost = {};
  if (t <= m.minTier) return cost;
  if (m.id === 'ore_drill') {
    if (t === 1) {
      if (items.has('steel')) cost.steel = 8;
      if (items.has('bronze_gear')) cost.bronze_gear = 4;
      return cost;
    }
    const circ = 'circ_' + c.tiers[Math.max(2, t)].code.toLowerCase();
    if (items.has(circ)) cost[circ] = 2;
    const h = tierCompId('hull', t, 'uev'); if (h) cost[h] = 1;
    const mt = tierCompId('motor', t, 'uhv'); if (mt) cost[mt] = 2;
    const ps = tierCompId('piston', t, 'uev'); if (ps) cost[ps] = 2;
    if (t === 3 || t === 4) { if (items.has('diamond')) cost.diamond = 2; }
    else if (t === 5) { if (items.has('diamond')) cost.diamond = 4; }
    else if (t >= 6) {
      const sn = tierCompId('sensor', t, 'uev'); if (sn) cost[sn] = 1;
      if (items.has('lapotron_crystal')) cost.lapotron_crystal = 1;
      if (t >= 7) { const fg = tierCompId('field_gen', t, 'uev'); if (fg) cost[fg] = 1; }
    }
    return cost;
  }
  const circ = 'circ_' + c.tiers[Math.max(2, t)].code.toLowerCase();
  if (items.has(circ)) cost[circ] = 2;
  if (m.kind === 'single' && !m.steamOnly && t >= 2) {
    const h = tierCompId('hull', t, 'uev'); if (h) cost[h] = 1;
    const mt = tierCompId('motor', t, 'uhv');
    if (mt && m.id !== 'electric_furnace' && m.id !== 'alloy_smelter') {
      cost[mt] = ['bender','wiremill','centrifuge','electrolyzer'].includes(m.id) ? 2 : 1;
    }
    if (m.id === 'macerator' || m.id === 'lathe') { const p = tierCompId('piston', t, 'uev'); if (p) cost[p] = 1; }
    else if (m.id === 'bender') { const p = tierCompId('piston', t, 'uev'); if (p) cost[p] = 2; }
    else if (['distillery','washer','chem_reactor'].includes(m.id)) { const p = tierCompId('pump', t, 'uev'); if (p) cost[p] = 1; }
    else if (m.id === 'assembler' || m.id === 'circuit_assembler') {
      const a = tierCompId('robot_arm', t, 'uev'), cv = tierCompId('conveyor', t, 'uev');
      if (a) cost[a] = 2; if (cv) cost[cv] = 2;
    }
  } else if (m.kind === 'multi' && t >= 2) {
    if (t >= 11) { const w = wirelessHatchId(t); if (items.has(w)) cost[w] = 1; }
    else {
      const eh = energyHatchId(t); if (items.has(eh)) cost[eh] = 1;
      if (t >= 7) { const lz = laserHatchId(t); if (items.has(lz)) cost[lz] = 1; }
      else if (t >= 5 && items.has('p2p_eu')) cost.p2p_eu = 1;
    }
  }
  return cost;
};
const hasBuiltinDual = (m, t) => m.kind === 'multi' && !isStor(m.id) && t >= 2 && t < 11 && (m.cost[energyHatchId(t)] || 0) >= 2;
const have = new Set('bronze iron copper tin coal wood water sticky_resin'.split(' '));
const builtTiers = new Map(), made = new Set();
const ok = map => Object.keys(map).every(i => have.has(i));
let coil = 0, power = false, changed = true;
while (changed) {
  changed = false;
  for (const m of c.machines) {
    let ts = builtTiers.get(m.id);
    if (!ts) { ts = new Set(); builtTiers.set(m.id, ts); }
    if (!ts.has(m.minTier) && ok(m.cost)) { ts.add(m.minTier); changed = true; }
    if (!m.steamOnly && ts.size > 0) {
      for (let t = m.minTier + 1; t <= m.maxTier; t++) {
        if (ts.has(t - 1) && !ts.has(t) && ok(upgradeCostMap(m, t))) { ts.add(t); changed = true; }
      }
    }
  }
  while (c.coils[coil + 1] && ok(c.coils[coil + 1].cost)) { coil++; changed = true; }
  for (const r of c.recipes) {
    if (!ok(r.in) || (r.coilReq || 0) > coil) continue;
    for (const id of r.machines) {
      const m = machines.get(id), ts = builtTiers.get(id);
      if (!ts || !ts.size) continue;
      let can = false;
      for (const pt of ts) {
        const eff = (m.kind === 'multi' && !isStor(m.id) && pt >= 2 && pt < 11 && ((pt === m.minTier && hasBuiltinDual(m, pt)) || have.has(energyHatchId(pt))))
          ? Math.min(m.maxTier, pt + 1) : pt;
        if (eff < 2 && r.steam !== 0 && (r.steam < 0 || r.eu >= 0)) {
          if (r.steam < 0 || have.has('steam')) { can = true; break; }
        } else if (r.steam === 0 && r.eu === 0 && r.tier === 0 && pt === 0) {
          can = true; break;
        } else if ((r.eu <= 0 || power) && r.tier <= eff) {
          can = true; break;
        }
      }
      if (can) {
        if (!made.has(r.id)) { made.add(r.id); changed = true; }
        if (r.eu < 0 && !power) { power = true; changed = true; }
        for (const o of Object.keys(r.out)) if (!have.has(o)) { have.add(o); changed = true; }
        break;
      }
    }
  }
}
const built = new Set([...builtTiers.entries()].filter(([, ts]) => ts.size > 0).map(([id]) => id));
for (const [map, seen] of [[items, have], [machines, built], [recipes, made]]) {
  assert.deepEqual([...map.keys()].filter(id => !seen.has(id)), []);
}
// Steam-only check: every minTier===0 machine must be reachable with 0 EU power.
const sHave = new Set('bronze iron copper tin coal wood water sticky_resin'.split(' ')), sBuilt = new Set();
let sCh = true;
while (sCh) {
  sCh = false;
  for (const m of c.machines) if (m.minTier === 0 && !sBuilt.has(m.id) && Object.keys(m.cost).every(k => sHave.has(k))) { sBuilt.add(m.id); sCh = true; }
  for (const r of c.recipes) {
    if (!Object.keys(r.in).every(k => sHave.has(k)) || !r.machines.some(id => sBuilt.has(id))) continue;
    if (r.steam < 0 || (r.steam > 0 && r.eu >= 0 && sHave.has('steam')) || (r.steam === 0 && r.eu === 0 && r.tier === 0)) {
      for (const o of Object.keys(r.out)) if (!sHave.has(o)) { sHave.add(o); sCh = true; }
    }
  }
}
assert.deepEqual(c.machines.filter(m => m.minTier === 0 && !sBuilt.has(m.id)).map(m => m.id), []);
const multi={};
for(const m of c.machines) if(m.kind==='multi') multi[m.mod]=(multi[m.mod]||0)+1;
const ambiguous=[...patterns.values()].filter(group=>group.length>1);
console.log({items:have.size,machines:built.size,recipes:made.size,steamOnly:sBuilt.size,multi,coil,power,manualPatterns:ambiguous.length});
