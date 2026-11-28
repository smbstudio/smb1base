// Generator side of the LDtk tooling shared by src/gen/ldtk_tools.s, src/gen/make_template.s

const LDTK_VERSION = "1.5.3";
const LDTK_AREAS = ["water", "ground", "underground", "castle"];
const LDTK_ENUM_NAMES = ["MetatileBehavior", "EnemyId", "AreaType", "ScrollMode", "Music", "WorldBehavior", "EntranceStyle"];
const LDTK_LANDFORM_LAYER = "Landform";
const LDTK_ENEMY_LAYER = "Enemies";
const LDTK_ENEMY_TAG = "enemy";
const LDTK_GRID = 16;

// Objects from objects/objects.json that get their own placeable entity. Objects only the game spawns
// (frenzies, bowser flame, cannon bullet bills, power-ups, vine, flags) are left out.
const LDTK_PLACEABLE_ENEMIES = [
  "GreenKoopa", "RedKoopa", "GreenParatroopaJump", "RedParatroopa", "GreenParatroopaFly", "BuzzyBeetle",
  "Goomba", "HammerBro", "PiranhaPlant", "Bloober", "GreyCheepCheep", "RedCheepCheep", "Podoboo", "Lakitu",
  "Spiny", "ShortFirebar_CW", "ShortFirebar_CWFast", "ShortFirebar_CCW", "ShortFirebar_CCWFast",
  "LongFirebar_CW", "BalancePlatformObject", "VerticalPlatformObject", "LargeLiftUpPlatformObject", "LargeLiftDownPlatformObject",
  "HorizontalPlatformObject", "DropPlatformObject", "RightPlatformObject", "SmallLiftUpPlatformObject", "SmallLiftDownPlatformObject",
  "Bowser", "JumpspringObject", "RetainerObject",
];

const ldtkTilesetUid = area => 1000001 + LDTK_AREAS.indexOf(area);
const ldtkEnumUid = name => 1000101 + LDTK_ENUM_NAMES.indexOf(name);
const ldtkGroupUid = setIndex => 1000201 + setIndex;
const ldtkRuleUid = (setIndex, n) => 2000000 + setIndex * 1000 + n;
// Placed entities refer to these, so they come from the enemy id rather than the list position
const ldtkEnemyUid = value => 1000300 + value;
const ldtkEnemyFieldUid = (value, n) => 1100000 + value * 10 + n;
const LDTK_ENEMY_LAYER_UID = 1000401;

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

// Enemy ids come from objects/objects.json, the same file the game's constants are generated from
function ldtkParseEnemies(objectsJsonText) {
  return JSON.parse(objectsJsonText).objects
    .map(o => ({ name: o.name, value: o.id }))
    .sort((a, b) => a.value - b.value);
}

const LDTK_OBJECTS_TILESET_UID = 1000010;
const LDTK_OBJECTS_TILESET_WIDTH = 256;
const SPR_FLIP_H = 0x40, SPR_FLIP_V = 0x80;

// The sprites of an object's first frame, the same layout src/metasprite.s builds (the unmirrored data).
// x/y are relative to the object's 16x16 entity box, whose top left is the object position + (0, 8): where a
// 1x2 metasprite with no offset draws.
function ldtkObjectSprites(json, object) {
  if (!object.frames.length) return null;
  const byName = new Map(json.metasprites.map(m => [m.frame === undefined ? m.object : `${m.object}_${m.frame}`, m]));
  let entry = byName.get(object.frames[0]);
  while (entry.duplicate) entry = byName.get(entry.duplicate);
  const defaults = json.defaults[entry.object] ?? {};
  const get = (field, fallback) => entry[field] ?? defaults[field] ?? fallback;
  const palette = get("palette") | (object.palette ?? 0);
  const xOff = get("x_offset", 0), yOff = get("y_offset", 0) - 8;
  const sprite = (t, vram, x, y) => {
    const spec = typeof t === "string" ? { tile: t } : t;
    return {
      tile: ldtkHex(spec.tile), vram, x, y,
      attr: (spec.flip_h ? SPR_FLIP_H : 0) | (spec.flip_v ? SPR_FLIP_V : 0),
      palette: spec.force_palette ?? palette,
    };
  };
  if (entry.tiles) {
    const pos = [[0, 8], [8, 8], [0, 24], [8, 24]];
    return entry.tiles.map((t, i) => sprite(t, get("vram", 0), pos[i][0] + xOff, pos[i][1] + yOff));
  }
  return entry.sprites.map(s => sprite(s, s.vram ?? get("vram", 0), s.x + xOff, s.y + yOff));
}

