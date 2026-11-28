// Vanilla SMB1 area and enemy data decoder.
//
// A port of the column renderer in src/level_vanilla.s (AreaParserCore, ProcessAreaData,
// DecodeAreaData and every area object handler) plus a static walk of the enemy data that
// ProcessEnemyData reads at runtime. The level data and engine tables are read from the assembly
// source text (level_vanilla.s, level_common.s, common.s), so the decoder sees exactly what the
// ROM is built from. Works in node (require) and in js65 (.jsinclude, with the sources read via
// .jsinput).
//
//   const lib = vanillaLoad({ level, levelCommon, common })  // source texts
//   const area = vanillaDecodeArea(lib, ptr, { world, hidden1Up, startPage, keep })
//
// Area pointers are the AreaPointer byte: bits 5-6 area type (0 water, 1 ground,
// 2 underground, 3 castle), bits 0-4 index. Bit 7 is ignored by the engine.
//
// Grids are column-major: grid[col][row], 13 rows, metatile ids.
//   merged: what vanilla writes to MetatileBuffer (the drawn column)
//   blocks: what vanilla writes to the block buffer (merged, minus metatiles without flags or
//           behavior; needs opts.keep from vanillaBlockBufferMask)
//   fg:     terrain and area objects, 0 where empty
//   bg:     background and foreground scenery, cleared where an object wrote a blank metatile
// merged[c][r] == (fg[c][r] || bg[c][r]) for every cell.

const VANILLA_ROWS = 13;

// WarpZoneNumbers in screen_render.s, indexed by WarpZoneControl & 3; null is the blank text (the
// minus world pipes)
const VANILLA_WARP_WORLDS = { 4: [4, 3, 2], 5: [null, 5, null], 6: [8, 7, 6] };
const VANILLA_FRENZY = ["fly_cheep_cheep", "bullet_bill_or_cheep_cheep", "stop"];
// Enemy ids that InitEnemyFrenzy / EndFrenzy handle when they come from the enemy data
const VANILLA_ENEMY_FRENZY = {
  0x12: "spiny", 0x14: "fly_cheep_cheep", 0x15: "bowser_flame", 0x16: "fireworks",
  0x17: "bullet_bill_or_cheep_cheep", 0x18: "stop",
};
const VANILLA_GOOMBA = 0x06;
const VANILLA_BUZZY_BEETLE = 0x02;
// WarpZoneObject: increments WarpZoneControl when ScrollLock is on and the player is above the screen
const VANILLA_WARP_ENABLE = 0x34;
const VANILLA_WORLD7 = 6;
// Item ids of the small objects that hold an item (r0 in the handler table); 5 is the vine brick
const VANILLA_VINE_ITEM = 5;
// The enemy loader reads an object once it is within 48 px past the right screen edge. With the
// player at most 112 px into the screen while scrolling right, the screen right edge is at least
// 144 px past the player, so a link at x is loaded once the player passes x - 192.
const VANILLA_LINK_LOOKAHEAD = 144 + 48;

// Returns { labels, own, defines }: labels[name] is the .byte data from the label up to the next
// code line, own[name] only up to the next label, defines the comma lists of .define.
function vanillaParseAsm(text) {
  const labels = {};
  const own = {};
  const defines = {};
  const lines = text.replace(/\\\r?\n/g, " ").split(/\r?\n/);
  // Labels whose data is still running; data can fall through into the next label
  // (E_GroundArea9 ends in E_GroundArea10's terminator)
  let current = [];
  const num = tok => {
    tok = tok.trim();
    if (/^\$[0-9a-f]+$/i.test(tok)) return parseInt(tok.slice(1), 16);
    if (/^%[01]+$/.test(tok)) return parseInt(tok.slice(1), 2);
    if (/^\d+$/.test(tok)) return parseInt(tok, 10);
    return NaN;
  };
  for (let line of lines) {
    line = line.replace(/;.*/, "");
    const def = line.match(/^\s*\.define\s+(\w+)\s+(.*)$/);
    if (def) {
      defines[def[1]] = def[2].split(",").map(s => s.trim()).filter(Boolean);
      current = [];
      continue;
    }
    const lab = line.match(/^([A-Za-z_]\w*):\s*(.*)$/);
    if (lab) {
      labels[lab[1]] = [];
      own[lab[1]] = [];
      current.push(lab[1]);
      line = lab[2];
    }
    const bytes = line.match(/^\s*\.byte\s+(.*)$/);
    if (bytes) {
      const values = bytes[1].split(",").map(num);
      for (const name of current) labels[name].push(...values);
      if (current.length) own[current[current.length - 1]].push(...values);
    } else if (line.trim()) {
      current = [];
    }
  }
  return { labels, own, defines };
}

