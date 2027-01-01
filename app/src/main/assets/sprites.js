/* =====================================================================
   Modernity-GTNH Style Procedural Pixel-Art Sprite Engine
   - Items (203): crisp 16x16 Modernity style (ingots, outlined ores,
     clean dusts, glossy fluid cells, generational PCBs, combs, crops)
   - Singleblocks (1x1): front-face GregTech voltage-tiered hull + panel
   - Multiblocks (2x2..4x4): full 2.5D isometric architectural preview
===================================================================== */
window.GTSprites = (() => {
  'use strict';

  const itemUrlCache = new Map();
  const machineThumbCache = new Map();
  let itemAtlas = null;
  let machineAtlas = null;
  let atlasMeta = null;

  function loadImg(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function loadAtlases() {
    try {
      const [iImg, mImg, meta] = await Promise.all([
        loadImg('./atlas_items.png'),
        loadImg('./atlas_machines.png'),
        fetch('./atlas_meta.json').then(r => r.ok ? r.json() : null).catch(() => null),
      ]);
      if (iImg) itemAtlas = iImg;
      if (mImg) machineAtlas = mImg;
      if (meta) atlasMeta = meta;
      itemUrlCache.clear();
      machineThumbCache.clear();
    } catch {}
  }

  function hexToRgb(hex) {
    const h = (hex || '#94a3b8').replace('#', '');
    const f = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    return [parseInt(f.slice(0, 2), 16) || 140, parseInt(f.slice(2, 4), 16) || 150, parseInt(f.slice(4, 6), 16) || 165];
  }
  function shade(hex, delta) {
    const [r, g, b] = hexToRgb(hex);
    const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
    return `rgb(${clamp(r + delta)},${clamp(g + delta)},${clamp(b + delta)})`;
  }

  /* ---------- 1. Modernity-GTNH 32x32 Item Icons (Real Atlas + Procedural Fallback) ---------- */
  function renderItemCanvas(item, tierColor) {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    if (itemAtlas && !item.procedural && typeof item.idx === 'number') {
      const sx = (item.idx % 16) * 32;
      const sy = Math.floor(item.idx / 16) * 32;
      ctx.drawImage(itemAtlas, sx, sy, 32, 32, 0, 0, 32, 32);
      return c;
    }
    const col = item.color || '#94a3b8';
    const hi = shade(col, 55);
    const mid = col;
    const lo = shade(col, -55);
    const out = shade(col, -105);
    const p = (x, y, w, h, fill) => { ctx.fillStyle = fill; ctx.fillRect(x * 2, y * 2, w * 2, h * 2); };

    switch (item.shape) {
      case 'ingot': {
        p(3, 9, 10, 5, out); p(4, 8, 9, 5, out); p(5, 7, 8, 4, out);
        p(4, 9, 8, 4, lo); p(5, 8, 7, 3, mid); p(6, 7, 6, 2, hi);
        p(5, 6, 5, 2, hi); p(6, 5, 4, 2, shade(col, 85));
        p(4, 11, 7, 2, lo); p(11, 8, 2, 4, out);
        p(6, 7, 3, 1, '#ffffff');
        break;
      }
      case 'ore': {
        p(2, 2, 12, 12, col); p(3, 3, 10, 10, '#363f4c'); p(4, 4, 8, 8, '#465161');
        p(5, 5, 2, 2, hi); p(9, 5, 2, 2, mid); p(5, 9, 3, 2, mid); p(9, 9, 2, 2, hi);
        break;
      }
      case 'dust': {
        p(4, 11, 8, 2, out); p(3, 10, 10, 2, lo); p(4, 8, 8, 3, mid); p(5, 6, 6, 3, mid); p(6, 5, 4, 2, hi);
        break;
      }
      case 'plate': {
        p(2, 2, 12, 12, out); p(3, 3, 10, 10, mid); p(3, 3, 10, 2, hi); p(3, 11, 10, 2, lo);
        break;
      }
      case 'cell': {
        p(4, 1, 8, 14, '#1e293b'); p(5, 2, 6, 12, '#94a3b8'); p(6, 2, 4, 2, '#e2e8f0');
        p(5, 5, 6, 8, lo); p(6, 5, 4, 7, mid); p(6, 6, 2, 5, hi);
        break;
      }
      default: {
        p(5, 3, 6, 10, out); p(3, 5, 10, 6, out); p(5, 5, 6, 6, mid); p(6, 6, 4, 4, hi);
        break;
      }
    }
    return c;
  }

  function getItemIconUrl(item, tierColor) {
    if (!item) return '';
    const key = item.id;
    if (!itemUrlCache.has(key)) {
      itemUrlCache.set(key, renderItemCanvas(item, tierColor).toDataURL());
    }
    return itemUrlCache.get(key);
  }

  /* ---------- 2. Singleblock 1x1 Front-Face Modernity-GTNH Sprite ---------- */
  function drawSingleMachine(ctx, x, y, size, machine, tierColor, active, timeSec, tierIdx) {
    const s = size;
    const pad = Math.max(2, s * 0.06);
    const bx = x + pad, by = y + pad, bw = s - pad * 2, bh = s - pad * 2;

    if (machineAtlas && atlasMeta) {
      const cell = atlasMeta.cell || 32;
      const tCol = Math.max(0, Math.min(15, typeof tierIdx === 'number' ? tierIdx : (machine.minTier || 0)));
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      // Draw authentic Modernity-GTNH voltage casing
      ctx.drawImage(machineAtlas, tCol * cell, 0, cell, cell, bx, by, bw, bh);
      // Draw authentic Modernity-GTNH OVERLAY_FRONT (idle vs active)
      const ov = atlasMeta.overlays[machine.sprite];
      if (ov) {
        const oc = active ? ov[2] : ov[0];
        const or = active ? ov[3] : ov[1];
        ctx.drawImage(machineAtlas, oc * cell, or * cell, cell, cell, bx, by, bw, bh);
      }
      // Subtle active indicator hairline (matches Endfield safety-yellow palette)
      if (active) {
        const pulse = 0.35 + 0.25 * Math.sin(timeSec * 4.2);
        ctx.strokeStyle = `rgba(220, 208, 0, ${pulse})`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      }
      ctx.imageSmoothingEnabled = prevSmooth;
      return;
    }

    const baseHull = machine.minTier === 0 && machine.mod !== 'BEE' ? '#b87a3d' : (tierColor || '#94a3b8');
    // Procedural fallback
    ctx.fillStyle = shade(baseHull, -55);
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = shade(baseHull, 24);
    ctx.fillRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
    ctx.fillStyle = baseHull;
    ctx.fillRect(bx + 3, by + 3, bw - 6, bh - 6);

    // 4 Corner industrial bolts
    const r = Math.max(1.5, bw * 0.05);
    ctx.fillStyle = shade(baseHull, -75);
    ctx.fillRect(bx + 4, by + 4, r, r);
    ctx.fillRect(bx + bw - 4 - r, by + 4, r, r);
    ctx.fillRect(bx + 4, by + bh - 4 - r, r, r);
    ctx.fillRect(bx + bw - 4 - r, by + bh - 4 - r, r, r);

    // Front dark faceplate recess
    const fx = bx + bw * 0.16, fy = by + bh * 0.18, fw = bw * 0.68, fh = bh * 0.64;
    ctx.fillStyle = '#111923';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.strokeStyle = shade(baseHull, -70);
    ctx.lineWidth = 1;
    ctx.strokeRect(fx + 0.5, fy + 0.5, fw - 1, fh - 1);

    const cx = fx + fw * 0.5, cy = fy + fh * 0.5;
    const sp = machine.sprite;
    const glow = active ? (0.75 + 0.25 * Math.sin(timeSec * 6)) : 0.35;

    ctx.save();
    if (sp === 'boiler' || sp === 'furnace') {
      // Glowing hearth grate
      ctx.fillStyle = active ? `rgba(249,115,22,${glow})` : '#475569';
      ctx.fillRect(fx + fw * 0.15, fy + fh * 0.22, fw * 0.7, fh * 0.56);
      ctx.fillStyle = '#1e293b';
      for (let i = 1; i <= 3; i++) ctx.fillRect(fx + fw * (0.15 + i * 0.17), fy + fh * 0.22, 1.5, fh * 0.56);
    } else if (sp === 'macerator' || sp === 'centrifuge') {
      // Spinning twin gears / rotor
      ctx.translate(cx, cy);
      if (active) ctx.rotate(timeSec * (sp === 'centrifuge' ? 5 : 2.5));
      ctx.strokeStyle = active ? '#e8dc00' : '#64748b';
      ctx.lineWidth = Math.max(1.5, fw * 0.08);
      ctx.beginPath(); ctx.arc(0, 0, fw * 0.26, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-fw * 0.3, 0); ctx.lineTo(fw * 0.3, 0); ctx.moveTo(0, -fw * 0.3); ctx.lineTo(0, fw * 0.3); ctx.stroke();
    } else if (sp === 'chem' || sp === 'distillery' || sp === 'electrolyzer') {
      // Glass vessel + bubbling fluid
      ctx.fillStyle = active ? (sp === 'electrolyzer' ? '#facc15' : '#32c37a') : '#475569';
      ctx.fillRect(fx + fw * 0.24, fy + fh * 0.38, fw * 0.52, fh * 0.44);
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.4;
      ctx.strokeRect(fx + fw * 0.22, fy + fh * 0.18, fw * 0.56, fh * 0.66);
      if (active) {
        const byOff = (timeSec * 14) % (fh * 0.36);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - 2, fy + fh * 0.72 - byOff, 2, 2);
      }
    } else if (sp === 'circuit' || sp === 'assembler') {
      // Precision PCB & laser head
      ctx.fillStyle = '#15803d';
      ctx.fillRect(fx + fw * 0.16, fy + fh * 0.35, fw * 0.68, fh * 0.45);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(fx + fw * 0.32, fy + fh * 0.48, fw * 0.36, fh * 0.2);
      if (active) {
        ctx.strokeStyle = '#e8dc00'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx, fy + 2); ctx.lineTo(cx, cy + 2); ctx.stroke();
      }
    } else if (sp === 'turbine' || sp === 'generator') {
      // Power turbine blades / lightning bolt
      ctx.fillStyle = active ? `rgba(250,204,21,${glow})` : '#64748b';
      ctx.beginPath();
      ctx.moveTo(cx + fw * 0.05, fy + fh * 0.15);
      ctx.lineTo(cx - fw * 0.22, cy + 2);
      ctx.lineTo(cx, cy + 2);
      ctx.lineTo(cx - fw * 0.08, fy + fh * 0.85);
      ctx.lineTo(cx + fw * 0.22, cy - 2);
      ctx.lineTo(cx, cy - 2);
      ctx.closePath(); ctx.fill();
    } else if (sp === 'apiary') {
      // Golden honeycomb slats
      ctx.fillStyle = '#92400e'; ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = active ? '#f59e0b' : '#b45309';
      for (let i = 0; i < 3; i++) ctx.fillRect(fx + 3, fy + 3 + i * (fh / 3), fw - 6, fh * 0.2);
    } else {
      // Drill / Pump / Bender vertical press
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(fx + fw * 0.25, fy + fh * 0.15, fw * 0.5, fh * 0.28);
      ctx.fillStyle = active ? '#e8dc00' : '#64748b';
      ctx.beginPath();
      ctx.moveTo(cx - fw * 0.22, fy + fh * 0.45);
      ctx.lineTo(cx + fw * 0.22, fy + fh * 0.45);
      ctx.lineTo(cx, fy + fh * 0.85);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- 3. Multiblock 2.5D Isometric Architectural Preview ---------- */
  function isoBox(ctx, cx, cy, rx, ry, h, topC, leftC, rightC) {
    // Top face
    ctx.beginPath();
    ctx.moveTo(cx, cy - h - ry);
    ctx.lineTo(cx + rx, cy - h);
    ctx.lineTo(cx, cy - h + ry);
    ctx.lineTo(cx - rx, cy - h);
    ctx.closePath();
    ctx.fillStyle = topC; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1; ctx.stroke();

    // Left face
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy - h);
    ctx.lineTo(cx, cy - h + ry);
    ctx.lineTo(cx, cy + ry);
    ctx.lineTo(cx - rx, cy);
    ctx.closePath();
    ctx.fillStyle = leftC; ctx.fill(); ctx.stroke();

    // Right face
    ctx.beginPath();
    ctx.moveTo(cx + rx, cy - h);
    ctx.lineTo(cx, cy - h + ry);
    ctx.lineTo(cx, cy + ry);
    ctx.lineTo(cx + rx, cy);
    ctx.closePath();
    ctx.fillStyle = rightC; ctx.fill(); ctx.stroke();
  }

  const COIL_COLORS = ['#b45309', '#e8dc00', '#94a3b8', '#32c37a', '#d97706'];

  function drawMultiMachine(ctx, x, y, wPx, hPx, machine, tierColor, active, timeSec, extra) {
    const cx = x + wPx * 0.5;
    const cy = y + hPx * 0.62;
    const rx = Math.min(wPx, hPx) * 0.42;
    const ry = rx * 0.48;
    const baseH = rx * 0.55;
    const sp = machine.sprite;
    const coilIdx = (extra && extra.coilTier) || 0;
    const glow = active ? (0.72 + 0.28 * Math.sin(timeSec * 4.5)) : 0.28;

    // Sharp architectural foundation pad (skip inner rim on thumbnails)
    if (!extra || !extra.isThumb) {
      const isLight = extra && extra.isLight;
      ctx.fillStyle = isLight ? 'rgba(20, 21, 23, 0.08)' : 'rgba(236, 236, 230, 0.05)';
      ctx.fillRect(x + 2, y + 2, wPx - 4, hPx - 4);
      ctx.strokeStyle = active ? (isLight ? '#141517' : '#ece000') : (isLight ? 'rgba(20, 21, 23, 0.24)' : 'rgba(236, 236, 230, 0.20)');
      ctx.lineWidth = active ? 1.2 : 1;
      ctx.strokeRect(x + 2.5, y + 2.5, wPx - 5, hPx - 5);
    }

    if (sp === 'ebf' || sp === 'mega_ebf') {
      const coilC = COIL_COLORS[Math.min(coilIdx, COIL_COLORS.length - 1)];
      isoBox(ctx, cx, cy, rx, ry, baseH * 0.55, '#475569', '#334155', '#1e293b');
      isoBox(ctx, cx, cy - baseH * 0.55, rx * 0.88, ry * 0.88, baseH * 0.72, shade(coilC, 30), coilC, shade(coilC, -35));
      isoBox(ctx, cx, cy - baseH * 1.25, rx * 0.95, ry * 0.95, baseH * 0.38, '#64748b', '#475569', '#334155');
    } else if (sp === 'bbf' || sp === 'mega_bbf' || sp === 'coke_oven') {
      const topC = sp === 'coke_oven' ? '#b49068' : '#b4533c';
      isoBox(ctx, cx, cy, rx, ry, baseH * 1.15, topC, shade(topC, -25), shade(topC, -50));
      if (active) {
        ctx.fillStyle = `rgba(249,115,22,${glow})`;
        ctx.beginPath(); ctx.ellipse(cx, cy - baseH * 1.15, rx * 0.35, ry * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (sp === 'steam_multi' || sp === 'solar_boiler') {
      const c = sp === 'solar_boiler' ? '#94a3b8' : '#c5874b';
      isoBox(ctx, cx, cy, rx, ry, baseH * 0.95, shade(c, 22), c, shade(c, -38));
      isoBox(ctx, cx, cy - baseH * 0.95, rx * 0.65, ry * 0.65, baseH * 0.45, '#e2e8f0', '#94a3b8', '#64748b');
    } else if (sp === 'distil_tower') {
      isoBox(ctx, cx, cy, rx, ry, baseH * 0.42, '#cbd5e1', '#94a3b8', '#64748b');
      isoBox(ctx, cx, cy - baseH * 0.42, rx * 0.72, ry * 0.72, baseH * 0.52, '#e2e8f0', '#cbd5e1', '#94a3b8');
      isoBox(ctx, cx, cy - baseH * 0.94, rx * 0.56, ry * 0.56, baseH * 0.55, '#f1f5f9', '#cbd5e1', '#94a3b8');
    } else if (sp === 'lcr' || sp === 'mega_chem' || sp === 'icd' || sp === 'digester') {
      const c = sp === 'icd' ? '#10b981' : (sp === 'digester' ? '#84cc16' : '#64748b');
      isoBox(ctx, cx, cy, rx, ry, baseH * 0.45, shade(c, 20), c, shade(c, -35));
      isoBox(ctx, cx, cy - baseH * 0.45, rx * 0.78, ry * 0.78, baseH * 0.75, 'rgba(232,220,0,0.48)', 'rgba(50,195,122,0.42)', 'rgba(212,200,0,0.38)');
      isoBox(ctx, cx, cy - baseH * 1.2, rx * 0.85, ry * 0.85, baseH * 0.25, '#cbd5e1', '#94a3b8', '#64748b');
    } else if (sp === 'fusion' || sp === 'stargate' || sp === 'godforge' || sp === 'eoh' || sp === 'dyson' || sp === 'artificial_star') {
      // Iconic Megastructure Rings & Cosmic Core!
      const ringR = Math.min(wPx, hPx) * 0.36;
      const my = y + hPx * 0.5;
      const ringCol = sp === 'godforge' ? '#f59e0b' : (sp === 'fusion' ? '#e8dc00' : (sp === 'stargate' ? '#f4f4f0' : (sp === 'eoh' ? '#cbd5e1' : '#d97706')));
      // Outer energy halo
      const grad = ctx.createRadialGradient(cx, my, ringR * 0.2, cx, my, ringR * 1.25);
      grad.addColorStop(0, sp === 'stargate' ? `rgba(236,236,230,${glow * 0.8})` : `rgba(232,220,0,${glow * 0.6})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(cx, my, ringR * 1.25, 0, Math.PI * 2); ctx.fill();

      // Main ring
      ctx.save();
      ctx.translate(cx, my);
      ctx.strokeStyle = ringCol;
      ctx.lineWidth = Math.max(3, ringR * 0.22);
      ctx.beginPath(); ctx.arc(0, 0, ringR, 0, Math.PI * 2); ctx.stroke();

      // Rotating inner energy arcs
      ctx.rotate(active ? timeSec * 1.2 : 0.4);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 10]);
      ctx.beginPath(); ctx.arc(0, 0, ringR * 0.72, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);

      // Core star / vortex
      ctx.fillStyle = sp === 'stargate' ? '#f4f4f0' : '#ece000';
      ctx.beginPath(); ctx.arc(0, 0, ringR * (sp === 'stargate' ? 0.55 : 0.28), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (sp === 'water_plant') {
      isoBox(ctx, cx, cy, rx, ry, baseH * 0.6, '#e2e8f0', '#94a3b8', '#475569');
      // 8 purification ring dots
      const tuned = (extra && extra.waterTuned) || [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const dx = cx + Math.cos(a) * rx * 0.72;
        const dy = cy - baseH * 0.75 + Math.sin(a) * ry * 0.72;
        ctx.fillStyle = tuned[i] ? '#e8dc00' : '#334155';
        ctx.beginPath(); ctx.arc(dx, dy, 3, 0, Math.PI * 2); ctx.fill();
      }
    } else if (sp === 'thaum' || sp === 'magic_matrix' || sp === 'blood_altar' || sp === 'botania' || sp === 'chaos') {
      const mc = sp === 'blood_altar' ? '#dc2626' : (sp === 'botania' ? '#32c37a' : (sp === 'chaos' ? '#f59e0b' : '#94a3b8'));
      isoBox(ctx, cx, cy, rx * 0.9, ry * 0.9, baseH * 0.5, '#334155', '#1e293b', '#0f172a');
      ctx.save();
      ctx.translate(cx, cy - baseH * 0.95);
      if (active) ctx.rotate(timeSec * 1.4);
      ctx.strokeStyle = mc; ctx.lineWidth = 2;
      ctx.strokeRect(-rx * 0.36, -rx * 0.36, rx * 0.72, rx * 0.72);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = `rgba(255,255,255,${glow * 0.6})`;
      ctx.fillRect(-rx * 0.22, -rx * 0.22, rx * 0.44, rx * 0.44);
      ctx.restore();
    } else if (sp === 'crop' || sp === 'eden' || sp === 'eye_of_wood' || sp === 'alveary') {
      const gc = sp === 'alveary' ? '#d97706' : '#16a34a';
      isoBox(ctx, cx, cy, rx, ry, baseH * 0.48, '#4ade80', '#713f12', '#451a03');
      if (sp === 'eden' || sp === 'eye_of_wood') {
        ctx.beginPath(); ctx.arc(cx, cy - baseH * 0.65, rx * 0.68, Math.PI, 0);
        ctx.fillStyle = sp === 'eden' ? 'rgba(236,236,230,0.22)' : 'rgba(50,195,122,0.28)';
        ctx.fill();
        ctx.strokeStyle = gc; ctx.lineWidth = 2; ctx.stroke();
      } else {
        isoBox(ctx, cx, cy - baseH * 0.48, rx * 0.68, ry * 0.68, baseH * 0.5, shade(gc, 20), gc, shade(gc, -30));
      }
    } else {
      // Assline / Tentacle / Miracle Top / DTPF / QFT / Space Elevator / Void Miner
      const accent = tierColor || '#e8dc00';
      isoBox(ctx, cx, cy, rx, ry, baseH * 0.55, '#475569', '#334155', '#1e293b');
      isoBox(ctx, cx, cy - baseH * 0.55, rx * 0.78, ry * 0.78, baseH * 0.65, shade(accent, 25), accent, shade(accent, -45));
      if (active) {
        ctx.fillStyle = `rgba(255,255,255,${glow * 0.8})`;
        ctx.beginPath(); ctx.arc(cx, cy - baseH * 1.15, Math.max(2.5, rx * 0.16), 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function getMachineThumbUrl(machine, tierColor) {
    const key = machine.id + '|' + (tierColor || '');
    if (!machineThumbCache.has(key)) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const ctx = c.getContext('2d');
      if (machine.kind === 'single') {
        drawSingleMachine(ctx, 4, 4, 56, machine, tierColor, true, 0.5, machine.minTier);
      } else {
        drawMultiMachine(ctx, 2, 2, 60, 60, machine, tierColor, true, 0.5, { coilTier: 1, waterTuned: [1,1,1,0,0,0,0,0], isThumb: true });
      }
      machineThumbCache.set(key, c.toDataURL());
    }
    return machineThumbCache.get(key);
  }

  function drawItemIcon(ctx, item, dx, dy, size) {
    if (!item || !ctx) return false;
    if (itemAtlas && !item.procedural && typeof item.idx === 'number') {
      const prev = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      const sx = (item.idx % 16) * 32;
      const sy = Math.floor(item.idx / 16) * 32;
      ctx.drawImage(itemAtlas, sx, sy, 32, 32, dx, dy, size, size);
      ctx.imageSmoothingEnabled = prev;
      return true;
    }
    const c = renderItemCanvas(item);
    ctx.drawImage(c, 0, 0, 32, 32, dx, dy, size, size);
    return true;
  }

  return { loadAtlases, getItemIconUrl, getMachineThumbUrl, drawSingleMachine, drawMultiMachine, drawItemIcon };
})();
