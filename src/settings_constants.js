// General mapping from the JSON keys in the project_settings to the ASM_CONSTANT values exported
// as part of the build process.

const bool = v => Number(v.bool());
const hex = v => v.hex();
const color = v => v.color();
const int = (min, max) => v => v.int(min, max);
// 1 based in the file, 0 based in game. max may be a json path. used for things like world number
const oneBased = (min, max) => (v, r) => v.int(min, typeof max === "string" ? r.get(max).value : max) - 1;
const choice = constants => v => constants[v.oneOf(constants)];
const named = name => v => { v.check(v.value === name, `must be "${name}"`); };
const exactly = (length, message) => v => {
  if (message) v.check(Array.isArray(v.value) && v.value.length === length, message);
  v.array({ length });
};
// Fails on keys that no BASE_VALUES entry reads
const mappedKeys = v => {
  const prefix = v.path + ".";
  v.keys(BASE_VALUES.filter(([path]) => path.startsWith(prefix)).map(([path]) => path.slice(prefix.length).split(".")[0]));
};
const colors = (path, prefix, first = 0) => [
  [path, exactly(4)],
  ...[0, 1, 2, 3].map(i => [`${path}[${i}]`, `${prefix}_${first + i}`, color]),
];
const palettes = (path, prefix, first) => [
  [path, exactly(4)],
  ...[0, 1, 2, 3].flatMap(row => colors(`${path}[${row}]`, prefix, first + row * 4)),
];

// order for the different player physics constant tables
const JUMP_NAMES = ["standing", "walk", "fast_walk", "run", "full_run", "swim", "swim_whirlpool"];
// The order is the area type index in the vanilla level format
const AREA_NAMES = ["water", "ground", "underground", "castle"];

