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
      case 'crushed': {
        // Jagged crushed ore chunks on dark outline
        p(4, 3, 5, 4, out); p(8, 5, 5, 5, out); p(3, 7, 6, 6, out); p(7, 9, 5, 4, out);
        p(5, 4, 3, 2, hi); p(9, 6, 3, 3, mid); p(4, 8, 4, 4, lo); p(5, 8, 2, 2, hi); p(8, 10, 3, 2, mid);
        p(6, 5, 1, 1, '#525a66'); p(10, 7, 1, 1, '#525a66');
        break;
      }
      case 'washed': {
        // Clean shiny purified ore cluster with water glint
        p(4, 3, 8, 9, out); p(3, 5, 10, 6, out);
        p(4, 5, 8, 6, mid); p(5, 4, 6, 8, mid); p(5, 4, 4, 3, hi); p(6, 5, 2, 1, '#ffffff');
        p(9, 9, 3, 2, lo); p(11, 3, 2, 3, '#93c5fd'); p(12, 4, 1, 1, '#eff6ff');
        break;
      }
      case 'centrifuged': {
        // Authentic GTNH thermally centrifuged ore: rounded compacted metallic nugget with crystalline core & radial glint
        p(4, 2, 8, 2, out); p(2, 4, 12, 8, out); p(4, 12, 8, 2, out);
        p(4, 3, 8, 10, lo); p(3, 4, 10, 8, lo);
        p(5, 4, 6, 7, mid); p(4, 5, 8, 5, mid);
        p(5, 4, 3, 3, hi); p(6, 5, 2, 1, '#ffffff');
        p(10, 9, 2, 2, '#334155'); p(4, 10, 2, 1, '#334155');
        p(9, 4, 2, 1, shade(col, 80));
        break;
      }
      case 'dust': {
        p(4, 11, 8, 2, out); p(3, 10, 10, 2, lo); p(4, 8, 8, 3, mid); p(5, 6, 6, 3, mid); p(6, 5, 4, 2, hi);
        p(6, 5, 2, 1, shade(col, 90));
        break;
      }
      case 'small_dust': {
        p(5, 11, 6, 2, out); p(5, 10, 6, 2, lo); p(6, 8, 4, 3, mid); p(7, 7, 2, 2, hi);
        break;
      }
      case 'plate': {
        p(2, 2, 12, 12, out); p(3, 3, 10, 10, mid); p(3, 3, 10, 2, hi); p(3, 11, 10, 2, lo);
        p(4, 4, 1, 1, lo); p(11, 4, 1, 1, lo); p(4, 11, 1, 1, out); p(11, 11, 1, 1, out);
        break;
      }
      case 'double_plate': {
        // Offset stacked twin plates
        p(1, 3, 11, 11, out); p(2, 4, 9, 9, lo);
        p(4, 1, 11, 11, out); p(5, 2, 9, 9, mid); p(5, 2, 9, 2, hi); p(5, 9, 9, 2, lo);
        p(6, 3, 2, 1, '#ffffff');
        break;
      }
      case 'dense': {
        // Heavy thick reinforced bevelled block plate
        p(1, 2, 14, 13, out); p(2, 3, 12, 11, lo); p(2, 2, 12, 9, mid); p(3, 3, 10, 2, hi);
        p(3, 6, 10, 1, out); p(3, 9, 10, 1, lo); p(7, 3, 2, 7, lo);
        p(3, 3, 1, 1, '#ffffff'); p(12, 3, 1, 1, '#ffffff');
        break;
      }
      case 'rod': {
        // Diagonal metal rod with crisp metallic sheen
        for (let k = 0; k < 11; k++) {
          p(2 + k, 12 - k, 3, 2, out);
        }
        for (let k = 0; k < 10; k++) {
          p(3 + k, 12 - k, 1, 1, mid);
          p(2 + k, 11 - k, 1, 1, hi);
        }
        p(11, 2, 2, 2, '#ffffff');
        break;
      }
      case 'gear': {
        // Authentic 8-tooth GregTech gear with center hole
        p(6, 1, 4, 2, out); p(6, 13, 4, 2, out); p(1, 6, 2, 4, out); p(13, 6, 2, 4, out);
        p(2, 2, 3, 3, out); p(11, 2, 3, 3, out); p(2, 11, 3, 3, out); p(11, 11, 3, 3, out);
        p(3, 3, 10, 10, out); p(4, 4, 8, 8, mid);
        p(7, 2, 2, 2, hi); p(7, 12, 2, 2, lo); p(2, 7, 2, 2, hi); p(12, 7, 2, 2, lo);
        p(4, 4, 3, 2, hi); p(9, 10, 3, 2, lo);
        ctx.clearRect(6 * 2, 6 * 2, 4 * 2, 4 * 2);
        p(6, 6, 4, 1, out); p(6, 9, 4, 1, out); p(6, 6, 1, 4, out); p(9, 6, 1, 4, out);
        ctx.clearRect(7 * 2, 7 * 2, 2 * 2, 2 * 2);
        break;
      }
      case 'frame': {
        // Hollow isometric metal frame box
        p(2, 2, 12, 12, out); p(3, 3, 10, 10, mid); p(3, 3, 10, 1, hi);
        ctx.clearRect(5 * 2, 5 * 2, 6 * 2, 6 * 2);
        p(4, 4, 8, 1, out); p(4, 11, 8, 1, out); p(4, 4, 1, 8, out); p(11, 4, 1, 8, out);
        p(5, 5, 1, 6, lo); p(5, 5, 6, 1, lo);
        // Diagonal brace
        p(6, 6, 2, 2, mid); p(8, 8, 2, 2, mid);
        break;
      }
      case 'rotor': {
        // Four-blade turbine rotor
        p(2, 2, 4, 5, out); p(10, 9, 4, 5, out); p(9, 2, 5, 4, out); p(2, 10, 5, 4, out);
        p(3, 3, 2, 3, hi); p(11, 10, 2, 3, lo); p(10, 3, 3, 2, hi); p(3, 11, 3, 2, mid);
        p(5, 5, 6, 6, out); p(6, 6, 4, 4, mid); p(7, 7, 2, 2, '#1e293b');
        break;
      }
      case 'pipe': {
        // Flanged hollow fluid pipe
        p(1, 5, 14, 6, out); p(1, 4, 3, 8, out); p(12, 4, 3, 8, out);
        p(2, 5, 1, 6, hi); p(13, 5, 1, 6, lo);
        p(3, 6, 10, 4, mid); p(3, 6, 10, 1, hi); p(3, 9, 10, 1, lo);
        p(4, 7, 8, 1, '#334155');
        break;
      }
      case 'bolt': {
        // Short hex-head bolt
        p(5, 4, 6, 3, out); p(6, 5, 4, 1, hi);
        p(6, 7, 4, 6, out); p(7, 7, 2, 5, mid); p(7, 7, 1, 5, hi);
        p(7, 9, 2, 1, lo); p(7, 11, 2, 1, lo);
        break;
      }
      case 'coil': {
        // Authentic GTNH Heating Coil block: metallic end caps + glowing wound wire bands
        p(1, 1, 14, 14, '#181a1f');
        p(2, 2, 12, 2, '#64748b'); p(2, 2, 12, 1, '#94a3b8');
        p(2, 12, 12, 2, '#475569'); p(2, 13, 12, 1, '#334155');
        // Wound coil windings
        p(2, 4, 12, 2, mid); p(3, 4, 10, 1, hi);
        p(2, 6, 12, 1, out);
        p(2, 7, 12, 2, mid); p(3, 7, 10, 1, hi);
        p(2, 9, 12, 1, out);
        p(2, 10, 12, 2, lo); p(3, 10, 10, 1, mid);
        // Subtle hollow vertical seam + metallic glint
        p(7, 4, 2, 8, 'rgba(0,0,0,0.28)');
        p(3, 4, 2, 1, '#ffffff');
        p(11, 7, 2, 1, shade(col, 85));
        break;
      }
      case 'battery': {
        // Authentic GTNH tiered battery cell (metallic caps + charge bar)
        p(4, 2, 8, 2, '#475569'); p(6, 1, 4, 2, '#cbd5e1');
        p(3, 4, 10, 10, '#1e293b'); p(4, 5, 8, 8, '#334155');
        p(4, 5, 8, 2, lo); p(4, 8, 8, 4, mid); p(5, 8, 4, 3, hi);
        p(5, 6, 6, 1, '#94a3b8'); p(6, 10, 1, 1, '#ffffff');
        p(3, 13, 10, 1, '#0f172a');
        break;
      }
      case 'energy_crystal': {
        // Red glowing GTNH energy crystal gem
        p(7, 1, 2, 14, out); p(5, 3, 6, 10, out); p(4, 5, 8, 6, out);
        p(6, 3, 4, 10, lo); p(5, 5, 6, 6, mid); p(6, 4, 3, 6, hi);
        p(7, 4, 2, 3, '#fee2e2'); p(6, 6, 1, 2, '#ffffff');
        break;
      }
      case 'lapotron': {
        // Iconic blue Lapotron Crystal with gold/dark facets
        p(6, 1, 4, 14, '#1e3a8a'); p(4, 3, 8, 10, '#1e3a8a'); p(3, 5, 10, 6, '#1e3a8a');
        p(5, 3, 6, 10, lo); p(4, 5, 8, 6, mid); p(5, 4, 4, 6, hi);
        p(6, 3, 2, 2, '#dbeafe'); p(7, 5, 2, 5, '#60a5fa');
        p(4, 7, 1, 2, '#facc15'); p(11, 7, 1, 2, '#facc15');
        break;
      }
      case 'energy_orb': {
        // Glowing Lapotronic Energy Orb sphere
        p(5, 2, 6, 12, out); p(3, 4, 10, 8, out); p(2, 5, 12, 6, out);
        p(4, 4, 8, 8, lo); p(3, 5, 10, 6, mid); p(5, 3, 6, 2, mid);
        p(5, 4, 4, 4, hi); p(6, 4, 2, 2, '#ffffff');
        p(7, 7, 3, 3, shade(col, 80)); p(4, 10, 6, 2, out);
        break;
      }
      case 'capacitor': {
        // High-voltage rectangular capacitor bank unit
        p(2, 2, 12, 12, '#0f172a'); p(3, 3, 10, 10, '#334155');
        p(4, 4, 8, 8, '#1e293b'); p(4, 4, 8, 2, '#94a3b8');
        p(4, 7, 8, 4, mid); p(5, 7, 6, 2, hi); p(5, 11, 6, 1, lo);
        p(7, 6, 2, 5, '#ffffff'); p(6, 8, 4, 1, '#ffffff');
        break;
      }
      case 'energy_core': {
        // Endgame zero-point / hyperspace energy matrix core
        p(2, 2, 12, 12, '#0f172a'); p(3, 3, 10, 10, out);
        p(4, 4, 8, 8, lo); p(5, 5, 6, 6, mid); p(6, 6, 4, 4, hi);
        p(7, 7, 2, 2, '#ffffff');
        p(2, 2, 3, 1, '#fef08a'); p(11, 2, 3, 1, '#fef08a');
        p(2, 13, 3, 1, '#fef08a'); p(11, 13, 3, 1, '#fef08a');
        p(1, 7, 2, 2, hi); p(13, 7, 2, 2, hi);
        break;
      }
      case 'casing': {
        // Riveted GregTech multiblock structural casing
        p(1, 1, 14, 14, out); p(2, 2, 12, 12, lo); p(3, 3, 10, 10, mid);
        p(3, 3, 10, 1, hi); p(3, 3, 1, 10, hi);
        p(3, 7, 10, 1, lo); p(7, 3, 1, 10, lo);
        p(4, 4, 2, 2, hi); p(10, 10, 2, 2, shade(col, -25));
        p(2, 2, 1, 1, '#1e293b'); p(13, 2, 1, 1, '#1e293b');
        p(2, 13, 1, 1, '#1e293b'); p(13, 13, 1, 1, '#1e293b');
        break;
      }
      case 'hatch': {
        // Tiered Energy / Steam Hatch faceplate with port ring
        p(1, 1, 14, 14, '#1e293b'); p(2, 2, 12, 12, mid);
        p(2, 2, 12, 2, hi); p(2, 12, 12, 2, lo);
        p(5, 5, 6, 6, '#0f172a'); p(6, 6, 4, 4, '#facc15');
        p(7, 6, 2, 2, '#fef08a'); p(6, 9, 4, 1, '#ea580c');
        break;
      }
      case 'p2p': {
        // AE2 EU P2P Tunnel bevel frame + cyan/amber energy conduit
        p(2, 2, 12, 12, '#0f172a'); p(3, 3, 10, 10, '#cbd5e1');
        p(4, 4, 8, 8, '#334155'); p(5, 5, 6, 6, '#0ea5e9');
        p(6, 6, 4, 4, '#fef08a'); p(7, 7, 2, 2, '#ffffff');
        p(1, 6, 2, 4, '#f59e0b'); p(13, 6, 2, 4, '#f59e0b');
        break;
      }
      case 'laser_hatch': {
        // TecTech Laser Target Hatch with red/cyan focusing aperture
        p(1, 1, 14, 14, '#0f172a'); p(2, 2, 12, 12, lo);
        p(3, 3, 10, 10, '#1e293b'); p(4, 4, 8, 8, mid);
        p(5, 5, 6, 6, '#0f172a'); p(6, 6, 4, 4, '#f43f5e');
        p(7, 7, 2, 2, '#ffffff'); p(2, 7, 2, 2, hi); p(12, 7, 2, 2, hi);
        p(7, 2, 2, 2, hi); p(7, 12, 2, 2, hi);
        break;
      }
      case 'wireless_hatch': {
        // Endgame Wireless Energy Hatch with glowing ring antenna
        p(1, 1, 14, 14, '#090d16'); p(2, 2, 12, 12, out);
        p(3, 3, 10, 10, '#1e1b4b'); p(5, 5, 6, 6, mid);
        p(6, 6, 4, 4, hi); p(7, 7, 2, 2, '#ffffff');
        p(4, 2, 8, 1, hi); p(2, 4, 1, 8, hi); p(13, 4, 1, 8, hi); p(4, 13, 8, 1, hi);
        p(1, 1, 2, 2, '#facc15'); p(13, 1, 2, 2, '#facc15');
        p(1, 13, 2, 2, '#facc15'); p(13, 13, 2, 2, '#facc15');
        break;
      }
      case 'quartz': {
        // Certus Quartz crystal cluster
        p(6, 2, 4, 12, out); p(4, 5, 8, 7, out);
        p(6, 3, 4, 10, lo); p(5, 5, 6, 6, mid);
        p(6, 3, 2, 7, hi); p(7, 3, 1, 3, '#ffffff');
        p(3, 8, 2, 4, mid); p(11, 7, 2, 5, lo);
        break;
      }
      case 'gem': {
        // Faceted Diamond / Industrial Diamond gemstone
        p(5, 2, 6, 2, out); p(3, 4, 10, 3, out); p(4, 7, 8, 3, out); p(6, 10, 4, 3, out); p(7, 13, 2, 1, out);
        p(5, 3, 6, 2, hi); p(4, 4, 8, 3, mid); p(5, 7, 6, 3, mid); p(6, 10, 4, 2, lo); p(7, 12, 2, 1, lo);
        p(5, 3, 3, 2, '#ffffff'); p(4, 5, 3, 2, hi); p(8, 7, 3, 2, lo); p(7, 5, 2, 2, hi);
        break;
      }
      case 'coal_ball': {
        // Compressed IC2/GTNH Coal Ball sphere
        p(5, 2, 6, 12, out); p(3, 4, 10, 8, out); p(2, 5, 12, 6, out);
        p(4, 3, 8, 10, lo); p(3, 5, 10, 6, lo);
        p(4, 4, 6, 5, mid); p(5, 4, 3, 2, hi); p(6, 5, 1, 1, '#94a3b8');
        p(9, 9, 2, 2, '#0f172a');
        break;
      }
      case 'tnt': {
        // Industrial TNT block with hazard band
        p(2, 2, 12, 12, '#7f1d1d'); p(3, 3, 10, 10, '#dc2626');
        p(3, 3, 2, 10, '#b91c1c'); p(7, 3, 2, 10, '#ef4444'); p(11, 3, 2, 10, '#b91c1c');
        p(2, 6, 12, 4, '#f8fafc'); p(3, 6, 10, 1, '#e2e8f0');
        p(4, 7, 2, 2, '#0f172a'); p(7, 7, 2, 2, '#0f172a'); p(10, 7, 2, 2, '#0f172a');
        p(6, 1, 4, 2, '#475569'); p(7, 1, 2, 1, '#facc15');
        break;
      }
      case 'fluix': {
        // Glowing purple-blue Fluix crystal
        p(7, 1, 2, 14, '#3b0764'); p(4, 4, 8, 8, '#3b0764'); p(3, 6, 10, 4, '#3b0764');
        p(5, 4, 6, 8, lo); p(4, 6, 8, 4, mid);
        p(6, 3, 3, 5, hi); p(7, 3, 1, 2, '#f5d0fe');
        p(9, 8, 2, 3, '#38bdf8');
        break;
      }
      case 'ae_proc': {
        // AE2 Logic / Calculation / Engineering Processor wafer
        p(2, 2, 12, 12, '#0f172a'); p(3, 3, 10, 10, '#cbd5e1');
        p(4, 4, 8, 8, '#334155'); p(5, 5, 6, 6, mid);
        p(6, 6, 4, 4, hi); p(7, 7, 2, 2, '#0f172a');
        p(2, 5, 1, 2, '#ef4444'); p(2, 9, 1, 2, '#ef4444');
        p(13, 5, 1, 2, '#ef4444'); p(13, 9, 1, 2, '#ef4444');
        break;
      }
      case 'ae_cell': {
        // AE2 ME Storage Component module
        p(2, 3, 12, 10, '#1e293b'); p(3, 4, 10, 8, '#cbd5e1');
        p(4, 5, 8, 6, '#334155'); p(5, 6, 6, 4, mid);
        p(6, 7, 4, 2, hi); p(7, 7, 2, 1, '#ffffff');
        p(4, 2, 8, 1, '#64748b'); p(4, 13, 8, 1, '#64748b');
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
      } else if (machine.sprite === 'battery_buf') {
        // Custom GTNH Battery Buffer 4x faceplate overlay
        const pad2 = bw * 0.2;
        ctx.fillStyle = '#181a1f';
        ctx.fillRect(bx + pad2, by + pad2, bw - pad2 * 2, bh - pad2 * 2);
        const cells = [[0, 0], [1, 0], [0, 1], [1, 1]];
        for (const [cx0, cy0] of cells) {
          const sx = bx + pad2 + 2 + cx0 * ((bw - pad2 * 2 - 6) / 2 + 2);
          const sy = by + pad2 + 2 + cy0 * ((bh - pad2 * 2 - 6) / 2 + 2);
          const sw = (bw - pad2 * 2 - 6) / 2;
          const sh = (bh - pad2 * 2 - 6) / 2;
          ctx.fillStyle = active ? '#32c37a' : '#38bdf8';
          ctx.fillRect(sx, sy, sw, sh);
          ctx.fillStyle = '#141517';
          ctx.fillRect(sx, sy + sh * 0.45, sw, 1);
        }
      } else if (machine.sprite === 'gas_turbine') {
        const turb = atlasMeta.overlays.turbine;
        if (turb) {
          const oc = active ? turb[2] : turb[0];
          const or = active ? turb[3] : turb[1];
          ctx.drawImage(machineAtlas, oc * cell, or * cell, cell, cell, bx, by, bw, bh);
          ctx.fillStyle = active ? 'rgba(34,211,238,0.32)' : 'rgba(56,189,248,0.16)';
          ctx.fillRect(bx + 2, by + 2, bw - 4, bh * 0.28);
        }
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

  const COIL_COLORS = ['#b45309', '#eab308', '#94a3b8', '#d97706', '#84cc16', '#dc2626', '#22c55e', '#10b981', '#a78bfa', '#fde047', '#fb923c', '#f472b6', '#ea580c', '#6366f1'];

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
      const topC = sp === 'coke_oven' ? '#b4533c' : '#b49068';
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
    } else if (sp === 'lsc' || sp === 'mega_cap') {
      // Iconic Lapotronic Supercapacitor (LSC) & Endgame Zero-Point Capacitor Bank
      const isMega = sp === 'mega_cap';
      const frame = isMega ? '#3f3f46' : '#374151';
      const coreCol = isMega ? (active ? '#e879f9' : '#9333ea') : (active ? '#38bdf8' : '#2563eb');
      const accent = isMega ? '#fde047' : '#60a5fa';
      isoBox(ctx, cx, cy, rx * 1.0, ry * 1.0, baseH * 0.28, shade(frame, 25), frame, shade(frame, -22));
      isoBox(ctx, cx, cy - baseH * 0.28, rx * 0.84, ry * 0.84, baseH * 0.92,
        isMega ? `rgba(232,121,249,${0.55 * glow})` : `rgba(56,189,248,${0.55 * glow})`,
        isMega ? `rgba(147,51,234,${0.72 * glow})` : `rgba(37,99,235,${0.72 * glow})`,
        isMega ? `rgba(88,28,135,${0.82 * glow})` : `rgba(29,78,216,${0.82 * glow})`);
      // Horizontal capacitor bands
      for (let i = 1; i <= 3; i++) {
        const by = cy - baseH * (0.28 + i * 0.22);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - rx * 0.84, by);
        ctx.lineTo(cx, by + ry * 0.84);
        ctx.lineTo(cx + rx * 0.84, by);
        ctx.stroke();
      }
      isoBox(ctx, cx, cy - baseH * 1.2, rx * 0.92, ry * 0.92, baseH * 0.2, shade(frame, 36), frame, shade(frame, -18));
      // Glowing top charge core
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.ellipse(cx, cy - baseH * 1.4, rx * 0.42, ry * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, cy - baseH * 1.4, rx * 0.16, ry * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (sp === 'solar_array') {
      isoBox(ctx, cx, cy, rx * 1.0, ry * 1.0, baseH * 0.32, '#475569', '#334155', '#1e293b');
      // 2x2 angled photovoltaic solar panels
      isoBox(ctx, cx, cy - baseH * 0.32, rx * 0.92, ry * 0.92, baseH * 0.18, '#1d4ed8', '#1e40af', '#1e3a8a');
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - rx * 0.45, cy - baseH * 0.5 - ry * 0.45);
      ctx.lineTo(cx + rx * 0.45, cy - baseH * 0.5 + ry * 0.45);
      ctx.moveTo(cx + rx * 0.45, cy - baseH * 0.5 - ry * 0.45);
      ctx.lineTo(cx - rx * 0.45, cy - baseH * 0.5 + ry * 0.45);
      ctx.stroke();
    } else if (sp === 'plasma_turbine') {
      // Wide horizontal turbine housing with cooling fins & real turbine faceplate
      isoBox(ctx, cx, cy, rx * 1.08, ry * 0.9, baseH * 0.85, '#475569', '#334155', '#1e293b');
      isoBox(ctx, cx, cy - baseH * 0.85, rx * 0.96, ry * 0.72, baseH * 0.35, '#94a3b8', '#64748b', '#475569');
      // Glowing plasma exhaust bands
      ctx.fillStyle = active ? `rgba(232,220,0,${glow})` : '#475569';
      ctx.fillRect(cx - rx * 0.72, cy - baseH * 0.56, rx * 0.14, baseH * 0.42);
      ctx.fillRect(cx + rx * 0.58, cy - baseH * 0.56, rx * 0.14, baseH * 0.42);
      const fw = Math.min(wPx, hPx) * 0.36;
      const fx = cx - fw * 0.5, fy = cy - baseH * 0.68;
      if (machineAtlas && atlasMeta && atlasMeta.overlays.turbine) {
        const cell = atlasMeta.cell || 32, ov = atlasMeta.overlays.turbine;
        const prev = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
        ctx.drawImage(machineAtlas, Math.min(15, machine.minTier || 7) * cell, 0, cell, cell, fx, fy, fw, fw);
        ctx.drawImage(machineAtlas, (active ? ov[2] : ov[0]) * cell, (active ? ov[3] : ov[1]) * cell, cell, cell, fx, fy, fw, fw);
        ctx.imageSmoothingEnabled = prev;
      }
      ctx.strokeStyle = active ? '#ece000' : '#141517'; ctx.lineWidth = 1; ctx.strokeRect(fx, fy, fw, fw);
    } else if (sp === 'void_miner' || sp === 'meteor_miner') {
      // Industrial steel mining derrick + drill shaft pointing down
      const mc = sp === 'meteor_miner' ? '#d97706' : '#38bdf8';
      isoBox(ctx, cx, cy, rx * 0.95, ry * 0.95, baseH * 0.42, '#475569', '#334155', '#1e293b');
      // Tall truss tower
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - rx * 0.48, cy - baseH * 0.42); ctx.lineTo(cx - rx * 0.16, cy - baseH * 1.48);
      ctx.moveTo(cx + rx * 0.48, cy - baseH * 0.42); ctx.lineTo(cx + rx * 0.16, cy - baseH * 1.48);
      ctx.moveTo(cx - rx * 0.36, cy - baseH * 0.85); ctx.lineTo(cx + rx * 0.36, cy - baseH * 0.85);
      ctx.moveTo(cx - rx * 0.24, cy - baseH * 1.2); ctx.lineTo(cx + rx * 0.24, cy - baseH * 1.2);
      ctx.stroke();
      // Active drill beam
      ctx.fillStyle = active ? mc : '#64748b';
      ctx.fillRect(cx - 2, cy - baseH * 1.42, 4, baseH * 1.38);
      if (sp === 'meteor_miner') {
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath(); ctx.arc(cx, cy - baseH * 1.56, rx * 0.22, 0, Math.PI * 2); ctx.fill();
      }
    } else if (sp === 'space_elevator') {
      // Orbital elevator tether tower with docking collar
      isoBox(ctx, cx, cy, rx * 0.98, ry * 0.92, baseH * 0.35, '#cbd5e1', '#64748b', '#334155');
      isoBox(ctx, cx, cy - baseH * 0.35, rx * 0.56, ry * 0.52, baseH * 1.15, '#e2e8f0', '#94a3b8', '#475569');
      // High orbital ring
      ctx.strokeStyle = active ? '#ece000' : '#94a3b8'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(cx, cy - baseH * 1.15, rx * 0.78, ry * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = active ? '#38bdf8' : '#475569';
      ctx.fillRect(cx - 2, cy - baseH * 1.75, 4, baseH * 0.7);
    } else if (sp === 'assline') {
      // Long horizontal assembly line bay with glass roof & steel ribs
      isoBox(ctx, cx, cy, rx * 1.08, ry * 0.88, baseH * 0.55, '#64748b', '#334155', '#1e293b');
      isoBox(ctx, cx, cy - baseH * 0.55, rx * 0.98, ry * 0.76, baseH * 0.45, 'rgba(148,163,184,0.42)', 'rgba(56,189,248,0.28)', 'rgba(30,41,59,0.55)');
      // Overhead gantry ribs
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(cx - rx * 0.5, cy - baseH * 1.05, 3, baseH * 0.5);
      ctx.fillRect(cx + rx * 0.42, cy - baseH * 1.05, 3, baseH * 0.5);
      ctx.fillStyle = active ? '#ece000' : '#64748b';
      ctx.fillRect(cx - rx * 0.52, cy - baseH * 1.05, rx * 1.0, 2.5);
    } else if (sp === 'neutron' || sp === 'lnr') {
      // Shielded containment vessel with Cherenkov blue / naquadah green core
      const nc = sp === 'lnr' ? '#22c55e' : '#38bdf8';
      isoBox(ctx, cx, cy, rx * 0.96, ry * 0.96, baseH * 0.38, '#475569', '#334155', '#1e293b');
      isoBox(ctx, cx, cy - baseH * 0.38, rx * 0.82, ry * 0.82, baseH * 0.86, '#334155', '#1e293b', '#0f172a');
      // Glowing core window
      ctx.fillStyle = active ? nc : '#475569';
      ctx.beginPath(); ctx.ellipse(cx, cy - baseH * 0.82, rx * 0.34, ry * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.5;
      ctx.stroke();
      isoBox(ctx, cx, cy - baseH * 1.24, rx * 0.9, ry * 0.9, baseH * 0.2, '#64748b', '#475569', '#334155');
    } else if (sp === 'dtpf' || sp === 'qft' || sp === 'nano_forge' || sp === 'eoh_inj' || sp === 'miracle_top' || sp === 'miracle_door' || sp === 'tentacle') {
      // Distinct high-tier GTNH/TST/GTNL megastructure silhouettes
      const pal = {
        dtpf: ['#7c3aed', '#e879f9'],
        qft: ['#0284c7', '#38bdf8'],
        nano_forge: ['#0f766e', '#2dd4bf'],
        eoh_inj: ['#475569', '#fde047'],
        miracle_top: ['#b45309', '#facc15'],
        miracle_door: ['#4c1d95', '#c084fc'],
        tentacle: ['#1e1b4b', '#f43f5e'],
      }[sp] || ['#475569', '#ece000'];
      isoBox(ctx, cx, cy, rx * 0.98, ry * 0.98, baseH * 0.36, '#334155', '#1e293b', '#0f172a');
      // Twin magnetic containment pillars or portal arch
      if (sp === 'miracle_door') {
        ctx.strokeStyle = pal[1]; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(cx, cy - baseH * 0.82, rx * 0.56, Math.PI, 0); ctx.stroke();
        ctx.fillStyle = active ? `rgba(192,132,252,${glow * 0.55})` : 'rgba(76,29,149,0.35)';
        ctx.beginPath(); ctx.arc(cx, cy - baseH * 0.82, rx * 0.44, Math.PI, 0); ctx.fill();
      } else {
        isoBox(ctx, cx, cy - baseH * 0.36, rx * 0.62, ry * 0.62, baseH * 0.78, shade(pal[0], 24), pal[0], shade(pal[0], -35));
        ctx.save();
        ctx.translate(cx, cy - baseH * 0.95);
        ctx.strokeStyle = pal[1]; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.78, ry * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
        if (active) {
          ctx.fillStyle = pal[1];
          ctx.beginPath(); ctx.arc(0, 0, rx * 0.18, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      // Corner crown spires
      ctx.fillStyle = pal[1];
      ctx.fillRect(cx - rx * 0.72, cy - baseH * 0.95, 2.5, baseH * 0.65);
      ctx.fillRect(cx + rx * 0.7, cy - baseH * 0.95, 2.5, baseH * 0.65);
    } else {
      // Authentic GTNH industrial multiblock shell using exact matching casing & OVERLAY_FRONT faceplate
      const mapOverlay = s => {
        if (!atlasMeta || !atlasMeta.overlays) return null;
        if (atlasMeta.overlays[s]) return atlasMeta.overlays[s];
        const map = {
          mega_ebf: 'ebf', ebf: 'ebf',
          mega_chem: 'chem', lcr: 'chem', icd: 'chem', digester: 'chem',
          chem_reactor: 'chem', industrial_mixer: 'chem', gtnl_mixer: 'chem',
          mega_freezer: 'freezer', vac_freezer: 'freezer',
          distil_tower: 'distillery', mega_distil: 'distillery',
          pcb: 'circuit', gtnl_circuit: 'circuit',
          grand_assline: 'assembler',
          industrial_macerator: 'macerator', tst_macerator: 'macerator',
          industrial_bender: 'bender', industrial_wire: 'wiremill',
          industrial_centrifuge: 'centrifuge', industrial_electrolyzer: 'electrolyzer',
          steam_multi: 'boiler', industrial_washer: 'water_plant',
          cracking_unit: 'distillery', pyro_oven: 'furnace',
        };
        return atlasMeta.overlays[map[s]] || atlasMeta.overlays.assembler;
      };
      const ov = mapOverlay(sp);
      const tCol = Math.max(0, Math.min(15, machine.minTier || 0));
      const casingTop =
        sp === 'freezer' ? '#7dd3fc' :
        sp === 'chem_reactor' || sp === 'chem' ? '#5e7680' :
        sp === 'circuit' || sp === 'pcb' ? '#63786c' :
        machine.mod === 'TST' ? '#565c6b' :
        machine.mod === 'GTNL' ? '#525f6b' : '#646c78';
      const casingLeft = shade(casingTop, -28);
      const casingRight = shade(casingTop, -55);
      // 3-tier industrial GTNH casing block
      isoBox(ctx, cx, cy, rx * 1.0, ry * 1.0, baseH * 0.44, casingTop, casingLeft, casingRight);
      isoBox(ctx, cx, cy - baseH * 0.44, rx * 0.88, ry * 0.88, baseH * 0.58, shade(casingTop, 16), shade(casingLeft, 10), shade(casingRight, 8));
      isoBox(ctx, cx, cy - baseH * 1.02, rx * 0.72, ry * 0.72, baseH * 0.16, shade(casingTop, 28), casingLeft, casingRight);
      // Real GTNH front controller face centered cleanly on front block
      const fw = Math.min(wPx, hPx) * 0.40;
      const fx = cx - fw * 0.5, fy = cy - baseH * 0.82;
      if (machineAtlas && atlasMeta && ov) {
        const cell = atlasMeta.cell || 32;
        const prev = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(machineAtlas, tCol * cell, 0, cell, cell, fx, fy, fw, fw);
        const oc = active ? ov[2] : ov[0];
        const or = active ? ov[3] : ov[1];
        ctx.drawImage(machineAtlas, oc * cell, or * cell, cell, cell, fx, fy, fw, fw);
        ctx.strokeStyle = active ? '#ece000' : '#141517';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(fx + 0.5, fy + 0.5, fw - 1, fw - 1);
        ctx.imageSmoothingEnabled = prev;
      } else {
        ctx.fillStyle = '#181a1f';
        ctx.fillRect(fx, fy, fw, fw);
        ctx.fillStyle = active ? '#ece000' : '#64748b';
        ctx.fillRect(fx + fw * 0.2, fy + fw * 0.2, fw * 0.6, fw * 0.25);
      }
      ctx.fillStyle = active ? '#ece000' : (tierColor || '#94a3b8');
      ctx.fillRect(fx, fy - 2, fw * 0.42, 2);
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
