
const ENEMY_CHR_FLIP_H = 0x40;  // SPR_FLIP_H in metasprite_engine.s
const ENEMY_CHR_FLIP_V = 0x80;  // SPR_FLIP_V
const ENEMY_CHR_CELL_BYTES = 32;

function enemyChrCellName(cell) {
  return "$" + (cell * 2).toString(16).toUpperCase().padStart(3, "0");
}

function enemyChrCells(sheet, exactOnly = new Set()) {
  const rev = new Uint8Array(256);
  for (let b = 0; b < 256; b++) {
    let r = 0;
    for (let i = 0; i < 8; i++) if (b & (1 << i)) r |= 0x80 >> i;
    rev[b] = r;
  }
  const flipH = c => c.map(b => rev[b]);
  const flipV = c => {
    const out = new Uint8Array(ENEMY_CHR_CELL_BYTES);
    for (let t = 0; t < 2; t++) {
      for (let p = 0; p < 2; p++) {
        for (let r = 0; r < 8; r++) out[(1 - t) * 16 + p * 8 + (7 - r)] = c[t * 16 + p * 8 + r];
      }
    }
    return out;
  };
  const key = c => String.fromCharCode(...c);

  const count = sheet.length / ENEMY_CHR_CELL_BYTES;
  const canon = new Array(count), flip = new Array(count);
  const seen = new Map();
  for (let k = 0; k < count; k++) {
    const c = sheet.slice(k * ENEMY_CHR_CELL_BYTES, (k + 1) * ENEMY_CHR_CELL_BYTES);
    const h = flipH(c);
    const variants = [[0, c], [ENEMY_CHR_FLIP_H, h], [ENEMY_CHR_FLIP_V, flipV(c)],
      [ENEMY_CHR_FLIP_H | ENEMY_CHR_FLIP_V, flipV(h)]];
    const hit = variants.find(([f, v]) => (f === 0 || !exactOnly.has(k)) && seen.has(key(v)));
    if (hit) {
      canon[k] = seen.get(key(hit[1]));
      flip[k] = hit[0];
    } else {
      seen.set(key(c), k);
      canon[k] = k;
      flip[k] = 0;
    }
  }
  return { canon, flip };
}

function enemyChrPhaseCells(phase, canon) {
  const set = new Set();
  for (const cells of Object.values(phase.objects)) for (const c of cells) set.add(canon[c]);
  return set;
}

function enemyChrCheckCapacity(needSets, capacity) {
  for (const n of needSets) {
    if (n.cells.size <= capacity) continue;
    const list = Object.entries(n.objects)
      .map(([obj, cells]) => [obj, cells.size])
      .sort((a, b) => b[1] - a[1])
      .map(([obj, size]) => `${obj} (${size})`);
    throw new Error(`Enemy CHR: area "${n.name}" needs ${n.cells.size} cells but only ${capacity} fit. ` +
      `Objects by cell count: ${list.join(", ")}`);
  }
}

// DSatur graph coloring algorithm. We are searching for a good packing of metasprites into
// the CHR windows such that we don't have overlapping tiles in an area.
function enemyChrAssignSlots(needSets, pinned, upperOnly, capacity) {
  const adj = new Map();
  const node = c => { if (!adj.has(c)) adj.set(c, new Set()); return adj.get(c); };
  for (const c of pinned.keys()) node(c);
  for (const n of needSets) {
    for (const a of n.cells) {
      const s = node(a);
      for (const b of n.cells) if (a !== b) s.add(b);
    }
  }

  const slotOf = new Map();
  const used = new Array(capacity).fill(0);
  const place = (c, slot) => { slotOf.set(c, slot); used[slot]++; };
  for (const [c, slot] of [...pinned].sort((a, b) => a[0] - b[0])) {
    const clash = [...adj.get(c)].find(o => slotOf.get(o) === slot);
    if (clash !== undefined) {
      throw new Error(`CHR conflict. Cells ${enemyChrCellName(clash)} and ${enemyChrCellName(c)} are ` +
        `both on slot ${slot} but an area needs them together`);
    }
    place(c, slot);
  }

  const failed = [];
  const pending = new Set([...adj.keys()].filter(c => !slotOf.has(c)));
  const taken = c => new Set([...adj.get(c)].filter(o => slotOf.has(o)).map(o => slotOf.get(o)));
  while (pending.size) {
    let best, bestSat = -1, bestDeg = -1;
    for (const c of pending) {
      const sat = taken(c).size, deg = adj.get(c).size;
      if (sat > bestSat || (sat === bestSat && (deg > bestDeg || (deg === bestDeg && c < best)))) {
        best = c; bestSat = sat; bestDeg = deg;
      }
    }
    pending.delete(best);
    const blocked = taken(best);
    let slot = -1;
    // Least-used first so cells that never meet spread out while there is room, which is what lets
    // different areas' pages line up and merge.
    for (let s = upperOnly.has(best) ? capacity / 2 : 0; s < capacity; s++) {
      if (!blocked.has(s) && (slot < 0 || used[s] < used[slot])) slot = s;
    }
    if (slot < 0) failed.push(best);
    else place(best, slot);
  }

  if (failed.length) {
    const lines = failed.sort((a, b) => a - b).map(c => {
      const areas = needSets.filter(n => n.cells.has(c)).map(n => n.name);
      return `${enemyChrCellName(c)} (${[...new Set(areas)].join(", ")})`;
    });
    throw new Error(`CHR Conflict. Could not fit enemy CHR into ${capacity} slots: ${lines.join("; ")}`);
  }
  return slotOf;
}

