// Parse and build out the actual contents from the 

const VANILLA_INIT_COUNT = 0x37, VANILLA_RUN_COUNT = 0x36;
const ASM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LOWER_NAME = /^[a-z][a-z0-9_]*$/;
const ANIM_CYCLES = [2, 4, 8, 16, 32, 64, 128, 256];

// The vanilla BoundBoxCtrlData, [left, top, right, bottom] from the object position
// TODO: unhardcode the constant IDs in the code.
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

// SpawnCtrl bits, see InitEnemy
const SPAWN_BITS = { DIR: 0x03, X_SPEED: 0x04, STATE: 0x08, Y_SPEED: 0x10 };

// ObjectFlags
const FLAGS = {
  NORMAL: 1,
  STOMP_FROM_ABOVE: 2, // also stomped from 12 pixels above while not falling
  WALKER: 4, // lands on blocks, turns around on bumps
  DEMOTE: 8, // a shell, fireball or star turns it into demote_to
  FIREPROOF: 16, // fireballs hit it without hurting it
  SQUISH: 32, // goomba: stomped flat, harmless, killed by a bumped block
  FIREBALL_PASS: 64, // fireballs pass through it
  LEDGE_TURN: 128, // turns around at ledges
};
const FLAGS2 = {
  SPIKY: 1, // hurts the player when stomped
  // UNUSED: 2
  SHELL: 4, // stunned into a shell; kicked (state $06 up) it kills enemies
  NO_ENEMY_COLLIDE: 8, // other enemies and shells pass through it
  DESPAWN_ON_DEFEAT: 16, // a shell, star or fireball erases it
  FLOAT_STUN: 32, // rises slowly when stunned
  KEEP_DIR_ON_STUN: 64, // keeps its direction when stunned
  // UNUSED: 128
};
const FLAGS3 = {
  NO_FALL_SLOW: 1, // not slowed down while falling
  NO_OFFSCREEN_KILL: 2, // never erased for leaving the screen
  EARLY_DESPAWN: 4, // erased 56 pixels sooner past the left edge
  NO_RIGHT_DESPAWN: 8, // not erased past the right edge
  HATCH: 16, // state $05 is an egg (alt state) that hatches on landing
  QUICK_REVIVE: 32, // revives as soon as it lands after a bump
  // UNUSED: 64
  // UNUSED: 128
};
const FLAG_TABLES = [FLAGS, FLAGS2, FLAGS3];

const MOVE_VERTICAL = ["none", "gravity", "bounce", "oscillate", "sway"];
const MOVE_HORIZONTAL = ["none", "constant", "oscillate"];
// The options of each mode: [min, max], or pow2 for a power of two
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
const MOVE_MODULE_VALUES = Object.fromEntries(Object.keys(MOVE_MODULES).map((m, i) => [m, MOVE_VERTICAL.length + i]));
const POINTS = { 100: 1, 200: 2, 400: 3, 500: 4, 800: 5, 1000: 6, 2000: 7, 4000: 8, 5000: 9, 8000: 10 };

const STATE_FLIPS = { none: 0, metasprite: 0x80, oam: 0 };
const STATE_FACINGS = { right: 1, left: 2 }; // Enemy_MovingDir values
const FRAME_ATTRS = { OAM_FLIP_V: 0x80, STUN_DRAW: 0x40, STUN_SHELL: 0x20, FACING: 0x03 };

// PlayerAction ids of each size
const PLAYER_ACTIONS = ["standing", "walking", "skidding", "jumping", "crouching", "falling", "swimming", "climbing"];
const ANIMATED_PLAYER_ACTIONS = new Set(["walking", "falling", "swimming", "climbing"]);
const PLAYER_ANIM_FLAGS = { HAS_HOLD: 1, HAS_THROW: 2, BOUNCE: 4 };

// Attribute byte bits, bits 6-7 are the palette
const MTILE_FLAGS = { solid: 1 << 0, climb: 1 << 1, bump: 1 << 2 };
const MTILE_BEHAVIORS = [
  "none",
  "coin", "hidden", "vine",
  "flagpole", "axe", "jumpspring",
  "pipe_down_left", "pipe_down_right", "pipe_side_top", "pipe_side_bottom",
  "brick_item", "brick_coins", "qblock", "bumped",
  "water",
];

// Exported as <prefix>_<NAME>
const ENUMS = {
  MTILE: MTILE_FLAGS,
  MTILE_BEHAVIOR: MTILE_BEHAVIORS,
  OBJFLAG: FLAGS,
  OBJFLAG2: FLAGS2,
  OBJFLAG3: FLAGS3,
  SPAWN: SPAWN_BITS,
  MOVE_V: MOVE_VERTICAL,
  MOVE: MOVE_MODULE_VALUES,
  MOVE_H: MOVE_HORIZONTAL,
  ATTR: FRAME_ATTRS,
  PLAYER_ACTION: PLAYER_ACTIONS,
  PLAYER_ANIM: PLAYER_ANIM_FLAGS,
};

// --------------------
// Validation methods are below. don't need to touch this unless you are adding a new type.
// --------------------

// I forgot to add sym to the main js65 js context. oops!
const sym = name => ({ op: "sym", sym: name });
const bankValue = bank => typeof bank === "string" ? sym(bank) : bank;


function checkBASE_VALUES(r) {
  const constants = {};
  for (const [path, ...rest] of BASE_VALUES) {
    const v = r.get(path);
    const values = rest.length === 2 ? { [rest[0]]: rest[1](v, r) } : rest[0](v, r) ?? {};
    for (const [name, value] of Object.entries(values)) {
      if (Object.hasOwn(constants, name)) v.fail(`${name} is already set by another setting`);
      constants[name] = value;
    }
  }
  return constants;
}

