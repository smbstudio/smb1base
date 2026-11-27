; Resets levels/project.ldtk to a blank project. THIS DISCARDS EVERY EDIT MADE TO THAT FILE.
; Normal updates only need `js65 build`. Run from the repository root (reload LDtk with Ctrl+R afterwards if it didn't that for you)
; This generates the initial levels from the vanilla level layout and should really only be used if i had some bug
; and need to reset it.
;   js65 build -p src/gen/make_template.json

.segment "LDTK_PROJECT" :mem 0 :size $100000 :off 0 :out "levels/project.ldtk"

.jsinput metatilefile, "metatiles/metatiles.json"
.jsinput constantsfile, "inc/constants.inc"
.jsinclude "src/gen/landform.js"
.jsinclude "src/gen/ldtk_gen.js"
.jsbegin

// The blank project: layers, entities and level fields. ldtk_gen.js adds the generated definitions.
const GRID = 16;
// One page is 16x13 metatiles. The GridVania world grid makes LDtk resize levels in whole pages.
const PAGE_W = 16 * GRID, PAGE_H = 13 * GRID;
const LEVEL_W = 2 * PAGE_W, LEVEL_H = PAGE_H;
const GROUND_TILESET = ldtkTilesetUid("ground");
const GROUND_PATH = "tilesets/gen_ground.png";
const UID = { Entities: 1, Foreground: 2, Landform: 3, Background: 5, BackgroundAuto: 6, level: 500 };
const ENT = {};
["Enemy", "PipeEntrance", "PipeExit", "Text", "LoopTrigger", "Checkpoint", "Start", "Frenzy", "ScrollLock"].forEach((n, i) => { ENT[n] = 11 + i; });

let nextFieldUid = 101;
function field(identifier, kind, opts = {}) {
  const enumName = kind.startsWith("gen_") ? kind.slice(4) : null;
  const isRef = kind === "EntityRef";
  return {
    identifier, doc: null, uid: nextFieldUid++,
    __type: enumName ? "LocalEnum." + kind : kind,
    type: enumName ? `F_Enum(${ldtkEnumUid(enumName)})` : "F_" + kind,
    isArray: false, canBeNull: opts.nullable ?? false, arrayMinLength: null, arrayMaxLength: null,
    editorDisplayMode: isRef ? "RefLinkBetweenCenters" : "NameAndValue", editorDisplayScale: 1,
    editorDisplayPos: "Beneath", editorLinkStyle: "CurvedArrow", editorDisplayColor: null,
    editorAlwaysShow: false, editorShowInWorld: true, editorCutLongValues: true,
    editorTextSuffix: null, editorTextPrefix: null, useForSmartColor: false, exportToToc: false,
    searchable: false, max: null, regex: null, acceptFileTypes: null, textLanguageMode: null,
    symmetricalRef: false, autoChainRef: false, allowOutOfLevelRef: isRef,
    allowedRefs: isRef ? "OnlySpecificEntity" : "Any", allowedRefsEntityUid: isRef ? ENT.PipeExit : null,
    allowedRefTags: [], tilesetUid: null,
    min: opts.min ?? null,
    defaultOverride: opts.default === undefined ? null : { id: "V_" + (enumName ? "String" : kind), params: [opts.default] },
  };
}

function entity(name, color, fields, opts = {}) {
  const size = opts.size ?? GRID;
  return {
    identifier: name, uid: ENT[name], tags: [], exportToToc: false, allowOutOfBounds: false, doc: null,
    width: size, height: size, resizableX: !!opts.resizable, resizableY: !!opts.resizable,
    minWidth: null, maxWidth: null, minHeight: null, maxHeight: null, keepAspectRatio: false,
    tileOpacity: 1, fillOpacity: 0.25, lineOpacity: 1, hollow: false, color, renderMode: "Rectangle",
    showName: true, tilesetId: null, tileRenderMode: "FitInside", tileRect: null, uiTileRect: null,
    nineSliceBorders: [], maxCount: 0, limitScope: "PerLevel", limitBehavior: "MoveLastOne",
    pivotX: 0, pivotY: 0, fieldDefs: fields,
  };
}

const trigger = { resizable: true };
const entities = [
  entity("Enemy", "#E0504B", [field("id", "gen_EnemyId"), field("hardMode", "Bool", { default: false }),
    field("respawn", "Bool", { default: false })]),
  entity("PipeEntrance", "#4FB84F", [field("exit", "EntityRef", { nullable: true }),
    field("sideways", "Bool", { default: false })], trigger),
  entity("PipeExit", "#2E8B57", [field("style", "gen_EntranceStyle")]),
  // The box is only the trigger. tileX/tileY are where the text is drawn, in 8x8 tiles from the level's top
  // left. String (unlike Text) is a single line in LDtk.
  entity("Text", "#C9A227", [field("tileX", "Int", { default: 0, min: 0 }),
    field("tileY", "Int", { default: 0, min: 0 }), field("text", "String")], trigger),
  entity("LoopTrigger", "#B04FD6", [field("rewind", "Int", { default: 512 }), field("pass", "Int", { default: 0 })], trigger),
  entity("Checkpoint", "#F5C542", [], trigger),
  entity("Start", "#3D8BFD", [field("style", "gen_EntranceStyle")]),
  entity("Frenzy", "#FF8C42", [field("kind", "gen_EnemyId"), field("enable", "Bool", { default: true })], trigger),
  entity("ScrollLock", "#7F7F7F", [field("lock", "Bool", { default: true })], trigger),
];

const levelFields = [
  // World and level as displayed (1-1 is 1, 1). World 0 marks a sub area, where level is just its unique id.
  [field("world", "Int", { default: 1, min: 0 }), 1],
  [field("level", "Int", { default: 1, min: 0 }), 1],
  [field("scrollMode", "gen_ScrollMode", { default: "h_1way" }), "h_1way"],
  [field("areaType", "gen_AreaType", { default: "ground" }), "ground"],
  [field("timer", "Int", { default: 400 }), 400],
  [field("music", "gen_Music", { default: "ground" }), "ground"],
  [field("worldBehavior", "gen_WorldBehavior", { default: "default" }), "default"],
];

function layerDef(identifier, type, extra = {}) {
  return {
    identifier, uid: UID[identifier], type, __type: type, doc: null, uiColor: null, gridSize: GRID,
    guideGridWid: 0, guideGridHei: 0, displayOpacity: 1, inactiveOpacity: 0.6, hideInList: false,
    hideFieldsWhenInactive: true, canSelectWhenInactive: true, renderInWorldView: true,
    pxOffsetX: 0, pxOffsetY: 0, parallaxFactorX: 0, parallaxFactorY: 0, parallaxScaling: true,
    requiredTags: [], excludedTags: [], autoTilesKilledByOtherLayerUid: null, uiFilterTags: [],
    useAsyncRender: false, intGridValues: [], intGridValuesGroups: [], autoRuleGroups: [],
    autoSourceLayerDefUid: null, tilesetDefUid: null, autoTilesetDefUid: null, tilePivotX: 0, tilePivotY: 0,
    biomeFieldUid: null, ...extra,
  };
}

// Plain user-owned auto rules (one IntGrid value -> one metatile) so BackgroundAuto isn't empty
function sampleGroup(uid, name, valueToTile) {
  const rules = Object.entries(valueToTile).map(([value, tile], i) => sampleRule(uid * 10 + i, Number(value), tile));
  return {
    uid, name, color: null, icon: null, active: true, isOptional: false, collapsed: false,
    usesWizard: false, biomeRequirementMode: 0, requiredBiomeValues: [], rules,
  };
}
function sampleRule(uid, value, tile) {
  return {
    uid, active: true, size: 1, pattern: [value], tileMode: "Single", tileRectsIds: [[tile]], tileIds: null,
    flipX: false, flipY: false, breakOnMatch: true, chance: 1, alpha: 1, checker: "None",
    xModulo: 1, yModulo: 1, xOffset: 0, yOffset: 0, pivotX: 0, pivotY: 0, tileXOffset: 0, tileYOffset: 0,
    tileRandomXMin: 0, tileRandomXMax: 0, tileRandomYMin: 0, tileRandomYMax: 0, outOfBoundsValue: null,
    invalidated: true, perlinActive: false, perlinSeed: 0, perlinScale: 0.2, perlinOctaves: 2,
  };
}
const intValue = (value, identifier, color) => ({ value, identifier, color, tile: null, groupUid: 0 });

const layers = [
  // Order matters: hand-drawn tile layers sit above the auto-layers they override, and the importer
  // resolves each cell the same way (Foreground over Landform, Background over BackgroundAuto)
  layerDef("Entities", "Entities", { uiColor: "#E0504B" }),
  layerDef("Foreground", "Tiles", { tilesetDefUid: GROUND_TILESET }),
  layerDef("Landform", "IntGrid", { autoTilesetDefUid: GROUND_TILESET }),
  layerDef("Background", "Tiles", { tilesetDefUid: GROUND_TILESET }),
  layerDef("BackgroundAuto", "IntGrid", {
    autoTilesetDefUid: GROUND_TILESET,
    intGridValues: [intValue(1, "water", "#3D8BFD")],
    autoRuleGroups: [sampleGroup(32, "Background", { 1: 135 })],
  }),
];

const startStyleFieldUid = entities.find(e => e.identifier === "Start").fieldDefs[0].uid;
const cols = LEVEL_W / GRID, rows = LEVEL_H / GRID;
const fixedIid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const layerInstances = layers.map((def, i) => {
  const isEntities = def.type === "Entities";
  const hasTileset = def.autoTilesetDefUid || def.tilesetDefUid;
  return {
    __identifier: def.identifier, __type: def.type, __cWid: cols, __cHei: rows, __gridSize: GRID, __opacity: 1,
    __pxTotalOffsetX: 0, __pxTotalOffsetY: 0, __tilesetDefUid: hasTileset ? GROUND_TILESET : null,
    __tilesetRelPath: hasTileset ? GROUND_PATH : null, iid: fixedIid(100 + i), levelId: UID.level,
    layerDefUid: def.uid, pxOffsetX: 0, pxOffsetY: 0, visible: true, optionalRules: [],
    intGridCsv: def.type === "IntGrid" ? new Array(cols * rows).fill(0) : [], autoLayerTiles: [],
    seed: 1000 + i, overrideTilesetUid: null, gridTiles: [],
    entityInstances: isEntities ? [{
      __identifier: "Start", __grid: [2, rows - 3], __pivot: [0, 0], __tags: [], __tile: null,
      __smartColor: "#3D8BFD", iid: fixedIid(200), width: GRID, height: GRID, defUid: ENT.Start,
      px: [2 * GRID, (rows - 3) * GRID], __worldX: 2 * GRID, __worldY: (rows - 3) * GRID,
      fieldInstances: [{
        __identifier: "style", __type: "LocalEnum.gen_EntranceStyle", __value: "walk", __tile: null,
        defUid: startStyleFieldUid, realEditorValues: [{ id: "V_String", params: ["walk"] }],
      }],
    }] : [],
  };
});

const project = {
  __header__: {
    fileType: "LDtk Project JSON", app: "LDtk", doc: "https://ldtk.io/json",
    schema: "https://ldtk.io/files/JSON_SCHEMA.json", appAuthor: "Sebastien 'deepnight' Benard",
    appVersion: LDTK_VERSION, url: "https://ldtk.io",
  },
  iid: fixedIid(1), jsonVersion: LDTK_VERSION, appBuildId: 473703, nextUid: 1000,
  identifierStyle: "Free", toc: [], worldLayout: "GridVania", worldGridWidth: PAGE_W, worldGridHeight: PAGE_H,
  defaultLevelWidth: LEVEL_W, defaultLevelHeight: LEVEL_H, defaultPivotX: 0, defaultPivotY: 0,
  defaultGridSize: GRID, defaultEntityWidth: GRID, defaultEntityHeight: GRID,
  bgColor: "#40465B", defaultLevelBgColor: "#9290FF", minifyJson: false, externalLevels: false,
  exportTiled: false, simplifiedExport: false, imageExportMode: "None", exportLevelBg: true, exportPng: null,
  pngFilePattern: null, backupOnSave: false, backupLimit: 10, backupRelPath: null,
  levelNamePattern: "Level_%idx", tutorialDesc: null, customCommands: [], flags: [], __FORCED_REFS: {},
  defs: {
    layers, entities, tilesets: [], enums: [], externalEnums: [], levelFields: levelFields.map(f => f[0]),
  },
  levels: [{
    identifier: "Template", iid: fixedIid(2), uid: UID.level, worldX: 0, worldY: 0, worldDepth: 0,
    pxWid: LEVEL_W, pxHei: LEVEL_H, __bgColor: "#9290FF", bgColor: null, useAutoIdentifier: false,
    bgRelPath: null, bgPos: null, bgPivotX: 0.5, bgPivotY: 0.5, __smartColor: "#ADB0B8", __bgPos: null,
    externalRelPath: null, __neighbours: [],
    fieldInstances: levelFields.map(([def, value]) => ({
      __identifier: def.identifier, __type: def.__type, __value: value, __tile: null, defUid: def.uid,
      realEditorValues: [{ id: def.defaultOverride?.id ?? "V_String", params: [value] }],
    })),
    layerInstances,
  }],
  worlds: [], dummyWorldIid: fixedIid(3),
};

ldtkApplyGenerated(project, ldtkBuildContext(metatilefile.text, constantsfile.text));
const bytes = new TextEncoder().encode(ldtkSerialize(project));

a.segment("LDTK_PROJECT");
a.org(0);
// A single a.byte call with too many bytes overflows the call stack
for (let i = 0; i < bytes.length; i += 0x4000) a.byte(Array.from(bytes.subarray(i, i + 0x4000)));
.jsend
