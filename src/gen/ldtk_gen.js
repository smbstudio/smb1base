// Generator side of the LDtk tooling shared by src/gen/ldtk_tools.s, src/gen/make_template.s

const LDTK_VERSION = "1.5.3";
const LDTK_AREAS = ["water", "ground", "underground", "castle"];
const LDTK_ENUM_NAMES = ["MetatileBehavior", "EnemyId", "AreaType", "ScrollMode", "Music", "WorldBehavior", "EntranceStyle"];
const LDTK_LANDFORM_LAYER = "Landform";

const ldtkTilesetUid = area => 1000001 + LDTK_AREAS.indexOf(area);
const ldtkEnumUid = name => 1000101 + LDTK_ENUM_NAMES.indexOf(name);
const ldtkGroupUid = setIndex => 1000201 + setIndex;
const ldtkRuleUid = (setIndex, n) => 2000000 + setIndex * 1000 + n;

const LDTK_STATIC_ENUMS = {
  AreaType: LDTK_AREAS,
  ScrollMode: ["h_1way", "h_2way", "v_1way_up", "v_1way_down", "v_2way", "four_way"],
  Music: ["ground", "underground", "water", "castle", "cloud", "silence"],
  WorldBehavior: ["default", "bowser", "retainer", "lakitu"],
  EntranceStyle: ["pipe_rise", "side_pipe", "vine", "fall_in", "walk", "autowalk_intro"],
};

const LDTK_NES_RGB = [
  "666666 002A88 1412A7 3B00A4 5C007E 6E0040 6C0600 561D00 333500 0B4800 005200 004F08 00404D 000000 000000 000000",
  "ADADAD 155FD9 4240FF 7527FE A01ACC B71E7B B53120 994E00 6B6D00 388700 0C9300 008F32 007C8D 000000 000000 000000",
  "FFFEFF 64B0FF 9290FF C676FF F36AFF FE6ECC FE8170 EA9E22 BCBE00 88D800 5CE430 45E082 48CDDE 4F4F4F 000000 000000",
  "FFFEFF C0DFFF D3D2FF E8C8FF FBC2FF FEC4EA FECCC5 F7D8A5 E4E594 CFEF96 BDF4AB B3F3CC B5EBF2 B8B8B8 000000 000000",
].join(" ").split(" ").map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)));

const ldtkHex = s => parseInt(String(s).replace("$", ""), 16);

// Enemy ids come from the constants in inc/constants.inc so the enum can't drift from the game
function ldtkParseEnemies(constantsText) {
  const byValue = new Map();
  let inSection = false;
  for (const line of constantsText.split(/\r?\n/)) {
    if (/^;\s*enemy object constants/i.test(line)) inSection = true;
    else if (/^;/.test(line) && inSection) break;
    const m = inSection && /^(\w+)\s*=\s*\$([0-9a-fA-F]+)/.exec(line);
    if (m) byValue.set(parseInt(m[2], 16), m[1]);
  }
  return [...byValue].sort((a, b) => a[0] - b[0]).map(([value, name]) => ({ name, value }));
}

// First 16 bytes (the BG palettes) of each area's PaletteData block in src/reset.s
function ldtkParsePalettes(resetText) {
  const out = {};
  for (const area of LDTK_AREAS) {
    const name = area[0].toUpperCase() + area.slice(1) + "PaletteData:";
    const start = resetText.indexOf(name);
    if (start < 0) throw new Error("Couldn't find " + name + " in src/reset.s");
    const bytes = [];
    for (const line of resetText.slice(start + name.length).split(/\r?\n/).slice(1)) {
      if (/^\s*$/.test(line)) break;
      const m = /^\s*\.byte\s+(.*)$/.exec(line);
      if (m) bytes.push(...m[1].split(",").map(s => ldtkHex(s.trim())));
    }
    out[area] = bytes.slice(0, 16);
  }
  return out;
}

// Everything generated comes from these three inputs
function ldtkBuildContext(metatilesJsonText, constantsText) {
  const json = JSON.parse(metatilesJsonText);
  const metatiles = json.metatiles.map(m => ({
    ...m, tiles: { tl: ldtkHex(m.tl), tr: ldtkHex(m.tr), bl: ldtkHex(m.bl), br: ldtkHex(m.br) },
  }));
  const ids = new Set(metatiles.map(m => m.id));
  for (const id of ids) if (id > 255) throw new Error("metatile id " + id + " doesn't fit the 16x16 tileset");
  const resolved = landformBuildSets(json.landforms, ids);
  return {
    metatiles,
    landforms: json.landforms.map((l, i) => ({ id: l.id, name: l.name, tiles: resolved[i] })),
    enemies: ldtkParseEnemies(constantsText),
    behaviors: [...new Set(metatiles.map(m => m.behavior).filter(Boolean))],
  };
}