function checkMetatiles(r) {
  const tiles = ["top_left", "bottom_left", "top_right", "bottom_right"];
  const rows = Array.from({ length: 256 }, () => ({
    top_left: 0, bottom_left: 0, top_right: 0, bottom_right: 0, attribute: 0, behavior: 0,
  }));
  const seen = new Map();
  r.list((m, index) => {
    for (const field of ["id", "name", ...tiles, "palette", "flags"]) {
      m.check(m.has(field), `missing field "${field}"`);
    }
    m.at("name").string(/\S/);
    const id = m.at("id").int(0, 255);
    if (seen.has(id)) m.at("id").fail(`duplicate id, also used by metatiles[${seen.get(id)}]`);
    seen.set(id, index);

    const palette = m.at("palette");
    palette.int(0, 3);
    palette.check(id >> 6 === palette.value, "palette must match the top two bits of the id");

    const row = rows[id];
    for (const field of tiles) row[field] = m.at(field).hex();
    row.attribute = palette.value << 6;
    for (const flag of m.at("flags").list(f => f.oneOf(MTILE_FLAGS))) row.attribute |= MTILE_FLAGS[flag];

    const behavior = m.optional("behavior", b => b.oneOf(MTILE_BEHAVIORS)) ?? "none";
    row.behavior = MTILE_BEHAVIORS.indexOf(behavior);
    // HandleClimbing only sees metatiles that are flagged climb
    if (["flagpole", "vine"].includes(behavior) && !(row.attribute & MTILE_FLAGS.climb)) {
      m.at("behavior").fail(`"${behavior}" requires the climb flag`);
    }
  });
  return rows;
}

function checkDrawMethods(r) {
  const draws = new Map();
  r.list(d => {
    const name = d.at("name").string(/^[A-Z][A-Z0-9_]*$/, "an upper case identifier");
    d.at("name").check(!draws.has(name), "duplicate name");
    d = d.note(name);
    d.at("label").string(ASM_NAME, "the asm routine name");
    const states = d.at("states");
    const names = new Set();
    states.list(s => {
      const stateName = s.at("name").string(LOWER_NAME, "a lower case identifier");
      s.at("name").check(!names.has(stateName), "duplicate state");
      names.add(stateName);
      // SetAnimatedStateFrame alternates between two frames
      s.check(s.value.animated ? s.value.frames === 2 : s.value.frames === 1, "animated states have 2 frames, others 1");
      // Objects may leave out a state with a fallback, it shows the fallback's frames
      s.optional("fallback", f => f.check(states.value.some(x => x !== s.value && x?.name === f.value),
        `unknown fallback ${JSON.stringify(f.value)}`));
      s.optional("fallback_frame", f => f.check(s.has("fallback") && Number.isInteger(f.value) && f.value >= 0,
        "must be a frame index of the fallback"));
    }, { min: 1 });
    const all = states.value;
    const stateOf = name => all.find(x => x.name === name);
    all.forEach((state, i) => {
      const seen = new Set();
      for (let s = state; s.fallback !== undefined; s = stateOf(s.fallback)) {
        if (seen.has(s.name)) states.at(i).fail("the fallbacks loop");
        seen.add(s.name);
        if (s.fallback_frame >= stateOf(s.fallback).frames) {
          states.at(all.indexOf(s)).at("fallback_frame").fail("must be a frame index of the fallback");
        }
      }
    });
    draws.set(name, d.value);
  });
  return draws;
}

function checkMoveOptions(r, axis, mode, all) {
  const valid = MOVE_OPTIONS[axis][mode];
  r.entries((v, key) => {
    const range = valid[key];
    if (!range) v.fail(`${mode} has no option ${key}${Object.keys(valid).length ? `, only ${Object.keys(valid).join(", ")}` : ""}`);
    if (range === "pow2") v.pow2(128);
    else v.int(range[0], range[1]);
  });
  if (all) for (const key of Object.keys(valid)) r.check(r.has(key), `missing ${key}`);
  return r.value;
}

function checkMoveDefaults(r) {
  r.object();
  for (const axis of ["vertical", "horizontal"]) {
    const modes = Object.keys(MOVE_OPTIONS[axis]).filter(m => m !== "none");
    r.at(axis).keys(modes);
    for (const mode of modes) checkMoveOptions(r.at(axis).at(mode), axis, mode, true);
  }
  return r.value;
}

function checkMovement(r) {
  const m = r.check(isSettingsObject(r.value), "expected {vertical, horizontal} or {module}").value;
  if (m.module !== undefined) {
    r.check(Object.keys(m).length === 1, "a module moves on both axes, it can't have vertical or horizontal");
    r.at("module").oneOf(MOVE_MODULES);
    return m;
  }
  r.keys(["vertical", "horizontal", "y", "x"]);
  r.at("vertical").oneOf(MOVE_VERTICAL);
  r.at("horizontal").oneOf(MOVE_HORIZONTAL);
  r.optional("y", y => checkMoveOptions(y, "vertical", m.vertical, false));
  r.optional("x", x => checkMoveOptions(x, "horizontal", m.horizontal, false));
  // MoveNormalEnemy moves walkers on both axes
  r.check(m.vertical !== "gravity" || m.horizontal === "constant", "gravity only works with horizontal constant");
  return m;
}

// The routine a movement runs when the object spawns, if any
const moveInit = m => m.module !== undefined ? MOVE_MODULES[m.module].init
  : m.vertical === "oscillate" || m.horizontal === "oscillate" ? "InitMoveModes" : undefined;

// The values InitEnemy sets. A value left out keeps what the slot held
function checkSpawn(r) {
  r.keys(["bbox", "speed", "state", "dir", "keep_y_speed"]);
  const box = r.at("bbox").object();
  const [x, y, w, h] = ["x", "y", "w", "h"].map(k => box.at(k).int(0, 255));
  box.check(x + w <= 255 && y + h <= 255, "x + w and y + h must stay within 255");
  r.optional("speed", s => ["normal", "hard"].forEach(k => s.object().at(k).int(-128, 127)));
  r.optional("state", s => s.int(0, 255));
  r.optional("dir", d => d.oneOf(STATE_FACINGS));
  r.optional("keep_y_speed", k => k.bool());
  return r.value;
}

