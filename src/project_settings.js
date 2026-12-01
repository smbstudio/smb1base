/**
 * Convert all of the options from the project settings json file into the ASM options
 * that everything should use. The purpose is to centralize parsing the project options
 * into the same place.
 */
function generateSettings(a, settingsText, animationDefaultsText) {
  const settings = JSON.parse(settingsText);

  const fail = (path, message) => { throw new Error(`project_settings.json ${path}: ${message}`); };
  const object = (value, path) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) fail(path, "expected an object");
    return value;
  };
  const array = (value, path, length) => {
    if (!Array.isArray(value) || value.length !== length) fail(path, `expected an array of ${length} entries`);
    return value;
  };
  const int = (value, path, min, max) => {
    if (!Number.isInteger(value) || value < min || value > max) fail(path, `expected an integer in ${min}-${max}`);
    return value;
  };
  const byte = (value, path) => {
    if (typeof value !== "string" || !/^\$[0-9A-F]{2}$/i.test(value)) {
      fail(path, `expected a hex string from "$00" to "$FF", got ${JSON.stringify(value)}`);
    }
    return parseInt(value.slice(1), 16);
  };
  const nesColor = (value, path) => {
    const color = byte(value, path);
    if (color > 0x3f) fail(path, `NES colors range from "$00" to "$3F", got "${value}"`);
    if (color === 0x0d) console.log(`warning: project_settings.json ${path}: color $0D is unsafe on some TVs`);
    return color;
  };
  const colors = (value, path, symbol, first = 0) => {
    array(value, path, 4).forEach((c, i) => a.assign(`${symbol}_${first + i}`, nesColor(c, `${path}[${i}]`)));
  };

  if (settings.version !== 1) fail("version", "only version 1 is supported");

  migratePlayerAnimation(settings, animationDefaultsText === undefined ? undefined : JSON.parse(animationDefaultsText));
  const options = generateBuildOptions(a, settings.build);

  // Worlds and levels are 1 based in the file and 0 based in game (World1 = 0)
  const game = object(settings.game, "game");
  const worldCount = int(game.world_count, "game.world_count", 1, 255);
  a.assign("WORLD_COUNT", worldCount);
  for (let i = 0; i < worldCount; i++) a.assign(`World${i + 1}`, i);
  a.assign("STARTING_LIVES", int(game.starting_lives, "game.starting_lives", 1, 128));
  a.assign("FINAL_WORLD", int(game.final_world, "game.final_world", 1, worldCount) - 1);
  const hard = object(game.secondary_hard_mode, "game.secondary_hard_mode");
  a.assign("SECONDARY_HARD_MODE_WORLD", int(hard.world, "game.secondary_hard_mode.world", 1, 256) - 1);
  a.assign("SECONDARY_HARD_MODE_LEVEL", int(hard.level, "game.secondary_hard_mode.level", 1, 256) - 1);
  a.assign("BOWSER_HAMMER_WORLD", int(game.bowser_hammer_world, "game.bowser_hammer_world", 1, 256) - 1);

  const physics = object(settings.player?.physics, "player.physics");
  // The order is the index InitJS computes: 0-4 by speed on the ground or in air, 5-6 swimming
  const jumpNames = ["standing", "walk", "fast_walk", "run", "full_run", "swim", "swim_whirlpool"];
  array(physics.jump, "player.physics.jump", jumpNames.length).forEach((jump, i) => {
    const path = `player.physics.jump[${i}]`;
    if (object(jump, path).name !== jumpNames[i]) fail(`${path}.name`, `must be "${jumpNames[i]}"`);
    for (const field of ["jump_force", "fall_force", "y_speed", "init_force"]) {
      a.assign(`PHYS_${field.toUpperCase()}_${i}`, byte(jump[field], `${path}.${field}`));
    }
    if (i >= 1 && i <= 4) a.assign(`PHYS_JUMP_MIN_SPEED_${i}`, byte(jump.min_speed, `${path}.min_speed`));
  });
  for (const name of ["run", "walk", "water"]) {
    const speed = object(physics.max_speed?.[name], `player.physics.max_speed.${name}`);
    for (const side of ["left", "right"]) {
      a.assign(`PHYS_MAX_${side.toUpperCase()}_${name.toUpperCase()}`,
        byte(speed[side], `player.physics.max_speed.${name}.${side}`));
    }
  }
  a.assign("PHYS_AUTOWALK_SPEED", byte(physics.autowalk_right_speed, "player.physics.autowalk_right_speed"));
  for (const name of ["run", "walk", "fast"]) {
    a.assign(`PHYS_FRICTION_${name.toUpperCase()}`, byte(physics.friction?.[name], `player.physics.friction.${name}`));
  }

  // The order is the area type index
  const areaNames = ["water", "ground", "underground", "castle"];
  if (!Array.isArray(settings.area_types) || settings.area_types.length !== areaNames.length) {
    fail("area_types", "there must be exactly 4 area types for now: AreaPointer only has 2 bits for the type " +
      "and the engine has code specific to each one");
  }
  settings.area_types.forEach((area, i) => {
    const path = `area_types[${i}]`;
    if (object(area, path).name !== areaNames[i]) fail(`${path}.name`, `must be "${areaNames[i]}"`);
    a.assign(`AREA_BG_COLOR_${i}`, nesColor(area.background_color, `${path}.background_color`));
    const symbol = "PAL_" + areaNames[i].toUpperCase();
    ["tile_palettes", "sprite_palettes"].forEach((half, h) => {
      array(area[half], `${path}.${half}`, 4).forEach((row, r) =>
        colors(row, `${path}.${half}[${r}]`, symbol, h * 16 + r * 4));
    });
  });

  const palettes = object(settings.palettes, "palettes");
  for (const name of ["day_snow", "night_snow", "mushroom", "bowser"]) {
    colors(palettes[name], `palettes.${name}`, "PAL_" + name.toUpperCase());
  }
  colors(palettes.bg_color_ctrl, "palettes.bg_color_ctrl", "BG_CTRL_COLOR");
  for (const name of ["mario", "luigi", "fiery"]) {
    colors(palettes.player?.[name], `palettes.player.${name}`, "PLAYER_COLOR_" + name.toUpperCase());
  }

  const objects = generateObjects(a, settings);
  const metatiles = generateMetatiles(a, settings);
  const metasprites = generateMetasprites(a, settings, options);
  const player = generatePlayerFrames(a, settings.player.animation, metasprites, { fail, object, array, int, byte });
  // Each block has its own assembler object, so the caller passes its own
  globalThis.settingsTables = {
    metatiles: a => emitMetatiles(a, metatiles),
    metasprites: (a, defines) => emitMetasprites(a, defines, metasprites),
    playerFrames: a => emitPlayerFrames(a, player.tables),
    playerBanks: (a, defines) => emitPlayerBanks(a, defines, player, metasprites),
    objectInit: a => emitJumpTable(a, objects.init),
    objectRun: a => emitJumpTable(a, objects.run),
    objectMovement: a => emitJumpTable(a, objects.movement),
    objectDraw: a => emitJumpTable(a, objects.draw),
    objectPalettes: a => { a.label("ObjectPalette"); a.byte(objects.palettes); },
    objectFlags: a => { a.label("ObjectFlags"); a.byte(objects.flags); },
    objectTables: a => {
      for (const [name, values] of Object.entries(objects.tables)) { a.label(name); a.byte(values); }
    },
    boundBoxes: a => { a.label("BoundBoxCtrlData"); a.byte(objects.boundBoxes.flat()); },
    objectSpawn: a => {
      for (const [name, values] of Object.entries(objects.spawn)) { a.label(name); a.byte(values); }
    },
    objectFrames: a => emitObjectFrames(a, objects, metasprites),
  };
}

