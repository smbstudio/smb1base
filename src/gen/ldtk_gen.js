// Generator side of the LDtk tooling shared by src/gen/ldtk_tools.s, src/gen/make_template.s

const LDTK_VERSION = "1.5.3";
const LDTK_ENUM_NAMES = ["MetatileBehavior", "EnemyId", "AreaType", "ScrollMode", "Music", "WorldBehavior", "EntranceStyle", "PaletteVariant"];
const LDTK_LANDFORM_LAYER = "Landform";
const LDTK_BACKGROUND_AUTO_LAYER = "Background_Auto";
const LDTK_ENEMY_LAYER = "Enemies";
const LDTK_ENEMY_TAG = "enemy";
const LDTK_GRID = 16;

// Objects from project_settings.json that get their own placeable entity. Objects only the game spawns
// (frenzies, bowser flame, cannon bullet bills, power-ups, vine, flags) are left out.
const LDTK_PLACEABLE_ENEMIES = [
  "GreenKoopa", "RedKoopa", "GreenParatroopaJump", "RedParatroopa", "GreenParatroopaFly", "BuzzyBeetle",
  "Goomba", "HammerBro", "PiranhaPlant", "Bloober", "GreyCheepCheep", "RedCheepCheep", "Podoboo", "Lakitu",
  "Spiny", "ShortFirebar_CW", "ShortFirebar_CWFast", "ShortFirebar_CCW", "ShortFirebar_CCWFast",
  "LongFirebar_CW", "BalancePlatformObject", "VerticalPlatformObject", "LargeLiftUpPlatformObject", "LargeLiftDownPlatformObject",
  "HorizontalPlatformObject", "DropPlatformObject", "RightPlatformObject", "SmallLiftUpPlatformObject", "SmallLiftDownPlatformObject",
  "Bowser", "JumpspringObject", "RetainerObject", "BulletBill_CannonVar",
];

// paletteVariant values that load BG colors over the area palette, so they get their own tileset image.
// night only changes the backdrop color, which the level background shows through color 0.
const LDTK_TILESET_VARIANTS = ["snow", "night_snow", "castle", "mushroom"];
const ldtkTilesetUid = (ctx, area, variant = "default") => {
  const v = LDTK_TILESET_VARIANTS.indexOf(variant);
  return v < 0 ? 1000001 + ctx.areas.indexOf(area) : 1000020 + ctx.areas.indexOf(area) * LDTK_TILESET_VARIANTS.length + v;
};
const ldtkEnumUid = name => 1000101 + LDTK_ENUM_NAMES.indexOf(name);
const ldtkGroupUid = setIndex => 1000201 + setIndex;
const ldtkRuleUid = (setIndex, n) => 2000000 + setIndex * 1000 + n;
// Placed entities refer to these, so they come from the enemy id rather than the list position
const ldtkEnemyUid = value => 1000300 + value;
const ldtkEnemyFieldUid = (value, n) => 1100000 + value * 10 + n;
const LDTK_ENEMY_LAYER_UID = 1000401;

function ldtkDisplayName(name) {
  return name
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .replace(/[_\s]+/g, " ")
    .replace(/\b[a-z]/g, letter => letter.toUpperCase());
}

const LDTK_STATIC_ENUMS = {
  ScrollMode: ["h_1way", "h_2way", "v_1way_up", "v_1way_down", "v_2way", "four_way"],
  Music: ["ground", "underground", "water", "castle", "cloud", "silence"],
  WorldBehavior: ["default", "bowser", "retainer", "lakitu"],
  EntranceStyle: ["pipe_rise", "side_pipe", "vine", "fall_in", "walk", "autowalk_intro"],
  PaletteVariant: ["default", "night", "snow", "night_snow", "castle", "mushroom"],
};

const LDTK_NES_RGB = [
  "666666 002A88 1412A7 3B00A4 5C007E 6E0040 6C0600 561D00 333500 0B4800 005200 004F08 00404D 000000 000000 000000",
  "ADADAD 155FD9 4240FF 7527FE A01ACC B71E7B B53120 994E00 6B6D00 388700 0C9300 008F32 007C8D 000000 000000 000000",
  "FFFEFF 64B0FF 9290FF C676FF F36AFF FE6ECC FE8170 EA9E22 BCBE00 88D800 5CE430 45E082 48CDDE 4F4F4F 000000 000000",
  "FFFEFF C0DFFF D3D2FF E8C8FF FBC2FF FEC4EA FECCC5 F7D8A5 E4E594 CFEF96 BDF4AB B3F3CC B5EBF2 B8B8B8 000000 000000",
].join(" ").split(" ").map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)));