// Lower case FLAG_TABLES names, normal comes from the behavior
function checkFlags(r) {
  const names = FLAG_TABLES.flatMap(t => Object.keys(t)).filter(n => n !== "NORMAL").map(n => n.toLowerCase());
  const flags = r.list(f => f.oneOf(names));
  r.check(new Set(flags).size === flags.length, "duplicate flag");
  return flags;
}

function checkBehaviors(r, draws) {
  const behaviors = new Map();
  r.list(b => {
    const name = b.at("name").string(LOWER_NAME, "a lower case identifier");
    b.at("name").check(!behaviors.has(name), "duplicate name");
    b = b.note(name);
    const behavior = b.value;
    // Without init the object only gets its spawn values
    b.optional("init", v => v.string(ASM_NAME, "an asm routine name"));
    const normal = b.optional("normal", v => v.bool());
    // Normal enemies pick a movement, the others name their update routine
    if (normal) {
      b.check(!b.has("update"), "normal enemies pick a movement instead of an update routine");
      const init = moveInit(checkMovement(b.at("movement")));
      if (init && b.has("init")) b.at("init").fail(`the movement runs ${init} when the object spawns, so the behavior can't have an init routine`);
      if (behavior.movement.horizontal === "constant" && behavior.spawn?.speed !== undefined) {
        b.at("spawn").at("speed").fail("the constant movement sets the X speed (movement.x)");
      }
    } else {
      b.at("update").string(ASM_NAME, "an asm routine name");
      b.check(!b.has("movement"), "only normal enemies have a movement");
    }
    b.optional("run", v => v.check(!normal, "normal enemies always run RunNormalEnemies").string(ASM_NAME, "an asm routine name"));
    b.check(!normal || behavior.draw, "normal enemies need a default draw method");
    b.optional("draw", v => v.check(draws.has(v.value), `unknown draw method ${JSON.stringify(v.value)}`));
    b.optional("fixed_id", v => v.check(Number.isInteger(v.value), "expected an integer"));
    b.optional("draw_hook", v => v.string(ASM_NAME, "an asm routine name"));
    b.optional("flags", checkFlags);
    b.optional("spawn", checkSpawn);
    behaviors.set(name, behavior);
  });
  return behaviors;
}

function checkObjects(r, draws, behaviors) {
  const readers = [], byId = new Map(), nameToId = new Map();
  r.list(o => {
    o.object();
    if (typeof o.value.name === "string") o = o.note(o.value.name);
    readers.push(o);
    const object = o.value;
    const id = o.at("id").int(0, 127);
    o.at("id").check(!byId.has(id), "duplicate id");
    byId.set(id, object);
    const aliases = o.optional("aliases", v => v.list(alias => alias)) ?? [];
    for (const name of [o.at("name"), ...aliases]) {
      name.string(ASM_NAME, "an identifier");
      name.check(!nameToId.has(name.value), "duplicate name");
      nameToId.set(name.value, id);
    }
    o.optional("palette", v => v.int(0, 3));

    const b = o.at("behavior");
    b.check(behaviors.has(b.value), `unknown behavior ${JSON.stringify(b.value)}`);
    const behavior = behaviors.get(b.value);
    if (behavior.fixed_id !== undefined && behavior.fixed_id !== id) {
      b.fail(`${behavior.name} only works with id $${behavior.fixed_id.toString(16)}: its code checks for that id`);
    }
    const flags = o.optional("flags", checkFlags) ?? behavior.flags ?? [];
    // SetupFloateyNumber values. Stomp points also mean a stomp kills it
    o.optional("points", p => p.keys(["stomp", "defeat"]).entries(v =>
      v.check(Object.hasOwn(POINTS, v.value), `must be one of ${Object.keys(POINTS).join(", ")}`)));
    o.optional("demote_to", v => v.string(ASM_NAME, "an object name"));
    o.check(!flags.includes("demote") || o.has("demote_to"), "the demote flag needs demote_to");
    o.optional("spawn", checkSpawn);
    // Replaces the behavior's vertical and horizontal modes
    o.optional("movement", m => {
      m.check(behavior.normal, "only normal enemies have a movement");
      const module = behavior.movement.module;
      m.check(module === undefined, `behavior ${behavior.name} moves with the ${module} module, its objects can't pick a movement`);
      m.check(m.value?.module === undefined, "an object picks vertical and horizontal, not a module");
      const init = moveInit(checkMovement(m));
      m.check(!init || behavior.init === undefined, `runs ${init} when the object spawns, but behavior ${behavior.name} has its own init routine`);
    });
    if ((object.movement ?? behavior.movement)?.horizontal === "constant" && (object.spawn ?? behavior.spawn)?.speed !== undefined) {
      o.fail("spawn.speed: the constant movement sets the X speed (movement.x)");
    }
    // The object keeps its draw method, unused while the behavior draws nothing
    o.optional("draw", d => {
      d.check(draws.has(d.value), `unknown draw method ${JSON.stringify(d.value)}`);
      d.check(behavior.normal || !behavior.draw || d.value === behavior.draw,
        `behavior ${behavior.name} draws with ${behavior.draw} from its own code, so the object has to use that draw method`);
    });
    const draw = draws.get(object.draw ?? behavior.draw);
    if (draw && (behavior.normal || behavior.draw) && o.has("preview")) {
      o.at("preview").fail("only for objects that aren't drawn with states, the others show their first state");
    }
    const states = o.at("states");
    if (o.has("states")) {
      states.entries((v, key) => v.check(draw?.states.some(s => s.name === key),
        `not drawn by ${draw ? `draw method ${draw.name}` : "any draw method"}`));
    }
    for (const state of draw?.states ?? []) {
      const v = states.at(state.name);
      if (v.value === undefined && state.fallback !== undefined) continue;
      const frames = v.value?.frames;
      v.check(Array.isArray(frames) && (frames.length === state.frames || (state.animated && frames.length === 1)),
        `needs ${state.frames} frame${state.frames > 1 ? "s" : ""}${state.animated ? " (or 1 to not animate)" : ""}`);
      // An animated state with one frame shows it all the time
      if (state.animated && frames.length === 2) v.at("cycle").check(ANIM_CYCLES.includes(v.value.cycle), `must be one of ${ANIM_CYCLES.join(", ")}`);
      else if (!state.animated) v.check(!v.has("cycle"), "cycle is only for animated states");
      v.optional("flip", f => f.oneOf(STATE_FLIPS));
      v.optional("y_offset", y => y.int(-32, 31));
      v.optional("facing", f => f.oneOf(STATE_FACINGS));
    }
  });

  for (const o of readers) {
    o.optional("demote_to", v => {
      v.check(nameToId.has(v.value), `unknown object ${JSON.stringify(v.value)}`);
      // Demoting changes the id without running the init code
      const target = byId.get(nameToId.get(v.value));
      const movement = target.movement ?? behaviors.get(target.behavior).movement;
      v.check(!movement || !moveInit(movement), `${target.name}'s movement needs init code, which a demote doesn't run`);
    });
  }
  return r.value;
}

