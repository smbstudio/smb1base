// Player tab controls. Playback options are editor state, separate from the ROM settings.
const playerPreview = { size: "big", character: "mario", speed: "walk", climb: "climb_up", fiery: false, throwing: false };
const playerActions = ["standing", "walking", "skidding", "jumping", "crouching", "falling", "swimming", "climbing"];
const playerFrameLists = { frames: "Frames", hold: "Hold frames", throw: "Throw frames", throw_hold: "Throw hold frames" };
const animatedPlayerActions = new Set(["walking", "falling", "swimming", "climbing"]);
const playerPreviewFrameRate = 60;

function playerPreviewLook() {
  const { character, fiery } = playerPreview;
  return { character, palette: fiery ? "fiery" : character };
}

function playerSelect(label, choices, value, set) {
  const select = el("select", { onchange: e => set(e.target.value) },
    ...choices.map(([value, textContent]) => el("option", { value, textContent })));
  select.value = value;
  return el("label", { className: "item" }, label, select);
}

function playerToggle(label, checked, set) {
  return el("label", { className: "item" },
    el("input", { type: "checkbox", checked, onchange: e => set(e.target.checked) }), label);
}

function durationInFrames(control) {
  return el("span", { className: "inline player-duration" }, control, el("span", { textContent: "Duration in frames" }));
}

function editPlayer(mutator) {
  mutator();
  check();
  draw();
}

function playerFramePicker(parent, key) {
  return field(schema.$defs.metaspriteRef, parent, key);
}

function playerFrameRow(label, frames) {
  return row(label, {}, el("div", { className: "inline" },
    ...frames.map((_, i) => playerFramePicker(frames, i))), null, label);
}

function frameCountButtons(frames, add, remove) {
  return el("div", { className: "inline" },
    button("+ Frame", () => editPlayer(add), { className: "small", disabled: frames.length >= 8 }),
    button("− Frame", () => editPlayer(remove), { className: "small", disabled: frames.length <= 1 }));
}

// Keep the sprite's origin and canvas size fixed across the entire sequence.
function playerSequencePreview(names, frameAt) {
  let start = performance.now();
  const tick = now => Math.floor((now - start) * playerPreviewFrameRate / 1000);
  const look = playerPreviewLook();
  let name = frameAt(0);
  const images = new Map();
  let art, bounds;
  const canvas = preview(3, () => {
    if (!art) {
      art = new Map([...new Set(names)].map(name => [name, metaspriteArt(name)]));
      const extents = spriteBounds([...art.values()].flatMap(a => a.sprites));
      bounds = {
        left: Math.min(0, extents.left), top: Math.min(-8, extents.top),
        right: Math.max(16, extents.right), bottom: Math.max(24, extents.bottom),
      };
    }
    if (!images.has(name)) images.set(name, renderMetasprite(art.get(name) ?? { sprites: [] }, bounds, look));
    return images.get(name);
  });
  const paintFrame = canvas.paint;
  canvas.paint = () => {
    images.clear();
    art = undefined;
    name = frameAt(tick(performance.now()));
    paintFrame();
  };
  canvas.classList.add("player-sequence");
  canvas.tick = now => {
    const next = frameAt(tick(now));
    if (next === name) return;
    name = next;
    paintFrame();
  };
  canvas.restart = () => {
    start = performance.now();
    canvas.tick(start);
  };
  return canvas;
}

// One clock for every visible animation. Editing or reloading CHR invalidates the image cache via repaint().
setInterval(() => {
  if (currentTab !== "player" || document.hidden) return;
  const now = performance.now();
  for (const canvas of document.querySelectorAll(".player-sequence")) {
    if (canvas.getClientRects().length) canvas.tick(now);
  }
}, 1000 / playerPreviewFrameRate);

function playerActionPreview(key, action, timing) {
  const base = playerPreview.throwing && action.throw ? action.throw : action.frames;
  const hold = base === action.throw ? action.throw_hold : action.hold;
  const delayKey = key === "climbing" ? playerPreview.climb : playerPreview.speed;
  return playerSequencePreview([...base, ...(hold ?? [])], tick => {
    const step = Math.floor(tick / (timing[delayKey] || 1));
    const period = action.mode === "bounce" && base.length > 1 ? 2 * base.length - 2 : base.length;
    const offset = step % period;
    const index = offset < base.length ? offset : period - offset;
    return (hold && !(tick & timing.swim_kick_bit) ? hold : base)[index];
  });
}

