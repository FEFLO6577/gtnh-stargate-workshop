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
// Monotone reachability, without quest rewards. Ignores quantities, rates and available floor area.
const have=new Set('bronze iron copper tin coal wood water sticky_resin'.split(' ')), built=new Set(), made=new Set();
const ok=map=>Object.keys(map).every(i=>have.has(i));
let coil=0,power=false,changed=true;
while (changed) {
  const prev=have.size+built.size+made.size+coil;
  for (const m of c.machines) if (ok(m.cost)) built.add(m.id);
  if (c.coils[coil+1] && ok(c.coils[coil+1].cost)) coil++;
  for (const r of c.recipes) {
    if (!ok(r.in) || (r.coilReq||0)>coil) continue;
    for (const id of r.machines) {
      const m=machines.get(id);
      if (!built.has(id)) continue;
      const steam=m.minTier<2 && r.steam>0;
      if (steam&&!have.has('steam') || !steam&&r.eu>0&&!power) continue;
      if (!steam && r.tier>m.minTier && (r.tier>m.maxTier || !have.has('circ_'+c.tiers[Math.max(2,r.tier)].code.toLowerCase()))) continue;
      if (r.eu<0) power=true;
      made.add(r.id);
      Object.keys(r.out).forEach(i=>have.add(i));
      break;
    }
  }
  changed=prev<have.size+built.size+made.size+coil;
}
for (const [map,seen] of [[items,have],[machines,built],[recipes,made]]) {
  assert.deepEqual([...map.keys()].filter(id=>!seen.has(id)),[]);
}
const multi={};
for(const m of c.machines) if(m.kind==='multi') multi[m.mod]=(multi[m.mod]||0)+1;
const ambiguous=[...patterns.values()].filter(group=>group.length>1);
console.log({items:have.size,machines:built.size,recipes:made.size,multi,coil,power,manualPatterns:ambiguous.length});
