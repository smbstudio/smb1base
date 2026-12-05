// Builds LDtk levels from the vanilla level data (vanilla_decode.js). Used by make_template.s to
// seed levels/project.ldtk with the original game.

const VLDTK_PAGE_W = 16 * LDTK_GRID;
const VLDTK_ROWS = 13;
// Area row 0 is at screen y 32, below the status bar
const VLDTK_TOP = 32;
// GameTimerData: setting 0 is no timer
const VLDTK_TIMERS = [0, 400, 300, 200];
const VLDTK_START_X = 40;
// Header BackgroundColorCtrl 4-7, then AreaStyle 1
const VLDTK_PALETTE_VARIANTS = { 4: "night", 5: "snow", 6: "night_snow", 7: "castle" };

// Gap between levels in a world's Free layout
const VLDTK_GAP = 2 * LDTK_GRID;

// Move decoded tiles to the auto layers when the IntGrid can reproduce them exactly.
function vanillaLdtkLandforms(project, ctx) {
  for (const [tileName, autoName] of [["Foreground", LDTK_LANDFORM_LAYER], ["Background", LDTK_BACKGROUND_AUTO_LAYER]]) {
    const def = project.defs.layers.find(l => l.identifier === autoName);
    const rulesByValue = new Map();
    const valuesByTile = new Map();
    for (const set of ctx.landforms.filter(set => set.layer === autoName)) {
      const value = set.id + 1;
      rulesByValue.set(value, def.autoRuleGroups.find(g => g.uid === ldtkGroupUid(set.id)).rules);
      for (const tile of new Set(set.tiles)) {
        if (!valuesByTile.has(tile)) valuesByTile.set(tile, []);
        valuesByTile.get(tile).push(value);
      }
    }
    for (const world of project.worlds) for (const level of world.levels) {
      const tiles = level.layerInstances.find(l => l.__identifier === tileName);
      const auto = level.layerInstances.find(l => l.__identifier === autoName);
      vanillaLdtkPaintLandforms(tiles, auto, valuesByTile, rulesByValue);
    }
  }
}

function vanillaLdtkPaintLandforms(tiles, auto, valuesByTile, rulesByValue) {
  const { __cWid: width, __cHei: height, intGridCsv: grid } = auto;
  const tileByCell = new Map(tiles.gridTiles.map(tile => [tile.d[0], tile]));
  for (let cell = 0; cell < grid.length; cell++) {
    const choices = valuesByTile.get(tileByCell.get(cell)?.t);
    if (!choices) continue;
    // Both pipe sets share shaft tiles. Follow the cap's value down each column.
    const above = grid[cell - width];
    grid[cell] = choices.includes(above) ? above : choices[0];
  }

  const ruleForCell = cell => {
    const x = cell % width, y = Math.floor(cell / width);
    return rulesByValue.get(grid[cell]).find(rule => {
      const radius = rule.size >> 1;
      return rule.pattern.every((expected, i) => {
        if (!expected) return true;
        const nx = x + i % rule.size - radius, ny = y + Math.floor(i / rule.size) - radius;
        const actual = nx < 0 || nx >= width || ny < 0 || ny >= height
          ? rule.outOfBoundsValue : grid[ny * width + nx];
        return expected > 0 ? actual === expected : actual !== -expected;
      });
    });
  };

  // Removing one mismatch may expose a new edge on a neighbor. Recheck until every
  // painted cell agrees with the decoded tiles, then export the matching rule's tile.
  let mismatches;
  do {
    mismatches = [];
    for (const [cell, tile] of tileByCell) {
      if (grid[cell] && ruleForCell(cell)?.tileRectsIds[0][0] !== tile.t) mismatches.push(cell);
    }
    for (const cell of mismatches) grid[cell] = 0;
  } while (mismatches.length);

  tiles.gridTiles = tiles.gridTiles.filter(tile => {
    const cell = tile.d[0];
    if (!grid[cell]) return true;
    auto.autoLayerTiles.push({ ...tile, d: [ruleForCell(cell).uid, cell] });
    return false;
  });
  if (auto.autoLayerTiles.length) {
    auto.__tilesetDefUid = tiles.__tilesetDefUid;
    auto.__tilesetRelPath = tiles.__tilesetRelPath;
    auto.overrideTilesetUid = tiles.overrideTilesetUid;
  }
}