function playerActionEditor(key, actions, timing) {
  const action = actions[key];
  const animated = animatedPlayerActions.has(key);
  const falling = key === "falling" ? playerToggle("Freeze walking frame", action === null, freeze => editPlayer(() => {
    actions.falling = freeze ? null : { frames: [actions.walking.frames[0]], mode: "loop" };
  })) : null;
  if (action === null) {
    const walking = actions.walking;
    const [frame] = (playerPreview.throwing && walking.throw) || walking.frames;
    return playerActionRow(key, playerSequencePreview([frame], () => frame), falling);
  }
  const panels = Object.keys(playerFrameLists).filter(part => Array.isArray(action[part]));
  const poseToggle = (label, part, set) => playerToggle(label, action[part] !== undefined, enabled => editPlayer(() => set(enabled)));
  const hold = key === "swimming" ? poseToggle("Hold pose", "hold", enabled => {
    if (enabled) {
      action.hold = [...action.frames];
      if (action.throw) action.throw_hold = [...action.throw];
    } else {
      delete action.hold;
      delete action.throw_hold;
    }
  }) : null;
  const throwing = poseToggle("Throw pose", "throw", enabled => {
    if (enabled) {
      action.throw = [...action.frames];
      if (action.hold) action.throw_hold = [...action.hold];
    } else {
      delete action.throw;
      delete action.throw_hold;
    }
  });
  const mode = animated ? playerSelect("Mode", [["loop", "Loop"], ["bounce", "Bounce"]], action.mode ?? "loop",
    value => editPlayer(() => { action.mode = value; })) : null;
  const climb = key === "climbing" ? playerSelect("Preview direction", [["climb_up", "Up"], ["climb_down", "Down"]],
    playerPreview.climb, value => { playerPreview.climb = value; draw(); }) : null;
  const count = animated ? frameCountButtons(action.frames,
    () => panels.forEach(part => action[part].push(action[part].at(-1))),
    () => panels.forEach(part => action[part].pop())) : null;
  return playerActionRow(key, playerActionPreview(key, action, timing),
    el("div", { className: "inline" }, falling, mode, climb, hold, throwing, count),
    el("div", { className: "object player-frames" }, ...panels.map(part => playerFrameRow(playerFrameLists[part], action[part]))));
}

function playerActionRow(key, picture, ...controls) {
  return el("div", { className: "player-action" },
    el("div", { className: "player-action-label" }, el("strong", { textContent: title(key) }), picture),
    el("div", {}, ...controls));
}

function playerSizeChangeEditor(key, change, timing, before, after) {
  const { frames, pattern } = change;
  let framesPerStep;
  const picture = playerSequencePreview([...frames, before, after], tick => {
    if (!framesPerStep) return before;
    const playbackFrames = pattern.length * framesPerStep;
    if (tick < playbackFrames) return frames[pattern[Math.floor(tick / framesPerStep)]];
    // The hold uses the playback clock, so restarting also resets its deadline.
    return tick < playbackFrames + playerPreviewFrameRate ? after : before;
  });
  return playerActionRow(key, picture,
    button(`Play ${key}`, () => {
      framesPerStep = timing.size_change_step;
      picture.restart();
    }),
    el("div", { className: "object player-frames" },
      playerFrameRow("Frames", frames),
      row("pattern", {}, el("div", { className: "inline player-pattern" },
        ...pattern.map((_, i) => {
          const select = el("select", {
            title: `Step ${i + 1}`,
            onchange: e => editPlayer(() => { pattern[i] = Number(e.target.value); }),
          }, ...frames.map((_, index) => el("option", { value: index, textContent: index + 1 })));
          select.setAttribute("aria-label", `${title(key)} step ${i + 1}`);
          select.value = pattern[i];
          return select;
        }))),
      frameCountButtons(frames, () => frames.push(frames.at(-1)), () => {
        frames.pop();
        pattern.forEach((index, i) => { if (index >= frames.length) pattern[i] = frames.length - 1; });
      })));
}