const BASE_VALUES = [
  ["version", v => { v.check(v.value === 1, "only version 1 is supported"); }],

  ["build.general", mappedKeys],
  ["build.general.mapper", choice({
    mmc3: { MAPPER_MMC3: 1, MAPPER_MMC5: 0 },
    mmc5: { MAPPER_MMC3: 0, MAPPER_MMC5: 1 },
  })],
  ["build.general.level_format", choice({ vanilla: { LEVEL_FORMAT_LDTK: 0 }, ldtk: { LEVEL_FORMAT_LDTK: 1 } })],
  // Matches HUD_TOP and HUD_BOTTOM in options.s
  ["build.general.hud_position", choice({ top: { HUD_MODE: 0 }, bottom: { HUD_MODE: 1 } })],
  ["build.general.smb2j_features", "USE_SMB2J_FEATURES", bool],
  ["build.general.multiple_powerups_on_screen", "MULTIPLE_POWERUPS_ON_SCREEN", bool],
  ["build.general.user_sram_size", "USER_SRAM_SIZE", int(0, 8192)],

  ["build.audio", mappedKeys],
  ["build.audio.music_engine", choice({
    vanilla: { USE_VANILLA_MUSIC: 1, USE_FAMISTUDIO_MUSIC: 0, USE_BHOP_MUSIC: 0 },
    famistudio: { USE_VANILLA_MUSIC: 0, USE_FAMISTUDIO_MUSIC: 1, USE_BHOP_MUSIC: 0 },
    bhop: { USE_VANILLA_MUSIC: 0, USE_FAMISTUDIO_MUSIC: 0, USE_BHOP_MUSIC: 1 },
  })],
  ["build.audio.sfx_engine", choice({
    vanilla: { USE_VANILLA_SFX: 1, USE_CUSTOM_ENGINE_SFX: 0 },
    music_engine: { USE_VANILLA_SFX: 0, USE_CUSTOM_ENGINE_SFX: 1 },
  })],
  ["build.audio.sfx_engine", (v, r) => {
    v.check(v.value !== "music_engine" || r.get("build.audio.music_engine").value !== "vanilla",
      "the vanilla music engine can only be used with vanilla SFX");
  }],
  ["build.audio.expansion_audio", choice({
    none: { USE_MMC5_AUDIO: 0, USE_VRC7_AUDIO: 0 },
    mmc5: { USE_MMC5_AUDIO: 1, USE_VRC7_AUDIO: 0 },
    vrc7: { USE_MMC5_AUDIO: 0, USE_VRC7_AUDIO: 1 },
  })],
  ["build.audio.bhop_pattern_banking", "BHOP_PATTERN_BANKING", bool],
  ["build.audio.dpcm_bank_count", "DPCM_BANK_COUNT", int(0, 255)],
  ["build.audio.vanilla_sram_reserve", "VANILLA_SRAM_RESERVE", int(0, 8192)],
  ["build.audio.famistudio_sram_reserve", "FAMISTUDIO_SRAM_RESERVE", int(0, 8192)],
  ["build.audio.bhop_sram_reserve", "BHOP_SRAM_RESERVE", int(0, 8192)],

  ["build.mouse", mappedKeys],
  ["build.mouse.mouse_support", "USE_MOUSE_SUPPORT", bool],
  ["build.mouse.mouse_display_cursor", "MOUSE_DISPLAY_CURSOR", bool],
  ["build.mouse.mouse_sensitivity", "MOUSE_CONFIG_SENSITIVITY", bool],
  ["build.mouse.mouse_port", "MOUSE_READ_FROM_PORT", int(1, 2)],
  ["build.mouse.mouse_controller_bytes", "MOUSE_CONFIG_CONTROLLER_SIZE", int(1, 2)],
  ["build.mouse.mouse_x_minimum", "MOUSE_X_MINIMUM", int(1, 255)],
  ["build.mouse.mouse_x_maximum", "MOUSE_X_MAXIMUM", int(1, 255)],
  ["build.mouse.mouse_y_minimum", "MOUSE_Y_MINIMUM", int(1, 255)],
  ["build.mouse.mouse_y_maximum", "MOUSE_Y_MAXIMUM", int(1, 255)],

  ["build.debug", mappedKeys],
  ["build.debug.debug_world_select", "DEBUG_WORLD_SELECT", bool],
  ["build.debug.print_metasprite_ids", "PRINT_METASPRITE_IDS", bool],
  ["build.debug.debug_frametime_overlay", "DEBUG_DISPLAY_VISUAL_FRAMETIME", bool],
  ["build.debug.debug_extra_lag", "DEBUG_ADD_EXTRA_LAG", int(0, 65535)],

  // Passed through as is, only the FamiStudio export knows what the music needs
  ["build.audio.famistudio_defines", v => Object.fromEntries(v.entries((define, name) => {
    define.check(/^FAMISTUDIO_[A-Z0-9_]+$/.test(name), "name must start with FAMISTUDIO_ and be upper case");
    return [name, define.int(0, 65535)];
  }))],

  ["game.world_count", "WORLD_COUNT", int(1, 255)],
  ["game.world_count", v => Object.fromEntries(Array.from({ length: v.value }, (_, i) => [`World${i + 1}`, i]))],
  ["game.starting_lives", "STARTING_LIVES", int(1, 128)],
  ["game.final_world", "FINAL_WORLD", oneBased(1, "game.world_count")],
  ["game.secondary_hard_mode.world", "SECONDARY_HARD_MODE_WORLD", oneBased(1, 256)],
  ["game.secondary_hard_mode.level", "SECONDARY_HARD_MODE_LEVEL", oneBased(1, 256)],
  ["game.bowser_hammer_world", "BOWSER_HAMMER_WORLD", oneBased(1, 256)],

  ["player.physics.jump", exactly(JUMP_NAMES.length)],
  ...JUMP_NAMES.flatMap((name, i) => {
    const jump = `player.physics.jump[${i}]`;
    return [
      [`${jump}.name`, named(name)],
      [`${jump}.jump_force`, `PHYS_JUMP_FORCE_${i}`, hex],
      [`${jump}.fall_force`, `PHYS_FALL_FORCE_${i}`, hex],
      [`${jump}.y_speed`, `PHYS_Y_SPEED_${i}`, hex],
      [`${jump}.init_force`, `PHYS_INIT_FORCE_${i}`, hex],
      // Only the ground speeds between standing and full run have a minimum
      ...(i >= 1 && i <= 4 ? [[`${jump}.min_speed`, `PHYS_JUMP_MIN_SPEED_${i}`, hex]] : []),
    ];
  }),
  ["player.physics.max_speed.run.left", "PHYS_MAX_LEFT_RUN", hex],
  ["player.physics.max_speed.run.right", "PHYS_MAX_RIGHT_RUN", hex],
  ["player.physics.max_speed.walk.left", "PHYS_MAX_LEFT_WALK", hex],
  ["player.physics.max_speed.walk.right", "PHYS_MAX_RIGHT_WALK", hex],
  ["player.physics.max_speed.water.left", "PHYS_MAX_LEFT_WATER", hex],
  ["player.physics.max_speed.water.right", "PHYS_MAX_RIGHT_WATER", hex],
  ["player.physics.autowalk_right_speed", "PHYS_AUTOWALK_SPEED", hex],
  ["player.physics.friction.run", "PHYS_FRICTION_RUN", hex],
  ["player.physics.friction.walk", "PHYS_FRICTION_WALK", hex],
  ["player.physics.friction.fast", "PHYS_FRICTION_FAST", hex],

  ["area_types", exactly(AREA_NAMES.length, "there must be exactly 4 area types for now: AreaPointer only has 2 " +
    "bits for the type and the engine has code specific to each one")],
  ...AREA_NAMES.flatMap((name, i) => [
    [`area_types[${i}].name`, named(name)],
    [`area_types[${i}].background_color`, `AREA_BG_COLOR_${i}`, color],
    ...palettes(`area_types[${i}].tile_palettes`, `PAL_${name.toUpperCase()}`, 0),
    ...palettes(`area_types[${i}].sprite_palettes`, `PAL_${name.toUpperCase()}`, 16),
  ]),

  ...colors("palettes.day_snow", "PAL_DAY_SNOW"),
  ...colors("palettes.night_snow", "PAL_NIGHT_SNOW"),
  ...colors("palettes.mushroom", "PAL_MUSHROOM"),
  ...colors("palettes.bowser", "PAL_BOWSER"),
  ...colors("palettes.bg_color_ctrl", "BG_CTRL_COLOR"),
  ...colors("palettes.player.mario", "PLAYER_COLOR_MARIO"),
  ...colors("palettes.player.luigi", "PLAYER_COLOR_LUIGI"),
  ...colors("palettes.player.fiery", "PLAYER_COLOR_FIERY"),

  ["player.animation.timing.run_min_speed", "PLAYER_ANIM_RUN_MIN_SPEED", hex],
  ["player.animation.timing.fast_min_speed", "PLAYER_ANIM_FAST_MIN_SPEED", hex],
  ["player.animation.timing.run", "PLAYER_ANIM_RUN", int(1, 255)],
  ["player.animation.timing.fast", "PLAYER_ANIM_FAST", int(1, 255)],
  ["player.animation.timing.walk", "PLAYER_ANIM_WALK", int(1, 255)],
  ["player.animation.timing.climb_up", "PLAYER_ANIM_CLIMB_UP", int(1, 255)],
  ["player.animation.timing.climb_down", "PLAYER_ANIM_CLIMB_DOWN", int(1, 255)],
  ["player.animation.timing.swim_kick_bit", "PLAYER_ANIM_SWIM_KICK_BIT", v => v.pow2(128)],
  ["player.animation.timing.size_change_step", "PLAYER_ANIM_SIZE_CHANGE_MASK", v => v.pow2(128) - 1],
];