// Assigns the metasprite ids and builds the sprite data
function checkMetasprites(r, options) {
  // SPR_FLIP_H, SPR_FLIP_V and SPR_NO_PALETTE in metasprite_engine.s
  const SPR_FLIP_H = 0x40, SPR_FLIP_V = 0x80, SPR_NO_PALETTE = 0x20;
  const FIELDS = ["object", "frame", "sprites", "duplicate", "vram", "bank", "palette", "x_offset", "y_offset", "no_mirror"];
  const integer = v => v.check(Number.isInteger(v.value), "expected an integer").value;
  // "Walking 1" becomes WALKING_1
  const frameName = frame => frame.trim().toUpperCase().replace(/[\s_]+/g, "_");

  const defaultsByObject = r.value.object_defaults ?? {};
  // Game code reads some object palettes directly (e.g. BULLET_PALETTE)
  const palettes = {};
  for (const [object, defaults] of Object.entries(defaultsByObject)) {
    if (Number.isInteger(defaults?.palette)) palettes[`${object}_PALETTE`] = defaults.palette;
  }

  // The vertical flip swaps tiles by index, so rows (same y) stay left to right.
  // Rows with overlapping sprites keep their order, it decides which is on top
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

  const byName = new Map();
  const slots = [], data = [];
  r.at("metasprites").list((m, index) => {
    const entry = m.object().value;
    const name = typeof entry.frame === "string" ? `${entry.object}_${frameName(entry.frame)}` : entry.object;
    if (typeof entry.object === "string") m = m.note(name);
    m.keys(FIELDS);
    m.at("object").string(ASM_NAME, "an identifier");
    // Only the empty slot at ID 0 goes without
    if (index !== 0 || m.has("frame")) {
      m.at("frame").string(/^ *[A-Za-z0-9_][A-Za-z0-9_ ]*$/, "letters, digits, spaces and underscores");
    }
    m.check(!byName.has(name), "duplicate name");
    const kinds = ["sprites", "duplicate"].filter(k => m.has(k));
    m.check(kinds.length < 2, "only one of sprites and duplicate may be set");

    // The entry's value, else its object_defaults one, else fallback
    const defaults = defaultsByObject[entry.object] ?? {};
    const field = (key, fallback) => entry[key] != null ? m.at(key)
      : defaults[key] != null ? r.at("object_defaults").at(entry.object).at(key) : reader(fallback, m.at(key).path);
    // vram 5 is the mouse CHR, without mouse support these take no ID
    const mouse = (Array.isArray(entry.sprites) && entry.sprites.some(s => s?.vram === 5)) || field("vram").value === 5;
    if (!options.USE_MOUSE_SUPPORT && mouse) return;
    const slot = { name, left: null, right: null, bank: 0xff, playerVram: false };
    if (kinds[0] === "duplicate") {
      const original = byName.get(entry.duplicate);
      m.at("duplicate").check(original, `${JSON.stringify(entry.duplicate)} is not an earlier metasprite`);
      Object.assign(slot, { left: original.left, right: original.right, bank: original.bank, playerVram: original.playerVram,
        sprites: original.sprites, duplicate: entry.duplicate });
    } else if (kinds.length) {
      const palette = field("palette").int(0, 3);
      const vram = field("vram", 0).int(0, 7);
      const xOffset = integer(field("x_offset", 0));
      const yOffset = integer(field("y_offset", 0));
      const bank = field("bank", 0xff);
      slot.bank = bank.check(typeof bank.value === "string" || Number.isInteger(bank.value), "expected a symbol name or an integer").value;

      const sprites = m.at("sprites").list(s => {
        s.object();
        const [x, y] = [integer(s.at("x")), integer(s.at("y"))];
        const spriteVram = s.has("vram") ? s.at("vram").int(0, 7) : vram;
        // vram 2 and 3 are one 2 KB window that the build packs from the enemy sheet
        (s.has("vram") ? s.at("vram") : field("vram", 0)).check(spriteVram !== 3,
          "vram 3 is part of the enemy window, use vram 2 with a tile from the enemy sheet");
        // emitMetasprites adds the vram window's tile offset, or the packed slot for the enemy sheet
        const tile = s.at("tile");
        const sheet = spriteVram === 2;
        const pattern = sheet ? /^\$[0-9A-F]{3}$/i : /^\$[0-9A-F]{1,2}$/i;
        const value = typeof tile.value === "string" && pattern.test(tile.value) ? parseInt(tile.value.slice(1), 16) : -1;
        if (sheet) {
          tile.check(value >= 0 && value <= 0x3fe && !(value & 1),
            `expected an even sheet tile from "$000" to "$3FE", got ${JSON.stringify(tile.value)}`);
        } else {
          tile.check(value >= 0 && value <= 0x3f, `expected a hex string from "$00" to "$3F", got ${JSON.stringify(tile.value)}`);
        }
        let attr = palette | (s.value.flip_h ? SPR_FLIP_H : 0) | (s.value.flip_v ? SPR_FLIP_V : 0);
        s.optional("force_palette", f => { attr |= SPR_NO_PALETTE | f.int(0, 3); });
        return { tile: value, vram: spriteVram, attr, x, y };
      }, { min: 1, max: 64 });
      slot.playerVram = sprites.every(s => s.vram === 0);
      // For the enemy CHR needs
      slot.sprites = sprites;
      // Offsets apply after mirroring, so both directions are shifted the same way
      const place = list => list.map(s => ({ ...s, y: (s.y + yOffset) & 0xff, x: (s.x + xOffset) & 0xff }));
      slot.right = `MetaspriteData_${name}_RIGHT`;
      slot.left = field("no_mirror", false).value ? slot.right : `MetaspriteData_${name}_LEFT`;
      if (slot.left !== slot.right) data.push([slot.left, place(mirrorSprites(sprites))]);
      data.push([slot.right, place(sprites)]);
    }

    const id = slots.length;
    m.check(id !== 0 || !kinds.length, "ID 0 must be an empty slot");
    m.check(id <= 255, "more than 256 metasprites");
    byName.set(name, slot);
    slots.push(slot);
  });

  // Checked here since mouse metasprites only exist with mouse support
  const known = f => f.check(byName.has(f.value), `${JSON.stringify(f.value)} is not a metasprite`);
  r.at("objects").list(o => {
    o = o.note(o.value.name);
    o.optional("states", states => states.entries(s => s.at("frames").list(known)));
    o.optional("preview", known);
  });

  const ids = new Map(slots.map((slot, id) => [slot.name, id]));
  return { slots, data, ids, palettes };
}