// Maps the settings onto the asm constants. Returns the constants
function generateBuildOptions(a, build) {
  // setting: constant
  const flags = {
    general: {
      smb2j_features: "USE_SMB2J_FEATURES",
      multiple_powerups_on_screen: "MULTIPLE_POWERUPS_ON_SCREEN",
    },
    audio: { bhop_pattern_banking: "BHOP_PATTERN_BANKING" },
    mouse: {
      mouse_support: "USE_MOUSE_SUPPORT",
      mouse_display_cursor: "MOUSE_DISPLAY_CURSOR",
      mouse_sensitivity: "MOUSE_CONFIG_SENSITIVITY",
    },
    debug: {
      debug_world_select: "DEBUG_WORLD_SELECT",
      print_metasprite_ids: "PRINT_METASPRITE_IDS",
      debug_frametime_overlay: "DEBUG_DISPLAY_VISUAL_FRAMETIME",
    },
  };
  // setting: [constant, min, max]
  const numbers = {
    general: { user_sram_size: ["USER_SRAM_SIZE", 0, 8192] },
    audio: {
      dpcm_bank_count: ["DPCM_BANK_COUNT", 0, 255],
      vanilla_sram_reserve: ["VANILLA_SRAM_RESERVE", 0, 8192],
      famistudio_sram_reserve: ["FAMISTUDIO_SRAM_RESERVE", 0, 8192],
      bhop_sram_reserve: ["BHOP_SRAM_RESERVE", 0, 8192],
    },
    mouse: {
      mouse_port: ["MOUSE_READ_FROM_PORT", 1, 2],
      mouse_controller_bytes: ["MOUSE_CONFIG_CONTROLLER_SIZE", 1, 2],
      mouse_x_minimum: ["MOUSE_X_MINIMUM", 1, 255],
      mouse_x_maximum: ["MOUSE_X_MAXIMUM", 1, 255],
      mouse_y_minimum: ["MOUSE_Y_MINIMUM", 1, 255],
      mouse_y_maximum: ["MOUSE_Y_MAXIMUM", 1, 255],
    },
    debug: { debug_extra_lag: ["DEBUG_ADD_EXTRA_LAG", 0, 65535] },
  };
  // setting: { choice: the constants it turns into }
  const choices = {
    general: {
      mapper: { mmc3: { MAPPER_MMC3: 1, MAPPER_MMC5: 0 }, mmc5: { MAPPER_MMC3: 0, MAPPER_MMC5: 1 } },
      level_format: { vanilla: { LEVEL_FORMAT_LDTK: 0 }, ldtk: { LEVEL_FORMAT_LDTK: 1 } },
      // Matches HUD_TOP and HUD_BOTTOM in options.s
      hud_position: { top: { HUD_MODE: 0 }, bottom: { HUD_MODE: 1 } },
    },
    audio: {
      music_engine: {
        vanilla: { USE_VANILLA_MUSIC: 1, USE_FAMISTUDIO_MUSIC: 0, USE_BHOP_MUSIC: 0 },
        famistudio: { USE_VANILLA_MUSIC: 0, USE_FAMISTUDIO_MUSIC: 1, USE_BHOP_MUSIC: 0 },
        bhop: { USE_VANILLA_MUSIC: 0, USE_FAMISTUDIO_MUSIC: 0, USE_BHOP_MUSIC: 1 },
      },
      sfx_engine: {
        vanilla: { USE_VANILLA_SFX: 1, USE_CUSTOM_ENGINE_SFX: 0 },
        music_engine: { USE_VANILLA_SFX: 0, USE_CUSTOM_ENGINE_SFX: 1 },
      },
      expansion_audio: {
        none: { USE_MMC5_AUDIO: 0, USE_VRC7_AUDIO: 0 },
        mmc5: { USE_MMC5_AUDIO: 1, USE_VRC7_AUDIO: 0 },
        vrc7: { USE_MMC5_AUDIO: 0, USE_VRC7_AUDIO: 1 },
      },
    },
  };

  const fail = (path, message) => { throw new Error(`project_settings.json build.${path}: ${message}`); };
  const object = (value, path) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) fail(path, "expected an object");
    return value;
  };
  const options = {};
  const assign = (name, value) => {
    options[name] = value;
    a.assign(name, value);
  };
  const integer = (value, path, min, max) => {
    if (!Number.isInteger(value) || value < min || value > max) fail(path, `expected an integer in ${min}-${max}`);
    return value;
  };

  for (const section of ["general", "audio", "mouse", "debug"]) {
    const values = object(object(build, "")[section], section);
    const known = [flags, numbers, choices].flatMap(table => Object.keys(table[section] ?? {}));
    // Only the audio section has the FamiStudio defines
    if (section === "audio") known.push("famistudio_defines");
    for (const key of Object.keys(values)) {
      if (!known.includes(key)) fail(`${section}.${key}`, "unknown setting");
    }
    for (const [key, name] of Object.entries(flags[section] ?? {})) {
      if (typeof values[key] !== "boolean") fail(`${section}.${key}`, "expected true or false");
      assign(name, Number(values[key]));
    }
    for (const [key, [name, min, max]] of Object.entries(numbers[section] ?? {})) {
      assign(name, integer(values[key], `${section}.${key}`, min, max));
    }
    for (const [key, allowed] of Object.entries(choices[section] ?? {})) {
      if (!Object.hasOwn(allowed, values[key])) {
        fail(`${section}.${key}`, `must be one of: ${Object.keys(allowed).join(", ")}`);
      }
      for (const [name, value] of Object.entries(allowed[values[key]])) assign(name, value);
    }
  }
  if (build.audio.sfx_engine === "music_engine" && build.audio.music_engine === "vanilla") {
    fail("audio.sfx_engine", "the vanilla music engine can only be used with vanilla SFX");
  }

  // Passed through as is, since only the FamiStudio export knows what the music needs
  const defines = object(build.audio.famistudio_defines, "audio.famistudio_defines");
  for (const [name, value] of Object.entries(defines)) {
    const path = `audio.famistudio_defines.${name}`;
    if (!/^FAMISTUDIO_[A-Z0-9_]+$/.test(name)) fail(path, "name must start with FAMISTUDIO_ and be upper case");
    if (Object.hasOwn(options, name)) fail(path, "this is set by another build setting");
    assign(name, integer(value, path, 0, 65535));
  }
  return options;
}

