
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

function enemyChrVanillaIndex(ptrs) {
  const counts = [0, 0, 0, 0];
  for (const p of ptrs) counts[(p >> 5) & 3] = Math.max(counts[(p >> 5) & 3], (p & 0x1f) + 1);
  const base = counts.map((_, t) => counts.slice(0, t).reduce((x, y) => x + y, 0));
  return { base, index: ptrs.map(p => base[(p >> 5) & 3] + (p & 0x1f)), count: base[3] + counts[3] };
}

// Vanilla area objects that create an object (ids from project_settings.json objects)
const ENEMY_CHR_VANILLA_ENTITY_OBJECTS = { cannon: 0x33, piranha_plant: 0x0d, jumpspring: 0x32 };
const ENEMY_CHR_VANILLA_FRENZY_OBJECTS = { fly_cheep_cheep: 0x14, bullet_bill_or_cheep_cheep: 0x17, stop: 0x18 };
const ENEMY_CHR_VANILLA_FEATURES = { flagpole: "flagpole", star_flag: "flagpole", axe: "bowser_end" };
const ENEMY_CHR_VANILLA_GROUP = { goomba: 0x06, green_koopa: 0x00 };
// A Spiny ($12) in the enemy data starts LakituAndSpinyHandler, which creates a Lakitu (object.s)
const ENEMY_CHR_VANILLA_SPINY = 0x12, ENEMY_CHR_VANILLA_LAKITU = 0x11;
// ldtkEnemyUid in ldtk_gen.js: an enemy entity's defUid is this plus the object id
const ENEMY_CHR_LDTK_ENEMY_UID = 1000300;

// mapping of name -> cells of every metasprite with sprites. 
// cellOf(sprite) gives a sheet cell, or null for sprites outside the enemy window
function enemyChrMetaspriteCells(metasprites, cellOf) {
  const out = new Map();
  for (const m of metasprites) {
    if (!m.sprites) continue;
    const cells = m.sprites.map(cellOf).filter(c => c !== null);
    out.set(m.name, [...new Set(cells)].sort((a, b) => a - b));
  }
  return out;
}

// name -> Set of the object names it can bring on screen, itself included.
//checks flags spawns and demote_to
function enemyChrSpawnClosure(objects) {
  const byName = new Map(objects.map(o => [o.name, o]));
  const direct = o => [...(o.spawns ?? []), ...(o.demote_to !== undefined ? [o.demote_to] : [])];
  for (const o of objects) {
    for (const s of direct(o)) {
      if (!byName.has(s)) throw new Error(`project_settings.json objects ${o.name}: spawns unknown object ${JSON.stringify(s)}`);
    }
  }
  const out = new Map();
  for (const o of objects) {
    const seen = new Set([o.name]);
    const todo = [o];
    while (todo.length) {
      for (const s of direct(todo.pop())) if (!seen.has(s)) { seen.add(s); todo.push(byName.get(s)); }
    }
    out.set(o.name, seen);
  }
  return out;
}

// maps name -> Set of cells from each object's metasprite names
function enemyChrObjectCells(objectFrames, metaspriteCells) {
  const out = new Map();
  for (const [name, frames] of objectFrames) {
    out.set(name, new Set(frames.flatMap(f => metaspriteCells.get(f) ?? [])));
  }
  return out;
}

// find which worlds can reach which subarea
function enemyChrReachWorlds(seeds, edges) {
  const out = new Map();
  seeds.forEach((areas, world) => {
    const todo = [...areas];
    const seen = new Set();
    while (todo.length) {
      const a = todo.pop();
      if (seen.has(a)) continue;
      seen.add(a);
      if (!out.has(a)) out.set(a, new Set());
      out.get(a).add(world);
      for (const e of edges) if (e.from === a && (e.world === null || e.world === world)) todo.push(e.to);
    }
  });
  return out;
}
// build the set of objects in areas from the vanilla decoded level data
function enemyChrVanillaAreaObjects(decoded, nameOfId) {
  const objects = new Set(), features = new Set();
  for (const e of decoded.enemies) {
    if (e.kind === "group") objects.add(ENEMY_CHR_VANILLA_GROUP[e.group.enemy]);
    else objects.add(e.id);
    if (e.kind === "frenzy" && e.id === ENEMY_CHR_VANILLA_SPINY) objects.add(ENEMY_CHR_VANILLA_LAKITU);
  }
  for (const e of decoded.entities) {
    if (e.type in ENEMY_CHR_VANILLA_ENTITY_OBJECTS) objects.add(ENEMY_CHR_VANILLA_ENTITY_OBJECTS[e.type]);
    if (e.type === "frenzy") objects.add(ENEMY_CHR_VANILLA_FRENZY_OBJECTS[e.frenzy]);
    if (e.type in ENEMY_CHR_VANILLA_FEATURES) features.add(ENEMY_CHR_VANILLA_FEATURES[e.type]);
    if (e.type === "item_block" && e.vine) features.add("vine_block");
  }
  return { objects: new Set([...objects].map(nameOfId)), features };
}

