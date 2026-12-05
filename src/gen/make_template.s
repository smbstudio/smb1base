; Resets levels/project.ldtk to the vanilla game (see src/gen/vanilla_ldtk.js). THIS DISCARDS EVERY EDIT MADE TO THAT FILE.
; Normal updates only need `js65 build`. Run from the repository root (reload LDtk with Ctrl+R afterwards if it didn't that for you)
; This generates the initial levels from the vanilla level layout and should really only be used if i had some bug
; and need to reset it.
;   js65 build -p src/gen/make_template.json

.segment "LDTK_PROJECT" :mem 0 :size $4000000 :off 0 :out "levels/project.ldtk"

.jsinput settingsFile, "project_settings.json"
.jsinput userSettingsFiles, "user_settings.jso?"
.jsinput playerAnimationDefaultsFile, "src/player_animation_defaults.json"
.jsinclude "src/settings_overrides.js"
.jsinclude "src/gen/landform.js"
.jsinclude "src/gen/ldtk_gen.js"
.jsinput levelvanillafile, "src/level_vanilla.s"
.jsinput levelcommonfile, "src/level_common.s"
.jsinput commonfile, "src/common.s"
.jsinput playerfile, "src/player.s"
.jsinclude "src/gen/vanilla_decode.js"
.jsinclude "src/gen/vanilla_ldtk.js"
.jsbegin

// The blank project: layers, entities and level fields. ldtk_gen.js adds the generated definitions.
const GRID = 16;
// One page is 16x13 metatiles. The GridVania world grid makes LDtk resize levels in whole pages.
const PAGE_W = 16 * GRID, PAGE_H = 13 * GRID;
const LEVEL_W = 2 * PAGE_W, LEVEL_H = PAGE_H;
const defaults = parseProjectSettings(settingsFile.text, playerAnimationDefaultsFile.text);
const settings = applySettingsOverrides(defaults, userSettingsText(userSettingsFiles));
const ctx = ldtkBuildContext(JSON.stringify(settings));
const GROUND_TILESET = ldtkTilesetUid(ctx, "ground");
const GROUND_PATH = "tilesets/gen_ground.png";
const UID = { Entities: 1, Foreground: 2, Landform: 3, Background: 5, [LDTK_BACKGROUND_AUTO_LAYER]: 6, level: 500 };
const ENT = {};
["PipeEntrance", "PipeExit", "Text", "LoopTrigger", "Checkpoint", "Start", "Frenzy", "ScrollLock", "Whirlpool", "FallExit"].forEach((n, i) => { ENT[n] = 11 + i; });

let nextFieldUid = 101;
const field = (identifier, kind, opts = {}) => ldtkFieldDef(identifier, nextFieldUid++, kind,
  kind === "EntityRef" ? { ...opts, refUid: ENT.PipeExit } : opts);

const entity = (name, color, fields, opts) => ldtkEntityDef(name, ENT[name], color, fields, opts);

const trigger = { resizable: true };
const entities = [
  entity("PipeEntrance", "#4FB84F", [field("exit", "EntityRef", { nullable: true }),
    field("sideways", "Bool", { default: false })], trigger),
  entity("PipeExit", "#2E8B57", [field("style", "gen_EntranceStyle")]),
  // The box is only the trigger. tileX/tileY are where the text is drawn, in 8x8 tiles from the level's top
  // left. String (unlike Text) is a single line in LDtk.
  entity("Text", "#C9A227", [field("tileX", "Int", { default: 0, min: 0 }),
    field("tileY", "Int", { default: 0, min: 0 }), field("text", "String")], trigger),
  entity("LoopTrigger", "#B04FD6", [field("rewind", "Int", { default: 512 }), field("pass", "Int", { default: 0 })], trigger),
  // style: how the player enters when restarting here
  entity("Checkpoint", "#F5C542", [field("style", "gen_EntranceStyle", { default: "walk" })], trigger),
  entity("Start", "#3D8BFD", [field("style", "gen_EntranceStyle")]),
  entity("Frenzy", "#FF8C42", [field("kind", "gen_EnemyId"), field("enable", "Bool", { default: true })], trigger),
  entity("ScrollLock", "#7F7F7F", [field("lock", "Bool", { default: true })], trigger),
  // The box is the whirlpool's horizontal extent
  entity("Whirlpool", "#1E6FD9", [], trigger),
  // Falling into the box (the bottom row of a cloud level) leaves through exit
  entity("FallExit", "#8FD3FF", [field("exit", "EntityRef", { nullable: true })], trigger),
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
  [field("paletteVariant", "gen_PaletteVariant", { default: "default" }), "default"],
  // Coins needed in this level for the hidden 1-up in the next one. 0: this level doesn't award it
  [field("hidden1UpCoins", "Int", { default: 0, min: 0 }), 0],
];

const layerDef = (identifier, type, extra) => ldtkLayerDef(identifier, UID[identifier], type, extra);

// Plain user-owned auto rules (one IntGrid value -> one metatile) so the background auto layer isn't empty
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
  // resolves each cell the same way (Foreground over Landform, Background over Background_Auto)
  layerDef("Entities", "Entities", { uiColor: "#E0504B" }),
  layerDef("Foreground", "Tiles", { tilesetDefUid: GROUND_TILESET }),
  layerDef("Landform", "IntGrid", { autoTilesetDefUid: GROUND_TILESET }),
  layerDef("Background", "Tiles", { tilesetDefUid: GROUND_TILESET }),
  layerDef(LDTK_BACKGROUND_AUTO_LAYER, "IntGrid", {
    autoTilesetDefUid: GROUND_TILESET,
    intGridValues: [intValue(1, "water", "#3D8BFD")],
    autoRuleGroups: [sampleGroup(32, "Background", { 1: 135 })],
  }),
];