// Enemy object ids, their behaviors and the frames each state draws. Returns the dispatch and frame tables.
function generateObjects(a, settings) {
  // Vanilla init and run table sizes. Unused ids are padded up to these so that a stray id still lands on a stub.
  const INIT_COUNT = 0x37, RUN_COUNT = 0x36;
  // ObjectFlags bits, set by an object's "flags" (lower case names). Bit 0 has to stay normal: some checks lsr it
  // into the carry. Each flag answers what vanilla asked with an id or id range compare:
  //   stomp_from_above - also stomped while the player isn't falling, when the player is 12 pixels above it
  //                   (vanilla id >= 7: the fliers and swimmers)
  //   walker        - lands on blocks and turns around on bumps (vanilla id < 7, spiny, jumping paratroopa, power-up)
  //   demote        - a shell, fireball or star turns it into a koopa (and #1 of the id); vanilla ids $0e-$10
  //   fireproof     - fireballs hit it without hurting it (buzzy beetle, bullet bill, podoboo)
  //   squish        - goomba: stomped flat, then harmless, 100 points, killed by a bumped block
  //   fireball_pass - fireballs pass through it (vanilla ids $24-$2a, the large platforms)
  //   ledge_turn    - red koopa: turns around at ledges
  // ObjectFlags2 (OBJFLAG2_*) and ObjectFlags3 (OBJFLAG3_*), more vanilla id checks:
  //   spiky             - spiny, piranha plant, podoboo, bowser, bowser flame: hurts the player when stomped
  //   shell             - koopas, buzzy beetle: stunned, it's a shell the player kicks; kicked (state $06 and up),
  //                       it kills other enemies. Without it a touch is always a stomp check
  //   no_enemy_collide  - lakitu, piranha plant: other enemies and shells pass through it
  //   despawn_on_defeat - piranha plant: a shell, star or fireball erases it instead of knocking it out. Vanilla
  //                       moved it 25 pixels down into its pipe, hidden but still holding the slot
  //   float_stun        - blooper: rises slowly when stunned
  //   keep_dir_on_stun  - bullet bills: keep their direction when stunned
  //   no_fall_slow      - power-up: not slowed down while falling
  //   no_offscreen_kill - flying cheep cheep: never erased for leaving the screen
  //   early_despawn     - hammer bro, piranha plant: erased 56 pixels sooner past the left edge
  //   no_right_despawn  - piranha plant, flagpole flag, star flag, jumpspring: not erased past the right edge
  //   hatch             - spiny: state $05 is its egg, drawn with the alt state (lakitu throws spinies in it, or
  //                       spawn.state 5). No ground collision above y $25, and landing (the egg hatching, or
  //                       after a fall) sends it right at speed 8, turning to face the player 7 frames out of 8
  //   quick_revive      - spiny: revives as soon as it lands after a bump from below
  FLAG_TABLES.forEach((flags, i) => {
    for (const [name, bit] of Object.entries(flags)) a.assign(`OBJFLAG${i ? i + 1 : ""}_${name}`, bit);
  });
  for (const [name, bit] of Object.entries(SPAWN_BITS)) a.assign(`SPAWN_${name}`, bit);
  // MoveVertical values: the vertical modes, then the modules. MoveHorizontal: the horizontal modes
  MOVE_VERTICAL.forEach((mode, i) => a.assign(`MOVE_V_${mode.toUpperCase()}`, i));
  Object.keys(MOVE_MODULES).forEach((module, i) => a.assign(`MOVE_${module.toUpperCase()}`, MOVE_VERTICAL.length + i));
  MOVE_HORIZONTAL.forEach((mode, i) => a.assign(`MOVE_H_${mode.toUpperCase()}`, i));
  const CYCLES = [2, 4, 8, 16, 32, 64, 128, 256];
  for (const [name, bit] of Object.entries(FRAME_ATTRS)) a.assign(`ATTR_${name}`, bit);
  const isName = v => typeof v === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(v);
  const list = (key, what) => {
    if (!Array.isArray(settings[key])) throw new Error(`project_settings.json "${key}" must be an array of ${what}`);
    return settings[key];
  };

  // Draw methods are asm routines that pick a state, and the object's data decides which metasprites the state shows
  const draws = new Map();
  list("draw_methods", "draw methods").forEach((draw, index) => {
    const fail = message => { throw new Error(`project_settings.json draw method ${index + 1} (${draw?.name}): ${message}`); };
    if (!/^[A-Z][A-Z0-9_]*$/.test(draw?.name ?? "")) fail("name must be an upper case identifier");
    if (draws.has(draw.name)) fail("duplicate name");
    if (!isName(draw.label)) fail("label must be the asm routine name");
    if (!Array.isArray(draw.states) || !draw.states.length) fail("states must be a nonempty array");
    let offset = 0;
    const states = new Set();
    for (const state of draw.states) {
      if (!/^[a-z][a-z0-9_]*$/.test(state?.name ?? "")) fail("state names must be lower case identifiers");
      if (states.has(state.name)) fail(`duplicate state ${state.name}`);
      states.add(state.name);
      // The animation code alternates between two frames, see SetAnimatedStateFrame
      if (state.animated ? state.frames !== 2 : state.frames !== 1) fail(`state ${state.name}: animated states have 2 frames, others 1`);
      // Objects may leave out a state with a fallback, it shows the fallback's frames (or only fallback_frame)
      if (state.fallback !== undefined && !draw.states.some(s => s !== state && s.name === state.fallback)) {
        fail(`state ${state.name}: unknown fallback ${JSON.stringify(state.fallback)}`);
      }
      if (state.fallback_frame !== undefined && (state.fallback === undefined || !Number.isInteger(state.fallback_frame) || state.fallback_frame < 0)) {
        fail(`state ${state.name}: fallback_frame must be a frame index of the fallback`);
      }
      // The offset of the state's frames within the object's run in ObjectFrames
      a.assign(`STATE_${draw.name}_${state.name.toUpperCase()}`, offset);
      offset += state.frames;
    }
    for (const state of draw.states) {
      const seen = new Set();
      for (let s = state; s?.fallback !== undefined; s = draw.states.find(x => x.name === s.fallback)) {
        if (seen.has(s.name)) fail(`state ${state.name}: the fallbacks loop`);
        seen.add(s.name);
        const target = draw.states.find(x => x.name === s.fallback);
        if (s.fallback_frame !== undefined && s.fallback_frame >= target.frames) fail(`state ${s.name}: fallback_frame must be a frame index of the fallback`);
      }
    }
    draws.set(draw.name, draw);
  });

  const behaviors = new Map(), bits = new Map(), spawns = new Map(), scores = new Map();
  // The values InitEnemy sets before the init routine runs. A value left out keeps what the slot held
  const checkSpawn = (spawn, fail) => {
    const byte = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
    if (spawn === null || typeof spawn !== "object" || Array.isArray(spawn)) fail("spawn must be an object");
    for (const key of Object.keys(spawn)) {
      if (!["bbox", "speed", "state", "dir", "keep_y_speed"].includes(key)) fail(`spawn: unknown field ${key}`);
    }
    const box = spawn.bbox;
    if (box === null || typeof box !== "object" || !["x", "y", "w", "h"].every(k => byte(box[k], 0, 255))
      || box.x + box.w > 255 || box.y + box.h > 255) {
      fail("spawn: bbox needs x, y, w and h, integers in 0-255 that stay within 255");
    }
    if (spawn.speed !== undefined && !(byte(spawn.speed?.normal, -128, 127) && byte(spawn.speed?.hard, -128, 127))) {
      fail("spawn: speed needs normal and hard, integers in -128-127");
    }
    if (spawn.state !== undefined && !byte(spawn.state, 0, 255)) fail("spawn: state must be an integer in 0-255");
    if (spawn.dir !== undefined && !Object.hasOwn(STATE_FACINGS, spawn.dir)) fail("spawn: dir must be left or right");
    if (spawn.keep_y_speed !== undefined && typeof spawn.keep_y_speed !== "boolean") fail("spawn: keep_y_speed must be true or false");
    return spawn;
  };
  // Checks a behavior's movement, returns the init routine it needs (undefined for none)
  const checkMovement = (movement, fail) => {
    if (movement === null || typeof movement !== "object" || Array.isArray(movement)) {
      fail("movement must be {vertical, horizontal} or {module}");
    }
    if (movement.module !== undefined) {
      if (Object.keys(movement).length !== 1) fail("movement: a module moves on both axes, it can't have vertical or horizontal");
      if (!Object.hasOwn(MOVE_MODULES, movement.module)) {
        fail(`movement: unknown module ${JSON.stringify(movement.module)}, one of ${Object.keys(MOVE_MODULES).join(", ")}`);
      }
      return MOVE_MODULES[movement.module].init;
    }
    if (Object.keys(movement).some(k => !["vertical", "horizontal", "y", "x"].includes(k))) fail("movement: only vertical, horizontal, y and x, or module");
    if (!MOVE_VERTICAL.includes(movement.vertical)) fail(`movement: vertical must be one of ${MOVE_VERTICAL.join(", ")}`);
    if (!MOVE_HORIZONTAL.includes(movement.horizontal)) fail(`movement: horizontal must be one of ${MOVE_HORIZONTAL.join(", ")}`);
    for (const [key, axis] of [["y", "vertical"], ["x", "horizontal"]]) {
      if (movement[key] !== undefined) checkMoveOptions(movement[key], axis, movement[axis], false, m => fail(`movement: ${key}: ${m}`));
    }
    // MoveNormalEnemy moves walkers on both axes, slowing them down while they fall
    if (movement.vertical === "gravity" && movement.horizontal !== "constant") fail("movement: gravity only works with horizontal constant");
    return movement.vertical === "oscillate" || movement.horizontal === "oscillate" ? "InitMoveModes" : undefined;
  };
  // The movement options of game.enemy_movement, the defaults of every object with that mode
  const moveDefaults = settings.game?.enemy_movement;
  {
    const fail = m => { throw new Error(`project_settings.json game.enemy_movement: ${m}`); };
    if (moveDefaults === null || typeof moveDefaults !== "object") fail("must be an object");
    for (const axis of ["vertical", "horizontal"]) {
      const modes = Object.keys(MOVE_OPTIONS[axis]).filter(m => m !== "none");
      if (Object.keys(moveDefaults[axis] ?? {}).some(m => !modes.includes(m))) fail(`${axis}: only ${modes.join(", ")}`);
      for (const mode of modes) checkMoveOptions(moveDefaults[axis]?.[mode], axis, mode, true, m => fail(`${axis}.${mode}: ${m}`));
    }
  }
  // Returns the bits for each flag table
  const checkFlags =(flags, fail) => {
    if (!Array.isArray(flags)) fail("flags must be an array");
    const table = flag => FLAG_TABLES.findIndex(t => Object.hasOwn(t, String(flag).toUpperCase()));
    for (const flag of flags) {
      if (flag === "normal" || flag !== String(flag).toLowerCase() || table(flag) < 0) fail(`unknown flag ${JSON.stringify(flag)}`);
    }
    if (new Set(flags).size !== flags.length) fail("duplicate flag");
    const bytes = FLAG_TABLES.map(() => 0);
    for (const flag of flags) bytes[table(flag)] |= FLAG_TABLES[table(flag)][flag.toUpperCase()];
    return bytes;
  };
  list("behaviors", "behaviors").forEach((behavior, index) => {
    const fail = message => { throw new Error(`project_settings.json behavior ${index + 1} (${behavior?.name}): ${message}`); };
    if (!/^[a-z][a-z0-9_]*$/.test(behavior?.name ?? "")) fail("name must be a lower case identifier");
    if (behaviors.has(behavior.name)) fail("duplicate name");
    // Without init the object only gets its spawn values
    if (behavior.init !== undefined && !isName(behavior.init)) fail("init must be an asm routine name");
    if (behavior.normal !== undefined && typeof behavior.normal !== "boolean") fail("normal must be true or false");
    // Normal enemies pick a movement, the others name their update routine
    if (behavior.normal) {
      if (behavior.update !== undefined) fail("normal enemies pick a movement instead of an update routine");
      const init = checkMovement(behavior.movement, fail);
      if (init && behavior.init !== undefined) fail(`the movement runs ${init} when the object spawns, so the behavior can't have an init routine`);
      if (behavior.movement.horizontal === "constant" && behavior.spawn?.speed !== undefined) fail("spawn: the constant movement sets the X speed (movement.x)");
    } else {
      if (!isName(behavior.update)) fail("update must be an asm routine name");
      if (behavior.movement !== undefined) fail("only normal enemies have a movement");
    }
    if (behavior.run !== undefined && (!isName(behavior.run) || behavior.normal)) {
      fail("run must be an asm routine name, and normal enemies always run RunNormalEnemies");
    }
    // Normal enemies are drawn through the draw table, with any draw method: theirs is the default for new objects.
    // Other behaviors may name the draw method their update code calls, which their objects then have to use
    if (behavior.normal && !behavior.draw) fail("normal enemies need a default draw method");
    if (behavior.draw !== undefined && !draws.has(behavior.draw)) fail(`unknown draw method ${JSON.stringify(behavior.draw)}`);
    if (behavior.fixed_id !== undefined && !Number.isInteger(behavior.fixed_id)) fail("fixed_id must be an integer");
    // Drawn instead of DrawEnemy for the behavior's ENEMY objects: picks the DRAW_* bits, then jumps to DrawEnemyWith
    if (behavior.draw_hook !== undefined && !isName(behavior.draw_hook)) fail("draw_hook must be an asm routine name");
    // The defaults for objects that don't list their own
    checkFlags(behavior.flags ?? [], fail);
    if (behavior.spawn !== undefined) checkSpawn(behavior.spawn, fail);
    behaviors.set(behavior.name, behavior);
  });

  // An object without its own draw method uses its behavior's
  const drawOf = object => draws.get(object.draw ?? behaviors.get(object.behavior).draw);
  // The draw method the game uses for the object, if any
  const usedDraw = object => {
    const behavior = behaviors.get(object.behavior);
    return behavior.normal || behavior.draw ? drawOf(object) : undefined;
  };
  const names = new Set();
  const byId = new Map();
  list("objects", "entries").forEach((object, index) => {
    const fail = message => {
      const what = typeof object?.name === "string" ? ` (${object.name})` : "";
      throw new Error(`project_settings.json object ${index + 1}${what}: ${message}`);
    };
    if (object === null || typeof object !== "object" || Array.isArray(object)) fail("expected an object");
    if (!Number.isInteger(object.id) || object.id < 0 || object.id > 127) fail("id must be an integer in 0-127");
    if (byId.has(object.id)) fail("duplicate id");
    byId.set(object.id, object);
    if (object.aliases !== undefined && !Array.isArray(object.aliases)) fail("aliases must be an array");
    for (const name of [object.name, ...(object.aliases ?? [])]) {
      if (!isName(name)) fail("names must be identifier strings");
      if (names.has(name)) fail(`duplicate name ${name}`);
      names.add(name);
      a.assign(name, object.id);
    }
    if (object.palette !== undefined && (!Number.isInteger(object.palette) || object.palette < 0 || object.palette > 3)) {
      fail("palette must be 0-3");
    }

    const behavior = behaviors.get(object.behavior);
    if (!behavior) fail(`unknown behavior ${JSON.stringify(object.behavior)}`);
    if (behavior.fixed_id !== undefined && behavior.fixed_id !== object.id) {
      fail(`behavior ${behavior.name} only works with id $${behavior.fixed_id.toString(16)}: its code checks for that id`);
    }
    const flagBytes = checkFlags(object.flags ?? behavior.flags ?? [], fail);
    flagBytes[0] |= behavior.normal ? FLAGS.NORMAL : 0;
    bits.set(object.id, flagBytes);
    // SetupFloateyNumber values. Stomp points also mean a stomp kills it (instead of a shell or demotion)
    const points = object.points ?? {};
    if (points === null || typeof points !== "object" || Array.isArray(points)
      || Object.keys(points).some(k => !["stomp", "defeat"].includes(k))) fail("points must be an object with stomp and defeat");
    for (const [key, value] of Object.entries(points)) {
      if (!Object.hasOwn(POINTS, value)) fail(`points: ${key} must be one of ${Object.keys(POINTS).join(", ")}`);
    }
    scores.set(object.id, { stomp: POINTS[points.stomp] ?? 0, defeat: POINTS[points.defeat ?? 200] });
    if (object.demote_to !== undefined && !isName(object.demote_to)) fail("demote_to must be an object name");
    if (flagBytes[0] & FLAGS.DEMOTE && object.demote_to === undefined) fail("the demote flag needs demote_to");
    const spawn = object.spawn ?? behavior.spawn;
    if (spawn !== undefined) spawns.set(object.id, checkSpawn(spawn, fail));
    // The object's own vertical and horizontal modes replace its behavior's. A module is bespoke code for the behavior
    if (object.movement !== undefined) {
      if (!behavior.normal) fail("only normal enemies have a movement");
      if (behavior.movement.module !== undefined) fail(`behavior ${behavior.name} moves with the ${behavior.movement.module} module, its objects can't pick a movement`);
      if (object.movement?.module !== undefined) fail("movement: an object picks vertical and horizontal, not a module");
      const init = checkMovement(object.movement, fail);
      if (init && behavior.init !== undefined) fail(`the movement runs ${init} when the object spawns, but behavior ${behavior.name} has its own init routine`);
    }
    if ((object.movement ?? behavior.movement)?.horizontal === "constant" && spawn?.speed !== undefined) {
      fail("spawn: the constant movement sets the X speed (movement.x)");
    }
    // The draw method belongs to the object, so changing the behavior keeps the object's look. A behavior that
    // draws nothing leaves the object's draw method and states unused, kept for switching back
    if (object.draw !== undefined && !draws.has(object.draw)) fail(`unknown draw method ${JSON.stringify(object.draw)}`);
    if (!behavior.normal && behavior.draw && object.draw !== undefined && object.draw !== behavior.draw) {
      fail(`behavior ${behavior.name} draws with ${behavior.draw} from its own code, so the object has to use that draw method`);
    }
    const draw = drawOf(object);
    if (draw && usedDraw(object) && object.preview !== undefined) fail("preview is only for objects that aren't drawn with states, the others show their first state");
    // Checked against the metasprites in generateMetasprites
    const states = draw ? draw.states : [];
    const given = object.states ?? {};
    for (const key of Object.keys(given)) {
      if (!states.some(s => s.name === key)) fail(`state ${key} is not drawn by ${draw ? `draw method ${draw.name}` : "any draw method"}`);
    }
    for (const state of states) {
      const value = given[state.name];
      if (value === undefined && state.fallback !== undefined) continue;
      // An animated state with one frame shows it all the time (the cycle is ignored)
      const animated = state.animated && value?.frames?.length === 2;
      if (!Array.isArray(value?.frames) || !(value.frames.length === state.frames || (state.animated && value.frames.length === 1))) {
        fail(`state ${state.name} needs ${state.frames} frame${state.frames > 1 ? "s" : ""}${state.animated ? " (or 1 to not animate)" : ""}`);
      }
      if (animated ? !CYCLES.includes(value.cycle) : !state.animated && value.cycle !== undefined) {
        fail(`state ${state.name}: ${animated ? `cycle must be one of ${CYCLES.join(", ")}` : "cycle is only for animated states"}`);
      }
      if (value.flip !== undefined && !Object.hasOwn(STATE_FLIPS, value.flip)) fail(`state ${state.name}: flip must be one of ${Object.keys(STATE_FLIPS).join(", ")}`);
      if (value.y_offset !== undefined && (!Number.isInteger(value.y_offset) || value.y_offset < -32 || value.y_offset > 31)) {
        fail(`state ${state.name}: y_offset must be an integer in -32-31`);
      }
      if (value.facing !== undefined && !Object.hasOwn(STATE_FACINGS, value.facing)) fail(`state ${state.name}: facing must be left or right`);
    }
  });

  // What a stomp (without shell, squish or stomp points) or a demote turns the object into. Default: itself
  const nameToId = new Map([...byId.values()].flatMap(o => [o.name, ...(o.aliases ?? [])].map(n => [n, o.id])));
  const demotes = new Map();
  for (const object of byId.values()) {
    if (object.demote_to === undefined) continue;
    if (!nameToId.has(object.demote_to)) {
      throw new Error(`project_settings.json object ${object.name}: demote_to: unknown object ${JSON.stringify(object.demote_to)}`);
    }
    demotes.set(object.id, nameToId.get(object.demote_to));
    // Demoting changes the id without running the init code
    const target = byId.get(nameToId.get(object.demote_to));
    const movement = target.movement ?? behaviors.get(target.behavior).movement;
    if (movement && checkMovement(movement, () => {})) {
      throw new Error(`project_settings.json object ${object.name}: demote_to: ${target.name}'s movement needs init code, which a demote doesn't run`);
    }
  }

  // BoundBoxCtrlData: the vanilla boxes keep their index, as code sets them by number. Each object box that
  // isn't one of them is added, and its index goes to SpawnBBox. BoundingBoxCore multiplies the index by 4
  const boundBoxes = VANILLA_BOUND_BOXES.map(b => b.box);
  const boxIndex = new Map();
  [...spawns.keys()].sort((x, y) => x - y).forEach(id => {
    const { x, y, w, h } = spawns.get(id).bbox;
    const box = [x, y, x + w, y + h];
    let index = boundBoxes.findIndex(b => b.every((v, i) => v === box[i]));
    if (index < 0) index = boundBoxes.push(box) - 1;
    if (index > 63) throw new Error(`project_settings.json object ${byId.get(id).name}: more than 64 different bounding boxes`);
    boxIndex.set(id, index);
  });

  const label = sym => ({ op: "sym", sym });
  const ids = (from, to) => Array.from({ length: to - from }, (_, i) => byId.get(from + i));
  const behaviorOf = object => object && behaviors.get(object.behavior);
  const movementOf = object => object?.movement ?? behaviorOf(object)?.movement;
  // A movement option of the object's mode on an axis: the object's, else its behavior's when that has the same
  // mode, else game.enemy_movement's. Undefined when the object doesn't move with that mode
  const optionOf = (object, axis, mode, key) => {
    const movement = movementOf(object), own = behaviorOf(object)?.movement, k = axis === "vertical" ? "y" : "x";
    if (movement?.[axis] !== mode) return undefined;
    return movement[k]?.[key] ?? (own?.[axis] === mode ? own[k]?.[key] : undefined) ?? moveDefaults[axis][mode][key];
  };
  const initOf = object => {
    const movement = movementOf(object);
    return behaviorOf(object)?.init ?? (movement && checkMovement(movement, () => {})) ?? "NoInitCode";
  };
  // EnemyMovementSubs entry of a normal enemy
  const moverOf = movement => movement.module !== undefined ? MOVE_MODULES[movement.module].update
    : movement.vertical === "gravity" ? "MoveNormalEnemy" : "MoveComposed";
  const count = Math.max(...byId.keys()) + 1;
  return {
    // Each one is a JumpEngine table indexed by id, emitted right after the jsr
    init: ids(0, Math.max(INIT_COUNT, count)).map(o => label(initOf(o))),
    run: ids(0, Math.max(RUN_COUNT, count)).map(o => {
      const behavior = behaviorOf(o);
      return label(behavior?.normal ? "RunNormalEnemies" : behavior?.run ?? behavior?.update ?? "NoRunCode");
    }),
    // EnemyMovementSubs, called from the run routine of normal enemies and behaviors with one
    movement: ids(0, count).map(o => {
      const behavior = behaviorOf(o);
      return label(behavior?.normal ? moverOf(movementOf(o)) : behavior?.run ? behavior.update : "NoMoveCode");
    }),
    draw: ids(0, count).map(o => {
      const behavior = behaviorOf(o);
      if (!behavior?.normal) return label("Noop");
      return label(drawOf(o).name === "ENEMY" && behavior.draw_hook ? behavior.draw_hook : drawOf(o).label);
    }),
    // OR'd into the sprite attributes by RunNormalEnemies before drawing
    palettes: ids(0, count).map(o => o?.palette ?? 0),
    flags: ids(0, Math.max(INIT_COUNT, count)).map(o => o ? bits.get(o.id)[0] : 0),
    // Per id tables read by collision and object code, covering every id that can reach the init table
    tables: (() => {
      const all = Array.from({ length: Math.max(INIT_COUNT, count) }, (_, id) => id);
      return {
        ...Object.fromEntries(FLAG_TABLES.slice(1).map((_, i) => [`ObjectFlags${i + 2}`, all.map(id => bits.get(id)?.[i + 1] ?? 0)])),
        StompPoints: all.map(id => scores.get(id)?.stomp ?? 0),
        DefeatPoints: all.map(id => scores.get(id)?.defeat ?? POINTS[200]),
        DemoteTo: all.map(id => demotes.get(id) ?? id),
        // Read by MoveComposed, InitMoveModes and EnemyToBGCollisionDet
        MoveVertical: all.map(id => {
          const movement = movementOf(byId.get(id));
          if (!movement) return 0;
          return movement.module !== undefined ? MOVE_VERTICAL.length + Object.keys(MOVE_MODULES).indexOf(movement.module)
            : MOVE_VERTICAL.indexOf(movement.vertical);
        }),
        MoveHorizontal: all.map(id => MOVE_HORIZONTAL.indexOf(movementOf(byId.get(id))?.horizontal ?? "none")),
        // The movement options. Ids without the mode get the vanilla value, as some code is shared: hammer bro and
        // power-ups move with MoveNormalEnemy (MoveYForce, MoveYMax) and the star jumps with EnemyJump (MoveYArg1)
        ...(() => {
          const v = (id, mode, key) => optionOf(byId.get(id), "vertical", mode, key);
          const h = (id, mode, key) => optionOf(byId.get(id), "horizontal", mode, key);
          return {
            MoveYForce: all.map(id => v(id, "gravity", "force") ?? v(id, "bounce", "force") ?? v(id, "oscillate", "down_force") ?? 0x3d),
            MoveYMax: all.map(id => v(id, "gravity", "max_speed") ?? v(id, "bounce", "max_speed") ?? v(id, "oscillate", "max_speed") ?? 3),
            // Sway reads a frame counter mask
            MoveYArg1: all.map(id => (v(id, "bounce", "jump_speed") ?? v(id, "oscillate", "up_force")
              ?? (v(id, "sway", "interval") ?? -2) - 1) & 0xff),
            MoveYArg2: all.map(id => v(id, "oscillate", "below") ?? v(id, "sway", "turn") ?? 0),
            MoveYArg3: all.map(id => -(v(id, "oscillate", "above") ?? 0) & 0xff),
            MoveXArg: all.map(id => h(id, "oscillate", "max_speed") ?? 0),
          };
        })(),
      };
    })(),
    boundBoxes,
    // InitEnemy's tables. SpawnCtrl is 0 for objects without spawn values (the dir bits are never 0 otherwise),
    // and covers every id that can reach the init table. The others stop after the last object with spawn values
    spawn: (() => {
      const last = Math.max(-1, ...spawns.keys()) + 1;
      const of = (to, value) => Array.from({ length: to }, (_, id) => spawns.has(id) ? value(spawns.get(id), id) & 0xff : 0);
      // The constant movement's X speed is set when the object spawns, in place of spawn.speed
      const speed = (s, id, key, hardKey) => optionOf(byId.get(id), "horizontal", "constant", key) ?? s.speed?.[hardKey];
      return {
        SpawnCtrl: of(Math.max(INIT_COUNT, count), (s, id) => STATE_FACINGS[s.dir ?? "left"]
          | (speed(s, id, "speed", "normal") !== undefined ? SPAWN_BITS.X_SPEED : 0) | (s.state !== undefined ? SPAWN_BITS.STATE : 0)
          | (s.keep_y_speed ? 0 : SPAWN_BITS.Y_SPEED)),
        SpawnBBox: Array.from({ length: last }, (_, id) => boxIndex.get(id) ?? 0),
        SpawnState: of(last, s => s.state ?? 0),
        SpawnSpeed: of(last, (s, id) => speed(s, id, "speed", "normal") ?? 0),
        SpawnSpeedHard: of(last, (s, id) => speed(s, id, "hard_speed", "hard") ?? 0),
      };
    })(),
    // The draw method of each object the game draws with states
    stated: ids(0, count).map(o => o && usedDraw(o)),
  };
}