function vanillaLoad(sources) {
  const parsed = [sources.level, sources.levelCommon, sources.common, sources.player].map(vanillaParseAsm);
  const labels = Object.assign({}, ...parsed.map(p => p.labels));
  const own = Object.assign({}, ...parsed.map(p => p.own));
  const defines = Object.assign({}, ...parsed.map(p => p.defines));
  // ownOnly: the bytes up to the next label, otherwise the bytes up to the next code line
  const table = (name, ownOnly) => {
    const t = (ownOnly ? own : labels)[name];
    if (!t || !t.length || t.some(Number.isNaN)) throw new Error(`vanilla_decode: no numeric table ${name}`);
    return t;
  };
  const lib = { labels, defines, table };
  for (const name of [
    "BSceneDataOffsets", "BackSceneryData", "BackSceneryMetatiles", "FSceneDataOffsets",
    "ForeSceneryData", "TerrainMetatiles", "TerrainRenderBits", "Bitmasks", "SolidBlockMetatiles",
    "BrickMetatiles", "BrickQBlockMetatiles", "CastleMetatiles", "C_ObjectRow", "C_ObjectMetatile",
    "CoinMetatileData", "HoleMetatiles", "SidePipeShaftData", "SidePipeTopPart",
    "SidePipeBottomPart", "VerticalPipeData", "PulleyRopeMetatiles", "StaircaseHeightData",
    "StaircaseRowData", "EnemyAddrHOffsets", "AreaDataHOffsets", "LoopCmdWorldNumber",
    "LoopCmdPageNumber", "LoopCmdYPosition", "AreaDataOfsLoopback", "HalfwayPageNybbles",
  ]) lib[name] = table(name, true);
  lib.areaLabels = defines.AreaDataAddr;
  lib.enemyLabels = defines.EnemyDataAddr;
  if (!lib.areaLabels || !lib.enemyLabels) throw new Error("vanilla_decode: missing AreaDataAddr/EnemyDataAddr");
  // WorldAddrOffsets is a list of label differences, so take the World*Areas tables in order
  lib.worlds = [];
  for (let w = 1; labels[`World${w}Areas`]; w++) lib.worlds.push(table(`World${w}Areas`, true));
  return lib;
}

const vanillaAreaType = ptr => (ptr >> 5) & 3;

function vanillaAreaLabels(lib, ptr) {
  const type = vanillaAreaType(ptr);
  const idx = ptr & 0x1f;
  const area = lib.areaLabels[lib.AreaDataHOffsets[type] + idx];
  const enemy = lib.enemyLabels[lib.EnemyAddrHOffsets[type] + idx];
  if (!area || !enemy) throw new Error(`vanilla_decode: bad area pointer $${ptr.toString(16)}`);
  return { area, enemy };
}

// Every area pointer the tables define, normalized (bit 7 clear)
function vanillaAllAreas(lib) {
  const out = [];
  const counts = lib.AreaDataHOffsets.map((o, t, a) => (t + 1 < a.length ? a[t + 1] : lib.areaLabels.length) - o);
  counts.forEach((n, type) => { for (let i = 0; i < n; i++) out.push((type << 5) | i); });
  return out;
}

// The raw AreaNumber sequence: [world][areaNumber] = area pointer. AreaNumber also counts intro
// areas (such as $29, the pipe intro of x-2), so it is not the displayed level; use vanillaLevels
// for that. The converter needs this list only to reproduce AreaNumber.
function vanillaLevelSequence(lib) {
  return lib.worlds.map(list => list.map(p => p & 0x7f));
}

// The death restart page for a level (PlayerLoseLife in player.s): LevelNumber is 0-based
function vanillaHalfwayPage(lib, world, levelNumber) {
  const nyb = lib.HalfwayPageNybbles[world * 2 + (levelNumber & 2 ? 1 : 0)];
  return levelNumber & 1 ? nyb & 15 : nyb >> 4;
}