const startStyleFieldUid = entities.find(e => e.identifier === "Start").fieldDefs[0].uid;
const cols = LEVEL_W / GRID, rows = LEVEL_H / GRID;
const fixedIid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const levelSize = { uid: UID.level, pxWid: LEVEL_W, pxHei: LEVEL_H };
const layerInstances = layers.map((def, i) => {
  const hasTileset = def.autoTilesetDefUid || def.tilesetDefUid;
  return ldtkLayerInstance(def, levelSize, fixedIid(100 + i), {
    __tilesetDefUid: hasTileset ? GROUND_TILESET : null,
    __tilesetRelPath: hasTileset ? GROUND_PATH : null, seed: 1000 + i,
    intGridCsv: def.type === "IntGrid" ? new Array(cols * rows).fill(0) : [],
    entityInstances: def.type === "Entities" ? [{
      __identifier: "Start", __grid: [2, rows - 3], __pivot: [0, 0], __tags: [], __tile: null,
      __smartColor: "#3D8BFD", iid: fixedIid(200), width: GRID, height: GRID, defUid: ENT.Start,
      px: [2 * GRID, (rows - 3) * GRID], __worldX: 2 * GRID, __worldY: (rows - 3) * GRID,
      fieldInstances: [{
        __identifier: "style", __type: "LocalEnum.gen_EntranceStyle", __value: "walk", __tile: null,
        defUid: startStyleFieldUid, realEditorValues: [{ id: "V_String", params: ["walk"] }],
      }],
    }] : [],
  });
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
  bgColor: "#40465B", defaultLevelBgColor: "#9290FF", minifyJson: true, externalLevels: false,
  exportTiled: false, simplifiedExport: false, imageExportMode: "None", exportLevelBg: true, exportPng: null,
  pngFilePattern: null, backupOnSave: true, backupLimit: 10, backupRelPath: null,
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

ldtkApplyGenerated(project, ctx);
// Replace the blank template level with the vanilla game
const vanillaLib = vanillaLoad({ level: levelvanillafile.text, levelCommon: levelcommonfile.text,
  common: commonfile.text, player: playerfile.text });
// One LDtk world per game world. The project wide layout fields are null in multi world projects.
project.worlds = vanillaLdtkWorlds(vanillaLib, project, ctx);
vanillaLdtkLandforms(project, ctx);
ldtkApplyLevelPalettes(project, ctx);
project.levels = [];
project.flags.push("MultiWorlds");
Object.assign(project, { worldLayout: null, worldGridWidth: null, worldGridHeight: null,
  defaultLevelWidth: null, defaultLevelHeight: null });
const bytes = new TextEncoder().encode(ldtkSerialize(project));

a.segment("LDTK_PROJECT");
a.org(0);
// A single a.byte call with too many bytes overflows the call stack
for (let i = 0; i < bytes.length; i += 0x4000) a.byte(Array.from(bytes.subarray(i, i + 0x4000)));
.jsend