// Emits a JumpEngine table into the current segment
function emitJumpTable(a, entries) {
  for (const entry of entries) {
    a.lobytes([entry]);
    a.hibytes([entry]);
  }
}

// ObjectFlags bits, see generateObjects
// The vanilla BoundBoxCtrlData, [left, top, right, bottom] from the object position. Code sets these by index
const VANILLA_BOUND_BOXES = [
  { box: [0x02, 0x08, 0x0e, 0x20], use: "big mario" },
  { box: [0x03, 0x14, 0x0d, 0x20], use: "small mario" },
  { box: [0x02, 0x14, 0x0e, 0x20], use: "big mario crouching" },
  { box: [0x02, 0x09, 0x0e, 0x15], use: "tall enemies, power-up" },
  { box: [0x00, 0x00, 0x18, 0x06], use: "small platforms" },
  { box: [0x00, 0x00, 0x20, 0x0d], use: "large platforms" },
  { box: [0x00, 0x00, 0x30, 0x0d], use: "large platforms outside castles in secondary hard mode" },
  { box: [0x00, 0x00, 0x08, 0x08], use: "fireballs, hammers" },
  { box: [0x06, 0x04, 0x0a, 0x08], use: "bowser flame" },
  { box: [0x03, 0x0e, 0x0d, 0x14], use: "small enemies, spiny, flying cheep cheep, podoboo, piranha plant, bullet bill" },
  { box: [0x00, 0x02, 0x10, 0x15], use: "jumpspring" },
  { box: [0x04, 0x04, 0x0c, 0x1c], use: "hammer bro" },
];
// SpawnCtrl bits, see InitEnemy. DIR is the Enemy_MovingDir, X_SPEED and STATE set those, Y_SPEED clears the
// vertical speed and force (InitVStf)
const SPAWN_BITS = { DIR: 0x03, X_SPEED: 0x04, STATE: 0x08, Y_SPEED: 0x10 };
const FLAGS = { NORMAL: 1, STOMP_FROM_ABOVE: 2, WALKER: 4, DEMOTE: 8, FIREPROOF: 16, SQUISH: 32, FIREBALL_PASS: 64, LEDGE_TURN: 128 };
const FLAGS2 = {
  SPIKY: 1, SHELL: 4, NO_ENEMY_COLLIDE: 8, DESPAWN_ON_DEFEAT: 16, FLOAT_STUN: 32, KEEP_DIR_ON_STUN: 64,
};
const FLAGS3 = { NO_FALL_SLOW: 1, NO_OFFSCREEN_KILL: 2, EARLY_DESPAWN: 4, NO_RIGHT_DESPAWN: 8, HATCH: 16, QUICK_REVIVE: 32 };
const FLAG_TABLES = [FLAGS, FLAGS2, FLAGS3];