// r is player.animation. Actions have one row per PLAYER_ACTIONS entry, big then small
function checkPlayerAnimation(r, metasprites) {
  r.object();
  // The first path that uses each metasprite id, for the bank checks
  const references = new Map();
  const frameId = v => {
    const id = metasprites.ids.get(v.value);
    v.check(id !== undefined, `${JSON.stringify(v.value)} is not a metasprite`);
    v.check(metasprites.slots[id].playerVram, `${v.value} must have sprites and use vram 0 for every sprite`);
    if (!references.has(id)) references.set(id, v.path);
    return id;
  };

  const frames = [], actions = [], throwStill = [];
  for (const size of ["big", "small"]) {
    const actionsOfSize = r.at(size).object();
    for (const name of PLAYER_ACTIONS) {
      const v = actionsOfSize.at(name);
      const start = frames.length;
      if (name === "falling" && v.value === null) {
        actions.push({ start, length: 0, flags: 0 });
        continue;
      }
      v.object();
      const animated = ANIMATED_PLAYER_ACTIONS.has(name);
      const length = v.at("frames").array(animated ? { min: 1, max: 8 } : { length: 1 }).value.length;
      v.optional("mode", m => m.check(animated && ["loop", "bounce"].includes(m.value),
        animated ? 'expected "loop" or "bounce"' : "only animated actions have a mode"));
      const hasHold = v.has("hold");
      const hasThrow = v.has("throw");
      if (hasHold) v.at("hold").check(name === "swimming", "only swimming has hold frames");
      v.at("throw_hold").check(v.has("throw_hold") === (hasHold && hasThrow), "required when both hold and throw are present");
      const { HAS_HOLD, HAS_THROW, BOUNCE } = PLAYER_ANIM_FLAGS;
      const flags = (hasHold ? HAS_HOLD : 0) | (hasThrow ? HAS_THROW : 0) | (v.value.mode === "bounce" ? BOUNCE : 0);
      actions.push({ start, length, flags });
      frames.push(...v.at("frames").list(frameId));
      for (const part of ["hold", "throw", "throw_hold"]) {
        v.optional(part, p => frames.push(...p.list(frameId, { length })));
      }
    }
    throwStill.push(...actionsOfSize.at("throw_still").list(frameId, { length: 2 }));
  }
  r.check(frames.length <= 256, "more than 256 action frames in total");

  const sizeChange = c => {
    c.object();
    const changeFrames = c.at("frames").list(frameId, { min: 1, max: 8 });
    const pattern = c.at("pattern").list(i => i.int(0, changeFrames.length - 1), { min: 1, max: 255 });
    return { frames: changeFrames, pattern };
  };
  const grow = sizeChange(r.at("grow"));
  const shrink = sizeChange(r.at("shrink"));
  const death = frameId(r.at("small").at("death"));
  const lives = frameId(r.at("lives_screen"));

  // PlayerBankTable covers the ids from the first to the last player frame
  const first = Math.min(...references.keys());
  const last = Math.max(...references.keys());
  const bankOf = id => bankValue(metasprites.slots[id].bank);
  const banks = Array.from({ length: last - first + 1 }, (_, i) => references.has(first + i)
    ? { used: 1, bank: bankOf(first + i) } : { used: 0, bank: 0xff });
  return {
    frames, actions, throwStill, grow, shrink, banks, references,
    constants: {
      PLAYER_DEATH_FRAME: death,
      PLAYER_LIVES_FRAME: lives,
      PLAYER_BANK_FIRST: first,
      PLAYER_LIVES_BANK: bankOf(lives),
    },
  };
}

// ---- Derive ----

// One byte per flag table
const flagBytes = (flags, normal) => FLAG_TABLES.map((table, i) =>
  flags.reduce((byte, flag) => byte | (table[flag.toUpperCase()] ?? 0), i === 0 && normal ? FLAGS.NORMAL : 0));