// One entry per AreaNumber: { world, areaNumber, levelNumber, level, area, intro, halfwayPage },
// level being the displayed level (1-4). LevelNumber only advances at a flagpole or axe
// (PrcNextA in player.s), so an intro area shares its level with the area after it. The converter
// uses (world, level) for level ends and areaNumber only to reproduce AreaNumber.
function vanillaLevels(lib) {
  const out = [];
  lib.worlds.forEach((list, world) => {
    let levelNumber = 0;
    list.forEach((p, areaNumber) => {
      const area = p & 0x7f;
      const intro = vanillaDecodeArea(lib, area, { world }).entities.some(e => e.type === "intro_pipe");
      out.push({
        world, areaNumber, levelNumber, level: levelNumber + 1, area, intro,
        halfwayPage: intro ? 0 : vanillaHalfwayPage(lib, world, levelNumber),
      });
      if (!intro) levelNumber++;
    });
  });
  return out;
}

// 256 entries, 1 where the block buffer keeps the metatile (any flag bit or a behavior)
function vanillaBlockBufferMask(metatilesJson) {
  const keep = new Uint8Array(256);
  for (const m of metatilesJson.metatiles) {
    if (m.flags.length || (m.behavior !== undefined && m.behavior !== "none")) keep[m.id] = 1;
  }
  return keep;
}

function vanillaParseHeader(b0, b1) {
  const h = {};
  const fore = b0 & 7;
  h.backgroundColorCtrl = fore >= 4 ? fore : 0;
  h.foregroundScenery = fore >= 4 ? 0 : fore;
  h.playerEntranceCtrl = (b0 >> 3) & 7;
  h.gameTimerSetting = b0 >> 6;
  h.terrainControl = b1 & 15;
  h.backgroundScenery = (b1 >> 4) & 3;
  const style = b1 >> 6;
  h.cloudTypeOverride = style === 3 ? 3 : 0;
  h.areaStyle = style === 3 ? 0 : style;
  return h;
}

// Static walk of the enemy data. Group enemies spawn at the right edge of the screen when the
// object is reached, not at the object's own x. Area pointer entries ($0e rows) only apply in the
// world named in their third byte.
function vanillaParseEnemies(bytes) {
  const enemies = [];
  const links = [];
  let off = 0;
  let page = 0;
  let pageSel = 0;
  for (;;) {
    if (off >= bytes.length) throw new Error("vanilla_decode: enemy data has no $ff terminator");
    const b1 = bytes[off];
    if (b1 === 0xff) break;
    const b2 = bytes[off + 1];
    const row = b1 & 15;
    if ((b2 & 0x80) && !pageSel) { pageSel = 1; page++; }
    if (row === 15 && !pageSel) {
      page = b2 & 0x3f;
      pageSel = 1;
      off += 2;
      continue;
    }
    const x = (page << 8) | (b1 & 0xf0);
    if (row === 14) {
      const b3 = bytes[off + 2];
      // ParseRow0e sets AreaPointer and EntrancePage when the enemy loader reaches the entry;
      // every pipe or vine used after that goes there (see the entrances' destination)
      links.push({ type: "area_link", page, x, world: b3 >> 5, area: b2 & 0x7f, entrancePage: b3 & 0x1f, offset: off });
      off += 3;
    } else {
      const id = b2 & 0x3f;
      // hardModeOnly: skipped unless SecondaryHardMode is set
      const e = { page, x, y: (b1 << 4) & 0xff, row, id, hardModeOnly: (b2 & 0x40) !== 0, offset: off, kind: "enemy" };
      if (id >= 0x37 && id < 0x3f) {
        const g = id - 0x37;
        e.kind = "group";
        e.group = { enemy: g < 4 ? "goomba" : "green_koopa", count: (g & 1) ? 3 : 2, y: (g & 2) ? 0x70 : 0xb0 };
        if (g < 4) e.group.hardModeEnemy = "buzzy_beetle";
      } else if (VANILLA_ENEMY_FRENZY[id]) {
        e.kind = "frenzy";
        e.frenzy = VANILLA_ENEMY_FRENZY[id];
      } else if (id === VANILLA_WARP_ENABLE) {
        e.kind = "warp_zone_enable";
        // From WarpZoneControl 0 this gives 1, which selects the same numbers as 5
        e.worlds = VANILLA_WARP_WORLDS[5];
      } else if (id === VANILLA_GOOMBA) {
        // BuzzyBeetleMutate: PrimaryHardMode turns goombas into buzzy beetles
        e.hardModeId = VANILLA_BUZZY_BEETLE;
      }
      enemies.push(e);
      off += 2;
    }
    pageSel = 0;
  }
  return { enemies, links, length: off + 1 };
}