// Search for areas that are compatible and combine the CHR for them.
function enemyChrMergePages(maps) {
  const fill = m => m.filter(c => c !== null).length;
  const order = maps.map((m, i) => i).sort((a, b) => fill(maps[b]) - fill(maps[a]) || a - b);
  const pages = [], index = new Array(maps.length);
  for (const i of order) {
    const m = maps[i];
    let best = -1, bestOverlap = -1;
    pages.forEach((p, pi) => {
      let overlap = 0;
      for (let s = 0; s < m.length; s++) {
        if (m[s] === null || p[s] === null) continue;
        if (m[s] !== p[s]) return;
        overlap++;
      }
      if (overlap > bestOverlap) { best = pi; bestOverlap = overlap; }
    });
    if (best < 0) { best = pages.length; pages.push(new Array(m.length).fill(null)); }
    m.forEach((c, s) => { if (c !== null) pages[best][s] = c; });
    index[i] = best;
  }
  return { pages, index };
}

function enemyChrPageBytes(page, sheet) {
  const out = new Uint8Array(page.cells.length * ENEMY_CHR_CELL_BYTES);
  page.cells.forEach((c, s) => {
    if (c !== null) out.set(sheet.subarray(c * ENEMY_CHR_CELL_BYTES, (c + 1) * ENEMY_CHR_CELL_BYTES),
      s * ENEMY_CHR_CELL_BYTES);
  });
  return out;
}

function enemyChrReport(pages, areaPages, areaCounts) {
  const lines = [`Enemy CHR: ${pages.length} pages`, ""];
  pages.forEach((p, i) => {
    const used = p.cells.filter(c => c !== null).length;
    lines.push(`page ${i} ${p.half}: ${used}/${p.cells.length} ` +
      p.cells.map(c => c === null ? "----" : enemyChrCellName(c)).join(" "));
  });
  lines.push("");
  areaPages.forEach((a, i) => {
    const end = a.end === null ? "" : ` end ${a.end}`;
    lines.push(`${a.name}: lower ${a.lower} upper ${a.upper}${end}, ${areaCounts[i].join(" / ")} cells`);
  });
  return lines.join("\n") + "\n";
}

function enemyChrPack({ sheet, needs, pinned = {}, capacity = 64 }) {
  const half = capacity / 2;
  const cells = enemyChrCells(sheet, new Set(Object.keys(pinned).map(Number)));
  const { canon } = cells;

  const needSets = [];
  const upperOnly = new Set();
  const phaseSets = needs.map(n => n.phases.map((ph, pi) => {
    const set = enemyChrPhaseCells(ph, canon);
    const objects = {};
    for (const [obj, list] of Object.entries(ph.objects)) objects[obj] = new Set(list.map(c => canon[c]));
    needSets.push({ name: pi ? `${n.name} (castle end)` : n.name, cells: set, objects });
    return set;
  }));
  phaseSets.forEach(([p, q]) => { if (q) for (const c of q) if (!p.has(c)) upperOnly.add(c); });
  enemyChrCheckCapacity(needSets, capacity);

  const pinnedCanon = new Map();
  for (const [cell, slot] of Object.entries(pinned)) {
    const c = canon[+cell];
    if (pinnedCanon.has(c) && pinnedCanon.get(c) !== slot) {
      throw new Error(`CHR conflict: cell ${enemyChrCellName(+cell)} is in multiple slots: ` +
        `${pinnedCanon.get(c)} and ${slot} (same art)`);
    }
    pinnedCanon.set(c, slot);
  }
  const slotOf = enemyChrAssignSlots(needSets, pinnedCanon, upperOnly, capacity);

  const toMap = (set, base) => {
    const m = new Array(half).fill(null);
    for (const c of set) {
      const s = slotOf.get(c) - base;
      if (s >= 0 && s < half) m[s] = c;
    }
    return m;
  };
  const lowerMaps = [], upperMaps = [], upperOwner = [];
  phaseSets.forEach(([p, q], i) => {
    lowerMaps.push(toMap(q ? new Set([...p, ...q]) : p, 0));
    upperMaps.push(toMap(p, half));
    upperOwner.push([i, "upper"]);
    if (q) { upperMaps.push(toMap(q, half)); upperOwner.push([i, "end"]); }
  });
  const lower = enemyChrMergePages(lowerMaps);
  const upper = enemyChrMergePages(upperMaps);
  const pages = [
    ...lower.pages.map(c => ({ half: "lower", cells: c })),
    ...upper.pages.map(c => ({ half: "upper", cells: c })),
  ];
  const areaPages = needs.map((n, i) => ({ name: n.name, lower: lower.index[i], upper: null, end: null }));
  upperOwner.forEach(([i, field], m) => { areaPages[i][field] = lower.pages.length + upper.index[m]; });

  const slotOfCell = canon.map((c, k) => slotOf.has(c) ? { slot: slotOf.get(c), flip: cells.flip[k] } : null);
  for (const k of Object.keys(pinned)) {
    if (slotOfCell[k].flip !== 0) throw new Error(`Enemy CHR: pinned cell ${enemyChrCellName(+k)} got a flip`);
  }
  const report = enemyChrReport(pages, areaPages, phaseSets.map(sets => sets.map(s => s.size)));
  return { cells, slotOfCell, pages, areaPages, report };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ENEMY_CHR_FLIP_H, ENEMY_CHR_FLIP_V,
    enemyChrCells, enemyChrCheckCapacity, enemyChrAssignSlots, enemyChrMergePages, enemyChrPageBytes,
    enemyChrReport, enemyChrPack,
  };
}