// Normal enemy movement (behaviors[].movement, or objects[].movement in its place): a vertical and a horizontal mode, or a module.
// The order is the MOVE_V_* / MOVE_H_* value, MoveComposed's jump tables follow it.
//   gravity   - walker: falls, lands, gets stunned and revives (MoveNormalEnemy, which moves it horizontally too)
//   bounce    - jumps again each time it lands (jumping paratroopa)
//   oscillate - vertical: drifts to its start, then swings around a point 48 pixels below it (32 above in the
//               lower half of the screen; red paratroopa). Horizontal: swings back and forth (green flying
//               paratroopa)
//   sway      - a pixel up or down every fourth frame (green flying paratroopa)
//   constant  - moves at Enemy_X_Speed
const MOVE_VERTICAL = ["none", "gravity", "bounce", "oscillate", "sway"];
const MOVE_HORIZONTAL = ["none", "constant", "oscillate"];
// The options of each mode, [min, max] (pow2: a power of two up to 128). An object's movement.y and movement.x
// hold the options of its vertical and horizontal mode, anything left out comes from its behavior when that has
// the same mode, then from game.enemy_movement. Forces are in 1/256 pixels per frame, speeds in 1/16 pixels.
//   gravity   - force: down force (vanilla $3d), max_speed: fall speed limit
//   bounce    - force, max_speed as gravity, jump_speed: the vertical speed of each jump (negative is up)
//   oscillate - vertical: down_force and up_force pull it toward the center, max_speed, below: pixels from its
//               start to the center, above: the same in the lower half of the screen (where the center is above).
//               horizontal: max_speed, the speed at the middle of a swing
//   sway      - interval: frames between each pixel moved, turn: frames before it changes direction
//   constant  - speed and hard_speed (primary hard mode): X speed set when it spawns, negative moves left
const MOVE_OPTIONS = {
  vertical: {
    none: {},
    gravity: { force: [0, 255], max_speed: [0, 127] },
    bounce: { force: [0, 255], max_speed: [0, 127], jump_speed: [-128, 127] },
    oscillate: { down_force: [0, 255], up_force: [0, 255], max_speed: [0, 127], below: [0, 127], above: [0, 128] },
    sway: { interval: "pow2", turn: "pow2" },
  },
  horizontal: {
    none: {},
    constant: { speed: [-128, 127], hard_speed: [-128, 127] },
    oscillate: { max_speed: [0, 127] },
  },
};
// Checks the options of a mode, all of them when they're the defaults
function checkMoveOptions(options, axis, mode, all, fail) {
  const valid = MOVE_OPTIONS[axis][mode];
  if (options === null || typeof options !== "object" || Array.isArray(options)) fail("must be an object");
  for (const [key, value] of Object.entries(options)) {
    const range = valid[key];
    if (!range) fail(`${mode} has no option ${key}${Object.keys(valid).length ? `, only ${Object.keys(valid).join(", ")}` : ""}`);
    const ok = range === "pow2" ? [1, 2, 4, 8, 16, 32, 64, 128].includes(value)
      : Number.isInteger(value) && value >= range[0] && value <= range[1];
    if (!ok) fail(`${key} must be ${range === "pow2" ? "a power of two up to 128" : `an integer in ${range[0]}-${range[1]}`}`);
  }
  if (all) for (const key of Object.keys(valid)) if (options[key] === undefined) fail(`missing ${key}`);
}
// Bespoke movement code. init runs after InitEnemy when the object spawns, update every frame
const MOVE_MODULES = {
  hammer_bro: { init: "InitHammerBro", update: "ProcHammerBro" },
  lakitu: { init: "InitLakitu", update: "MoveLakitu" },
  blooper: { update: "MoveBloober" },
  piranha_plant: { init: "InitPiranhaPlant", update: "MovePiranhaPlant" },
  podoboo: { init: "InitPodoboo", update: "MovePodoboo" },
  cheep_swim: { init: "InitCheepCheep", update: "MoveSwimmingCheepCheep" },
  cheep_fly: { init: "InitFlyingCheepCheep", update: "MoveFlyingCheepCheep" },
  bullet_bill: { update: "MoveBulletBill" },
};
// Points to SetupFloateyNumber values
const POINTS = { 100: 1, 200: 2, 400: 3, 500: 4, 800: 5, 1000: 6, 2000: 7, 4000: 8, 5000: 9, 8000: 10 };