function vanillaDecodeArea(lib, ptr, opts = {}) {
  ptr &= 0x7f;
  const world = opts.world ?? 0;
  const startPage = opts.startPage ?? 0;
  const maxPages = opts.maxPages ?? 64;
  const labels = vanillaAreaLabels(lib, ptr);
  const raw = lib.table(labels.area);
  const d = raw.slice(2);
  const enemyBytes = lib.table(labels.enemy);
  const areaType = vanillaAreaType(ptr);
  const header = vanillaParseHeader(raw[0], raw[1]);
  const hv = Object.assign({}, header);
  const T = lib;

  const entities = [];
  let hidden1Up = opts.hidden1Up ? 1 : 0;
  // Parser state, named after the RAM variables
  let currentPage = startPage;
  let currentCol = 0;
  let areaDataOffset = 0;
  let pageLoc = 0;
  let pageSel = 0;
  let backloading = startPage;
  let behind = 0;
  let objectOffset = 0;
  let staircaseControl = 0;
  let loopCommand = 0;
  const len = [0xff, 0xff, 0xff];
  const offBuf = [0, 0, 0];
  const halfLen = [0, 0, 0];
  let r0 = 0, r7 = 0;

  // Current column, with the layer that wrote each cell
  const buf = new Array(VANILLA_ROWS).fill(0);
  let fg = new Array(VANILLA_ROWS).fill(null);
  let bg = new Array(VANILLA_ROWS).fill(0);
  const put = (i, v) => {
    // A mushroom ledge on row 11 writes one byte past MetatileBuffer in vanilla; that RAM is not
    // part of the column
    if (i >= VANILLA_ROWS) return;
    buf[i] = v;
    fg[i] = v;
    if (v === 0) bg[i] = 0;
  };
  const putBg = (i, v) => { buf[i] = v; bg[i] = v; };
  const col = () => currentPage * 16 + currentCol;
  const ent = (type, extra) => entities.push(Object.assign({ type, col: col() }, extra));

  const renderUnderPart = (a, x, y) => {
    let h = y & 0xff;
    for (;;) {
      const cur = buf[x];
      let draw = true;
      if (cur === 0) draw = true;
      else if (cur === 0x17 || cur === 0x1a) draw = false;
      else if (cur === 0xc0) draw = true;
      else if (cur > 0xc0) draw = false;
      else if (cur !== 0x54) draw = true;
      else if (a === 0x50) draw = false;
      if (draw) put(x, a);
      x++;
      if (x >= VANILLA_ROWS) return x;
      h = (h - 1) & 0xff;
      if (h & 0x80) return x;
    }
  };
  const getLrgObjAttrib = x => {
    const y = offBuf[x];
    r7 = d[y] & 15;
    return d[y + 1] & 15;
  };
  // Returns true (carry set) when the length was just loaded
  const chkLrgObjFixedLength = (x, y) => {
    if (len[x] & 0x80) { len[x] = y; return true; }
    return false;
  };
  const chkLrgObjLength = x => chkLrgObjFixedLength(x, getLrgObjAttrib(x));

  const noUnder = a => renderUnderPart(a, r7, 0);
  const allUnder = (a, x) => renderUnderPart(a, x + 1, 0x0f);

  const treeLedge = x => {
    const y = getLrgObjAttrib(x);
    const l = len[x];
    if (l === 0) return noUnder(0x18);
    if (l & 0x80) {
      len[x] = y;
      if (currentPage | currentCol) return noUnder(0x16);
    }
    put(r7, 0x17);
    allUnder(0x4c, r7);
  };
  const mushroomLedge = x => {
    if (chkLrgObjLength(x)) {
      halfLen[x] = len[x] >> 1;
      return noUnder(0x19);
    }
    const y = len[x];
    if (y === 0) return noUnder(0x1b);
    put(r7, 0x1a);
    if (y !== halfLen[x]) return;
    put(r7 + 1, 0x4f);
    allUnder(0x50, r7 + 1);
  };
  const bulletBillCannon = (x, first) => {
    let y = getLrgObjAttrib(x);
    let row = r7;
    if (first) ent("cannon", { row: r7, y: (r7 * 16 + 32) & 0xff });
    put(row++, 0x64);
    y = (y - 1) & 0xff;
    if (y & 0x80) return;
    put(row++, 0x65);
    y = (y - 1) & 0xff;
    if (y & 0x80) return;
    renderUnderPart(0x66, row, y);
  };
  const getRow = (x, a) => { chkLrgObjLength(x); renderUnderPart(a, r7, 0); };
  const getRow2 = (x, a) => { const y = getLrgObjAttrib(x); renderUnderPart(a, r7, y); };
  const drawQBlk = (x, y) => {
    const a = T.BrickQBlockMetatiles[y];
    getLrgObjAttrib(x);
    renderUnderPart(a, r7, 0);
  };
  const brickWithItem = x => drawQBlk(x, (areaType === 1 ? 0 : 5) + r0);
  const bridge = (x, row) => {
    chkLrgObjLength(x);
    put(row, 0x0b);
    renderUnderPart(0x63, row + 1, 0);
  };
  const castleObject = (x, first) => {
    r7 = getLrgObjAttrib(x);
    chkLrgObjFixedLength(x, 4);
    let y = len[x];
    let row = r7;
    let r6 = 0x0b;
    if (row >= 0x0b) throw new Error(`vanilla_decode: castle starting row ${row} crashes the game`);
    if (first) ent("castle", { row });
    do {
      put(row++, T.CastleMetatiles[y]);
      if (r6) { y += 5; r6--; }
    } while (row !== 0x0b);
    if (currentPage === 0) return;
    const l = len[x];
    if (l === 1 || (r7 === 0 && l === 3)) return put(10, 0x52);
    if (l === 2) ent("star_flag", { x: (col() * 16) & 0xffff, y: 0x90 });
  };
  const chainObj = () => renderUnderPart(T.C_ObjectMetatile[r0 - 2], T.C_ObjectRow[r0 - 2], 0);
  const renderSidewaysPipe = (x, y) => {
    const r5 = (y - 2) & 0xff;
    const r6 = len[x];
    let row = r5 + 1;
    const a = T.SidePipeShaftData[r6];
    let carry = true;
    if (a !== 0) {
      row = renderUnderPart(a, 0, r5);
      carry = false;
    }
    put(row, T.SidePipeTopPart[r6]);
    put(row + 1, T.SidePipeBottomPart[r6]);
    return carry;
  };
  const verticalPipe = (x, first) => {
    chkLrgObjFixedLength(x, 1);
    const h = getLrgObjAttrib(x);
    const r6 = h & 7;
    let y = len[x];
    const enterable = r0 === 0;
    if (!enterable) y += 4;
    if (first) {
      ent("pipe", { row: r7, height: r6, enterable });
      // Vanilla skips the plant in 1-1 (WorldNumber and AreaNumber both 0)
      ent("piranha_plant", { x: (col() * 16 + 8) & 0xffff, y: (r7 * 16 + 32) & 0xff, notInWorld1Area1: true });
    }
    put(r7, T.VerticalPipeData[y]);
    renderUnderPart(T.VerticalPipeData[y + 2], r7 + 1, (r6 - 1) & 0xff);
  };

  // Handler table in DecodeAreaData's JumpEngine order. Each gets (slot, first column)
  const handlers = [
    // large objects
    verticalPipe,
    (x, first) => [treeLedge, mushroomLedge, bulletBillCannon][hv.areaStyle](x, first),
    x => getRow(x, T.BrickMetatiles[hv.cloudTypeOverride ? 4 : areaType]),
    x => getRow(x, T.SolidBlockMetatiles[areaType]),
    x => getRow(x, T.CoinMetatileData[areaType]),
    x => getRow2(x, T.BrickMetatiles[areaType]),
    x => getRow2(x, T.SolidBlockMetatiles[areaType]),
    verticalPipe,
    // row 12
    (x, first) => {
      const carry = chkLrgObjLength(x);
      if (carry && areaType === 0) {
        ent("whirlpool", { leftX: (col() * 16 - 16) & 0xffff, length: ((len[x] + 2) * 16) & 0xff });
      }
      renderUnderPart(T.HoleMetatiles[areaType], 8, 0x0f);
    },
    x => {
      const carry = chkLrgObjLength(x);
      put(0, T.PulleyRopeMetatiles[carry ? 0 : len[x] ? 1 : 2]);
    },
    x => bridge(x, 6),
    x => bridge(x, 7),
    x => bridge(x, 9),
    x => {
      chkLrgObjLength(x);
      put(10, 0x86);
      renderUnderPart(0x87, 11, 1);
    },
    x => { chkLrgObjLength(x); put(3, 0xc0); },
    x => { chkLrgObjLength(x); put(7, 0xc0); },
    // row 15
    () => renderUnderPart(0x40, 0, 0x0f),
    x => {
      renderUnderPart(0x44, 1, 0x0f);
      const y = getLrgObjAttrib(x);
      renderUnderPart(0x40, 1, y);
    },
    castleObject,
    x => {
      if (chkLrgObjLength(x)) staircaseControl = 9;
      staircaseControl--;
      renderUnderPart(0x61, T.StaircaseRowData[staircaseControl], T.StaircaseHeightData[staircaseControl]);
    },
    (x, first) => {
      chkLrgObjFixedLength(x, 3);
      const y = getLrgObjAttrib(x);
      if (first) ent("exit_pipe", { height: y });
      renderSidewaysPipe(x, y);
    },
    flagpole,
    // small objects
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); drawQBlk(x, r0); },
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); drawQBlk(x, r0); },
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); drawQBlk(x, r0); },
    (x, first) => {
      if (first) ent("hidden_1up", { row: d[offBuf[x]] & 15, rendered: hidden1Up !== 0 });
      if (!hidden1Up) return;
      hidden1Up = 0;
      brickWithItem(x);
    },
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); brickWithItem(x); },
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); brickWithItem(x); },
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); brickWithItem(x); },
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); brickWithItem(x); },
    (x, first) => { if (first) ent("item_block", { row: d[offBuf[x]] & 15, item: r0 }); brickWithItem(x); },
    x => { getLrgObjAttrib(x); put(r7, 0x6b); put(r7 + 1, 0x6c); },
    x => { getLrgObjAttrib(x); renderUnderPart(0xc4, r7, 0); },
    x => {
      getLrgObjAttrib(x);
      ent("jumpspring", { row: r7, y: (r7 * 16 + 32) & 0xff });
      put(r7, 0x67);
      put(r7 + 1, 0x68);
    },
    // row 13
    (x, first) => {
      chkLrgObjFixedLength(x, 3);
      if (first) ent("intro_pipe", {});
      if (renderSidewaysPipe(x, 0x0a)) return;
      for (let i = 6; i >= 0; i--) put(i, 0);
      put(7, T.VerticalPipeData[len[x]]);
    },
    flagpole,
    () => { ent("axe", { row: T.C_ObjectRow[r0 - 2] }); chainObj(); },
    () => chainObj(),
    (x, first) => {
      chkLrgObjFixedLength(x, 0x0c);
      if (first) ent("castle_bridge", { row: T.C_ObjectRow[r0 - 2], length: 13 });
      chainObj();
    },
    () => {
      const n = world === 0 ? 4 : areaType === 1 ? 6 : 5;
      ent("warp_zone", { warpZoneControl: n, worlds: VANILLA_WARP_WORLDS[n] });
      ent("scroll_lock", {});
    },
    () => ent("scroll_lock", {}),
    () => ent("scroll_lock", {}),
    () => ent("frenzy", { frenzy: VANILLA_FRENZY[r0 - 8] }),
    () => ent("frenzy", { frenzy: VANILLA_FRENZY[r0 - 8] }),
    () => ent("frenzy", { frenzy: VANILLA_FRENZY[r0 - 8] }),
    () => {},
    // row 14
    x => {
      const b2 = d[offBuf[x] + 1];
      const change = {};
      if (b2 & 0x40) {
        const v = b2 & 7;
        if (v >= 4) { hv.backgroundColorCtrl = v; hv.foregroundScenery = 0; } else hv.foregroundScenery = v;
        change.backgroundColorCtrl = hv.backgroundColorCtrl;
        change.foregroundScenery = hv.foregroundScenery;
      } else {
        hv.terrainControl = b2 & 15;
        hv.backgroundScenery = (b2 & 0x30) >> 4;
        change.terrainControl = hv.terrainControl;
        change.backgroundScenery = hv.backgroundScenery;
      }
      ent("alter_area", change);
    },
  ];
  function flagpole() {
    put(0, 0x24);
    renderUnderPart(0x25, 1, 8);
    put(10, 0x61);
    ent("flagpole", { flagX: (col() * 16 - 8) & 0xffff, flagY: 0x30 });
  }
  // ProcLoopCommand checks the loop tables while the renderer is on column 0 of a page, after
  // AreaParserCore ran for it. LoopCommand stays set until a table entry for this world and page
  // matches, so a loop object can fire several pages after the parser saw it.
  // A check passes when Player_Y_Position == playerY and Player_State == 0 (on the ground). Outside
  // world 7 a failed check rewinds at once. In world 7 the checks come in groups of three
  // consecutive table entries (MultiLoopPassCntr / MultiLoopCorrectCntr): a failed check does not
  // rewind, and after the third check of a group the game rewinds unless all three passed.
  function loopCheck() {
    if (!loopCommand || currentCol) return;
    for (let i = T.LoopCmdWorldNumber.length - 1; i >= 0; i--) {
      if (T.LoopCmdWorldNumber[i] === world && T.LoopCmdPageNumber[i] === currentPage) {
        const loop = { index: i, playerY: T.LoopCmdYPosition[i], grounded: true, areaDataOffset: T.AreaDataOfsLoopback[i], rewindPages: 4 };
        if (world === VANILLA_WORLD7) {
          const k = T.LoopCmdWorldNumber.slice(0, i).filter(w => w === world).length;
          loop.group = Math.floor(k / 3);
          loop.part = k % 3;
          loop.rewindOn = loop.part === 2 ? "group_failed" : "never";
        } else {
          loop.rewindOn = "check_failed";
        }
        ent("loop", loop);
        loopCommand = 0;
        return;
      }
    }
  }

  const incAreaObjOffset = () => { areaDataOffset += 2; pageSel = 0; };

  function decodeAreaData(x, y) {
    if (!(len[x] & 0x80)) y = offBuf[x];
    const b = d[y];
    if (b === 0xfd) return;
    const row = b & 15;
    r7 = row === 15 ? 0x10 : row === 12 ? 8 : 0;
    x = objectOffset;
    let a;
    if (row === 14) {
      r7 = 0;
      a = 0x2e;
    } else if (row === 13) {
      r7 = 0x22;
      const b2 = d[y + 1];
      if (!(b2 & 0x40)) return;
      // Set whenever the parser looks at the object, even before it is reached
      if ((b2 & 0x7f) === 0x4b) loopCommand = 1;
      a = b2 & 0x3f;
    } else if (row >= 12) {
      a = (d[y + 1] & 0x70) >> 4;
    } else {
      const b2 = d[y + 1];
      const t = b2 & 0x70;
      if (!t) {
        r7 = 0x16;
        a = b2 & 15;
      } else {
        a = (t === 0x70 && (b2 & 8)) ? 0 : t >> 4;
      }
    }
    r0 = a;
    let first = false;
    if (len[x] & 0x80) {
      if (pageLoc !== currentPage) {
        if ((d[areaDataOffset] & 15) !== 14 || !backloading) return;
      } else if (backloading) {
        backloading = 0;
        behind = 0;
        objectOffset = 0;
        return;
      } else if ((d[areaDataOffset] >> 4) !== currentCol) {
        return;
      }
      offBuf[x] = areaDataOffset;
      incAreaObjOffset();
      first = true;
    }
    const h = handlers[r0 + r7];
    if (!h) throw new Error(`vanilla_decode: area $${ptr.toString(16)} object handler ${r0 + r7} at offset ${offBuf[x]} does not exist`);
    h(x, first);
  }

  function processAreaData() {
    do {
      for (let x = 2; x >= 0; x--) {
        objectOffset = x;
        behind = 0;
        const y = areaDataOffset;
        const b = d[y];
        let decode = true;
        if (b !== 0xfd && (len[x] & 0x80)) {
          if ((d[y + 1] & 0x80) && !pageSel) { pageSel++; pageLoc++; }
          const row = b & 15;
          let checkRear = true;
          if (row === 13) {
            if (!(d[y + 1] & 0x40) && !pageSel) {
              pageLoc = d[y + 1] & 0x1f;
              pageSel++;
              incAreaObjOffset();
              decode = false;
              checkRear = false;
            }
          } else if (row === 14 && backloading) {
            checkRear = false;
          }
          if (checkRear && pageLoc < currentPage) {
            behind++;
            incAreaObjOffset();
            decode = false;
          }
        }
        if (decode) decodeAreaData(x, y);
        x = objectOffset;
        if (!(len[x] & 0x80)) len[x] = (len[x] - 1) & 0xff;
      }
      // The engine spins here forever too: the start page is past the end of the area data
      if (backloading && d[areaDataOffset] === 0xfd && len.every(l => l & 0x80)) {
        throw new Error(`vanilla_decode: area $${ptr.toString(16)} has no page ${startPage}`);
      }
    } while (behind || backloading);
  }

  function areaParserCore() {
    if (backloading) processAreaData();
    buf.fill(0);
    fg.fill(null);
    bg.fill(0);
    if (hv.backgroundScenery) {
      const v = T.BackSceneryData[(currentPage % 3) * 16 + T.BSceneDataOffsets[hv.backgroundScenery - 1] + currentCol];
      if (v) {
        let mx = ((v & 15) - 1) * 3;
        let row = v >> 4;
        for (let n = 3; n; n--) {
          putBg(row, T.BackSceneryMetatiles[mx++]);
          if (++row === 0x0b) break;
        }
      }
    }
    if (hv.foregroundScenery) {
      const o = T.FSceneDataOffsets[hv.foregroundScenery - 1];
      for (let i = 0; i < VANILLA_ROWS; i++) {
        const v = T.ForeSceneryData[o + i];
        if (v) putBg(i, v);
      }
    }
    let terrain;
    if (areaType === 0 && world === 7) terrain = 0x62;
    else terrain = hv.cloudTypeOverride ? 0x88 : T.TerrainMetatiles[areaType];
    let i = 0;
    outer:
    for (let k = 0; k < 2; k++) {
      let bits = T.TerrainRenderBits[hv.terrainControl * 2 + k];
      if (hv.cloudTypeOverride && i !== 0) bits &= 0x08;
      for (let b = 0; b < 8; b++) {
        if (T.Bitmasks[b] & bits) put(i, terrain);
        i++;
        if (i === VANILLA_ROWS) break outer;
        if (areaType === 2 && i === 0x0b) terrain = 0x54;
      }
    }
    processAreaData();
  }

  const columns = { merged: [], fg: [], bg: [], blocks: [] };
  let endCol = -1;
  let width = Infinity;
  for (;;) {
    const c = col();
    if (c >= width) break;
    if (currentPage >= maxPages) throw new Error(`vanilla_decode: area $${ptr.toString(16)} does not end`);
    areaParserCore();
    loopCheck();
    columns.merged[c] = buf.slice();
    columns.fg[c] = fg.map(v => v ?? 0);
    columns.bg[c] = bg.slice();
    if (opts.keep) columns.blocks[c] = buf.map(v => (opts.keep[v] ? v : 0));
    if (endCol < 0 && d[areaDataOffset] === 0xfd && len.every(l => l & 0x80)) {
      endCol = c;
    }
    if (endCol >= 0 && width === Infinity) width = areaWidth(endCol);
    if (++currentCol === 16) { currentCol = 0; currentPage++; }
  }

  function areaWidth(end) {
    const { enemies, links } = vanillaParseEnemies(enemyBytes);
    let lastPage = end >> 4;
    for (const e of [...enemies, ...links]) lastPage = Math.max(lastPage, e.page);
    // One more screen past the last page so the camera has something to show
    return (lastPage + 2) * 16;
  }

  const { enemies, links } = vanillaParseEnemies(enemyBytes);
  // Pipes, side exit pipes and vine bricks go to the last link of this world loaded by the time
  // the player reaches them; warp zone pipes use WarpZoneControl instead while it is set
  for (const e of entities) {
    const vine = e.type === "item_block" && e.item === VANILLA_VINE_ITEM;
    if (vine) e.vine = true;
    if (!vine && e.type !== "exit_pipe" && !(e.type === "pipe" && e.enterable)) continue;
    let dest = null;
    for (const l of links) if (l.world === world && l.x <= e.col * 16 + VANILLA_LINK_LOOKAHEAD) dest = l;
    e.destination = dest && { area: dest.area, entrancePage: dest.entrancePage, linkX: dest.x };
  }
  return {
    ptr, type: areaType, index: ptr & 0x1f, label: labels.area, enemyLabel: labels.enemy,
    world, startPage, hidden1Up: !!opts.hidden1Up,
    header, width, endCol, rows: VANILLA_ROWS,
    merged: columns.merged, fg: columns.fg, bg: columns.bg, blocks: columns.blocks,
    entities, enemies, links,
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    VANILLA_ROWS, VANILLA_WARP_WORLDS, vanillaParseAsm, vanillaLoad, vanillaAreaType,
    vanillaAreaLabels, vanillaAllAreas, vanillaLevelSequence, vanillaHalfwayPage, vanillaLevels, vanillaBlockBufferMask,
    vanillaParseHeader, vanillaParseEnemies, vanillaDecodeArea,
  };
}