// Where each placeable enemy's image goes in gen_objects.png, and the entity pivot that lines it up.
// LDtk draws a FullSizeUncropped tile with its pivot point on the entity's pivot, and grid snapping puts the
// pivot at (cell + pivot) * 16. So for an image starting minX left of the box and w wide, pivotX*(16 - w) = minX.
function ldtkLayoutObjects(json, placeable) {
  const pad = extra => extra <= 0 ? 0 : 1 << Math.ceil(Math.log2(extra));
  let x = 0, y = 0, rowHeight = 0;
  const layout = new Map();
  for (const e of placeable) {
    const sprites = ldtkObjectSprites(json, json.objects.find(o => o.name === e.name));
    if (!sprites) continue;
    const minX = Math.min(0, ...sprites.map(s => s.x)), maxX = Math.max(LDTK_GRID, ...sprites.map(s => s.x + 8));
    const minY = Math.min(0, ...sprites.map(s => s.y)), maxY = Math.max(LDTK_GRID, ...sprites.map(s => s.y + 16));
    // A power of two overhang keeps pivot * 16 a whole pixel, so the image doesn't land a pixel off
    const w = LDTK_GRID + pad(maxX - minX - LDTK_GRID), h = LDTK_GRID + pad(maxY - minY - LDTK_GRID);
    if (x + w > LDTK_OBJECTS_TILESET_WIDTH) { x = 0; y += rowHeight; rowHeight = 0; }
    layout.set(e.name, {
      sprites, x, y, w, h, originX: -minX, originY: -minY,
      pivotX: w === LDTK_GRID ? 0 : -minX / (w - LDTK_GRID), pivotY: h === LDTK_GRID ? 0 : -minY / (h - LDTK_GRID),
    });
    x += w;
    rowHeight = Math.max(rowHeight, h);
  }
  return { layout, height: Math.ceil((y + rowHeight) / LDTK_GRID) * LDTK_GRID };
}

// The 32 bytes (BG then sprite palettes) of each area's PaletteData block in src/reset.s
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
    out[area] = bytes.slice(0, 32);
  }
  return out;
}