function ldtkEnumValues(ctx, name) {
  if (name === "MetatileBehavior") return ctx.behaviors;
  if (name === "EnemyId") return ctx.enemies.map(e => e.name);
  return LDTK_STATIC_ENUMS[name];
}

function ldtkEnumDef(ctx, name) {
  return {
    identifier: "gen_" + name, uid: ldtkEnumUid(name), values: ldtkEnumValues(ctx, name).map(id => (
      { id, tileId: null, color: 0, __tileSrcRect: null, tileRect: null })),
    iconTilesetUid: null, externalRelPath: null, externalFileChecksum: null, tags: [],
  };
}

function ldtkTilesetDef(ctx, area) {
  return {
    __cWid: 16, __cHei: 16, identifier: "gen_" + area, uid: ldtkTilesetUid(area),
    relPath: `tilesets/gen_${area}.png`, embedAtlas: null, pxWid: 256, pxHei: 256, tileGridSize: 16,
    spacing: 0, padding: 0, tags: [], tagsSourceEnumUid: ldtkEnumUid("MetatileBehavior"),
    // One tile per metatile id, so a tag marks the metatile's behavior right in the LDtk tileset view
    enumTags: ctx.behaviors.map(b => ({
      enumValueId: b, tileIds: ctx.metatiles.filter(m => m.behavior === b).map(m => m.id),
    })),
    customData: [], savedSelections: [], cachedPixelData: null,
  };
}

// render the metatiles as pngs with bg as transparent to be used as the tilesets
function ldtkRenderTileset(png, ctx, area, palettes, commonChr, areaChr) {
  const pal = palettes[area];
  const data = new Uint8Array(256 * 256 * 4);
  const tileBytes = t => {
    const src = t < 128 ? commonChr : areaChr;
    return src.subarray((t & 127) * 16, (t & 127) * 16 + 16);
  };
  for (const m of ctx.metatiles) {
    const ox = (m.id & 15) * 16, oy = (m.id >> 4) * 16;
    for (const [quad, qx, qy] of [["tl", 0, 0], ["tr", 8, 0], ["bl", 0, 8], ["br", 8, 8]]) {
      const px = decodeTile(tileBytes(m.tiles[quad]));
      for (let i = 0; i < 64; i++) {
        if (px[i] === 0) continue;
        const offset = ((oy + qy + (i >> 3)) * 256 + ox + qx + (i & 7)) * 4;
        data.set([...LDTK_NES_RGB[pal[m.palette * 4 + px[i]] & 0x3f], 255], offset);
      }
    }
  }
  return png.encode({ width: 256, height: 256, data });
}

// Neighbor bit -> index in the 3x3 rule pattern (row major: NW N NE / W C E / SW S SE)
const LDTK_DIR_CELL = { NW: 0, N: 1, NE: 2, W: 3, E: 5, SW: 6, S: 7, SE: 8 };

// Quine-McCluskey over the 8 neighbor bits: the smallest set of "care/value" patterns covering a mask list.
// Don't-care neighbors keep the rule count small without changing which mask gets which slot.
function ldtkMinimizeMasks(masks) {
  let terms = masks.map(value => ({ value, care: 0xff }));
  const primes = [];
  while (terms.length) {
    const next = new Map();
    const used = new Set();
    terms.forEach((a, i) => terms.forEach((b, j) => {
      const diff = a.value ^ b.value;
      if (i < j && a.care === b.care && diff && !(diff & (diff - 1))) {
        const t = { value: a.value & ~diff, care: a.care & ~diff };
        next.set(t.value + "/" + t.care, t);
        used.add(i); used.add(j);
      }
    }));
    terms.forEach((t, i) => { if (!used.has(i)) primes.push(t); });
    terms = [...next.values()];
  }
  const covers = (t, m) => (m & t.care) === t.value;
  const left = new Set(masks);
  const chosen = [];
  while (left.size) {
    let best, bestCount = 0;
    for (const t of primes) {
      const n = [...left].filter(m => covers(t, m)).length;
      if (n > bestCount) { best = t; bestCount = n; }
    }
    chosen.push(best);
    for (const m of [...left]) if (covers(best, m)) left.delete(m);
  }
  return chosen.sort((a, b) => a.care - b.care || a.value - b.value);
}