// built the set of objects in areas from the ldtk level data
function enemyChrLdtkAreas(project, metatileBehavior, nameOfId) {
  const levels = project.worlds?.length ? project.worlds.flatMap(w => w.levels) : project.levels;
  const field = (l, name) => l.fieldInstances.find(f => f.__identifier === name)?.__value;
  const seeds = [], edges = [], info = new Map();
  for (const l of levels) {
    const ents = l.layerInstances.flatMap(li => li.entityInstances ?? []);
    const layer = name => l.layerInstances.find(li => li.__identifier === name);
    // Foreground overrides Landform per cell
    const tiles = new Map();
    for (const name of ["Landform", "Foreground"]) {
      const li = layer(name);
      for (const t of [...(li?.autoLayerTiles ?? []), ...(li?.gridTiles ?? [])]) tiles.set(`${t.px[0]},${t.px[1]}`, t.t);
    }
    const behaviors = new Set([...tiles.values()].map(t => metatileBehavior[t]));
    const objects = new Set(), features = new Set();
    for (const e of ents) {
      if (e.__tags?.includes("enemy")) objects.add(nameOfId(e.defUid - ENEMY_CHR_LDTK_ENEMY_UID));
      const value = name => e.fieldInstances.find(f => f.__identifier === name)?.__value;
      if (e.__identifier === "Frenzy" && value("enable")) objects.add(value("kind"));
      if (e.__identifier === "PipeEntrance" || e.__identifier === "FallExit") {
        const exit = value("exit");
        if (exit) edges.push({ from: l.iid, to: exit.levelIid, world: null });
      }
      // A PipeEntrance on a brick_item block is a vine
      if (e.__identifier === "PipeEntrance" && metatileBehavior[tiles.get(`${e.px[0]},${e.px[1]}`)] === "brick_item") {
        features.add("vine_block");
      }
    }
    if (behaviors.has("flagpole")) features.add("flagpole");
    if (behaviors.has("axe")) features.add("bowser_end");
    const world = field(l, "world");
    if (world >= 1) (seeds[world - 1] ??= []).push(l.iid);
    info.set(l.iid, { name: l.identifier, objects, features });
  }
  const reach = enemyChrReachWorlds(seeds, edges);
  return levels.map(l => {
    const { name, objects, features } = info.get(l.iid);
    const worlds = [...(reach.get(l.iid) ?? [])].sort((a, b) => a - b);
    return { name, worlds: worlds.map(world => ({ world, objects, features })) };
  });
}

function enemyChrAreaNeeds({ areas, objectCells, closure, features, metaspriteCells, end }) {
  const cellsOf = name => {
    if (objectCells.has(name)) return objectCells.get(name);
    if (metaspriteCells.has(name)) return new Set(metaspriteCells.get(name));
    throw new Error(`enemy CHR: ${JSON.stringify(name)} is not an object or metasprite`);
  };
  const expand = names => {
    const out = new Set();
    for (const n of names) {
      if (!closure.has(n)) { out.add(n); continue; }
      for (const s of closure.get(n)) out.add(s);
    }
    return out;
  };
  const add = (phase, names) => {
    for (const n of names) {
      if (!phase.has(n)) phase.set(n, new Set());
      for (const c of cellsOf(n)) phase.get(n).add(c);
    }
  };
  const toPhase = phase => ({
    objects: Object.fromEntries([...phase].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([n, cells]) => [n, [...cells].sort((a, b) => a - b)])),
  });

  return areas.map(area => {
    const p = new Map(), q = new Map();
    let hasEnd = false;
    for (const w of area.worlds) {
      const wf = new Set(w.features);
      const isEnd = wf.has("bowser_end");
      hasEnd ||= isEnd;
      let placed = expand(w.objects);
      if (isEnd)
        placed.delete(end.retainerObject);
      add(p, placed);
      add(p, expand(features.always ?? []));
      for (const f of wf)
        if (f !== "bowser_end")
          add(p, expand(features[f] ?? []));
      if (!isEnd) continue;
      const identity = end.identities[w.world];
      if (identity !== end.boss) {
        add(q, [...placed].filter(n => n !== end.boss));
        add(q, [identity]);
      }
      add(q, [end.retainers[w.world]]);
      add(q, expand(features.always ?? []));
      add(q, expand(features.bowser_end ?? []));
    }
    // drop any objects without cells
    for (const phase of [p, q]) for (const [n, cells] of phase)
      if (!cells.size)
        phase.delete(n);
    const phases = hasEnd ? [toPhase(p), toPhase(q)] : [toPhase(p)];
    return { name: area.name, worlds: area.worlds.map(w => w.world), phases };
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ENEMY_CHR_FLIP_H, ENEMY_CHR_FLIP_V,
    enemyChrCells, enemyChrCheckCapacity, enemyChrAssignSlots, enemyChrMergePages, enemyChrPageBytes,
    enemyChrReport, enemyChrPack, enemyChrVanillaIndex,
    enemyChrMetaspriteCells, enemyChrSpawnClosure, enemyChrObjectCells, enemyChrReachWorlds,
    enemyChrVanillaAreaObjects, enemyChrLdtkAreas, enemyChrAreaNeeds,
  };
}