// CHR_ENEMY_PAGE_FIRST is defined manually in the common.inc file
const enemyChrPage = page => ({ op: "+", args: [sym("CHR_ENEMY_PAGE_FIRST"), { op: "num", num: page }] });
const table = (prefix, countName, rowsOf, fields, counts = {}) => ({ prefix, countName, rowsOf, fields, counts });
const TABLES = [
  table("OBJ", "OBJECT_TABLE_SIZE", d => d.objectRows, {
    INIT: o => sym(o.init),
    RUN: o => sym(o.run),
    MOVEMENT: o => sym(o.movement),
    DRAW: o => sym(o.draw),
    PALETTE: o => o.palette,
    FLAGS: o => o.flags[0],
    FLAGS2: o => o.flags[1],
    FLAGS3: o => o.flags[2],
    STOMP_POINTS: o => o.stompPoints,
    DEFEAT_POINTS: o => o.defeatPoints,
    DEMOTE_TO: o => o.demoteTo,
    MOVE_V: o => o.moveV,
    MOVE_H: o => o.moveH,
    MOVE_Y_FORCE: o => o.moveYForce,
    MOVE_Y_MAX: o => o.moveYMax,
    MOVE_Y_ARG1: o => o.moveYArg1,
    MOVE_Y_ARG2: o => o.moveYArg2,
    MOVE_Y_ARG3: o => o.moveYArg3,
    MOVE_X_ARG: o => o.moveXArg,
    SPAWN_CTRL: o => o.spawnCtrl,
    SPAWN_BBOX: o => o.spawnBBox,
    SPAWN_STATE: o => o.spawnState,
    SPAWN_SPEED: o => o.spawnSpeed,
    SPAWN_SPEED_HARD: o => o.spawnSpeedHard,
    FRAME_START: o => o.frameStart,
  }, {
    OBJECT_INIT_COUNT: d => d.objectInitCount,
    OBJECT_RUN_COUNT: d => d.objectRunCount,
    OBJECT_ID_COUNT: d => d.objectIdCount,
    OBJECT_TABLE_COUNT: d => d.objectTableCount,
    OBJECT_SPAWN_COUNT: d => d.objectSpawnCount,
  }),
  // BoundBoxCtrlData: left, top, right, bottom of each box
  table("BBOX", "BOUND_BOX_BYTES", d => d.boundBoxes.flat(), byte => byte),
  table("MTILE", "MTILE_COUNT", d => d.metatileRows, {
    TL: m => m.top_left,
    TR: m => m.top_right,
    BL: m => m.bottom_left,
    BR: m => m.bottom_right,
    ATTR: m => m.attribute,
    BEHAVIOR: m => m.behavior,
  }),
  table("METASPRITE", "METASPRITES_COUNT", d => d.metasprites, { BANK: m => bankValue(m.bank) }),
  // ObjectFrames and the per frame tables, OBJ_<id>_FRAME_START is each object's first
  table("OBJ_FRAME", "OBJ_FRAME_COUNT", d => d.objectFrames, f => f.metasprite),
  table("OBJ_FRAME_ANIM_MASK", null, d => d.objectFrames, f => f.mask),
  table("OBJ_FRAME_FLIP", null, d => d.objectFrames, f => f.flip),
  table("OBJ_FRAME_ATTR", null, d => d.objectFrames, f => f.attr),
  table("PLAYER_FRAME", "PLAYER_FRAME_COUNT", d => d.player.frames, id => id),
  // One row per PLAYER_ACTION_* of each size, big first
  table("PLAYER_ANIM", "PLAYER_ANIM_COUNT", d => d.player.actions, {
    START: p => p.start,
    LENGTH: p => p.length,
    FLAGS: p => p.flags,
  }, { PLAYER_ACTION_COUNT: () => PLAYER_ACTIONS.length }),
  table("PLAYER_THROW_STILL", "PLAYER_THROW_STILL_COUNT", d => d.player.throwStill, id => id),
  table("PLAYER_GROW_FRAME", "PLAYER_GROW_FRAME_COUNT", d => d.player.grow.frames, id => id),
  table("PLAYER_GROW_PATTERN", "PLAYER_GROW_LENGTH", d => d.player.grow.pattern, i => i),
  table("PLAYER_SHRINK_FRAME", "PLAYER_SHRINK_FRAME_COUNT", d => d.player.shrink.frames, id => id),
  table("PLAYER_SHRINK_PATTERN", "PLAYER_SHRINK_LENGTH", d => d.player.shrink.pattern, i => i),
  // Ids from PLAYER_BANK_FIRST, $ff for ids the player doesn't use
  table("PLAYER_BANK", "PLAYER_BANK_COUNT", d => d.player.banks, b => b.bank),
  table("PLAYER_BANK_USED", null, d => d.player.banks, b => b.used),
  table("ENEMY_CHR_AREA", "ENEMY_CHR_AREA_COUNT", d => d.enemyChr.areaRows, {
    LOWER: r => enemyChrPage(r.lower),
    UPPER: r => enemyChrPage(r.upper),
    END: r => r.end === null ? 0 : enemyChrPage(r.end),
  }, {
    CHR_ENEMY_PAGE_COUNT: d => d.enemyChr.pack.pages.length,
    ENEMY_CHR_VINE_SLOT_1: () => ENEMY_CHR_FIXED.MISC_VINE_1,
    ENEMY_CHR_VINE_SLOT_2: () => ENEMY_CHR_FIXED.MISC_VINE_2,
  }),
  table("ENEMY_CHR_BASE", null, d => d.enemyChr.base, b => b),
];