// Everything generated comes from these three inputs
function ldtkBuildContext(metatilesJsonText, objectsJsonText) {
  const json = JSON.parse(metatilesJsonText);
  const metatiles = json.metatiles.map(m => ({
    ...m, tiles: { tl: ldtkHex(m.tl), tr: ldtkHex(m.tr), bl: ldtkHex(m.bl), br: ldtkHex(m.br) },
  }));
  const ids = new Set(metatiles.map(m => m.id));
  for (const id of ids) if (id > 255) throw new Error("metatile id " + id + " doesn't fit the 16x16 tileset");
  const resolved = landformBuildSets(json.landforms, ids);
  const enemies = ldtkParseEnemies(objectsJsonText);
  const placeableEnemies = LDTK_PLACEABLE_ENEMIES.map(name => {
    const e = enemies.find(e => e.name === name);
    if (!e) throw new Error("enemy " + name + " is not in objects/objects.json");
    return e;
  });
  return {
    metatiles,
    placeableEnemies,
    objectImages: ldtkLayoutObjects(JSON.parse(objectsJsonText), placeableEnemies),
    landforms: json.landforms.map((l, i) => ({ id: l.id, name: l.name, tiles: resolved[i] })),
    enemies,
    objectsJsonText,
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

function ldtkFieldDef(identifier, uid, kind, opts = {}) {
  const enumName = kind.startsWith("gen_") ? kind.slice(4) : null;
  const isRef = kind === "EntityRef";
  return {
    identifier, doc: null, uid,
    __type: enumName ? "LocalEnum." + kind : kind,
    type: enumName ? `F_Enum(${ldtkEnumUid(enumName)})` : "F_" + kind,
    isArray: false, canBeNull: opts.nullable ?? false, arrayMinLength: null, arrayMaxLength: null,
    editorDisplayMode: isRef ? "RefLinkBetweenCenters" : "NameAndValue", editorDisplayScale: 1,
    editorDisplayPos: "Beneath", editorLinkStyle: "CurvedArrow", editorDisplayColor: null,
    editorAlwaysShow: false, editorShowInWorld: true, editorCutLongValues: true,
    editorTextSuffix: null, editorTextPrefix: null, useForSmartColor: false, exportToToc: false,
    searchable: false, max: null, regex: null, acceptFileTypes: null, textLanguageMode: null,
    symmetricalRef: false, autoChainRef: false, allowOutOfLevelRef: isRef,
    allowedRefs: isRef ? "OnlySpecificEntity" : "Any", allowedRefsEntityUid: opts.refUid ?? null,
    allowedRefTags: [], tilesetUid: null,
    min: opts.min ?? null,
    defaultOverride: opts.default === undefined ? null : { id: "V_" + (enumName ? "String" : kind), params: [opts.default] },
  };
}

function ldtkEntityDef(identifier, uid, color, fields, opts = {}) {
  return {
    identifier, uid, tags: opts.tags ?? [], exportToToc: false, allowOutOfBounds: false, doc: null,
    width: LDTK_GRID, height: LDTK_GRID, resizableX: !!opts.resizable, resizableY: !!opts.resizable,
    minWidth: null, maxWidth: null, minHeight: null, maxHeight: null, keepAspectRatio: false,
    tileOpacity: 1, fillOpacity: 0.25, lineOpacity: 1, hollow: false, color, renderMode: "Rectangle",
    showName: true, tilesetId: null, tileRenderMode: "FitInside", tileRect: null, uiTileRect: null,
    nineSliceBorders: [], maxCount: 0, limitScope: "PerLevel", limitBehavior: "MoveLastOne",
    pivotX: 0, pivotY: 0, fieldDefs: fields,
  };
}

function ldtkObjectsTilesetDef(ctx) {
  return {
    __cWid: LDTK_OBJECTS_TILESET_WIDTH / LDTK_GRID, __cHei: ctx.objectImages.height / LDTK_GRID,
    identifier: "gen_objects", uid: LDTK_OBJECTS_TILESET_UID, relPath: "tilesets/gen_objects.png", embedAtlas: null,
    pxWid: LDTK_OBJECTS_TILESET_WIDTH, pxHei: ctx.objectImages.height, tileGridSize: LDTK_GRID, spacing: 0, padding: 0,
    tags: [], tagsSourceEnumUid: null, enumTags: [], customData: [], savedSelections: [], cachedPixelData: null,
  };
}

// The entity box stays one metatile and the frame is drawn full size around it (see ldtkLayoutObjects).
// The pivot is per enemy, so an instance's box top left is px - __pivot * 16.
function ldtkEnemyDef(ctx, enemy) {
  const fields = ["hardMode", "respawn"].map((name, n) =>
    ldtkFieldDef(name, ldtkEnemyFieldUid(enemy.value, n), "Bool", { default: false }));
  const def = ldtkEntityDef("gen_" + enemy.name, ldtkEnemyUid(enemy.value), "#E0504B", fields,
    { tags: [LDTK_ENEMY_TAG] });
  const image = ctx.objectImages.layout.get(enemy.name);
  // Objects with no frames (firebars, small lifts) stay a plain rectangle
  if (!image) return def;
  const tileRect = { tilesetUid: LDTK_OBJECTS_TILESET_UID, x: image.x, y: image.y, w: image.w, h: image.h };
  return {
    ...def, renderMode: "Tile", tilesetId: LDTK_OBJECTS_TILESET_UID, tileRenderMode: "FullSizeUncropped",
    tileRect, uiTileRect: tileRect, fillOpacity: 0, lineOpacity: 0.5, pivotX: image.pivotX, pivotY: image.pivotY,
  };
}

// Renders each placeable enemy's first frame into gen_objects.png with the ground sprite palettes.
// vram 1 is the misc sprites, vram 2-3 the enemy (or castle) pages, as the game banks them.
function ldtkRenderObjects(png, ctx, palettes, chr) {
  const { layout, height } = ctx.objectImages;
  const width = LDTK_OBJECTS_TILESET_WIDTH;
  const data = new Uint8Array(width * height * 4);
  const pages = {
    enemies: [null, chr.misc, chr.enemies.subarray(0, 0x400), chr.enemies.subarray(0x400, 0x800)],
    castle: [null, chr.misc, chr.castle.subarray(0, 0x400), chr.castle.subarray(0x400, 0x800)],
    castle_end: [null, chr.misc, chr.castle.subarray(0, 0x400), chr.castle.subarray(0x800, 0xc00)],
  };
  const objects = JSON.parse(ctx.objectsJsonText).objects;
  for (const [name, image] of layout) {
    const chrSet = objects.find(o => o.name === name).chr ?? "enemies";
    if (!pages[chrSet]) throw new Error(`object ${name}: unknown chr "${chrSet}"`);
    for (const s of image.sprites) {
      const page = pages[chrSet][s.vram];
      if (!page) throw new Error(`object ${name}: vram ${s.vram} has no CHR the editor can draw`);
      // 8x16 sprites: the even tile on top, a vertical flip swaps the halves too
      const halves = [s.tile & 0x3e, (s.tile & 0x3e) + 1];
      if (s.attr & SPR_FLIP_V) halves.reverse();
      halves.forEach((t, half) => {
        const px = decodeTile(page.subarray(t * 16, t * 16 + 16));
        for (let i = 0; i < 64; i++) {
          let tx = i & 7, ty = i >> 3;
          if (s.attr & SPR_FLIP_H) tx = 7 - tx;
          if (s.attr & SPR_FLIP_V) ty = 7 - ty;
          const color = px[ty * 8 + tx];
          if (color === 0) continue;
          const x = image.x + image.originX + s.x + (i & 7), y = image.y + image.originY + s.y + half * 8 + (i >> 3);
          data.set([...LDTK_NES_RGB[palettes.ground[16 + s.palette * 4 + color] & 0x3f], 255], (y * width + x) * 4);
        }
      });
    }
  }
  return png.encode({ width, height, data });
}

function ldtkLayerDef(identifier, uid, type, extra = {}) {
  return {
    identifier, uid, type, __type: type, doc: null, uiColor: null, gridSize: LDTK_GRID,
    guideGridWid: 0, guideGridHei: 0, displayOpacity: 1, inactiveOpacity: 0.6, hideInList: false,
    hideFieldsWhenInactive: true, canSelectWhenInactive: true, renderInWorldView: true,
    pxOffsetX: 0, pxOffsetY: 0, parallaxFactorX: 0, parallaxFactorY: 0, parallaxScaling: true,
    requiredTags: [], excludedTags: [], autoTilesKilledByOtherLayerUid: null, uiFilterTags: [],
    useAsyncRender: false, intGridValues: [], intGridValuesGroups: [], autoRuleGroups: [],
    autoSourceLayerDefUid: null, tilesetDefUid: null, autoTilesetDefUid: null, tilePivotX: 0, tilePivotY: 0,
    biomeFieldUid: null, ...extra,
  };
}

function ldtkLayerInstance(def, level, iid, extra = {}) {
  return {
    __identifier: def.identifier, __type: def.type, __cWid: level.pxWid / LDTK_GRID,
    __cHei: level.pxHei / LDTK_GRID, __gridSize: LDTK_GRID, __opacity: 1, __pxTotalOffsetX: 0,
    __pxTotalOffsetY: 0, __tilesetDefUid: null, __tilesetRelPath: null, iid, levelId: level.uid,
    layerDefUid: def.uid, pxOffsetX: 0, pxOffsetY: 0, visible: true, optionalRules: [], intGridCsv: [],
    autoLayerTiles: [], seed: 1000, overrideTilesetUid: null, gridTiles: [], entityInstances: [], ...extra,
  };
}

// Adds the enemy layer on top of the others, in the layer defs and in every level, if it isn't there yet
function ldtkEnsureEnemyLayer(project) {
  const layers = project.defs.layers;
  let def = layers.find(l => l.identifier === LDTK_ENEMY_LAYER);
  if (!def) {
    def = ldtkLayerDef(LDTK_ENEMY_LAYER, LDTK_ENEMY_LAYER_UID, "Entities", { uiColor: "#E0504B" });
    layers.unshift(def);
  }
  def.requiredTags = [LDTK_ENEMY_TAG];
  for (const l of layers) {
    if (l !== def && l.type === "Entities" && !l.excludedTags.includes(LDTK_ENEMY_TAG)) l.excludedTags.push(LDTK_ENEMY_TAG);
  }
  for (const level of [...project.levels, ...project.worlds.flatMap(w => w.levels)]) {
    if (level.layerInstances.some(i => i.layerDefUid === def.uid)) continue;
    const iid = `00000000-0000-4000-9000-${String(level.uid).padStart(12, "0")}`;
    level.layerInstances.splice(layers.indexOf(def), 0, ldtkLayerInstance(def, level, iid));
  }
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
  defs.tilesets = [...LDTK_AREAS.map(a => ldtkTilesetDef(ctx, a)), ldtkObjectsTilesetDef(ctx),
    ...defs.tilesets.filter(t => !ldtkIsGen(t))];
  defs.enums = [...LDTK_ENUM_NAMES.map(n => ldtkEnumDef(ctx, n)), ...defs.enums.filter(e => !ldtkIsGen(e))];

  defs.entities = [...ctx.placeableEnemies.map(e => ldtkEnemyDef(ctx, e)), ...defs.entities.filter(e => !ldtkIsGen(e))];
  ldtkEnsureEnemyLayer(project);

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
  // Match LDtk's own save so that saving from the editor doesn't rewrite the whole file
  return JSON.stringify(project, null, project.minifyJson ? undefined : "\t") + "\n";
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    LDTK_VERSION, LDTK_AREAS, LDTK_ENUM_NAMES, LDTK_LANDFORM_LAYER, LDTK_ENEMY_LAYER, LDTK_ENEMY_TAG,
    LDTK_PLACEABLE_ENEMIES, ldtkFieldDef, ldtkEntityDef, ldtkLayerDef, ldtkLayerInstance,
    ldtkTilesetUid, ldtkEnumUid, ldtkGroupUid, ldtkRuleUid,
    ldtkParseEnemies, ldtkParsePalettes, ldtkBuildContext, ldtkRenderTileset, ldtkRenderObjects,
    ldtkMinimizeMasks, ldtkApplyGenerated, ldtkSerialize,
  };
}