function ldtkRule(uid, size, pattern, tileId) {
  return {
    uid, active: true, size, pattern, tileMode: "Single", tileRectsIds: [[tileId]], tileIds: null,
    // No flips anywhere: flipped metatiles would have different attributes on the NES
    flipX: false, flipY: false, breakOnMatch: true, chance: 1, alpha: 1, checker: "None",
    xModulo: 1, yModulo: 1, xOffset: 0, yOffset: 0, pivotX: 0, pivotY: 0, tileXOffset: 0, tileYOffset: 0,
    tileRandomXMin: 0, tileRandomXMax: 0, tileRandomYMin: 0, tileRandomYMax: 0,
    // Outside the level counts as empty, so landforms get an edge at the level border
    outOfBoundsValue: 0, invalidated: true,
    perlinActive: false, perlinSeed: 0, perlinScale: 0.2, perlinOctaves: 2,
  };
}

function ldtkRuleGroup(uid, name, rules) {
  return {
    uid, name, color: null, icon: null, active: true, isOptional: false, collapsed: false,
    usesWizard: false, biomeRequirementMode: 0, requiredBiomeValues: [], rules,
  };
}

// One rule group per landform set. A cell holding the set's IntGrid value (set id + 1) picks its
// tile from the 8 neighbors using landformSlotLut, so the rules and the LUT can't disagree.
function ldtkLandformGroups(ctx) {
  const lut = landformSlotLut();
  return ctx.landforms.map((set, setIndex) => {
    const value = set.id + 1;
    const rules = [];
    for (let slot = 0; slot < LANDFORM_SLOT_COUNT; slot++) {
      const masks = lut.flatMap((s, m) => s === slot ? [m] : []);
      if (!masks.length) continue;
      for (const t of ldtkMinimizeMasks(masks)) {
        const pattern = new Array(9).fill(0);
        pattern[4] = value;
        for (const [dir, bit] of Object.entries(LANDFORM_DIRS)) {
          if (t.care & bit) pattern[LDTK_DIR_CELL[dir]] = (t.value & bit) ? value : -value;
        }
        rules.push(ldtkRule(ldtkRuleUid(setIndex, rules.length), 3, pattern, set.tiles[slot]));
      }
    }
    if (rules.length >= 1000) throw new Error("too many rules for landform set " + set.name);
    return ldtkRuleGroup(ldtkGroupUid(setIndex), "gen_landform_" + set.name, rules);
  });
}

const ldtkIsGen = o => typeof o.identifier === "string" ? o.identifier.startsWith("gen_") : String(o.name).startsWith("gen_");

// Replaces every generator-owned definition in the parsed .ldtk and leaves the rest alone.
function ldtkApplyGenerated(project, ctx) {
  const defs = project.defs;
  defs.tilesets = [...LDTK_AREAS.map(a => ldtkTilesetDef(ctx, a)), ...defs.tilesets.filter(t => !ldtkIsGen(t))];
  defs.enums = [...LDTK_ENUM_NAMES.map(n => ldtkEnumDef(ctx, n)), ...defs.enums.filter(e => !ldtkIsGen(e))];

  const layer = defs.layers.find(l => l.identifier === LDTK_LANDFORM_LAYER);
  if (!layer) throw new Error(`The .ldtk has no "${LDTK_LANDFORM_LAYER}" layer to put the landform rules on`);
  for (const l of defs.layers) l.autoRuleGroups = l.autoRuleGroups.filter(g => !ldtkIsGen(g));
  layer.autoRuleGroups = [...ldtkLandformGroups(ctx), ...layer.autoRuleGroups];
  layer.intGridValues = [
    ...ctx.landforms.map(l => ({
      value: l.id + 1, identifier: "gen_" + l.name, color: ldtkLandformColor(l.id), tile: null, groupUid: 0 })),
    ...layer.intGridValues.filter(v => !String(v.identifier).startsWith("gen_")),
  ];
  return project;
}

function ldtkLandformColor(index) {
  const colors = ["#8B5A2B", "#9FD3F5", "#6FBF4A", "#C9A227", "#B04FD6", "#E0504B"];
  return colors[index % colors.length];
}

function ldtkSerialize(project) {
  return JSON.stringify(project, null, "\t") + "\n";
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    LDTK_VERSION, LDTK_AREAS, LDTK_ENUM_NAMES, LDTK_LANDFORM_LAYER,
    ldtkTilesetUid, ldtkEnumUid, ldtkGroupUid, ldtkRuleUid,
    ldtkParseEnemies, ldtkParsePalettes, ldtkBuildContext, ldtkRenderTileset,
    ldtkMinimizeMasks, ldtkApplyGenerated, ldtkSerialize,
  };
}