// Per state options of objects: "flip" and "y_offset" go to EnemyVerticalFlip (MSPR_VERTICAL_FLIP and
// MetaspriteOffset), "oam" flip and "facing" to the FRAME_ATTRS bits
const STATE_FLIPS = { none: 0, metasprite: 0x80, oam: 0 };
const STATE_FACINGS = { right: 1, left: 2 }; // Enemy_MovingDir values
// ObjectFrameAttr bits (ATTR_* constants). FACING is the Enemy_MovingDir to force, 0 to leave it.
// STUN_DRAW and STUN_SHELL are only on an object's first frame and pick the slot for the stunned states
// ($02 and up without d5). STUN_DRAW: the object lists a shell state, it shows defeated (knocked upside down).
// STUN_SHELL: squish objects only get there after a stomp (a squished goomba falling or landed), it shows shell.
// Without either the stunned states show move.
const FRAME_ATTRS = { OAM_FLIP_V: 0x80, STUN_DRAW: 0x40, STUN_SHELL: 0x20, FACING: 0x03 };

// Emits the frame tables of the objects with states (indexed by id) into the current segment.
// Each object has a run of metasprites in ObjectFrames, its draw method's states in order (STATE_* is the offset),
// and ObjectAnimMask holds the FrameCounter bit that switches to the second frame of each animated state.
// ObjectFrameFlip (the EnemyVerticalFlip value) and ObjectFrameAttr come from the state options, for the
// draw methods that apply them (DrawEnemy).
function emitObjectFrames(a, objects, metasprites) {
  const frames = [], masks = [], starts = [], flips = [], attrs = [];
  objects.stated.forEach((draw, id) => {
    starts.push(frames.length);
    if (!draw) return;
    const object = metasprites.objectsById.get(id);
    // A state the object leaves out shows its fallback, options included
    const resolve = state => {
      const value = object.states[state.name];
      if (value) return value.frames.length < state.frames ? { ...value, frames: Array(state.frames).fill(value.frames[0]) } : value;
      const fallback = resolve(draw.states.find(s => s.name === state.fallback));
      if (state.fallback_frame === undefined) return fallback;
      return { ...fallback, frames: Array(state.frames).fill(fallback.frames[state.fallback_frame]), cycle: undefined };
    };
    const first = frames.length;
    for (const state of draw.states) {
      const value = resolve(state);
      value.frames.forEach(name => {
        frames.push(metasprites.ids.get(name));
        masks.push(state.animated && value.cycle ? value.cycle >> 1 : 0);
        flips.push(STATE_FLIPS[value.flip ?? "none"] | ((value.y_offset ?? 0) & 0x3f));
        attrs.push((value.flip === "oam" ? FRAME_ATTRS.OAM_FLIP_V : 0) | (STATE_FACINGS[value.facing] ?? 0));
      });
    }
    if (draw.name === "ENEMY" && objects.flags[id] & FLAGS.SQUISH) attrs[first] |= FRAME_ATTRS.STUN_SHELL;
    else if (draw.name === "ENEMY" && object.states.shell) attrs[first] |= FRAME_ATTRS.STUN_DRAW;
  });
  if (frames.length > 256) throw new Error("project_settings.json objects: more than 256 state frames in total");
  a.label("ObjectFrameStart");
  a.byte(starts);
  a.label("ObjectFrames");
  a.byte(frames);
  a.label("ObjectAnimMask");
  a.byte(masks);
  a.label("ObjectFrameFlip");
  a.byte(flips);
  a.label("ObjectFrameAttr");
  a.byte(attrs);
}

// PlayerAction uses these IDs for each size, with the big actions first.
const PLAYER_ACTIONS = ["standing", "walking", "skidding", "jumping", "crouching", "falling", "swimming", "climbing"];
const ANIMATED_PLAYER_ACTIONS = new Set(["walking", "falling", "swimming", "climbing"]);
const PLAYER_ANIM_FLAGS = { HAS_HOLD: 1, HAS_THROW: 2, BOUNCE: 4 };

function migratePlayerAnimation(settings, defaults) {
  const general = settings.build?.general;
  const backAndForth = general?.back_and_forth_player_animation;
  if (backAndForth !== undefined && typeof backAndForth !== "boolean") {
    throw new Error("project_settings.json build.general.back_and_forth_player_animation: expected true or false");
  }
  const needsDefaults = settings.player?.animation === undefined && defaults !== undefined;
  if (needsDefaults && settings.player) settings.player.animation = JSON.parse(JSON.stringify(defaults));
  if (backAndForth) {
    for (const size of ["big", "small"]) {
      for (const name of ["walking", "swimming", "climbing"]) {
        const action = settings.player?.animation?.[size]?.[name];
        if (action && typeof action === "object" && !Array.isArray(action) && (needsDefaults || action.mode === undefined)) {
          action.mode = "bounce";
        }
      }
    }
  }
  if (general && backAndForth !== undefined) delete general.back_and_forth_player_animation;
}