// Returns one LDtk world per game world. Each holds that world's levels, and below each level the
// sub areas (bonus rooms, intro areas, clouds) first reached from it.
// project: a project with the generated definitions applied; ctx: from ldtkBuildContext
function vanillaLdtkWorlds(lib, project, ctx) {
  const defs = project.defs;
  const layerDefs = defs.layers;
  const entDef = name => {
    const d = defs.entities.find(e => e.identifier === name);
    if (!d) throw new Error(`vanilla_ldtk: no entity definition ${name}`);
    return d;
  };
  let nextIid = 1;
  const iid = () => `00000000-0000-4000-a000-${String(nextIid++).padStart(12, "0")}`;
  const worldIid = world => `00000000-0000-4000-b000-${String(world + 1).padStart(12, "0")}`;
  const entitiesByUid = new Map(defs.entities.map(def => [def.uid, def]));
  const enemyById = new Map(ctx.placeableEnemies.map(e => [e.value, entitiesByUid.get(ldtkEnemyUid(e.value))]));
  const enemyByName = name => {
    const e = ctx.placeableEnemies.find(e => e.name === name);
    if (!e) throw new Error(`vanilla_ldtk: ${name} is not a placeable enemy`);
    return entitiesByUid.get(ldtkEnemyUid(e.value));
  };
  const enemyEnumById = id => {
    const e = ctx.enemies.find(e => e.value === id);
    if (!e) throw new Error(`vanilla_ldtk: enemy id ${id} is not in project_settings.json`);
    return e.name;
  };

  // Phase 1: which levels exist
  const levels = new Map();
  let subId = 0;
  // owner: the main level whose row the sub area is drawn under
  const addLevel = (area, world, main, owner) => {
    const key = `${area}_${world}`;
    if (levels.has(key)) return levels.get(key);
    const decoded = vanillaDecodeArea(lib, area, { world });
    const l = {
      key, area, world, decoded,
      ldtkWorld: main ? world + 1 : 0, ldtkLevel: main ? main.level : ++subId,
      identifier: main ? `W${world + 1}_${main.level}` : `Sub_${area.toString(16).padStart(2, "0")}_W${world + 1}`,
      iid: iid(), uid: 0, owner: main ? null : owner, halfwayPage: main ? main.halfwayPage : 0, start: !!main,
      layers: layerDefs.map(def => ({ def, iid: iid(), tiles: [], entities: [] })),
      // A sub area keeps the AreaNumber of the level that leads to it
      areaNumber: main ? main.areaNumber : owner.areaNumber,
    };
    levels.set(key, l);
    return l;
  };
  const vl = vanillaLevels(lib);
  vl.forEach((e, i) => {
    const prev = vl[i - 1];
    const afterIntro = prev && prev.world === e.world && prev.intro;
    const l = addLevel(e.area, e.world, afterIntro ? null : e, afterIntro && levels.get(`${prev.area}_${prev.world}`));
    if (afterIntro) Object.assign(l, { halfwayPage: e.halfwayPage, areaNumber: e.areaNumber });
  });
  // Map iteration visits levels added during the loop, so this follows links transitively
  for (const l of levels.values()) {
    for (const link of l.decoded.links) if (link.world === l.world) addLevel(link.area, l.world, null, l.owner ?? l);
  }
  const all = [...levels.values()];
  all.forEach((l, i) => { l.uid = 3000 + i; });
  const mainLevel = (world, level) => all.find(l => l.ldtkWorld === world + 1 && l.ldtkLevel === level);

  // Phase 2: content
  const layer = (l, name) => l.layers.find(x => x.def.identifier === name);
  const fieldInstance = (def, name, value) => {
    const f = def.fieldDefs.find(f => f.identifier === name);
    if (!f) throw new Error(`vanilla_ldtk: ${def.identifier} has no field ${name}`);
    let real = [];
    if (value !== null && value !== undefined) {
      if (f.__type === "EntityRef") real = [{ id: "V_String", params: [value.entityIid] }];
      else if (f.__type === "Bool") real = [{ id: "V_Bool", params: [value] }];
      else if (f.__type === "Int") real = [{ id: "V_Int", params: [value] }];
      else real = [{ id: "V_String", params: [value] }];
    }
    return { __identifier: name, __type: f.__type, __value: value ?? null, __tile: null, defUid: f.uid, realEditorValues: real };
  };
  // x, y: top left of the box in level pixels
  const place = (l, layerName, def, x, y, w, h, fields = {}) => {
    const px = [Math.round(x + def.pivotX * w), Math.round(y + def.pivotY * h)];
    const e = {
      __identifier: def.identifier, __grid: [Math.floor(px[0] / LDTK_GRID), Math.floor(px[1] / LDTK_GRID)],
      __pivot: [def.pivotX, def.pivotY], __tags: def.tags, __tile: def.tileRect ?? null, __smartColor: def.color,
      iid: iid(), width: w, height: h, defUid: def.uid, px,
      fieldInstances: def.fieldDefs.map(f => fieldInstance(def, f.identifier, fields[f.identifier] ?? defaultOf(f))),
    };
    layer(l, layerName).entities.push(e);
    return { entityIid: e.iid, layerIid: layer(l, layerName).iid, levelIid: l.iid, worldIid: worldIid(l.world) };
  };
  const defaultOf = f => f.defaultOverride ? f.defaultOverride.params[0] : null;
  const gridY = screenY => Math.max(0, Math.min(VLDTK_ROWS - 1, Math.round((screenY - VLDTK_TOP + 8) / LDTK_GRID)));

  const exits = new Map();
  const pipeExit = (l, page, style) => {
    const k = `${l.key}_${page}_${style}`;
    if (!exits.has(k)) {
      const y = l.decoded.header.playerEntranceCtrl;
      exits.set(k, place(l, "Entities", entDef("PipeExit"), page * VLDTK_PAGE_W + VLDTK_START_X,
        gridY(lib.labels.PlayerStarting_Y_Pos?.[y] ?? 0xb0) * LDTK_GRID, LDTK_GRID, LDTK_GRID, { style }));
    }
    return exits.get(k);
  };
  const entrance = (l, col, row, w, h, target, sideways) => {
    place(l, "Entities", entDef("PipeEntrance"), col * LDTK_GRID, row * LDTK_GRID, w, h, { exit: target, sideways });
  };

  for (const l of all) {
    const d = l.decoded;
    for (const [name, grid] of [["Foreground", d.fg], ["Background", d.bg]]) {
      const li = layer(l, name);
      for (let c = 0; c < d.width; c++) for (let r = 0; r < VLDTK_ROWS; r++) {
        const t = grid[c][r];
        if (!t) continue;
        li.tiles.push({ px: [c * LDTK_GRID, r * LDTK_GRID], src: [(t & 15) * LDTK_GRID, (t >> 4) * LDTK_GRID], f: 0, t, d: [c + r * d.width], a: 1 });
      }
    }

    const ctrl = d.header.playerEntranceCtrl;
    const startY = lib.labels.PlayerStarting_Y_Pos ? lib.labels.PlayerStarting_Y_Pos[ctrl] : 0xb0;
    const intro = d.entities.some(e => e.type === "intro_pipe");
    const startStyle = intro ? "autowalk_intro" : startY === 0 ? "fall_in" : "walk";
    if (l.start) {
      place(l, "Entities", entDef("Start"), VLDTK_START_X, gridY(startY) * LDTK_GRID, LDTK_GRID, LDTK_GRID, { style: startStyle });
    }
    // A death past the halfway page restarts there the same way the level starts
    if (l.halfwayPage) {
      place(l, "Entities", entDef("Checkpoint"), l.halfwayPage * VLDTK_PAGE_W, 0, LDTK_GRID, VLDTK_ROWS * LDTK_GRID,
        { style: startStyle });
    }
    // Falling off the bottom of a cloud level returns through the area link for this world
    const cloudLink = d.header.cloudTypeOverride && d.links.find(link => link.world === l.world);
    const fallTarget = cloudLink && levels.get(`${cloudLink.area}_${l.world}`);
    if (fallTarget) {
      place(l, "Entities", entDef("FallExit"), 0, (VLDTK_ROWS - 1) * LDTK_GRID, d.width * LDTK_GRID, LDTK_GRID,
        { exit: pipeExit(fallTarget, cloudLink.entrancePage, "fall_in") });
    }

    const target = dest => {
      const t = levels.get(`${dest.area}_${l.world}`);
      return t && pipeExit(t, dest.entrancePage, "pipe_rise");
    };
    const warp = d.entities.find(e => e.type === "warp_zone");
    const warpPipes = warp ? d.entities.filter(e => e.type === "pipe" && e.enterable && e.col > warp.col && e.col < warp.col + 16) : [];
    for (const e of d.entities) {
      if (e.type === "pipe" && e.enterable && warpPipes.includes(e)) {
        const w = warp.worlds[warpPipes.indexOf(e)];
        // A blank warp number is the minus world; no entrance means the pipe can't be entered
        const t = w && mainLevel(w - 1, 1);
        if (t) entrance(l, e.col, e.row, 2 * LDTK_GRID, LDTK_GRID, pipeExit(t, 0, "walk"), false);
        if (w) place(l, "Entities", entDef("Text"), e.col * LDTK_GRID, 0, 2 * LDTK_GRID, LDTK_GRID,
          { tileX: e.col * 2 + 1, tileY: (e.row - 2) * 2, text: String(w) });
      } else if (e.type === "pipe" && e.enterable && e.destination) {
        const t = target(e.destination);
        if (t) entrance(l, e.col, e.row, 2 * LDTK_GRID, LDTK_GRID, t, false);
      } else if (e.type === "exit_pipe" && e.destination) {
        const t = target(e.destination);
        if (t) entrance(l, e.col, Math.max(0, e.height - 1), LDTK_GRID, 2 * LDTK_GRID, t, true);
      } else if (e.vine && e.destination) {
        const t = target(e.destination);
        if (t) entrance(l, e.col, e.row, LDTK_GRID, LDTK_GRID, t, false);
      } else if (e.type === "intro_pipe") {
        const next = vl.find((v, i) => i > 0 && vl[i - 1].area === l.area && vl[i - 1].world === l.world && vl[i - 1].intro);
        const t = next && levels.get(`${next.area}_${l.world}`);
        if (t) entrance(l, e.col, 9, 2 * LDTK_GRID, 2 * LDTK_GRID, pipeExit(t, 0, "pipe_rise"), true);
      } else if (e.type === "warp_zone") {
        place(l, "Entities", entDef("Text"), e.col * LDTK_GRID, 0, LDTK_GRID, VLDTK_ROWS * LDTK_GRID,
          { tileX: e.col * 2 + 4, tileY: 5, text: "WELCOME TO WARP ZONE!" });
      } else if (e.type === "scroll_lock") {
        place(l, "Entities", entDef("ScrollLock"), e.col * LDTK_GRID, 0, LDTK_GRID, VLDTK_ROWS * LDTK_GRID);
      } else if (e.type === "frenzy") {
        const kind = { fly_cheep_cheep: 0x14, bullet_bill_or_cheep_cheep: 0x17, stop: 0x18 }[e.frenzy];
        place(l, "Entities", entDef("Frenzy"), e.col * LDTK_GRID, 0, LDTK_GRID, VLDTK_ROWS * LDTK_GRID,
          { kind: enemyEnumById(kind), enable: e.frenzy !== "stop" });
      } else if (e.type === "piranha_plant" && !(l.world === 0 && l.areaNumber === 0)) {
        // Spawned by the pipe object in vanilla. VerticalPipe skips it while WorldNumber and AreaNumber are both 0
        place(l, "Enemies", enemyByName("PiranhaPlant"), e.x, e.y + 8 - VLDTK_TOP, LDTK_GRID, LDTK_GRID, { hardMode: false });
      } else if (e.type === "cannon") {
        place(l, "Enemies", enemyByName("BulletBill_CannonVar"), e.col * LDTK_GRID, e.y + 8 - VLDTK_TOP, LDTK_GRID, LDTK_GRID, { hardMode: false });
      } else if (e.type === "whirlpool") {
        place(l, "Entities", entDef("Whirlpool"), e.leftX, 0, e.length, VLDTK_ROWS * LDTK_GRID);
      } else if (e.type === "jumpspring") {
        place(l, "Enemies", enemyByName("JumpspringObject"), e.col * LDTK_GRID, e.y + 8 - VLDTK_TOP, LDTK_GRID, LDTK_GRID, { hardMode: false });
      } else if (e.type === "loop") {
        // pass: 0 for a single check, otherwise the check's place in the world 7 sequence (1-6)
        const pass = e.group === undefined ? 0 : e.group * 3 + e.part + 1;
        place(l, "Entities", entDef("LoopTrigger"), e.col * LDTK_GRID, gridY(e.playerY) * LDTK_GRID, LDTK_GRID, LDTK_GRID,
          { rewind: e.rewindPages * VLDTK_PAGE_W, pass });
      }
    }

    for (const e of d.enemies) {
      const y = e.y + 8 - VLDTK_TOP;
      if (e.kind === "group") {
        const def = enemyById.get(e.group.enemy === "goomba" ? 0x06 : 0x00);
        // HandleGroupEnemies spaces the members 24 px apart
        for (let i = 0; i < e.group.count; i++) {
          place(l, "Enemies", def, e.x + i * 24, e.group.y + 8 - VLDTK_TOP, LDTK_GRID, LDTK_GRID, { hardMode: e.hardModeOnly });
        }
      } else if (e.kind === "frenzy") {
        place(l, "Entities", entDef("Frenzy"), e.x, 0, LDTK_GRID, VLDTK_ROWS * LDTK_GRID,
          { kind: enemyEnumById(e.id), enable: e.frenzy !== "stop" });
      } else if (e.kind === "enemy" && enemyById.has(e.id)) {
        place(l, "Enemies", enemyById.get(e.id), e.x, y, LDTK_GRID, LDTK_GRID, { hardMode: e.hardModeOnly });
      }
    }
  }

  const levelJson = (l, worldX, worldY) => {
    const pxWid = l.decoded.width * LDTK_GRID, pxHei = VLDTK_ROWS * LDTK_GRID;
    const size = { uid: l.uid, pxWid, pxHei };
    const tilesetUid = ldtkTilesetUid(ctx, ctx.areas[l.decoded.type]);
    const levelFields = {
      world: l.ldtkWorld, level: l.ldtkLevel, scrollMode: "h_1way", areaType: ctx.areas[l.decoded.type],
      timer: VLDTK_TIMERS[l.decoded.header.gameTimerSetting],
      music: l.decoded.header.cloudTypeOverride ? "cloud" : ctx.areas[l.decoded.type],
      worldBehavior: "default",
      paletteVariant: VLDTK_PALETTE_VARIANTS[l.decoded.header.backgroundColorCtrl]
        ?? (l.decoded.header.areaStyle === 1 ? "mushroom" : "default"),
      // PlayerEndLevel checks the coins collected in each world's third level (Hidden1UpCoinAmts)
      hidden1UpCoins: l.start && l.ldtkLevel === 3 ? lib.labels.Hidden1UpCoinAmts[l.world] : 0,
    };
    return {
      identifier: l.identifier, iid: l.iid, uid: l.uid, worldX, worldY, worldDepth: 0,
      pxWid, pxHei, __bgColor: "#9290FF", bgColor: null, useAutoIdentifier: false,
      bgRelPath: null, bgPos: null, bgPivotX: 0.5, bgPivotY: 0.5, __smartColor: "#ADB0B8", __bgPos: null,
      externalRelPath: null, __neighbours: [],
      fieldInstances: defs.levelFields.map(f => fieldInstance({ identifier: "level", fieldDefs: defs.levelFields }, f.identifier, levelFields[f.identifier])),
      layerInstances: l.layers.map(({ def, iid: liid, tiles, entities }, n) => {
        const tiled = def.type === "Tiles";
        const hasTileset = def.tilesetDefUid || def.autoTilesetDefUid;
        const ts = tiled ? tilesetUid : hasTileset;
        return ldtkLayerInstance(def, size, liid, {
          __tilesetDefUid: ts || null, __tilesetRelPath: ts ? defs.tilesets.find(t => t.uid === ts).relPath : null,
          overrideTilesetUid: tiled && tilesetUid !== def.tilesetDefUid ? tilesetUid : null,
          seed: 1000 + n, intGridCsv: def.type === "IntGrid" ? new Array((pxWid / LDTK_GRID) * VLDTK_ROWS).fill(0) : [],
          gridTiles: tiles, entityInstances: entities.map(e => ({ ...e, __worldX: e.px[0] + worldX, __worldY: e.px[1] + worldY })),
        });
      }),
    };
  };

  // Free layout: each main level on its own band, its sub areas in a row beneath it
  const pxHei = VLDTK_ROWS * LDTK_GRID;
  const worlds = [...new Set(all.map(l => l.world))].sort((a, b) => a - b);
  return worlds.map(world => {
    const mains = all.filter(l => l.world === world && l.start).sort((a, b) => a.ldtkLevel - b.ldtkLevel);
    const out = [];
    let y = 0;
    for (const m of mains) {
      out.push(levelJson(m, 0, y));
      y += pxHei + VLDTK_GAP;
      const subs = all.filter(l => l.world === world && l.owner === m);
      let x = 0;
      for (const s of subs) {
        out.push(levelJson(s, x, y));
        x += s.decoded.width * LDTK_GRID + VLDTK_GAP;
      }
      if (subs.length) y += pxHei + VLDTK_GAP;
      y += 2 * VLDTK_GAP;
    }
    const placed = new Set(out.map(l => l.iid));
    const stray = all.filter(l => l.world === world && !placed.has(l.iid));
    if (stray.length) throw new Error(`vanilla_ldtk: no owner level for ${stray.map(l => l.identifier).join(", ")}`);
    return {
      iid: worldIid(world), identifier: `World_${world + 1}`, worldLayout: "Free",
      worldGridWidth: VLDTK_PAGE_W, worldGridHeight: pxHei, defaultLevelWidth: VLDTK_PAGE_W, defaultLevelHeight: pxHei,
      levels: out,
    };
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { vanillaLdtkWorlds, vanillaLdtkLandforms };
}