function exportConstants(a, settings, derived) {
  for (const [name, value] of Object.entries(derived.constants)) a.assign(name, value);
  for (const [prefix, values] of Object.entries(ENUMS)) {
    const pairs = Array.isArray(values) ? values.map((name, i) => [name, i]) : Object.entries(values);
    for (const [name, value] of pairs) a.assign(`${prefix}_${name.toUpperCase()}`, value);
  }
  // Offset of each state's frames in the object's ObjectFrames run
  for (const draw of derived.drawMethods.values()) {
    let offset = 0;
    for (const state of draw.states) {
      a.assign(`STATE_${draw.name}_${state.name.toUpperCase()}`, offset);
      offset += state.frames;
    }
  }
  derived.objectRows.forEach((row, id) => row.names.forEach(name => a.assign(name, id)));
  derived.metasprites.forEach(({ name }, id) => a.assign(`METASPRITE_${name}`, id));
  for (const { prefix, countName, rowsOf, fields, counts } of TABLES) {
    const rows = rowsOf(derived);
    rows.forEach((row, i) => {
      if (typeof fields === "function") a.assign(`${prefix}_${i}`, fields(row));
      else for (const [field, value] of Object.entries(fields)) a.assign(`${prefix}_${i}_${field}`, value(row));
    });
    if (countName) a.assign(countName, rows.length);
    for (const [name, count] of Object.entries(counts)) a.assign(name, count(derived));
  }
}