// Per id rows of every object table, empty ids get stubs and defaults
function deriveObjects(objects, draws, behaviors, moveDefaults) {
  const byId = new Map(objects.map(o => [o.id, o]));
  const nameToId = new Map(objects.flatMap(o => [o.name, ...(o.aliases ?? [])].map(n => [n, o.id])));
  const spawnOf = o => o && (o.spawn ?? behaviors.get(o.behavior).spawn);
  const idCount = Math.max(-1, ...byId.keys()) + 1;
  const tableCount = Math.max(VANILLA_INIT_COUNT, idCount);
  const runCount = Math.max(VANILLA_RUN_COUNT, idCount);
  const spawnIds = [...byId.keys()].filter(id => spawnOf(byId.get(id))).sort((x, y) => x - y);

  // Vanilla boxes keep their index, code sets them by number. Object boxes are added
  const boundBoxes = VANILLA_BOUND_BOXES.map(b => b.box);
  const boxIndex = new Map();
  for (const id of spawnIds) {
    const { x, y, w, h } = spawnOf(byId.get(id)).bbox;
    const box = [x, y, x + w, y + h];
    let index = boundBoxes.findIndex(b => b.every((v, i) => v === box[i]));
    if (index < 0) index = boundBoxes.push(box) - 1;
    // BoundingBoxCore multiplies the index by 4
    if (index > 63) reader(null, `objects[${objects.indexOf(byId.get(id))}]`).fail("more than 64 different bounding boxes");
    boxIndex.set(id, index);
  }

  // EnemyMovementSubs entry of a normal enemy
  const mover = m => m.module !== undefined ? MOVE_MODULES[m.module].update
    : m.vertical === "gravity" ? "MoveNormalEnemy" : "MoveComposed";
  const row = id => {
    const object = byId.get(id);
    const behavior = object && behaviors.get(object.behavior);
    const movement = object?.movement ?? behavior?.movement;
    const draw = object && draws.get(object.draw ?? behavior.draw);
    // The object's option, its behavior's for the same mode, then game.enemy_movement's
    const option = (axis, mode, key) => {
      const k = axis === "vertical" ? "y" : "x", own = behavior?.movement;
      if (movement?.[axis] !== mode) return undefined;
      return movement[k]?.[key] ?? (own?.[axis] === mode ? own[k]?.[key] : undefined) ?? moveDefaults[axis][mode][key];
    };
    const v = (mode, key) => option("vertical", mode, key);
    const spawn = spawnOf(object);
    // The constant movement's X speed replaces spawn.speed
    const speed = (key, hardKey) => option("horizontal", "constant", key) ?? spawn.speed?.[hardKey];
    const points = object?.points ?? {};
    return {
      names: object ? [object.name, ...(object.aliases ?? [])] : [],
      init: behavior?.init ?? (movement && moveInit(movement)) ?? "NoInitCode",
      run: behavior?.normal ? "RunNormalEnemies" : behavior?.run ?? behavior?.update ?? "NoRunCode",
      // Called from the run routine of normal enemies and behaviors with one
      movement: behavior?.normal ? mover(movement) : behavior?.run ? behavior.update : "NoMoveCode",
      draw: !behavior?.normal ? "Noop" : draw.name === "ENEMY" && behavior.draw_hook ? behavior.draw_hook : draw.label,
      // The draw method the game draws the object's states with
      usedDraw: behavior?.normal || behavior?.draw ? draw : undefined,
      // OR'd into the sprite attributes by RunNormalEnemies
      palette: object?.palette ?? 0,
      flags: object ? flagBytes(object.flags ?? behavior.flags ?? [], behavior.normal) : [0, 0, 0],
      stompPoints: POINTS[points.stomp] ?? 0,
      defeatPoints: POINTS[points.defeat ?? 200],
      // What a plain stomp or a demote turns it into
      demoteTo: object?.demote_to !== undefined ? nameToId.get(object.demote_to) : id,
      moveV: !movement ? 0 : movement.module !== undefined ? MOVE_MODULE_VALUES[movement.module]
        : MOVE_VERTICAL.indexOf(movement.vertical),
      moveH: MOVE_HORIZONTAL.indexOf(movement?.horizontal ?? "none"),
      // Ids without the mode keep vanilla values, MoveNormalEnemy and EnemyJump are shared
      moveYForce: v("gravity", "force") ?? v("bounce", "force") ?? v("oscillate", "down_force") ?? 0x3d,
      moveYMax: v("gravity", "max_speed") ?? v("bounce", "max_speed") ?? v("oscillate", "max_speed") ?? 3,
      // Sway reads a frame counter mask
      moveYArg1: (v("bounce", "jump_speed") ?? v("oscillate", "up_force") ?? (v("sway", "interval") ?? -2) - 1) & 0xff,
      moveYArg2: v("oscillate", "below") ?? v("sway", "turn") ?? 0,
      moveYArg3: -(v("oscillate", "above") ?? 0) & 0xff,
      moveXArg: option("horizontal", "oscillate", "max_speed") ?? 0,
      // 0 without spawn values, the dir bits are never 0 otherwise
      spawnCtrl: !spawn ? 0 : (STATE_FACINGS[spawn.dir ?? "left"] | (speed("speed", "normal") !== undefined ? SPAWN_BITS.X_SPEED : 0)
        | (spawn.state !== undefined ? SPAWN_BITS.STATE : 0) | (spawn.keep_y_speed ? 0 : SPAWN_BITS.Y_SPEED)) & 0xff,
      spawnBBox: boxIndex.get(id) ?? 0,
      spawnState: !spawn ? 0 : (spawn.state ?? 0) & 0xff,
      spawnSpeed: !spawn ? 0 : (speed("speed", "normal") ?? 0) & 0xff,
      spawnSpeedHard: !spawn ? 0 : (speed("hard_speed", "hard") ?? 0) & 0xff,
    };
  };
  return {
    objectRows: Array.from({ length: Math.max(tableCount, runCount) }, (_, id) => row(id)),
    boundBoxes,
    // Init jump table
    objectInitCount: tableCount,
    objectRunCount: runCount,
    // Movement, draw, palette and frame tables
    objectIdCount: idCount,
    // ObjectFlags*, the other per id tables and SpawnCtrl
    objectTableCount: tableCount,
    // SpawnBBox, SpawnState, SpawnSpeed and SpawnSpeedHard
    objectSpawnCount: spawnIds.length ? spawnIds.at(-1) + 1 : 0,
  };
}