function generatePlayerFrames(a, animation, metasprites, { fail, object, array, int, byte }) {
  const path = "player.animation";
  object(animation, path);
  const timingPath = path + ".timing";
  const timing = object(animation.timing, timingPath);
  for (const key of ["run_min_speed", "fast_min_speed"]) {
    a.assign(`PLAYER_ANIM_${key.toUpperCase()}`, byte(timing[key], `${timingPath}.${key}`));
  }
  for (const key of ["run", "fast", "walk", "climb_up", "climb_down"]) {
    a.assign(`PLAYER_ANIM_${key.toUpperCase()}`, int(timing[key], `${timingPath}.${key}`, 1, 255));
  }
  for (const [key, constant] of [["swim_kick_bit", "SWIM_KICK_BIT"], ["size_change_step", "SIZE_CHANGE_MASK"]]) {
    const value = int(timing[key], `${timingPath}.${key}`, 1, 128);
    if (value & (value - 1)) fail(`${timingPath}.${key}`, "expected a power of two");
    a.assign(`PLAYER_ANIM_${constant}`, key === "size_change_step" ? value - 1 : value);
  }

  a.assign("PLAYER_ACTION_COUNT", PLAYER_ACTIONS.length);
  PLAYER_ACTIONS.forEach((name, index) => a.assign(`PLAYER_ACTION_${name.toUpperCase()}`, index));
  for (const [name, bit] of Object.entries(PLAYER_ANIM_FLAGS)) a.assign(`PLAYER_ANIM_${name}`, bit);

  const references = new Map();
  const frameId = (name, framePath) => {
    const id = metasprites.ids.get(name);
    if (id === undefined) fail(framePath, `${JSON.stringify(name)} is not a metasprite`);
    if (!metasprites.slots[id].playerVram) fail(framePath, `${name} must have sprites using vram 0`);
    if (!references.has(id)) references.set(id, framePath);
    return id;
  };
  const sequence = (values, framePath, maxLength) => {
    if (!Array.isArray(values) || values.length < 1 || values.length > maxLength) {
      fail(framePath, `expected 1-${maxLength} entries`);
    }
    return values;
  };
  const ids = (names, framePath) => names.map((name, index) => frameId(name, `${framePath}[${index}]`));

  const frames = [], starts = [], lengths = [], flags = [], throwStill = [];
  for (const size of ["big", "small"]) {
    const sizePath = `${path}.${size}`;
    const actions = object(animation[size], sizePath);
    for (const name of PLAYER_ACTIONS) {
      const action = actions[name];
      const actionPath = `${sizePath}.${name}`;
      starts.push(frames.length);
      if (name === "falling" && action === null) {
        lengths.push(0);
        flags.push(0);
        continue;
      }
      object(action, actionPath);
      const animated = ANIMATED_PLAYER_ACTIONS.has(name);
      const base = animated ? sequence(action.frames, actionPath + ".frames", 8) : array(action.frames, actionPath + ".frames", 1);
      if (action.mode !== undefined && (!animated || !["loop", "bounce"].includes(action.mode))) {
        fail(actionPath + ".mode", animated ? 'expected "loop" or "bounce"' : "only animated actions have a mode");
      }
      const hasHold = action.hold !== undefined;
      const hasThrow = action.throw !== undefined;
      const hasThrowHold = action.throw_hold !== undefined;
      if (hasHold && name !== "swimming") fail(actionPath + ".hold", "only swimming has hold frames");
      if (hasThrowHold !== (hasHold && hasThrow)) {
        fail(actionPath + ".throw_hold", "required when both hold and throw are present");
      }
      lengths.push(base.length);
      const { HAS_HOLD, HAS_THROW, BOUNCE } = PLAYER_ANIM_FLAGS;
      flags.push((hasHold ? HAS_HOLD : 0) | (hasThrow ? HAS_THROW : 0) | (action.mode === "bounce" ? BOUNCE : 0));
      frames.push(...ids(base, actionPath + ".frames"));
      for (const part of ["hold", "throw", "throw_hold"]) {
        if (action[part] === undefined) continue;
        const partPath = `${actionPath}.${part}`;
        frames.push(...ids(array(action[part], partPath, base.length), partPath));
      }
    }
    const stillPath = sizePath + ".throw_still";
    throwStill.push(...ids(array(actions.throw_still, stillPath, 2), stillPath));
  }
  if (frames.length > 256) fail(path, "more than 256 action frames in total");

  const tables = {
    PlayerFrames: frames,
    PlayerAnimStart: starts,
    PlayerAnimLength: lengths,
    PlayerAnimFlags: flags,
    PlayerThrowStill: throwStill,
  };
  for (const [key, label] of [["grow", "PlayerGrow"], ["shrink", "PlayerShrink"]]) {
    const changePath = `${path}.${key}`;
    const change = object(animation[key], changePath);
    const framePath = changePath + ".frames";
    const patternPath = changePath + ".pattern";
    const changeFrames = ids(sequence(change.frames, framePath, 8), framePath);
    const pattern = sequence(change.pattern, patternPath, 255).map((index, i) =>
      int(index, `${patternPath}[${i}]`, 0, changeFrames.length - 1));
    a.assign(`PLAYER_${key.toUpperCase()}_LENGTH`, pattern.length);
    tables[label + "Frames"] = changeFrames;
    tables[label + "Pattern"] = pattern;
  }
  a.assign("PLAYER_DEATH_FRAME", frameId(animation.small.death, path + ".small.death"));
  const livesFrame = frameId(animation.lives_screen, path + ".lives_screen");
  a.assign("PLAYER_LIVES_FRAME", livesFrame);

  const first = Math.min(...references.keys());
  a.assign("PLAYER_BANK_FIRST", first);
  return { tables, references, first, livesFrame };
}

function emitPlayerFrames(a, tables) {
  for (const [label, values] of Object.entries(tables)) {
    a.label(label);
    a.byte(values);
  }
}

function emitPlayerBanks(a, defines, { references, first, livesFrame }, metasprites) {
  const pages = new Set(["CHR_BIGMARIO", "CHR_MARIOACTION", "CHR_SMALLMARIO", "CHR_SMALLFIRE"].map(name => defines[name]));
  const banks = Array(Math.max(...references.keys()) - first + 1).fill(0xff);
  for (const [id, path] of references) {
    const slot = metasprites.slots[id];
    const bank = typeof slot.bank === "string" ? defines[slot.bank] : slot.bank;
    if (bank === undefined || !pages.has(bank)) {
      throw new Error(`project_settings.json ${path}: ${slot.name} must use a player CHR page`);
    }
    banks[id - first] = bank;
  }
  a.assign("PLAYER_LIVES_BANK", banks[livesFrame - first]);
  a.label("PlayerBankTableReal");
  a.byte(banks);
}

// Returns the metatile tables
function generateMetatiles(a, settings) {
  // Emit the assembly constants from the same bits used to encode attributes.
  const flagBits = { 
    solid: 1 << 0, 
    climb: 1 << 1, 
    bump: 1 << 2 
  };
  for (const [flag, bit] of Object.entries(flagBits)) {
    a.assign("MTILE_" + flag.toUpperCase(), bit);
  }

  const behaviorNames = [
    "none",
    "coin", "hidden", "vine",
    "flagpole", "axe", "jumpspring",
    "pipe_down_left", "pipe_down_right", "pipe_side_top", "pipe_side_bottom",
    "brick_item", "brick_coins", "qblock", "bumped",
    "water",
  ];
  behaviorNames.forEach((behavior, value) => {
    a.assign("MTILE_BEHAVIOR_" + behavior.toUpperCase(), value);
  });

  const entries = settings.metatiles;
  if (!Array.isArray(entries)) throw new Error("project_settings.json \"metatiles\" must be an array of entries");

  const tileLabels = {
    top_left: "MTileTopLeft",
    bottom_left: "MTileBotLeft",
    top_right: "MTileTopRight",
    bottom_right: "MTileBotRight",
  };
  const tileTables = Object.fromEntries(Object.keys(tileLabels).map(key => [key, Array(256).fill(0)]));
  const attributes = Array(256).fill(0);
  const behaviors = Array(256).fill(0);
  const ids = new Set();

  entries.forEach((entry, index) => {
    const name = typeof entry?.name === "string" ? ` (${entry.name})` : "";
    const id = entry?.id === undefined ? "" : `, id ${JSON.stringify(entry.id)}`;
    const fail = message => {
      throw new Error(`project_settings.json metatile ${index + 1}${name}${id}: ${message}`);
    };
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      fail("expected an object");
    }
    for (const field of ["id", "name", ...Object.keys(tileLabels), "palette", "flags"]) {
      if (!Object.hasOwn(entry, field)) {
        fail(`missing field "${field}"`);
      }
    }

    if (typeof entry.name !== "string" || !entry.name.trim()) {
      fail("name must be a nonempty string");
    }
    if (!Number.isInteger(entry.id) || entry.id < 0 || entry.id > 255) {
      fail("id must be an integer in 0-255");
    }
    if (ids.has(entry.id)) {
      fail("duplicate id");
    }
    ids.add(entry.id);

    // RenderAreaGraphics reads palette bits from the attribute byte. The vanilla
    // loader also uses the ID range (e.g. $C0 and up for palette 3).
    if (!Number.isInteger(entry.palette) || entry.palette < 0 || entry.palette > 3) {
      fail("palette must be an integer in 0-3");
    }
    if ((entry.id >> 6) !== entry.palette) {
      fail("palette must match the top two bits of the id");
    }

    for (const [field, table] of Object.entries(tileTables)) {
      const tile = entry[field];
      if (typeof tile !== "string" || !/^\$[0-9A-F]{2}$/i.test(tile)) {
        fail(`${field} must be a hex tile id string from "$00" to "$FF"`);
      }
      table[entry.id] = parseInt(tile.slice(1), 16);
    }

    let attribute = entry.palette << 6;
    if (!Array.isArray(entry.flags)) fail("flags must be an array");
    for (const flag of entry.flags) {
      if (typeof flag !== "string" || !Object.hasOwn(flagBits, flag)) {
        fail(`unknown flag ${JSON.stringify(flag)}`);
      }
      attribute |= flagBits[flag];
    }
    attributes[entry.id] = attribute;

    // Optional, defaults to "none"
    if (entry.behavior !== undefined) {
      const behavior = behaviorNames.indexOf(entry.behavior);
      if (behavior < 0) fail(`unknown behavior ${JSON.stringify(entry.behavior)}`);
      behaviors[entry.id] = behavior;
    }
    // HandleClimbing only sees metatiles that are flagged climb
    if (["flagpole", "vine"].includes(entry.behavior) && !entry.flags.includes("climb")) {
      fail(`behavior "${entry.behavior}" requires the climb flag`);
    }
  });

  return { tileLabels, tileTables, attributes, behaviors };
}