function newPlayerFrame() {
  const object = "PLAYER";
  const names = new Set(data.metasprites.map(metaspriteName));
  let n = 1;
  while (names.has(`${object}_NEW_FRAME_${n}`)) n++;
  const frame = { object, frame: `New frame ${n}`, vram: 0, bank: "CHR_PLAYER_EXTRA_1", palette: 0, sprites: [newSprite([])] };
  data.metasprites.push(frame);
  filters.metasprites = object;
  open.add(groupKeys[object] ??= {});
  open.add(frame);
  showTab("metasprites");
  check();
  document.querySelector(`[data-metasprite="${metaspriteName(frame)}"]`)?.scrollIntoView({ block: "nearest" });
}

function playerAnimations() {
  const animation = data.player.animation;
  const { timing, lives_screen } = animation;
  const actions = animation[playerPreview.size];
  const set = key => value => { playerPreview[key] = value; draw(); };
  const timingSchema = resolve(schema.properties.player.properties.animation.properties.timing, schema);
  const { size_change_step, ...actionTiming } = timingSchema.properties;
  const timingRows = Object.entries(actionTiming).map(([key, spec]) => {
    const control = field(spec, timing, key);
    const isSpeedThreshold = key === "run_min_speed" || key === "fast_min_speed";
    return row(key, spec, isSpeedThreshold ? control : durationInFrames(control));
  });
  const [bigStanding] = animation.big.standing.frames;
  const [smallStanding] = animation.small.standing.frames;
  const maxMetasprites = schema.properties.metasprites.maxItems;
  const still = actions.throw_still;
  return el("div", {},
    el("div", { className: "inline player-controls" },
      playerSelect("Size", [["big", "Big"], ["small", "Small"]], playerPreview.size, set("size")),
      playerSelect("Character", [["mario", "Mario"], ["luigi", "Luigi"]], playerPreview.character, set("character")),
      playerSelect("Preview speed", [["walk", "Walk"], ["fast", "Fast"], ["run", "Run"]], playerPreview.speed, set("speed")),
      playerToggle("Fiery palette", playerPreview.fiery, set("fiery")),
      playerToggle("Preview throw poses", playerPreview.throwing, set("throwing")),
      button("New frame", newPlayerFrame, { disabled: data.metasprites.length >= maxMetasprites })),
    ...playerActions.map(key => playerActionEditor(key, actions, timing)),
    playerActionRow("throw_still", playerSequencePreview(still, tick => still[(tick & timing.swim_kick_bit) ? 0 : 1]),
      el("div", { className: "inline" }, ...still.map((_, i) => playerFramePicker(still, i)))),
    playerPreview.size === "small" ? playerActionRow("death", playerSequencePreview([actions.death], () => actions.death),
      playerFramePicker(actions, "death")) : null,
    playerActionRow("lives_screen", playerSequencePreview([lives_screen], () => lives_screen),
      playerFramePicker(animation, "lives_screen")),
    section("player.timing", "Timing", () => el("div", { className: "object" }, ...timingRows), false),
    card(animation.grow, "Grow / shrink", () => el("div", {},
      el("label", { className: "item player-controls" }, "Frames per pattern step ",
        durationInFrames(field(size_change_step, timing, "size_change_step"))),
      el("div", { className: "help" }, "Applies to both grow and shrink in the game and preview."),
      playerSizeChangeEditor("grow", animation.grow, timing, smallStanding, bigStanding),
      playerSizeChangeEditor("shrink", animation.shrink, timing, bigStanding, smallStanding))));
}

function playerGraphics() {
  const sheet = (mario, luigi) => {
    const banks = Object.entries(PLAYER_CHR_BANKS).filter(([, bank]) => bank.file === mario);
    const pages = banks.map(([name]) => {
      const pair = ["mario", "luigi"].map(character => el("div", {},
        el("div", { textContent: title(character) }), preview(1, () => playerPageImage(name, character))));
      return el("div", { className: "player-bank" }, el("code", { textContent: name }), el("div", { className: "inline" }, ...pair));
    });
    return el("div", { className: "player-sheet" }, el("h3", { textContent: `${mario}.chr / ${luigi}.chr` }),
      el("div", { className: "inline" }, ...pages));
  };
  const reload = button("Reload CHR", async () => {
    reload.disabled = true;
    try { await reloadChr(); } finally { reload.disabled = false; }
  });
  return el("div", {}, reload, sheet("sprites_mario", "sprites_luigi"), sheet("sprites_mario_extra", "sprites_luigi_extra"));
}
