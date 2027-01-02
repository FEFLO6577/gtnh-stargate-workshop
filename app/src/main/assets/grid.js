/* =====================================================================
   Interactive Factory Grid Canvas (Shapez + Factorio hybrid for mobile)
   - Smooth pan & pinch/button zoom
   - Crisp singleblock front-face & multiblock 2.5D isometric rendering
   - Animated material flow lines between upstream & downstream nodes
   - Ghost placement preview, wallshare highlight, and status LEDs
===================================================================== */
window.GTGrid = (() => {
  'use strict';

  let canvas, ctx;
  let width = 360, height = 420, dpr = 1;
  let tileSize = 54;
  let camX = 18, camY = 48;
  let showFlows = true;
  let lowPerf = false;
  let boxSelectMode = null; // null | 'add' | 'sub'
  let boxDragRect = null; // {x1,y1,x2,y2} in screen coords
  const selectedIds = new Set();
  let lastSelectRect = null; // {z,x,y,w,h} in tile coords
  let regions = [];
  let flashRegion = null; // {z,x,y,w,h,until}
  let onSelectionChange = null;

  // Callbacks & data references provided by app.js
  let getState = null;
  let onCellTap = null;
  let onNodeTap = null;
  let onHover = null;

  // Pointer & pinch tracking
  const activePointers = new Map();
  let dragStart = null;
  let movedDist = 0;
  let pinchStartDist = 0;
  let pinchStartTile = 54;
  let hoverTile = null;
  let pendingHover = null;
  let hoverRaf = 0;
  function scheduleHover(px, py) {
    pendingHover = { px, py };
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const p = pendingHover;
      pendingHover = null;
      if (p) emitHover(p.px, p.py);
    });
  }
  function clearHover() {
    pendingHover = null;
    if (hoverRaf) { cancelAnimationFrame(hoverRaf); hoverRaf = 0; }
    if (onHover) onHover(null);
  }

  const STATUS_COLORS_LIGHT = {
    0: '#6e737b', // IDLE
    1: '#197843', // RUNNING
    2: '#b8242a', // NO_INPUT
    3: '#a65406', // OUTPUT_FULL
    4: '#a65406', // LOW_POWER
    5: '#b8242a', // LOW_COIL
    6: '#b8242a', // LOW_VOLT
    7: '#6e737b', // PAUSED
  };
  const STATUS_COLORS_DARK = {
    0: '#787e87',
    1: '#32c37a',
    2: '#ef5350',
    3: '#e59f1a',
    4: '#e59f1a',
    5: '#ef5350',
    6: '#ef5350',
    7: '#787e87',
  };

  function shortMultiLabel(name) {
    if (!name) return '';
    return String(name)
      .replace(/^CropsNH\s+/i, '')
      .replace(/[“”"']/g, '')
      .replace(/\s*\([^)]*\)\s*/g, '')
      .replace(/^PCB\s*纳米电路工厂$/, 'PCB工厂')
      .replace(/^大型蒸汽电路组装机$/, '蒸汽电路机')
      .replace(/^大型蒸汽破碎机$/, '蒸汽破碎')
      .replace(/^大型蒸汽熔炉$/, '蒸汽熔炉')
      .replace(/^大型蒸汽压缩机$/, '蒸汽压缩')
      .replace(/^复合式蒸馏分馏塔$/, '复合蒸馏')
      .replace(/^工业奥术装配室$/, '奥术装配')
      .replace(/^精灵传送法阵$/, '精灵法阵')
      .replace(/^鸿蒙之眼注入器$/, '鸿蒙注入')
      .trim()
      .slice(0, 6);
  }

  function init(canvasEl, opts) {
    canvas = canvasEl;
    ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
    getState = opts.getState;
    onCellTap = opts.onCellTap;
    onNodeTap = opts.onNodeTap;
    onHover = opts.onHover || null;
    onSelectionChange = opts.onSelectionChange || null;
    resize();
    bindEvents();
  }

  function resize() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    width = Math.max(200, rect.width || 360);
    height = Math.max(200, rect.height || 400);
    dpr = lowPerf ? 1 : Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }

  function centerView(gridDim) {
    const dim = gridDim || 24;
    if (width >= 760 && height >= 480) {
      tileSize = Math.max(36, Math.min(64, Math.floor(Math.min((width - 140) / dim, (height - 64) / dim))));
      camX = Math.round((width - dim * tileSize) * 0.5);
      camY = Math.round((height - dim * tileSize) * 0.5);
      // Keep starter machines in view when the workshop exceeds the viewport.
      if (camX < 24) camX = 24;
      if (camY < 52) camY = 52;
      return;
    }
    tileSize = Math.max(36, Math.min(58, Math.floor((Math.min(width, height) - 44) / Math.min(dim, 8))));
    camX = Math.round((width - dim * tileSize) * 0.5);
    camY = Math.round((height - dim * tileSize) * 0.5);
    if (dim * tileSize > width - 32) camX = 24;
    if (dim * tileSize > height - 56) camY = 52;
  }

  function focusNode(node, machine) {
    const cx = (node.x + machine.w * 0.5) * tileSize;
    const cy = (node.y + machine.h * 0.5) * tileSize;
    camX = Math.round(width * 0.5 - cx);
    camY = Math.round(height * 0.5 - cy);
  }

  function zoomBy(factor, anchorX, anchorY) {
    const oldTile = tileSize;
    tileSize = Math.max(26, Math.min(92, Math.round(tileSize * factor)));
    const cx = typeof anchorX === 'number' ? anchorX : width * 0.5;
    const cy = typeof anchorY === 'number' ? anchorY : height * 0.5;
    camX = Math.round(cx - ((cx - camX) / oldTile) * tileSize);
    camY = Math.round(cy - ((cy - camY) / oldTile) * tileSize);
  }

  function getActiveGhostMachine(st) {
    if (st.brushMachineId) return st.catalog.machineById[st.brushMachineId] || null;
    if (st.movingNodeId) {
      const mn = st.zoneNodes.find(x => x.id === st.movingNodeId);
      return mn ? st.catalog.machines[mn.mIdx] : null;
    }
    return null;
  }

  function canPlaceAt(st, tx, ty, gm) {
    const dim = st.snap.zSz[st.zone] || 24;
    if (!gm || tx < 0 || ty < 0 || tx + gm.w > dim || ty + gm.h > dim) return false;
    for (let i = 0; i < st.zoneNodes.length; i++) {
      const n = st.zoneNodes[i];
      if (st.movingNodeId && n.id === st.movingNodeId) continue;
      const m = st.catalog.machines[n.mIdx];
      if (tx < n.x + m.w && tx + gm.w > n.x && ty < n.y + m.h && ty + gm.h > n.y) return false;
    }
    return true;
  }

  function emitHover(px, py) {
    if (!onHover || !getState) return;
    if (px < 0 || py < 0 || px > width || py > height) { onHover(null); return; }
    const st = getState();
    if (!st || !st.catalog || !st.snap) { onHover(null); return; }
    const { tx, ty } = screenToTile(px, py);
    const dim = st.snap.zSz[st.zone] || 24;
    if (tx < 0 || ty < 0 || tx >= dim || ty >= dim) { onHover(null); return; }
    const gm = getActiveGhostMachine(st);
    if (gm) {
      if (st.preview) {
        onHover(null);
        return;
      }
      onHover({ sx: px, sy: py, tx, ty, valid: canPlaceAt(st, tx, ty, gm), brushName: gm.name });
      return;
    }
    const zoneNodes = st.zoneNodes;
    for (let i = zoneNodes.length - 1; i >= 0; i--) {
      const n = zoneNodes[i];
      const m = st.catalog.machines[n.mIdx];
      if (tx >= n.x && tx < n.x + m.w && ty >= n.y && ty < n.y + m.h) {
        onHover({ sx: px, sy: py, tx, ty, node: n });
        return;
      }
    }
    onHover(null);
  }

  function setShowFlows(v) { showFlows = !!v; }
  function getShowFlows() { return showFlows; }
  function setLowPerf(v) {
    lowPerf = !!v;
    if (lowPerf) showFlows = false;
    resize();
  }
  function getLowPerf() { return lowPerf; }
  function setBoxSelectMode(mode) { boxSelectMode = mode || null; boxDragRect = null; }
  function getBoxSelectMode() { return boxSelectMode; }
  function getSelectedIds() { return [...selectedIds]; }
  function setSelectedIds(ids) {
    selectedIds.clear();
    for (const id of ids || []) selectedIds.add(Number(id));
    if (onSelectionChange) onSelectionChange([...selectedIds], lastSelectRect);
  }
  function clearSelection() {
    selectedIds.clear();
    lastSelectRect = null;
    boxDragRect = null;
    if (onSelectionChange) onSelectionChange([], null);
  }
  function getLastSelectRect() { return lastSelectRect; }
  function setRegions(list) { regions = Array.isArray(list) ? list : []; }
  function getViewport() { return { camX, camY, width, height, tileSize }; }
  function jumpToTile(tx, ty) {
    camX = Math.round(width * 0.5 - (tx + 0.5) * tileSize);
    camY = Math.round(height * 0.5 - (ty + 0.5) * tileSize);
  }
  function focusRect(r) {
    if (!r) return;
    const targetTile = Math.max(20, Math.min(64, Math.floor(Math.min((width - 80) / Math.max(2, r.w), (height - 100) / Math.max(2, r.h)))));
    tileSize = targetTile;
    camX = Math.round(width * 0.5 - (r.x + r.w * 0.5) * tileSize);
    camY = Math.round(height * 0.5 - (r.y + r.h * 0.5) * tileSize);
    flashRegion = { z: r.z, x: r.x, y: r.y, w: r.w, h: r.h, until: performance.now() + 1800 };
  }

  function screenToTile(sx, sy) {
    return {
      tx: Math.floor((sx - camX) / tileSize),
      ty: Math.floor((sy - camY) / tileSize),
    };
  }

  function bindEvents() {
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      activePointers.set(e.pointerId, { x: px, y: py, btn: e.button });
      if (activePointers.size === 1) {
        dragStart = { x: px, y: py, camX, camY, btn: e.button };
        movedDist = 0;
        hoverTile = screenToTile(px, py);
        clearHover();
      } else if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        pinchStartTile = tileSize;
        dragStart = null;
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      if (!activePointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse') {
          hoverTile = screenToTile(px, py);
          scheduleHover(px, py);
        }
        return;
      }
      activePointers.set(e.pointerId, { x: px, y: py });
      if (activePointers.size === 2 && pinchStartDist > 10) {
        const pts = [...activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const target = Math.max(26, Math.min(92, Math.round(pinchStartTile * (dist / pinchStartDist))));
        if (target !== tileSize) {
          const midX = (pts[0].x + pts[1].x) * 0.5, midY = (pts[0].y + pts[1].y) * 0.5;
          camX = Math.round(midX - ((midX - camX) / tileSize) * target);
          camY = Math.round(midY - ((midY - camY) / tileSize) * target);
          tileSize = target;
        }
        movedDist = 999;
      } else if (dragStart) {
        const dx = px - dragStart.x, dy = py - dragStart.y;
        movedDist = Math.max(movedDist, Math.hypot(dx, dy));
        if (boxSelectMode && dragStart.btn === 0) {
          boxDragRect = { x1: dragStart.x, y1: dragStart.y, x2: px, y2: py };
          hoverTile = null;
          clearHover();
        } else if (movedDist > 6 || dragStart.btn === 1) {
          camX = Math.round(dragStart.camX + dx);
          camY = Math.round(dragStart.camY + dy);
          hoverTile = null;
          clearHover();
        } else {
          hoverTile = screenToTile(px, py);
        }
      }
    });

    const endPtr = (e) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      if (!activePointers.has(e.pointerId)) return;
      const wasBox = e.type === 'pointerup' && activePointers.size === 1 && boxSelectMode && boxDragRect && movedDist > 6;
      const wasTap = !wasBox && e.type === 'pointerup' && activePointers.size === 1 && dragStart && dragStart.btn === 0 &&
        movedDist <= 6 && Math.hypot(px - dragStart.x, py - dragStart.y) <= 6;
      const start = dragStart;
      const doneRect = boxDragRect;
      boxDragRect = null;
      if (e.pointerType !== 'mouse') hoverTile = null;
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) pinchStartDist = 0;
      if (activePointers.size === 0) dragStart = null;
      if (wasBox && doneRect) {
        const st = getState();
        const t1 = screenToTile(Math.min(doneRect.x1, doneRect.x2), Math.min(doneRect.y1, doneRect.y2));
        const t2 = screenToTile(Math.max(doneRect.x1, doneRect.x2), Math.max(doneRect.y1, doneRect.y2));
        const dim = st.zoneSize || 24;
        const rx = Math.max(0, t1.tx), ry = Math.max(0, t1.ty);
        const rw = Math.max(1, Math.min(dim, t2.tx + 1) - rx);
        const rh = Math.max(1, Math.min(dim, t2.ty + 1) - ry);
        lastSelectRect = { z: st.zone, x: rx, y: ry, w: rw, h: rh };
        for (const n of st.zoneNodes) {
          const m = st.catalog.machines[n.mIdx];
          if (n.x < rx + rw && n.x + m.w > rx && n.y < ry + rh && n.y + m.h > ry) {
            if (boxSelectMode === 'sub') selectedIds.delete(n.id);
            else selectedIds.add(n.id);
          }
        }
        if (onSelectionChange) onSelectionChange([...selectedIds], lastSelectRect);
      } else if (wasTap) handleTap(start.x, start.y);
      else if (e.pointerType === 'mouse' && activePointers.size === 0) scheduleHover(px, py);
    };
    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);
    canvas.addEventListener('lostpointercapture', endPtr);
    canvas.addEventListener('pointerleave', () => {
      if (activePointers.size === 0) hoverTile = null;
      clearHover();
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('blur', () => {
      activePointers.clear();
      dragStart = hoverTile = null;
      pinchStartDist = 0;
      clearHover();
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.12 : 0.9, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
  }

  function handleTap(px, py) {
    const st = getState();
    if (!st || !st.catalog || !st.snap) return;
    const { tx, ty } = screenToTile(px, py);
    const dim = st.snap.zSz[st.zone] || 24;
    if (tx < 0 || ty < 0 || tx >= dim || ty >= dim) return;

    if (st.brushMachineId || st.movingNodeId) {
      clearHover();
      onCellTap(tx, ty);
      return;
    }

    const zoneNodes = st.zoneNodes;
    for (let i = zoneNodes.length - 1; i >= 0; i--) {
      const n = zoneNodes[i];
      const m = st.catalog.machines[n.mIdx];
      if (tx >= n.x && tx < n.x + m.w && ty >= n.y && ty < n.y + m.h) {
        onNodeTap(n);
        return;
      }
    }
    onCellTap(tx, ty);
  }

  function drawCornerBrackets(ctx, x, y, w, h, len, color, lw) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(x, y + len); ctx.lineTo(x, y); ctx.lineTo(x + len, y);
    // Top-right
    ctx.moveTo(x + w - len, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + len);
    // Bottom-right
    ctx.moveTo(x + w, y + h - len); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - len, y + h);
    // Bottom-left
    ctx.moveTo(x + len, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - len);
    ctx.stroke();
  }

  function draw(nowMs) {
    if (!ctx || !getState) return;
    const st = getState();
    if (!st || !st.catalog || !st.snap) return;

    const timeSec = nowMs / 1000;
    const cs = getComputedStyle(document.documentElement);
    const gridBg = cs.getPropertyValue('--grid-bg').trim() || (st.isLight ? '#d9d9d2' : '#0b0c0e');
    const gridFloor = cs.getPropertyValue('--grid-floor').trim() || (st.isLight ? '#ededeb' : '#14161a');
    const gridLine = cs.getPropertyValue('--grid-line').trim() || (st.isLight ? 'rgba(20,21,23,0.07)' : 'rgba(236,236,230,0.055)');
    const gridMajor = cs.getPropertyValue('--grid-major').trim() || (st.isLight ? 'rgba(20,21,23,0.19)' : 'rgba(232,220,0,0.14)');
    const gridCoord = cs.getPropertyValue('--grid-coord').trim() || (st.isLight ? 'rgba(20,21,23,0.42)' : 'rgba(236,236,230,0.34)');
    const borderCol = cs.getPropertyValue('--line-strong').trim() || (st.isLight ? '#141517' : 'rgba(236,236,230,0.34)');
    const accentCol = cs.getPropertyValue('--accent').trim() || '#ece000';
    const flowCol = cs.getPropertyValue('--grid-flow').trim() || (st.isLight ? '#7a7100' : '#d4c800');
    const ledMap = st.isLight ? STATUS_COLORS_LIGHT : STATUS_COLORS_DARK;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = gridBg;
    ctx.fillRect(0, 0, width, height);

    const dim = st.snap.zSz[st.zone] || 24;
    const boardW = dim * tileSize, boardH = dim * tileSize;

    // Survey marks outside the active construction area.
    ctx.fillStyle=gridCoord;
    const pitch=Math.max(16,Math.round(tileSize/2));
    for(let x=camX%pitch;x<width;x+=pitch)for(let y=camY%pitch;y<height;y+=pitch){
      if(x>=camX && x<=camX+boardW && y>=camY && y<=camY+boardH)continue;
      ctx.fillRect(x,y,1.5,1.5);
    }
    ctx.fillStyle='rgba(23,25,27,.12)';
    ctx.fillRect(camX+5,camY+6,boardW,boardH);
    ctx.fillStyle=accentCol;
    ctx.fillRect(camX+4,camY-5,Math.min(boardW/3,110),4);
    // Architectural concrete floor plate
    ctx.fillStyle = gridFloor;
    ctx.fillRect(camX, camY, boardW, boardH);

    // Minor 1-tile grid
    ctx.beginPath();
    for (let i = 1; i < dim; i++) {
      if (i % 4 === 0) continue;
      const gx = camX + i * tileSize + 0.5;
      const gy = camY + i * tileSize + 0.5;
      ctx.moveTo(gx, camY); ctx.lineTo(gx, camY + boardH);
      ctx.moveTo(camX, gy); ctx.lineTo(camX + boardW, gy);
    }
    ctx.strokeStyle = gridLine;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Major 4-tile sector grid + coordinate indices
    ctx.beginPath();
    for (let i = 0; i <= dim; i += 4) {
      const gx = camX + i * tileSize + 0.5;
      const gy = camY + i * tileSize + 0.5;
      if (i > 0 && i < dim) {
        ctx.moveTo(gx, camY); ctx.lineTo(gx, camY + boardH);
        ctx.moveTo(camX, gy); ctx.lineTo(camX + boardW, gy);
      }
    }
    ctx.strokeStyle = gridMajor;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = '700 9px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = gridCoord;
    for (let i = 0; i < dim; i += 4) {
      const lbl = String(i).padStart(2, '0');
      ctx.textAlign = 'left';
      ctx.fillText(lbl, camX + i * tileSize + 3, camY - 5);
      ctx.textAlign = 'right';
      ctx.fillText(lbl, camX - 5, camY + i * tileSize + 10);
    }

    // Crisp 1px perimeter + Endfield corner registration ticks
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    ctx.strokeRect(camX + 0.5, camY + 0.5, boardW - 1, boardH - 1);
    drawCornerBrackets(ctx, camX - 3, camY - 3, boardW + 6, boardH + 6, 10, st.isLight ? '#141517' : accentCol, 2);

    const zoneNodes = st.zoneNodes;

    // Orthogonal material routing traces
    const arrows = [];
    if (showFlows && zoneNodes.length > 1) {
      drawFlowLines(ctx, zoneNodes, st.catalog, timeSec, flowCol, st.isLight, arrows);
    }

    // Draw all deployed units
    const extra = { coilTier: st.snap.coil || 0, waterTuned: st.snap.wTuned || [], isLight: st.isLight };
    for (let i = 0; i < zoneNodes.length; i++) {
      const n = zoneNodes[i];
      const m = st.catalog.machines[n.mIdx];
      const tObj = st.catalog.tiers[Math.min(n.vTier, st.catalog.tiers.length - 1)];
      const x = camX + n.x * tileSize;
      const y = camY + n.y * tileSize;
      const wPx = m.w * tileSize;
      const hPx = m.h * tileSize;
      const active = n.cps > 0;

      if (m.kind === 'single') {
        GTSprites.drawSingleMachine(ctx, x, y, tileSize, m, tObj.color, active, timeSec, n.vTier);
      } else {
        GTSprites.drawMultiMachine(ctx, x, y, wPx, hPx, m, tObj.color, active, timeSec, extra);
      }

      // Selection / Moving reticle (corner brackets, zero blurry halo)
      if (n.id === st.selectedNodeId || n.id === st.movingNodeId) {
        drawCornerBrackets(ctx, x + 0.5, y + 0.5, wPx - 1, hPx - 1, 9, st.isLight ? '#141517' : accentCol, 2.5);
        drawCornerBrackets(ctx, x + 2.5, y + 2.5, wPx - 5, hPx - 5, 7, accentCol, 1.2);
      }

      // Status micro square LED (top-left)
      const ledCol = ledMap[n.status] || '#6e737b';
      ctx.fillStyle = '#141517';
      ctx.fillRect(x + 3, y + 3, 7, 7);
      ctx.fillStyle = ledCol;
      ctx.fillRect(x + 4, y + 4, 5, 5);

      // AE2 / ME-network connected badge (cyan when standby, yellow when actively crafting, dot if pattern-locked)
      if (n.cpu && tileSize >= 32) {
        const aeActive = n.activeIdx >= 0;
        const aeCol = aeActive ? accentCol : '#22d3ee';
        const ax = x + 3, ay = y + 12;
        ctx.fillStyle = '#141517';
        ctx.fillRect(ax, ay, m.kind === 'multi' ? 22 : 16, 10);
        ctx.strokeStyle = aeCol;
        ctx.lineWidth = 1;
        ctx.strokeRect(ax + 0.5, ay + 0.5, (m.kind === 'multi' ? 22 : 16) - 1, 9);
        ctx.fillStyle = aeCol;
        ctx.font = '900 7px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(n.plock ? 'ME*' : 'ME', ax + (m.kind === 'multi' ? 11 : 8), ay + 7.5);
      }

      // Wallshare indicator (top-right: crisp micro dot on small 1x1, full WS chip on multiblocks/large tiles)
      if (n.ws && tileSize >= 32) {
        if (m.kind === 'multi' || tileSize >= 50) {
          ctx.fillStyle = '#141517';
          ctx.fillRect(x + wPx - 19, y + 3, 16, 10);
          ctx.fillStyle = accentCol;
          ctx.font = '800 7px ui-monospace, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('WS', x + wPx - 11, y + 10.5);
        } else {
          ctx.fillStyle = '#141517';
          ctx.fillRect(x + wPx - 8, y + 3, 5, 5);
          ctx.fillStyle = accentCol;
          ctx.fillRect(x + wPx - 7, y + 4, 3, 3);
        }
      }

      // Compact voltage / stack badge
      // For multiblocks: place on top row right of LED so the full bottom edge is reserved for the machine name!
      if (tileSize >= 36) {
        const badge = (n.stack > 1 ? `x${n.stack} ` : '') + tObj.code;
        ctx.font = '800 8.5px ui-monospace, Menlo, monospace';
        const tw = ctx.measureText(badge).width + 6;
        if (m.kind === 'multi') {
          ctx.fillStyle = 'rgba(20, 21, 23, 0.88)';
          ctx.fillRect(x + 12, y + 3, tw, 11);
          ctx.fillStyle = tObj.color;
          ctx.textAlign = 'left';
          ctx.fillText(badge, x + 15, y + 11.5);
        } else {
          ctx.fillStyle = 'rgba(20, 21, 23, 0.88)';
          ctx.fillRect(x + wPx - tw - 2, y + hPx - 15, tw, 11);
          ctx.fillStyle = tObj.color;
          ctx.textAlign = 'right';
          ctx.fillText(badge, x + wPx - 5, y + hPx - 6.5);
        }
      }

      // Crisp bottom cycle progress hairline
      if (active && n.cps > 0) {
        ctx.fillStyle = 'rgba(20, 21, 23, 0.52)';
        ctx.fillRect(x + 3, y + hPx - 3, wPx - 6, 2);
        ctx.fillStyle = st.isLight ? accentCol : ledCol;
        ctx.fillRect(x + 3, y + hPx - 3, (wPx - 6) * Math.min(1, n.prog), 2);
      }

      // Full-width localized multiblock name tag (bottom-left, plenty of room for 4-6 CJK chars)
      if (m.kind === 'multi' && tileSize >= 36) {
        const maxTagW = wPx - 6;
        ctx.font = '700 9.5px "HarmonyOS Sans SC", "PingFang SC", system-ui, sans-serif';
        ctx.textAlign = 'left';
        let lbl = shortMultiLabel(m.name);
        while (lbl.length > 1 && ctx.measureText(lbl).width + 6 > maxTagW) {
          lbl = lbl.slice(0, -1);
        }
        const lw = Math.min(maxTagW, ctx.measureText(lbl).width + 6);
        ctx.fillStyle = 'rgba(20, 21, 23, 0.88)';
        ctx.fillRect(x + 2, y + hPx - 16, lw, 12.5);
        ctx.fillStyle = '#ecece6';
        ctx.fillText(lbl, x + 5, y + hPx - 6.5);
      }

      // Active recipe output badge (so crowded lines are immediately distinguishable)
      if (n.activeIdx >= 0 && tileSize >= 34) {
        const rec = st.catalog.recipes[n.activeIdx];
        if (rec) {
          const outKeys = rec.out ? Object.keys(rec.out) : [];
          let iconItem = null;
          if (outKeys.length > 0) {
            const pref = (rec.steam < 0 && rec.out.steam) ? 'steam' : outKeys[0];
            iconItem = st.catalog.itemById[pref] || null;
          }
          const isMulti = m.kind === 'multi';
          const boxSz = isMulti ? (tileSize >= 46 ? 22 : 19) : 15;
          const bx = x + wPx - boxSz - 2;
          const by = isMulti ? y + 16 : y + 10;
          ctx.fillStyle = 'rgba(20, 21, 23, 0.86)';
          ctx.fillRect(bx, by, boxSz, boxSz);
          ctx.strokeStyle = 'rgba(236, 224, 0, 0.55)';
          ctx.lineWidth = 1;
          ctx.strokeRect(bx + 0.5, by + 0.5, boxSz - 1, boxSz - 1);
          if (iconItem) {
            GTSprites.drawItemIcon(ctx, iconItem, bx + 1, by + 1, boxSz - 2);
          } else if (rec.eu < 0) {
            ctx.fillStyle = accentCol;
            ctx.beginPath();
            const cx = bx + boxSz * 0.5, cy = by + boxSz * 0.5, r = boxSz * 0.34;
            ctx.moveTo(cx + r * 0.15, cy - r);
            ctx.lineTo(cx - r * 0.8, cy + r * 0.15);
            ctx.lineTo(cx - r * 0.05, cy + r * 0.15);
            ctx.lineTo(cx - r * 0.25, cy + r);
            ctx.lineTo(cx + r * 0.8, cy - r * 0.15);
            ctx.lineTo(cx + r * 0.05, cy - r * 0.15);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }

    // Adjacent machines hide most of the line. Keep the direction visible at the input edge.
    for (const [x,y,angle,color] of arrows) {
      ctx.save();
      ctx.translate(x,y); ctx.rotate(angle);
      ctx.beginPath(); ctx.moveTo(4,0); ctx.lineTo(-3,-4); ctx.lineTo(-3,4); ctx.closePath();
      ctx.lineWidth=2; ctx.strokeStyle=st.isLight?'#fff':'#111'; ctx.stroke();
      ctx.fillStyle=color; ctx.fill(); ctx.restore();
    }

    // Named regions (shapez-style) overlay + jump flash highlight
    for (const r of regions) {
      if (r.z !== st.zone) continue;
      const rx = camX + r.x * tileSize, ry = camY + r.y * tileSize;
      const rw = r.w * tileSize, rh = r.h * tileSize;
      const isFlash = flashRegion && flashRegion.until > nowMs && flashRegion.z === r.z && flashRegion.x === r.x && flashRegion.y === r.y;
      ctx.save();
      ctx.strokeStyle = isFlash ? '#ffea00' : (r.color || '#ffea00');
      ctx.globalAlpha = isFlash ? 0.95 : 0.45;
      ctx.lineWidth = isFlash ? 2.8 : 1.4;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      if (isFlash) { ctx.fillStyle = 'rgba(255, 234, 0, 0.14)'; ctx.fillRect(rx, ry, rw, rh); }
      ctx.setLineDash([]);
      ctx.globalAlpha = isFlash ? 1 : 0.85;
      ctx.font = '800 10px "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif';
      const lw = ctx.measureText(r.name).width + 8;
      ctx.fillStyle = 'rgba(20, 21, 23, 0.85)';
      ctx.fillRect(rx + 2, ry + 2, lw, 14);
      ctx.fillStyle = '#ffea00';
      ctx.textAlign = 'left';
      ctx.fillText(r.name, rx + 6, ry + 12.5);
      ctx.restore();
    }

    // Box selection highlights on selected machines
    if (selectedIds.size > 0) {
      for (const n of zoneNodes) {
        if (!selectedIds.has(n.id)) continue;
        const m = st.catalog.machines[n.mIdx];
        const sx = camX + n.x * tileSize, sy = camY + n.y * tileSize;
        const sw = m.w * tileSize, sh = m.h * tileSize;
        ctx.fillStyle = 'rgba(255, 234, 0, 0.16)';
        ctx.fillRect(sx, sy, sw, sh);
        drawCornerBrackets(ctx, sx + 1, sy + 1, sw - 2, sh - 2, 9, '#ffea00', 2.4);
      }
    }

    // Live drag box-select marquee
    if (boxDragRect) {
      const bx = Math.min(boxDragRect.x1, boxDragRect.x2);
      const by = Math.min(boxDragRect.y1, boxDragRect.y2);
      const bw = Math.abs(boxDragRect.x2 - boxDragRect.x1);
      const bh = Math.abs(boxDragRect.y2 - boxDragRect.y1);
      ctx.save();
      ctx.fillStyle = boxSelectMode === 'sub' ? 'rgba(239, 83, 80, 0.16)' : 'rgba(255, 234, 0, 0.16)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = boxSelectMode === 'sub' ? '#ef5350' : '#ffea00';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh);
      ctx.restore();
    }

    // Placement preview: lock tightly to st.preview once user clicks; only follow mouse before selection
    if (st.brushMachineId || st.movingNodeId) {
      const gm = getActiveGhostMachine(st);
      const primary = st.preview || hoverTile;
      if (gm && primary && primary.tx >= 0 && primary.ty >= 0 && primary.tx < dim && primary.ty < dim) {
        const valid = canPlaceAt(st, primary.tx, primary.ty, gm);
        const gx = camX + primary.tx * tileSize;
        const gy = camY + primary.ty * tileSize;
        const gw = gm.w * tileSize, gh = gm.h * tileSize;
        const locked = !!st.preview;
        ctx.fillStyle = valid
          ? (locked ? 'rgba(50, 195, 122, 0.30)' : 'rgba(50, 195, 122, 0.20)')
          : (locked ? 'rgba(239, 83, 80, 0.32)' : 'rgba(239, 83, 80, 0.22)');
        ctx.fillRect(gx, gy, gw, gh);
        if (!valid) {
          ctx.strokeStyle = 'rgba(239, 83, 80, 0.78)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(gx + 3, gy + 3); ctx.lineTo(gx + gw - 3, gy + gh - 3);
          ctx.moveTo(gx + gw - 3, gy + 3); ctx.lineTo(gx + 3, gy + gh - 3);
          ctx.stroke();
        }
        const bCol = valid ? (st.isLight ? '#197843' : '#32c37a') : (st.isLight ? '#b8242a' : '#ef5350');
        if (locked) {
          ctx.strokeStyle = bCol;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(gx + 0.5, gy + 0.5, gw - 1, gh - 1);
        }
        drawCornerBrackets(ctx, gx + 1, gy + 1, gw - 2, gh - 2, 10, bCol, locked ? 2.6 : 2.0);
        if (locked && tileSize >= 32) {
          const tag = valid ? '已选' : '冲突';
          ctx.font = '800 9px "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif';
          const tw = ctx.measureText(tag).width + 8;
          ctx.fillStyle = bCol;
          ctx.fillRect(gx + 2, gy + 2, tw, 14);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'left';
          ctx.fillText(tag, gx + 6, gy + 12);
        }
      }
      // Subtle dashed neutral outline only to indicate another tile can be clicked to re-select
      if (st.preview && hoverTile &&
          (hoverTile.tx !== st.preview.tx || hoverTile.ty !== st.preview.ty) &&
          hoverTile.tx >= 0 && hoverTile.ty >= 0 && hoverTile.tx < dim && hoverTile.ty < dim) {
        const hx = camX + hoverTile.tx * tileSize;
        const hy = camY + hoverTile.ty * tileSize;
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = st.isLight ? 'rgba(20, 21, 23, 0.32)' : 'rgba(236, 236, 230, 0.32)';
        ctx.lineWidth = 1;
        ctx.strokeRect(hx + 0.5, hy + 0.5, tileSize - 1, tileSize - 1);
        ctx.restore();
      }
    } else if (hoverTile &&
               hoverTile.tx >= 0 && hoverTile.ty >= 0 && hoverTile.tx < dim && hoverTile.ty < dim) {
      const hx = camX + hoverTile.tx * tileSize;
      const hy = camY + hoverTile.ty * tileSize;
      ctx.strokeStyle = st.isLight ? 'rgba(20, 21, 23, 0.26)' : 'rgba(232, 220, 0, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(hx + 0.5, hy + 0.5, tileSize - 1, tileSize - 1);
    }
  }

  function drawFlowLines(ctx, zoneNodes, catalog, timeSec, flowCol, isLight, arrows) {
    const prodMap = new Map();
    for (let i = 0; i < zoneNodes.length; i++) {
      const n = zoneNodes[i];
      if (n.activeIdx < 0 || !n.en || n.cps <= 0) continue;
      const r = catalog.recipes[n.activeIdx];
      for (const outId of Object.keys(r.out)) {
        if (!prodMap.has(outId)) prodMap.set(outId, []);
        prodMap.get(outId).push(n);
      }
    }
    let drawn = 0;
    for (let i = 0; i < zoneNodes.length && drawn < 48; i++) {
      const dst = zoneNodes[i];
      if (dst.activeIdx < 0 || !dst.en || (dst.cps <= 0 && dst.status !== 2 && dst.status !== 4)) continue;
      const r = catalog.recipes[dst.activeIdx];
      const dm = catalog.machines[dst.mIdx];
      const x2 = camX + (dst.x + dm.w * 0.5) * tileSize;
      const y2 = camY + (dst.y + dm.h * 0.5) * tileSize;

      const inputs = new Set(Object.keys(r.in));
      if (dst.vTier < 2 && r.steam > 0) inputs.add('steam');
      const linked = new Set();
      const ordered = [...inputs].sort((a,b)=>Number(catalog.itemById[b].idx===dst.bItem)-Number(catalog.itemById[a].idx===dst.bItem));
      for (const inId of ordered) {
        if (drawn >= 48) break;
        const sources = prodMap.get(inId);
        if (!sources) continue;
        let src = null, distance = Infinity;
        for (const candidate of sources) {
          if (candidate.id === dst.id) continue;
          const d = Math.abs(candidate.x - dst.x) + Math.abs(candidate.y - dst.y);
          if (d < distance) { distance = d; src = candidate; }
        }
        if (!src || linked.has(src.id)) continue;
        linked.add(src.id);
        const sm = catalog.machines[src.mIdx];
        const x1 = camX + (src.x + sm.w * 0.5) * tileSize;
        const y1 = camY + (src.y + sm.h * 0.5) * tileSize;
        const item = catalog.itemById[inId];
        const jammed = dst.status === 2 && dst.bItem === item.idx;
        const col = jammed ? (isLight ? 'rgba(184,36,42,0.78)' : 'rgba(239,83,80,0.78)') : flowCol;

        const fromSide = Math.abs(y2-y1) < dm.h*tileSize/2;
        const dx = fromSide ? Math.sign(x2-x1) : 0;
        const dy = fromSide ? 0 : Math.sign(y2-y1);
        arrows.push([x2-dx*dm.w*tileSize/2,fromSide?y1:y2-dy*dm.h*tileSize/2,Math.atan2(dy,dx),col]);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = col;
        ctx.globalAlpha = jammed ? 0.9 : 0.45;
        ctx.lineWidth = jammed ? 2 : 1.5;
        ctx.stroke();

        // Crisp square moving signal packet
        if (!jammed && dst.cps > 0) {
          const seg1 = Math.abs(x2 - x1);
          const seg2 = Math.abs(y2 - y1);
          const total = seg1 + seg2;
          if (total > 8) {
            const d = (timeSec * 32 + drawn * 17) % total;
            let px, py;
            if (d <= seg1) {
              px = x1 + Math.sign(x2 - x1) * d;
              py = y1;
            } else {
              px = x2;
              py = y1 + Math.sign(y2 - y1) * (d - seg1);
            }
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = col;
            ctx.fillRect(px - 2, py - 2, 4, 4);
          }
        }
        ctx.restore();
        drawn++;
      }
    }
  }

  return { init, resize, centerView, focusNode, focusRect, jumpToTile, getViewport, zoomBy, setShowFlows, getShowFlows, setLowPerf, getLowPerf, setBoxSelectMode, getBoxSelectMode, getSelectedIds, setSelectedIds, clearSelection, getLastSelectRect, setRegions, draw };
})();