// Assigns the metasprite ids and returns the table data. The format is described in src/metasprite.s
function generateMetasprites(a, settings, options) {
  // Attribute bits, matching SPR_FLIP_H, SPR_FLIP_V and SPR_NO_PALETTE in metasprite_engine.s
  const SPR_FLIP_H = 0x40;
  const SPR_FLIP_V = 0x80;
  const SPR_NO_PALETTE = 0x20;

  const defaultsByObject = settings.object_defaults ?? {};
  // Game code reads some object palettes directly (e.g. BULLET_PALETTE)
  for (const [object, defaults] of Object.entries(defaultsByObject)) {
    if (Number.isInteger(defaults?.palette)) a.assign(`${object}_PALETTE`, defaults.palette);
  }
  // Frames are written as readable text ("Walking 1") and become part of the constant names (WALKING_1)
  const frameName = frame => frame.trim().toUpperCase().replace(/[\s_]+/g, "_");
  const entries = settings.metasprites;
  if (!Array.isArray(entries)) throw new Error("project_settings.json \"metasprites\" must be an array of entries");

  const DEFAULT_FIELDS = ["vram", "bank", "chr", "palette", "x_offset", "y_offset", "no_mirror"];
  const ENTRY_FIELDS = new Set(["object", "frame", "sprites", "duplicate", ...DEFAULT_FIELDS]);
  const hexByte = s => typeof s === "string" && /^\$[0-9A-F]{1,2}$/i.test(s) ? parseInt(s.slice(1), 16) : undefined;

  const byName = new Map();
  const out = [];   // {name, left, right, bank} per ID
  const spriteData = [];
  const printIds = options.PRINT_METASPRITE_IDS;

  entries.forEach((entry, index) => {
    const fail = message => {
      const what = entry?.object ? ` (${entry.object}${entry.frame ? "_" + entry.frame : ""})` : "";
      throw new Error(`project_settings.json metasprite ${index + 1}${what}: ${message}`);
    };
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) fail("expected an object");
    for (const key of Object.keys(entry)) if (!ENTRY_FIELDS.has(key)) fail(`unknown field "${key}"`);
    if (typeof entry.object !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.object)) {
      fail("object must be an identifier string");
    }
    // Only the empty slot at ID 0 goes without
    if (entry.frame === undefined ? index !== 0
        : typeof entry.frame !== "string" || !/^ *[A-Za-z0-9_][A-Za-z0-9_ ]*$/.test(entry.frame)) {
      fail("frame is required: letters, digits, spaces and underscores");
    }
    const name = entry.frame === undefined ? entry.object : `${entry.object}_${frameName(entry.frame)}`;
    if (byName.has(name)) fail("duplicate name");
    const kinds = ["sprites", "duplicate"].filter(k => entry[k] !== undefined);
    if (kinds.length > 1) fail(`only one of ${kinds.join(", ")} may be set`);

    const defaults = defaultsByObject[entry.object] ?? {};
    const get = (field, fallback) => entry[field] ?? defaults[field] ?? fallback;
    // vram 5 holds the mouse CHR, so without mouse support these are left out and take no ID
    const sprites5 = Array.isArray(entry.sprites) && entry.sprites.some(s => s?.vram === 5);
    if (!options.USE_MOUSE_SUPPORT && (sprites5 || get("vram") === 5)) return;
    // Only the tools read chr, but a typo should still be reported
    if (!["enemies", "castle", "castle_end"].includes(get("chr", "enemies"))) fail("chr must be enemies, castle or castle_end");
    const vramOf = v => {
      if (!Number.isInteger(v) || v < 0 || v > 7) fail("vram must be 0-7");
      return v;
    };
    const intOf = (field, fallback) => {
      const v = get(field, fallback);
      if (!Number.isInteger(v)) fail(`${field} must be an integer`);
      return v;
    };
    // The vram window's tile offset is only known in src/metasprite_engine.s, so it is added when emitting
    const tileOf = (spec, vram) => {
      const tile = hexByte(spec.tile);
      if (tile === undefined || tile > 0x3f) fail(`tile ${JSON.stringify(spec.tile)} must be a hex string from "$00" to "$3F"`);
      let attr = (spec.flip_h ? SPR_FLIP_H : 0) | (spec.flip_v ? SPR_FLIP_V : 0);
      if (spec.force_palette !== undefined) {
        if (!Number.isInteger(spec.force_palette) || spec.force_palette < 0 || spec.force_palette > 3) {
          fail("force_palette must be 0-3");
        }
        attr |= SPR_NO_PALETTE | spec.force_palette;
      }
      return { tile, vram, attr };
    };

    // The left facing copy mirrors the 16 pixel wide object. The in game vertical flip swaps tiles by their index,
    // so each row (consecutive sprites with the same y) stays ordered left to right, as in a box layout.
    // Rows with overlapping sprites keep their order since it decides which one is drawn on top.
    const mirrorSprites = sprites => {
      const rows = [];
      for (const s of sprites) {
        if (rows.at(-1)?.[0].y !== s.y) rows.push([]);
        rows.at(-1).push({ ...s, x: 8 - s.x, attr: s.attr ^ SPR_FLIP_H });
      }
      return rows.flatMap(row => {
        const overlaps = row.some((a, i) => row.slice(i + 1).some(b => Math.abs(a.x - b.x) < 8));
        return overlaps ? row : row.sort((a, b) => a.x - b.x);
      });
    };

    const slot = { name, left: null, right: null, bank: 0xff, playerVram: false };
    if (kinds[0] === "duplicate") {
      const original = byName.get(entry.duplicate);
      if (!original) fail(`duplicate ${JSON.stringify(entry.duplicate)} is not an earlier metasprite`);
      Object.assign(slot, { left: original.left, right: original.right, bank: original.bank, playerVram: original.playerVram });
    } else if (kinds.length) {
      const palette = intOf("palette");
      if (palette < 0 || palette > 3) fail("palette must be 0-3");
      const vram = vramOf(get("vram", 0));
      const xOffset = intOf("x_offset", 0);
      const yOffset = intOf("y_offset", 0);
      const bank = get("bank", 0xff);
      if (typeof bank !== "string" && !Number.isInteger(bank)) fail("bank must be a symbol name or an integer");
      slot.bank = bank;

      if (!Array.isArray(entry.sprites) || entry.sprites.length < 1 || entry.sprites.length > 64) {
        fail("sprites must have 1-64 sprites");
      }
      const sprites = entry.sprites.map(s => {
        if (s === null || typeof s !== "object") fail("each sprite must be an object");
        if (!Number.isInteger(s.x) || !Number.isInteger(s.y)) fail("each sprite needs integer x and y");
        const t = tileOf(s, s.vram === undefined ? vram : vramOf(s.vram));
        return { ...t, attr: palette | t.attr, x: s.x, y: s.y };
      });
      slot.playerVram = sprites.every(s => s.vram === 0);
      // Offsets apply after mirroring, so both directions are shifted the same way
      const place = list => list.map(s => ({ ...s, y: (s.y + yOffset) & 0xff, x: (s.x + xOffset) & 0xff }));
      slot.right = `MetaspriteData_${name}_RIGHT`;
      slot.left = get("no_mirror", false) ? slot.right : `MetaspriteData_${name}_LEFT`;
      if (slot.left !== slot.right) spriteData.push([slot.left, place(mirrorSprites(sprites))]);
      spriteData.push([slot.right, place(sprites)]);
    }

    const id = out.length;
    if (id === 0 && kinds.length) fail("ID 0 must be an empty slot");
    if (id > 255) fail("more than 256 metasprites");
    byName.set(name, slot);
    out.push(slot);
    a.assign(`METASPRITE_${name}`, id);
    if (printIds) {
      const note = kinds[0] === "duplicate" ? ` // (duplicate of ${entry.duplicate})` : "";
      console.log(`#define METASPRITE_${name} 0x${id.toString(16).padStart(2, "0")}${note}`);
    }
  });
  a.assign("METASPRITES_COUNT", out.length);

  const ids = new Map([...byName.keys()].map(name => [name, out.findIndex(slot => slot.name === name)]));
  for (const object of settings.objects) {
    const names = [...Object.values(object.states ?? {}).flatMap(s => s.frames), ...(object.preview ? [object.preview] : [])];
    for (const frame of names) {
      // Mouse metasprites are left out without mouse support, so they can't be checked then
      if (!byName.has(frame)) throw new Error(`project_settings.json object ${object.name}: frame ${JSON.stringify(frame)} is not a metasprite`);
    }
  }

  return { slots: out, data: spriteData, ids, objectsById: new Map(settings.objects.map(o => [o.id, o])) };
}

// Emits into the current segment and the fixed bank
function emitMetatiles(a, { tileLabels, tileTables, attributes, behaviors }) {
  for (const [field, label] of Object.entries(tileLabels)) {
    a.label(label);
    a.byte(tileTables[field]);
  }

  // Level loading and collision code need this table in the fixed bank.
  a.segment("FIXED");
  a.label("MTileAttribute");
  a.byte(attributes);
  a.label("MTileBehavior");
  a.byte(behaviors);
}

// Emits into the current segment. Needs the SPRITE_BANK_N and CHR_* symbols, so it can't run in generateSettings.
function emitMetasprites(a, defines, { slots: out, data }) {
  const symbol = name => {
    if (!(name in defines)) throw new Error(`symbol ${name} is not defined`);
    return defines[name];
  };
  out.forEach((slot, id) => a.assign(`METASPRITE_${id}_BANK`,
    typeof slot.bank === "string" ? symbol(slot.bank) : slot.bank));

  // Sprite data, then the pointer tables
  for (const [label, sprites] of data) {
    a.label(label);
    a.byte([sprites.length * 4, ...sprites.flatMap(s => [s.tile | symbol(`SPRITE_BANK_${s.vram}`), s.attr, s.y, s.x])]);
  }
  const pointers = side => out.map(s => s[side] ? { op: "sym", sym: s[side] } : { op: "num", num: 0 });
  a.label("MetaspriteTableLeftLo");
  a.lobytes(pointers("left"));
  a.label("MetaspriteTableLeftHi");
  a.hibytes(pointers("left"));
  a.label("MetaspriteTableRightLo");
  a.lobytes(pointers("right"));
  a.label("MetaspriteTableRightHi");
  a.hibytes(pointers("right"));
}