// ObjectFrames rows, each object's draw method states in order, and each id's first row
function deriveObjectFrames({ objectRows, objectIdCount }, objects, metaspriteIds) {
  const byId = new Map(objects.map(o => [o.id, o]));
  const frames = [], starts = [];
  objectRows.slice(0, objectIdCount).forEach(({ usedDraw: draw, flags }, id) => {
    starts.push(frames.length);
    if (!draw) return;
    const object = byId.get(id);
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
      value.frames.forEach(name => frames.push({
        metasprite: metaspriteIds.get(name),
        mask: state.animated && value.cycle ? value.cycle >> 1 : 0,
        flip: STATE_FLIPS[value.flip ?? "none"] | ((value.y_offset ?? 0) & 0x3f),
        attr: (value.flip === "oam" ? FRAME_ATTRS.OAM_FLIP_V : 0) | (STATE_FACINGS[value.facing] ?? 0),
      }));
    }
    if (draw.name === "ENEMY" && flags[0] & FLAGS.SQUISH) frames[first].attr |= FRAME_ATTRS.STUN_SHELL;
    else if (draw.name === "ENEMY" && object.states.shell) frames[first].attr |= FRAME_ATTRS.STUN_DRAW;
  });
  if (frames.length > 256) reader(undefined, "objects").fail("more than 256 state frames in total");
  return { frames, starts };
}

function checkSettings(settings) {
  const r = reader(settings);
  const constants = checkBASE_VALUES(r);
  const metatileRows = checkMetatiles(r.at("metatiles"));
  const drawMethods = checkDrawMethods(r.at("draw_methods"));
  const moveDefaults = checkMoveDefaults(r.get("game.enemy_movement"));
  const behaviors = checkBehaviors(r.at("behaviors"), drawMethods);
  const objects = checkObjects(r.at("objects"), drawMethods, behaviors);
  const objectTables = deriveObjects(objects, drawMethods, behaviors, moveDefaults);
  const metasprites = checkMetasprites(r, constants);
  const { frames, starts } = deriveObjectFrames(objectTables, objects, metasprites.ids);
  const player = checkPlayerAnimation(r.get("player.animation"), metasprites);
  return {
    constants: { ...constants, ...metasprites.palettes, ...player.constants },
    metatileRows,
    drawMethods,
    ...objectTables,
    // Ids past OBJECT_ID_COUNT have no frames
    objectRows: objectTables.objectRows.map((row, id) => ({ ...row, frameStart: starts[id] ?? frames.length })),
    objectFrames: frames,
    metasprites: metasprites.slots,
    metaspriteData: metasprites.data,
    player,
  };
}

// What metasprite.s asserts, for Prop Edit. defines has the CHR_* constants
function checkPlayerBanks({ player, metasprites }, defines) {
  const start = defines.CHR_BIGMARIO;
  const end = start + defines.LUIGI_BANK_OFFSET;
  for (const [id, path] of player.references) {
    const { name, bank } = metasprites[id];
    const value = typeof bank === "string" ? defines[bank] : bank;
    if (!Number.isInteger(value) || value < start || value >= end) {
      reader(undefined, path).fail(`${name} must use a player CHR page`);
    }
  }
}

function generateSettings(a, settings, enemyChrFiles) {
  const derived = checkSettings(settings);
  derived.enemyChr = enemyChrBuild(settings, derived, enemyChrFiles);
  exportConstants(a, settings, derived);
  if (derived.constants.PRINT_METASPRITE_IDS) {
    derived.metasprites.forEach(({ name, duplicate }, id) => {
      const note = duplicate !== undefined ? ` // (duplicate of ${duplicate})` : "";
      console.log(`#define METASPRITE_${name} 0x${id.toString(16).padStart(2, "0")}${note}`);
    });
  }
  globalThis.settingsDerived = derived;
  globalThis.settingsValues = settings;
}

// The vine is drawn by sprite_render.s with constant tiles, so its cells get fixed slots
const ENEMY_CHR_FIXED = { MISC_VINE_1: 0, MISC_VINE_2: 1 };