const ldtkHex = s => parseInt(String(s).replace("$", ""), 16);

// Enemy ids come from the same data the game's constants are generated from
function ldtkParseEnemies(objects) {
  return objects
    .map(o => ({ name: o.name, value: o.id }))
    .sort((a, b) => a.value - b.value);
}

const LDTK_OBJECTS_TILESET_UID = 1000010;
const LDTK_OBJECTS_TILESET_WIDTH = 256;
const SPR_FLIP_H = 0x40, SPR_FLIP_V = 0x80;

// The name references use, matching checkMetasprites: frame "Walking 1" of KOOPA is KOOPA_WALKING_1
const ldtkMetaspriteName = m => m.frame === undefined ? m.object
  : `${m.object}_${m.frame.trim().toUpperCase().replace(/[\s_]+/g, "_")}`;

// The metasprite tools show an object with: its preview, or else the first frame of its first state
const ldtkObjectFrame = object => object.preview ?? Object.values(object.states ?? {})[0]?.frames[0];

// The sprites of an object's preview frame, the same layout src/metasprite.s builds (the unmirrored data).
// x/y are relative to the object's 16x16 entity box, whose top left is the object position + (0, 8): where a
// 1x2 metasprite with no offset draws.
function ldtkObjectSprites(json, object) {
  const frame = ldtkObjectFrame(object);
  if (!frame) return null;
  const byName = new Map(json.metasprites.map(m => [ldtkMetaspriteName(m), m]));
  let entry = byName.get(frame);
  while (entry.duplicate) entry = byName.get(entry.duplicate);
  const defaults = json.object_defaults[entry.object] ?? {};
  const get = (field, fallback) => entry[field] ?? defaults[field] ?? fallback;
  const palette = get("palette") | (object.palette ?? 0);
  const xOff = get("x_offset", 0), yOff = get("y_offset", 0) - 8;
  return entry.sprites.map(s => ({
    tile: ldtkHex(s.tile), vram: s.vram ?? get("vram", 0), x: s.x + xOff, y: s.y + yOff,
    attr: (s.flip_h ? SPR_FLIP_H : 0) | (s.flip_v ? SPR_FLIP_V : 0),
    palette: s.force_palette ?? palette,
    chr: get("chr", "enemies"),
  }));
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

function ldtkLevelPalette(json, palettes, area, variant) {
  const pal = [...palettes[variant === "castle" ? "castle" : area]];
  const over = { snow: "day_snow", night_snow: "night_snow", mushroom: "mushroom" }[variant];
  if (over) pal.splice(0, 4, ...json.palettes[over].map(ldtkHex));
  else if (variant === "night") pal[0] = ldtkHex(json.palettes.bg_color_ctrl[0]);
  else if (variant === "default") pal[0] = ldtkHex(json.area_types.find(a => a.name === area).background_color);
  return pal;
}

// create a full list of all area + variant tilesets for showing the right tiles in the editor
function ldtkTilesets(ctx) {
  return ["default", ...LDTK_TILESET_VARIANTS].flatMap(variant => ctx.areas.map(area => ({
    area, variant, name: variant === "default" ? area : `${area}_${variant}`, uid: ldtkTilesetUid(ctx, area, variant),
  })));
}

const ldtkColorHex = color => "#" + LDTK_NES_RGB[color & 0x3f].map(c => c.toString(16).padStart(2, "0")).join("").toUpperCase();

// Everything generated comes from project_settings.json
function ldtkBuildContext(settingsText) {
  const json = JSON.parse(settingsText);
  // Only what the generator reads, so that unrelated settings don't change ldtk_tools.s's hash
  const objectsJson = { objects: json.objects, object_defaults: json.object_defaults, metasprites: json.metasprites };
  const areas = json.area_types.map(a => a.name);
  // The 32 bytes of each area's palette, BG then sprites
  const palettes = Object.fromEntries(json.area_types.map(a =>
    [a.name, [...a.tile_palettes, ...a.sprite_palettes].flat().map(ldtkHex)]));
  const levelPalettes = Object.fromEntries(areas.map(area => [area, Object.fromEntries(
    LDTK_STATIC_ENUMS.PaletteVariant.map(v => [v, ldtkLevelPalette(json, palettes, area, v)]))]));
  const metatiles = json.metatiles.map(m => ({
    ...m, tiles: Object.fromEntries(["top_left", "top_right", "bottom_left", "bottom_right"].map(k => [k, ldtkHex(m[k])])),
  }));
  const ids = new Set(metatiles.map(m => m.id));
  for (const id of ids) if (id > 255) throw new Error("metatile id " + id + " doesn't fit the 16x16 tileset");
  const resolved = landformBuildSets(json.landforms, ids);
  const enemies = ldtkParseEnemies(json.objects);
  const placeableEnemies = LDTK_PLACEABLE_ENEMIES.map(name => {
    const e = enemies.find(e => e.name === name);
    if (!e) throw new Error("enemy " + name + " is not in project_settings.json");
    return e;
  });
  return {
    areas,
    palettes,
    levelPalettes,
    metatiles,
    placeableEnemies,
    objectImages: ldtkLayoutObjects(objectsJson, placeableEnemies),
    landforms: json.landforms.map((l, i) => ({
      id: l.id, name: l.name, tiles: resolved[i],
      layer: l.layer === "background" ? LDTK_BACKGROUND_AUTO_LAYER : LDTK_LANDFORM_LAYER,
    })),
    enemies,
    objectsJson,
    behaviors: [...new Set(metatiles.map(m => m.behavior).filter(Boolean))],
  };
}

function ldtkEnumValues(ctx, name) {
  if (name === "MetatileBehavior") return ctx.behaviors;
  if (name === "EnemyId") return ctx.enemies.map(e => e.name);
  if (name === "AreaType") return ctx.areas;
  return LDTK_STATIC_ENUMS[name];
}

function ldtkEnumDef(ctx, name) {
  return {
    identifier: "gen_" + name, uid: ldtkEnumUid(name), values: ldtkEnumValues(ctx, name).map(id => (
      { id, tileId: null, color: 0, __tileSrcRect: null, tileRect: null })),
    iconTilesetUid: null, externalRelPath: null, externalFileChecksum: null, tags: [],
  };
}

function ldtkTilesetDef(ctx, { name, uid }) {
  return {
    __cWid: 16, __cHei: 16, identifier: ldtkDisplayName(name).replace(/ /g, "_"), uid,
    relPath: `tilesets/gen_${name}.png`, embedAtlas: null, pxWid: 256, pxHei: 256, tileGridSize: 16,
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
    identifier: "Objects", uid: LDTK_OBJECTS_TILESET_UID, relPath: "tilesets/gen_objects.png", embedAtlas: null,
    pxWid: LDTK_OBJECTS_TILESET_WIDTH, pxHei: ctx.objectImages.height, tileGridSize: LDTK_GRID, spacing: 0, padding: 0,
    tags: [], tagsSourceEnumUid: null, enumTags: [], customData: [], savedSelections: [], cachedPixelData: null,
  };
}

// The entity box stays one metatile and the frame is drawn full size around it (see ldtkLayoutObjects).
// The pivot is per enemy, so an instance's box top left is px - __pivot * 16.
function ldtkEnemyDef(ctx, enemy) {
  const fields = ["hardMode", "respawn"].map((name, n) =>
    ldtkFieldDef(name, ldtkEnemyFieldUid(enemy.value, n), "Bool", { default: false }));
  // LDtk's identifier fields use underscores for word breaks, even with Free naming.
  const identifier = ldtkDisplayName(enemy.name.replace(/Object$/, "")).replace(/ /g, "_");
  const def = ldtkEntityDef(identifier, ldtkEnemyUid(enemy.value), "#E0504B", fields,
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
function ldtkRenderObjects(png, ctx, chr) {
  const { layout, height } = ctx.objectImages;
  const width = LDTK_OBJECTS_TILESET_WIDTH;
  const data = new Uint8Array(width * height * 4);
  const pages = {
    enemies: [null, chr.misc, chr.enemies.subarray(0, 0x400), chr.enemies.subarray(0x400, 0x800)],
    castle: [null, chr.misc, chr.castle.subarray(0, 0x400), chr.castle.subarray(0x400, 0x800)],
    castle_end: [null, chr.misc, chr.castle.subarray(0, 0x400), chr.castle.subarray(0x800, 0xc00)],
  };
  for (const [name, image] of layout) {
    for (const s of image.sprites) {
      const page = pages[s.chr]?.[s.vram];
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
          data.set([...LDTK_NES_RGB[ctx.palettes.ground[16 + s.palette * 4 + color] & 0x3f], 255], (y * width + x) * 4);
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
function ldtkRenderTileset(png, ctx, area, variant, commonChr, areaChr) {
  const pal = ctx.levelPalettes[area][variant];
  const data = new Uint8Array(256 * 256 * 4);
  const tileBytes = t => {
    const src = t < 128 ? commonChr : areaChr;
    return src.subarray((t & 127) * 16, (t & 127) * 16 + 16);
  };
  for (const m of ctx.metatiles) {
    const ox = (m.id & 15) * 16, oy = (m.id >> 4) * 16;
    for (const [quad, qx, qy] of [["top_left", 0, 0], ["top_right", 8, 0], ["bottom_left", 0, 8], ["bottom_right", 8, 8]]) {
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
function ldtkLandformGroups(sets) {
  const lut = landformSlotLut();
  const slotPatterns = Array.from({ length: LANDFORM_SLOT_COUNT }, (_, slot) =>
    ldtkMinimizeMasks(lut.flatMap((s, m) => s === slot ? [m] : [])));
  return sets.map(set => {
    const value = set.id + 1;
    const groupName = ldtkDisplayName(set.name);
    const [firstTile] = set.tiles;
    if (set.tiles.every(tile => tile === firstTile)) {
      return ldtkRuleGroup(ldtkGroupUid(set.id), groupName, [ldtkRule(ldtkRuleUid(set.id, 0), 1, [value], firstTile)]);
    }
    const rules = [];
    for (const [slot, terms] of slotPatterns.entries()) {
      for (const t of terms) {
        const pattern = new Array(9).fill(0);
        pattern[4] = value;
        for (const [dir, bit] of Object.entries(LANDFORM_DIRS)) {
          if (t.care & bit) pattern[LDTK_DIR_CELL[dir]] = (t.value & bit) ? value : -value;
        }
        rules.push(ldtkRule(ldtkRuleUid(set.id, rules.length), 3, pattern, set.tiles[slot]));
      }
    }
    if (rules.length >= 1000) throw new Error("too many rules for landform set " + set.name);
    return ldtkRuleGroup(ldtkGroupUid(set.id), groupName, rules);
  });
}

const ldtkHasLegacyPrefix = name => typeof name === "string" && name.startsWith("gen_");

// Replaces every generator-owned definition in the parsed .ldtk and leaves the rest alone.
function ldtkApplyGenerated(project, ctx) {
  const defs = project.defs;
  const tilesets = [...ldtkTilesets(ctx).map(t => ldtkTilesetDef(ctx, t)), ldtkObjectsTilesetDef(ctx)];
  const tilesetUids = new Set(tilesets.map(t => t.uid));
  defs.tilesets = [...tilesets, ...defs.tilesets.filter(t => !tilesetUids.has(t.uid) && !ldtkHasLegacyPrefix(t.identifier))];
  defs.enums = [...LDTK_ENUM_NAMES.map(n => ldtkEnumDef(ctx, n)),
    ...defs.enums.filter(e => !ldtkHasLegacyPrefix(e.identifier))];

  const enemies = ctx.placeableEnemies.map(e => ldtkEnemyDef(ctx, e));
  defs.entities = [...enemies, ...defs.entities.filter(e => !ldtkHasLegacyPrefix(e.identifier)
    && !(e.uid >= ldtkEnemyUid(0) && e.uid < ldtkEnemyUid(256)))];

  const backgroundAuto = defs.layers.find(l => l.identifier === LDTK_BACKGROUND_AUTO_LAYER)
    ?? defs.layers.find(l => l.identifier === "BackgroundAuto");
  if (backgroundAuto) backgroundAuto.identifier = LDTK_BACKGROUND_AUTO_LAYER;
  ldtkEnsureEnemyLayer(project);

  // Generated rule group UIDs encode the IntGrid value on that layer.
  for (const layer of defs.layers) {
    const generatedValues = new Set();
    layer.autoRuleGroups = layer.autoRuleGroups.filter(group => {
      const setId = group.uid - ldtkGroupUid(0);
      if (setId >= 0 && setId < 256) {
        generatedValues.add(setId + 1);
        return false;
      }
      return !ldtkHasLegacyPrefix(group.name);
    });
    layer.intGridValues = layer.intGridValues.filter(v =>
      !generatedValues.has(v.value) && !ldtkHasLegacyPrefix(v.identifier));
  }
  const groups = ldtkLandformGroups(ctx.landforms);
  for (const name of [LDTK_LANDFORM_LAYER, LDTK_BACKGROUND_AUTO_LAYER]) {
    const sets = ctx.landforms.filter(set => set.layer === name);
    const layer = defs.layers.find(l => l.identifier === name);
    if (!layer && sets.length) throw new Error(`The .ldtk has no "${name}" layer to put the landform rules on`);
    if (!layer) continue;
    layer.autoRuleGroups = [...sets.map(set => groups[set.id]), ...layer.autoRuleGroups];
    layer.intGridValues = [
      ...sets.map(set => ({
        value: set.id + 1, identifier: groups[set.id].name, color: ldtkLandformColor(set.id), tile: null, groupUid: 0 })),
      ...layer.intGridValues,
    ];
  }

  const enemyNames = new Map(enemies.map(e => [e.uid, e.identifier]));
  for (const level of [...project.levels, ...project.worlds.flatMap(w => w.levels)]) {
    for (const layer of level.layerInstances) {
      if (layer.layerDefUid === backgroundAuto?.uid) layer.__identifier = backgroundAuto.identifier;
      for (const entity of layer.entityInstances) {
        const name = enemyNames.get(entity.defUid);
        if (name) entity.__identifier = name;
      }
    }
  }
  return project;
}

// LDtk has no per level palette, so each level's tile layers use the tileset rendered for its areaType and
// paletteVariant fields, and its background shows the backdrop color. Runs on every build to follow edits to
// those fields. Returns whether anything changed.
function ldtkApplyLevelPalettes(project, ctx) {
  const layerDefs = new Map(project.defs.layers.map(d => [d.uid, d]));
  const generated = new Set(ldtkTilesets(ctx).map(t => t.uid));
  const relPaths = new Map(project.defs.tilesets.map(t => [t.uid, t.relPath]));
  let changed = false;
  const set = (obj, key, value) => {
    if (obj[key] !== value) { obj[key] = value; changed = true; }
  };
  for (const level of [...project.levels, ...project.worlds.flatMap(w => w.levels)]) {
    const field = name => level.fieldInstances.find(f => f.__identifier === name)?.__value;
    const area = field("areaType");
    if (!ctx.areas.includes(area)) continue;
    const variant = ctx.levelPalettes[area][field("paletteVariant")] ? field("paletteVariant") : "default";
    const color = ldtkColorHex(ctx.levelPalettes[area][variant][0]);
    set(level, "bgColor", color);
    set(level, "__bgColor", color);
    const uid = ldtkTilesetUid(ctx, area, variant);
    for (const layer of level.layerInstances) {
      const def = layerDefs.get(layer.layerDefUid);
      const own = def && (def.tilesetDefUid ?? def.autoTilesetDefUid);
      // Leaves layers on tilesets the user added alone
      if (!generated.has(own)) continue;
      set(layer, "overrideTilesetUid", uid === own ? null : uid);
      set(layer, "__tilesetDefUid", uid);
      set(layer, "__tilesetRelPath", relPaths.get(uid));
    }
  }
  return changed;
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
    LDTK_VERSION, LDTK_ENUM_NAMES, LDTK_LANDFORM_LAYER, LDTK_BACKGROUND_AUTO_LAYER, LDTK_ENEMY_LAYER, LDTK_ENEMY_TAG,
    LDTK_PLACEABLE_ENEMIES, ldtkFieldDef, ldtkEntityDef, ldtkLayerDef, ldtkLayerInstance,
    ldtkTilesetUid, ldtkEnumUid, ldtkGroupUid, ldtkRuleUid, ldtkEnemyUid,
    ldtkParseEnemies, ldtkBuildContext, ldtkTilesets, ldtkRenderTileset, ldtkRenderObjects,
    ldtkMinimizeMasks, ldtkApplyGenerated, ldtkApplyLevelPalettes, ldtkSerialize,
  };
}