// Works out which enemy CHR each area needs and packs it into pages
function enemyChrBuild(settings, derived, files) {
  const sheet = files.sheet;
  if (sheet.length !== 0x4000) throw new Error(`chr/sprites_enemy_sheet.chr must be 16 KB, it is ${sheet.length} bytes`);
  const metaspriteCells = enemyChrMetaspriteCells(derived.metasprites, s => s.vram === 2 ? s.tile >> 1 : null);

  const objects = settings.objects;
  const objectFrames = new Map(objects.map(o => {
    const start = derived.objectRows[o.id].frameStart;
    const end = derived.objectRows[o.id + 1]?.frameStart ?? derived.objectFrames.length;
    return [o.name, derived.objectFrames.slice(start, end).map(f => derived.metasprites[f.metasprite].name)];
  }));
  const objectCells = enemyChrObjectCells(objectFrames, metaspriteCells);
  const closure = enemyChrSpawnClosure(objects);
  const nameOfId = id => {
    const o = objects.find(o => o.id === id);
    if (!o) throw new Error(`enemy CHR: the level data uses object id $${id.toString(16)}, which project_settings.json does not have`);
    return o.name;
  };
  const byBehavior = name => objects.find(o => o.behavior === name);
  const retainer = byBehavior("retainer");
  // RunRetainerObj: Peach from FINAL_WORLD on, Toad before
  const identities = files.collision.match(/^BowserIdentities:\s*\n((?:[ \t]*\.byte[^\n]*\n)+)/m)[1]
    .match(/\.byte\s+\w+/g).map(s => s.split(/\s+/)[1]);
  const end = {
    boss: byBehavior("bowser").name, retainerObject: retainer.name, identities,
    retainers: identities.map((_, w) => retainer.states[w >= derived.constants.FINAL_WORLD ? "peach" : "toad"].frames[0]),
  };

  if (derived.constants.LEVEL_FORMAT_LDTK) throw new Error("enemy CHR packing does not support LEVEL_FORMAT_LDTK yet");
  const lib = vanillaLoad(files);
  const ptrs = vanillaAllAreas(lib);
  const edges = ptrs.flatMap(ptr => vanillaDecodeArea(lib, ptr).links.map(l => ({ from: ptr, to: l.area, world: l.world })));
  const reach = enemyChrReachWorlds(vanillaLevelSequence(lib), edges);
  const areas = ptrs.map(ptr => {
    const worlds = [...(reach.get(ptr) ?? [])].sort((x, y) => x - y);
    const name = `${vanillaAreaLabels(lib, ptr).area} ($${ptr.toString(16).padStart(2, "0")})`;
    return { name, worlds: worlds.map(world =>
      ({ world, ...enemyChrVanillaAreaObjects(vanillaDecodeArea(lib, ptr, { world }), nameOfId) })) };
  });
  const needs = enemyChrAreaNeeds({ areas, objectCells, closure, features: settings.chr_features ?? {}, metaspriteCells, end });

  const pinned = {};
  for (const [name, slot] of Object.entries(ENEMY_CHR_FIXED)) {
    const cells = metaspriteCells.get(name);
    if (cells?.length !== 1) throw new Error(`enemy CHR: metasprite ${name} must exist and use one enemy sheet cell`);
    pinned[cells[0]] = slot;
  }
  const pack = enemyChrPack({ sheet, needs, pinned });

  // put unused metasprites into slot 0 (NULL) so it doesn't cause issues with the build
  const unused = derived.metasprites.filter(m => m.duplicate === undefined && metaspriteCells.get(m.name)
    ?.some(c => pack.slotOfCell[c] === null)).map(m => m.name);

  const lines = ["Enemy CHR needs vanilla levels", "Cells are named by their 8x8 tile in sprites_enemy_sheet.chr", ""];
  needs.forEach((n, i) => {
    const features = [...new Set(areas[i].worlds.flatMap(w => [...w.features]))].sort();
    const worlds = n.worlds.length ? n.worlds.map(w => w + 1).join(",") : "none (unreachable)";
    const counts = n.phases.map(p => new Set(Object.values(p.objects).flat()).size);
    lines.push(`${n.name}: worlds ${worlds}, ${counts.map((c, pi) => `${pi ? "Q" : "P"} ${c}`).join(", ")} cells` +
      (features.length ? `, features ${features.join(" ")}` : ""));
    n.phases.forEach((p, pi) => lines.push(`  ${pi ? "Q" : "P"}: ` +
      Object.entries(p.objects).map(([obj, cells]) => `${obj} ${cells.length}`).join(", ")));
  });
  lines.push("", `Fixed: ${Object.entries(ENEMY_CHR_FIXED).map(([n, s]) => `${n} slot ${s}`).join(", ")}`);
  if (unused.length) lines.push(`Warning: no area loads these metasprites, they point at slot 0: ${unused.join(", ")}`);
  lines.push("", pack.report);

  const index = enemyChrVanillaIndex(ptrs);
  const areaRows = Array.from({ length: index.count }, () => ({ lower: 0, upper: 0, end: null }));
  pack.areaPages.forEach((p, i) => { areaRows[index.index[i]] = p; });
  return { sheet, pack, base: index.base, areaRows, report: lines.join("\n") };
}

function enemyChrEmitPages(a, { sheet, pack }) {
  for (const page of pack.pages) a.byte(Array.from(enemyChrPageBytes(page, sheet)));
}

function enemyChrEmitReport(a, { report }) {
  a.segment("ENEMY_CHR_REPORT");
  a.org(0);
  a.byte(Array.from(new TextEncoder().encode(report)));
}

// This is the exception. Everywhere else exports global ASM constants, but for the metasprite data it was just
// easier to spit out the bytes in a function we call later.
function emitMetasprites(a, defines, { metasprites: out, metaspriteData: data, enemyChr }) {
  const symbol = name => {
    if (!(name in defines)) throw new Error(`symbol ${name} is not defined`);
    return defines[name];
  };

  for (const [label, sprites] of data) {
    a.label(label);
    a.byte([sprites.length * 4, ...sprites.flatMap(s => {
      if (s.vram !== 2) return [s.tile | symbol(`SPRITE_BANK_${s.vram}`), s.attr, s.y, s.x];
      // The art may be a flipped copy of the cell that got the slot
      const cell = enemyChr.pack.slotOfCell[s.tile >> 1] ?? { slot: 0, flip: 0 };
      return [symbol("SPRITE_BANK_2") + cell.slot * 2, s.attr ^ cell.flip, s.y, s.x];
    })]);
  }
  const pointers = side => out.map(s => s[side] ? sym(s[side]) : { op: "num", num: 0 });
  a.label("MetaspriteTableLeftLo");
  a.lobytes(pointers("left"));
  a.label("MetaspriteTableLeftHi");
  a.hibytes(pointers("left"));
  a.label("MetaspriteTableRightLo");
  a.lobytes(pointers("right"));
  a.label("MetaspriteTableRightHi");
  a.hibytes(pointers("right"));
}
