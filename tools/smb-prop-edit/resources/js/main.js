const FILE = "project_settings.json";
const USER_FILE = "user_settings.json";
const SCHEMA_FILE = "project_settings.schema.json";

let dir, projectText, userText, defaults, settingsOverrides, savedData, data, schema;
let loaderSource, landformSource, currentTab, undoHistory, loading, saving, building;
let errors = [];
const open = new WeakSet();   // expanded cards, by value so it survives reordering
const filters = {};
const groupKeys = {};         // stands in for the value of a metasprite group card
let spriteContext;            // the metasprite whose editor is being built
const BOWSER_ID = 45;
// Some settings are edited on another tab, next to what uses them
const tabOf = ([key, child]) => {
  if (key === "object_defaults") return "metasprites";
  if (key !== "palettes") return key;
  return child === "player" ? "player" : child === "bowser" ? "objects" : "area_types";
};

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c !== null));
  return node;
};
const button = (label, onclick, props = {}) => el("button", { type: "button", textContent: label, onclick, ...props });
const title = key => {
  const words = String(key).replaceAll("_", " ").toLowerCase();
  return words[0].toUpperCase() + words.slice(1);
};
// Metasprite names are SCREAM_CASE in the file, this is only how they are shown
const spriteLabel = name => String(name).toLowerCase().replaceAll("_", " ").replace(/(^| )\w/g, c => c.toUpperCase());
// Lets a filter match whether it was typed with spaces or underscores
const matchesName = (name, text) => spriteLabel(name).toLowerCase().includes(spriteLabel(text).toLowerCase());
const dirty = () => data !== undefined && JSON.stringify(data) !== savedData;

async function ask(heading, message) {
  return await Neutralino.os.showMessageBox(heading, message, "YES_NO", "WARNING") === "YES";
}

// ---- Checking ----

function buildErrors(json) {
  const log = console.log;
  console.log = () => {};
  try {
    const { checkSettings, checkPlayerBanks } = new Function(loaderSource + "\nreturn { checkSettings, checkPlayerBanks };")();
    // The build checks banks in metasprite.s, where the CHR constants are known
    checkPlayerBanks(checkSettings(JSON.parse(json)), chrBankDefines);
    const buildSets = new Function(landformSource + "\nreturn landformBuildSets;")();
    buildSets(data.landforms, new Set(data.metatiles.map(m => m.id)));
    return [];
  } catch (e) {
    // "project_settings.json objects[3] (Goomba).spawn: ..." belongs to the objects tab
    const [, key, child] = e.message.match(/^project_settings\.json ([a-z_]+)(?:\.([a-z_]+))?/) ?? [];
    const tabs = [...$("tabs").children].map(tab => tab.dataset.key);
    return [{ path: key && tabs.includes(tabOf([key, child])) ? [key, child] : [], message: e.message }];
  } finally {
    console.log = log;
  }
}

function check() {
  // Keystrokes in one text box are a single undo step until the box is left or Enter is pressed
  const typing = document.activeElement?.matches("input[type=text], input[type=number]");
  undoHistory.record(currentTab, typing ? document.activeElement : null);
  $("undo").disabled = !undoHistory.canUndo;
  $("redo").disabled = !undoHistory.canRedo;
  errors = validate(data, schema, schema);
  if (!errors.length) errors = buildErrors(JSON.stringify(data));
  $("errors").replaceChildren(...errors.slice(0, 50).map(e => {
    const where = e.path.join(" > ");
    return el("li", { textContent: where && !e.message.startsWith(FILE) ? `${where}: ${e.message}` : e.message,
      onclick: () => e.path.length && showTab(tabOf(e.path)) });
  }));
  for (const tab of $("tabs").children) tab.classList.toggle("bad", errors.some(e => tabOf(e.path) === tab.dataset.key));
  repaint();
  updateSaveStatus();
}

function updateSaveStatus() {
  const changed = dirty();
  $("save").disabled = building || !changed || errors.length > 0;
  $("status").textContent = building ? "Building ROM..." : errors.length ? "Fix the errors below to save" : changed ? "Unsaved changes" : "Saved";
}

// ---- Form ----

function colorButton(value, onclick) {
  const [r, g, b] = nesColor(value);
  const light = r * 3 + g * 6 + b > 1280;
  const node = button(value, onclick, { className: "swatch", title: value });
  node.style.cssText = `background:rgb(${r},${g},${b});color:${light ? "#000" : "#fff"}`;
  return node;
}

function pickColor(anchor, value, set) {
  $("picker")?.remove();
  const colors = el("div", { className: "colors" });
  for (let i = 0; i < 64; i++) {
    const color = "$" + i.toString(16).toUpperCase().padStart(2, "0");
    const choice = colorButton(color, () => { picker.remove(); set(color); });
    if (color === value.toUpperCase()) choice.classList.add("current");
    if (i === 0x0d) choice.title = "$0D is unsafe on some TVs";
    colors.append(choice);
  }
  showPicker(anchor, colors);
}

const SPRITE_VRAM_MMC5_ONLY = [4, 6, 7];
const SPRITE_VRAM_MOUSE = 5;

// The windows that can be chosen. current stays listed even if the build can't use it.
const vramSlots = current => [0, 1, 2, 3, 4, 5, 6, 7].filter(v => v === current ||
  (v !== SPRITE_VRAM_MOUSE || data.build.mouse.mouse_support) &&
  (data.build.general.mapper === "mmc5" || !SPRITE_VRAM_MMC5_ONLY.includes(v)));

// Whether a metasprite draws from the mouse CHR while mouse support is off
function needsMouse(entry) {
  const vram = entry.vram ?? data.object_defaults[entry.object]?.vram;
  return !data.build.mouse.mouse_support &&
    [vram, ...(entry.sprites ?? []).map(s => s.vram)].includes(SPRITE_VRAM_MOUSE);
}

// The part of the CHR files found in a sprite window
function pageName(vram, bank, chrSet) {
  const [file, page] = spriteSource(vram, bank, chrSet);
  const hex = n => "$" + n.toString(16).toUpperCase().padStart(3, "0");
  return `${file}.chr ${hex(page * 0x400)}-${hex(page * 0x400 + 0x3ff)}`;
}

// One dropdown for the "vram", "bank" and "chr" of a metasprite or of an object's defaults
function vramSelect(value) {
  const object = value.object ?? Object.keys(data.object_defaults).find(k => data.object_defaults[k] === value);
  const base = value.object === undefined ? {} : data.object_defaults[object] ?? {};
  const unset = value.vram === undefined && value.bank === undefined && value.chr === undefined;
  const vram = value.vram ?? base.vram ?? 0;
  const bank = value.bank ?? base.bank;
  const chrSet = chrSetOf({ ...value, object });
  const baseChr = base.chr ?? "enemies";
  // Only windows 2 and 3 have a choice of sheet
  const sheets = v => v === 2 ? ["enemies", "castle"] : v === 3 ? ["enemies", "castle", "castle_end"] : [undefined];
  const choice = (v, b, c) => {
    const page = v === 0 && b === undefined ? "current player bank"
      : (v === 0 ? (PLAYER_CHR_BANKS[b]?.label ?? b) + ", " : "") + pageName(v, b, c);
    return { vram: v, bank: b, chr: c, label: `vram ${v}: ${page}${v === 3 && c === "castle_end" ? " (after Bowser)" : ""}` };
  };
  const choices = vramSlots(vram).flatMap(v => v ? sheets(v).map(c => choice(v, undefined, c)) : [
    // Player objects always load a bank, others draw with whichever one is loaded
    ...(data.object_defaults[object]?.bank === undefined ? [choice(0)] : []),
    ...Object.keys(PLAYER_CHR_BANKS).map(b => choice(0, b)),
  ]);
  // The bank only matters for the player in window 0
  const matches = c => c.vram === vram && (vram !== 0 || c.bank === bank) && (c.chr === undefined || c.chr === chrSet);
  if (!choices.some(matches)) choices.push(choice(vram, bank, chrSet));
  const fallback = value.object === undefined ? "Not set"
    : `Object default (${choice(base.vram ?? 0, base.bank, baseChr).label})`;
  const select = el("select", { onchange: () => {
    const picked = choices[select.selectedIndex - 1];
    // Leave out what the object defaults already provide. Kept keys stay where they are in the file.
    const put = (key, wanted) => { if (wanted === undefined) delete value[key]; else value[key] = wanted; };
    put("vram", picked && (value.object === undefined || picked.vram !== (base.vram ?? 0)) ? picked.vram : undefined);
    put("bank", picked && picked.bank !== base.bank ? picked.bank : undefined);
    put("chr", picked?.chr !== undefined && picked.chr !== baseChr ? picked.chr : undefined);
    check(); draw();
  } }, el("option", { textContent: fallback }), ...choices.map(c => el("option", { textContent: c.label })));
  select.selectedIndex = unset ? 0 : choices.findIndex(matches) + 1;
  return select;
}

// Chooses the tile of a sprite from the CHR. Picking from another file moves the sprite to its VRAM window.
function pickTile(anchor, entry, sprite) {
  $("picker")?.remove();
  const defaultVram = data.object_defaults[entry.object]?.vram ?? 0;
  const vramOf = () => sprite.vram ?? entry.vram ?? defaultVram;
  const label = vram => `${pageName(vram, bankOf(entry), chrSetOf(entry))} (vram ${vram})`;
  const grid = el("div", { className: "tiles-grid" });
  const select = el("select", {}, ...vramSlots(vramOf()).map(v => el("option", { value: v, textContent: label(v) })));
  select.value = vramOf();
  // 8x16 sprites, so only the even tiles can be chosen
  const fill = () => {
    const vram = Number(select.value);
    grid.replaceChildren(...Array.from({ length: 32 }, (_, i) => {
      const tile = "$" + (i * 2).toString(16).toUpperCase().padStart(2, "0");
      const choice = button("", () => {
        $("picker").remove();
        sprite.tile = tile;
        // Leave the window out when the metasprite already provides it
        if (vram === (entry.vram ?? defaultVram)) delete sprite.vram; else sprite.vram = vram;
        check(); draw();
      }, { className: "tile-choice", title: tile });
      choice.append(preview(3, () => spriteTileImage(entry, { tile, vram, force_palette: sprite.force_palette })));
      if (vram === vramOf() && parseInt(sprite.tile.slice(1), 16) >> 1 === i) choice.classList.add("current");
      return choice;
    }));
  };
  select.onchange = fill;
  fill();
  showPicker(anchor, select, grid);
}

// A field showing its tile, which opens a picker
function tileButton(value, render, pick, hint = "Choose tile") {
  const node = button("", e => { e.stopPropagation(); pick(node); }, { className: "item", title: hint });
  node.append(preview(2, render), " " + value);
  return node;
}

// Chooses a background tile. $00-$7F are always loaded, $80-$FF come from the previewed area.
function pickBgTile(anchor, metatile, key) {
  $("picker")?.remove();
  const current = hexValue(metatile[key]);
  const grid = el("div", { className: "tiles-grid bg" });
  const select = el("select", {}, ...["common", currentArea().name].map((name, i) =>
    el("option", { value: i * 128, textContent: `bg_${name}.chr (${i ? "$80-$FF" : "$00-$7F"})` })));
  select.value = current & 128;
  const fill = () => {
    grid.replaceChildren(...Array.from({ length: 128 }, (_, i) => {
      const t = Number(select.value) + i;
      const tile = "$" + t.toString(16).toUpperCase().padStart(2, "0");
      const choice = button("", () => {
        $("picker").remove();
        metatile[key] = tile;
        check(); draw();
      }, { className: "tile-choice", title: tile });
      choice.append(preview(3, () => bgTileImage(tile, metatile.palette)));
      if (t === current) choice.classList.add("current");
      return choice;
    }));
  };
  select.onchange = fill;
  fill();
  showPicker(anchor, select, grid);
}

// Chooses a metasprite by its picture, drawn as object would show it
function pickMetasprite(anchor, current, entries, object, pick, look) {
  $("picker")?.remove();
  const grid = el("div", { className: "sprites-grid" });
  const choices = entries.filter(m => (m.sprites || m.duplicate) && !needsMouse(m)).map(m => {
    const name = metaspriteName(m);
    const choice = button("", () => { $("picker").remove(); pick(name); }, { className: "sprite-choice", title: spriteLabel(name) });
    choice.append(preview(2, () => metaspriteImage(name, object, look)), el("span", { textContent: spriteLabel(name) }));
    if (name === current) choice.classList.add("current");
    return choice;
  });
  const filter = el("input", { type: "search", className: "filter", placeholder: "Filter by name" });
  filter.oninput = () => {
    for (const c of choices) c.hidden = !matchesName(c.title, filter.value);
  };
  grid.append(...choices);
  showPicker(anchor, filter, grid);
  grid.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  filter.focus({ preventScroll: true });
}

// A dropdown of the sprite palettes, in the colors of the previewed area and override
function paletteSelect(value, set) {
  const swatches = i => preview(1, () => spritePaletteImage(i));
  const node = button("", e => {
    e.stopPropagation();
    $("picker")?.remove();
    showPicker(node, el("div", { className: "palette-list" }, ...[0, 1, 2, 3].map(i => {
      const choice = button("", () => { $("picker").remove(); set(i); }, { title: `Palette ${i}` });
      choice.append(swatches(i));
      if (i === value) choice.classList.add("current");
      return choice;
    })));
  }, { className: "palette-select", title: `Palette ${value}` });
  node.append(swatches(value), " \u25BE");
  return node;
}

// A popup next to anchor, closed by clicking elsewhere. It lives inside the scrolling content, so it
// follows the anchor and is clipped along with it.
function showPicker(anchor, ...children) {
  const picker = el("div", { id: "picker" }, ...children);
  const main = $("content");
  main.append(picker);
  const at = anchor.getBoundingClientRect(), view = main.getBoundingClientRect();
  const height = picker.offsetHeight + 4;
  const above = at.bottom + height > view.bottom && at.top - height >= view.top;
  const left = Math.max(8, Math.min(at.left - view.left, main.clientWidth - picker.offsetWidth - 8));
  picker.style.left = left + main.scrollLeft + "px";
  picker.style.top = (above ? at.top - height : at.bottom + 4) - view.top + main.scrollTop + "px";
}

// A new sprite goes in the first free cell of a box two sprites wide, in the order the vertical flip expects
function newSprite(sprites) {
  for (let i = 0; ; i++) {
    const x = (i % 2) * 8, y = 8 + (i >> 1) * 16;
    if (!sprites.some(s => s.x === x && s.y === y)) return { tile: "$00", x, y };
  }
}

// Editor for parent[key]
function field(rawSchema, parent, key) {
  const s = resolve(rawSchema, schema);
  const value = parent[key];
  const set = v => { parent[key] = v; check(); };
  const setAndRedraw = v => { set(v); draw(); };

  if (s.format === "sprite-tile") {
    const entry = spriteContext;
    return tileButton(value, () => spriteTileImage(entry, parent), anchor => pickTile(anchor, entry, parent));
  }
  if (s.format === "bg-tile") {
    return tileButton(value, () => bgTileImage(parent[key], parent.palette), anchor => pickBgTile(anchor, parent, key));
  }
  if (s.format === "metasprite-ref") {
    const entry = spriteContext;
    // Drawn with the palette of the object whose state (or preview) this is
    const object = currentTab === "objects"
      ? data.objects.find(o => o === parent || Object.values(o.states ?? {}).some(s => s.frames === parent)) : undefined;
    // A duplicate can only reuse a metasprite earlier in the list
    const look = currentTab === "player" ? playerPreviewLook() : undefined;
    const choices = () => {
      if (key === "duplicate") return data.metasprites.slice(0, data.metasprites.indexOf(entry));
      return look ? data.metasprites.filter(isPlayerMetasprite) : data.metasprites;
    };
    return tileButton(value ? spriteLabel(value) : "Choose", () => metaspriteImage(parent[key], object, look),
      anchor => pickMetasprite(anchor, parent[key], choices(), object, setAndRedraw, look), "Choose metasprite");
  }
  // Only the tabs with sprite palettes, those of metatiles are for the background
  if (["metasprites", "objects"].includes(currentTab) && (key === "palette" || key === "force_palette")) {
    return paletteSelect(value, setAndRedraw);
  }
  if (s.anyOf) {
    const match = s.anyOf.find(v => !validate(value, v, schema).length)
      ?? s.anyOf.find(v => resolve(v, schema).type === (typeof value === "object" ? "object" : "string"))
      ?? s.anyOf[0];
    return field(match, parent, key);
  }
  // Speeds and forces are shown as numbers (speeds signed), stored as the hex byte
  if (["signed-speed", "unsigned-speed", "subpixel-force"].includes(s.format)) {
    const [min, max] = s.format === "signed-speed" ? [-128, 127] : [0, 255];
    const byte = parseInt(String(value).slice(1), 16);
    const input = el("input", { type: "number", min, max, value: Number.isNaN(byte) ? "" : min < 0 ? byte << 24 >> 24 : byte });
    input.oninput = () => {
      const n = Number(input.value);
      const ok = input.value !== "" && Number.isInteger(n) && n >= min && n <= max;
      input.classList.toggle("invalid", !ok);
      if (ok) set("$" + (n & 0xff).toString(16).toUpperCase().padStart(2, "0"));
    };
    return input;
  }
  if (s.format === "object-behavior") return behaviorSelect(parent);
  if (s.format === "object-movement") return movementSelect(parent);
  if (s.format === "object-draw") return drawSelect(parent);
  if (s.format === "object-states") return statesEditor(parent);
  if (s.format === "object-bbox") return bboxEditor(value);
  if (s.format === "compact") return compactEditor(s, value);
  if (s.type === "object") return objectEditor(s, value);
  if (s.type === "array") return arrayEditor(s, parent, key);
  // The only read only text is the area type name, which is lowercase in the file
  if (s.readOnly) return el("strong", { textContent: title(value) });
  if (s.format === "nes-color") {
    const node = colorButton(value, e => { e.stopPropagation(); pickColor(node, parent[key], setAndRedraw); });
    return node;
  }
  if (s.type === "boolean") return el("input", { type: "checkbox", checked: value, onchange: e => set(e.target.checked) });
  if (s.enum) {
    // Set from the schema's list so that number choices stay numbers
    const select = el("select", { onchange: e => set(s.enum[e.target.selectedIndex]) },
      ...s.enum.map((v, i) => el("option", { value: v, textContent: s["x-enum-labels"]?.[i] ?? v })));
    select.value = value;
    return select;
  }
  const number = s.type === "integer";
  // Frame names are shown the same way as everywhere else, the build accepts either form
  const shown = key === "frame" ? spriteLabel(value) : value;
  const input = el("input", { type: number ? "number" : "text", value: shown, spellcheck: false });
  if (key === "frame") input.onchange = () => { input.value = spriteLabel(input.value); };
  if (number) Object.assign(input, { min: s.minimum ?? "", max: s.maximum ?? "" });
  if (s.pattern?.startsWith("^\\$")) input.className = "hex";
  const mark = () => input.classList.toggle("invalid", validate(parent[key], s, schema).length > 0);
  input.oninput = () => { set(number && input.value !== "" ? Number(input.value) : input.value); mark(); };
  mark();
  const picture = s.format === "metatile-ref" ? metatilePreview(parent, key) : null;
  return picture ? el("span", { className: "item" }, picture, input) : input;
}

const behaviorOf = object => data.behaviors.find(b => b.name === object.behavior);
// An object without its own draw method uses its behavior's
const drawMethodOf = object => data.draw_methods.find(d => d.name === (object.draw ?? behaviorOf(object)?.draw));
// Normal enemies are drawn through the draw table with any method, the others by their own code
const drawFixed = behavior => behavior && !behavior.normal && behavior.draw !== undefined;
const drawUsed = behavior => behavior && (behavior.normal || behavior.draw !== undefined);

// Picking a behavior sets its vanilla flags and spawn values. The look stays, unless the behavior's own code needs another draw method.
function behaviorSelect(object) {
  const choices = data.behaviors.filter(b => b.fixed_id === undefined || b.fixed_id === object.id);
  const select = el("select", { onchange: () => { setBehavior(object, select.value); check(); draw(); } },
    ...(choices.some(b => b.name === object.behavior) ? [] : [el("option", { value: "", textContent: "Choose" })]),
    ...choices.map(b => el("option", { value: b.name, textContent: title(b.name) })));
  select.value = object.behavior ?? "";
  const behavior = behaviorOf(object);
  const code = behavior && [...(behavior.init ? [`init ${behavior.init}`] : []), ...(behavior.run ? [`run ${behavior.run}`] : []), ...(behavior.update ? [`update ${behavior.update}`] : []), ...(behavior.movement?.module ? [`module ${behavior.movement.module}`] : [])].join(", ");
  const help = behavior && el("div", { className: "help", textContent: [behavior.description, code].filter(Boolean).join(". ") });
  return el("div", {}, select, help);
}

// X and Y movement modes of a normal enemy and their options. Stored on the object only when it differs from its
// behavior: other modes, or options of its own. An option shows the behavior's value when the behavior has the same
// mode, else the Game tab's, and is stored only when changed from that
function movementSelect(object) {
  const own = behaviorOf(object)?.movement ?? {};
  if (own.module) return el("div", { className: "help", textContent: `Moves with the ${title(own.module).toLowerCase()} code of its behavior` });
  const current = structuredClone(object.movement ?? { vertical: own.vertical, horizontal: own.horizontal });
  const save = () => {
    for (const key of ["y", "x"]) if (current[key] && !Object.keys(current[key]).length) delete current[key];
    if (current.vertical === own.vertical && current.horizontal === own.horizontal && !current.y && !current.x) delete object.movement;
    else object.movement = structuredClone(current);
    check();
  };
  const pick = (axis, key, label) => {
    const s = schema.$defs[axis === "vertical" ? "moveVertical" : "moveHorizontal"];
    const mode = current[axis];
    const select = el("select", { title: label, onchange: () => {
      current[axis] = select.value;
      delete current[key];   // the options belong to the old mode
      save(); draw();
    } }, ...s.enum.map((v, i) => el("option", { value: v, textContent: `${label}: ${s["x-enum-labels"][i].split(":")[0]}` })));
    select.value = mode;
    const props = resolve(schema.$defs[key === "y" ? "moveOptionsY" : "moveOptionsX"], schema).properties;
    const defaults = data.game.enemy_movement?.[axis]?.[mode] ?? {};
    const inputs = Object.keys(defaults).map(option => {
      const inherited = (own[axis] === mode ? own[key]?.[option] : undefined) ?? defaults[option];
      const p = props[option];
      const set = value => {
        if (value === "" || Number(value) === inherited) delete current[key]?.[option];
        else (current[key] ??= {})[option] = Number(value);
        save();
      };
      const input = p.enum
        ? el("select", { onchange: e => set(e.target.value) }, ...p.enum.map(v => el("option", { value: v, textContent: v })))
        : el("input", { type: "number", size: 4, min: p.minimum, max: p.maximum, oninput: e => set(e.target.value) });
      Object.assign(input, { value: current[key]?.[option] ?? inherited, title: p.description });
      return el("label", { title: p.description }, `${title(option)} `, input);
    });
    const help = s["x-enum-labels"][s.enum.indexOf(mode)];
    return [el("span", { className: "inline" }, select, ...inputs), help.includes(":") ? `${label}: ${help.split(":").slice(1).join(":").trim()}` : null];
  };
  const [x, xHelp] = pick("horizontal", "x", "X");
  const [y, yHelp] = pick("vertical", "y", "Y");
  const note = [xHelp, yHelp].filter(Boolean).join(". ");
  return el("div", {}, x, y, el("div", { className: "help", textContent: note }));
}

// Schema format "compact" (game.enemy_movement, player.physics): nested objects flattened into one level of rows,
// labeled with their path, and an object of plain values put on one wrapping line. Nested rows would put a label
// column per level side by side and scroll the page sideways
function compactEditor(s, value) {
  const plain = c => !["object", "array"].includes(resolve(c, schema).type);
  const rows = (s, value, path) => Object.entries(s.properties).flatMap(([key, childSchema]) => {
    const child = resolve(childSchema, schema);
    const label = title([...path, key].join(" "));
    // A fixed list of named entries (player jump): a row per entry, named by it
    const entrySchema = child.type === "array" && resolve(child.items, schema);
    if (entrySchema?.properties?.name && child.minItems === child.maxItems && Object.values(entrySchema.properties).every(plain)) {
      return value[key].map((entry, i) => {
        const inputs = Object.entries(entrySchema.properties)
          .filter(([k]) => k !== "name" && (entry[k] !== undefined || entrySchema.required?.includes(k) || requiredByBuild(entry, k)))
          .map(([k, p]) => el("label", { className: "item", title: resolve(p, schema).description ?? "" }, `${title(k)} `, field(p, entry, k)));
        const entryLabel = title(`${label} ${entry.name}`);
        return row(key, i ? {} : child, el("div", { className: "inline" }, ...inputs), null, entryLabel);
      });
    }
    if (child.type !== "object" || !child.properties) return [row(key, child, field(childSchema, value, key), null, label)];
    if (!Object.values(child.properties).every(plain)) return rows(child, value[key], [...path, key]);
    const items = Object.entries(child.properties).map(([k, p]) =>
      el("label", { className: "item", title: resolve(p, schema).description ?? "" }, `${title(k)} `, field(p, value[key], k)));
    return [row(key, child, el("div", { className: "inline" }, ...items), null, label)];
  });
  return el("div", { className: "object" }, ...rows(s, value, []));
}

function setBehavior(object, name) {
  // A draw method the old behavior forced wasn't the user's choice
  const forced = drawFixed(behaviorOf(object));
  object.behavior = name;
  delete object.movement;
  const behavior = behaviorOf(object);
  object.flags = [...behavior.flags ?? []];
  if (behavior.spawn) object.spawn = structuredClone(behavior.spawn); else delete object.spawn;
  if (drawFixed(behavior) || behavior.normal && (forced || !object.draw)) setDraw(object, behavior.draw);
  // Objects drawn with states are previewed with their first state
  if (drawUsed(behavior) && drawMethodOf(object)) delete object.preview;
}

function drawSelect(object) {
  const behavior = behaviorOf(object);
  const fixed = drawFixed(behavior);
  const select = el("select", { disabled: fixed, onchange: () => { setDraw(object, select.value); check(); draw(); } },
    ...(behavior?.normal ? [] : [el("option", { value: "", textContent: "None" })]),
    ...data.draw_methods.map(d => el("option", { value: d.name, textContent: title(d.name) })));
  select.value = drawMethodOf(object)?.name ?? "";
  const note = fixed ? `The ${title(behavior.name).toLowerCase()} code draws with this`
    : !drawUsed(behavior) && drawMethodOf(object) ? "Not used: this behavior draws nothing. Kept for switching back to a behavior that draws"
    : drawMethodOf(object)?.label;
  return el("div", {}, select, note ? el("div", { className: "help", textContent: note }) : null);
}

// States left behind by a draw method switch this session, so switching back brings them back
const stashedStates = new WeakMap();

function setDraw(object, name) {
  const old = drawMethodOf(object);
  if (old && object.states) stashedStates.set(object, { ...stashedStates.get(object), [old.name]: object.states });
  if (!name) { delete object.draw; delete object.states; return; }
  object.draw = name;
  const draw = drawMethodOf(object);
  const own = old === draw ? object.states : stashedStates.get(object)?.[name] ?? object.states;
  // States with the same name keep their frames, the others start as another object drawn the same way
  const model = data.objects.find(o => o !== object && o.states && drawMethodOf(o) === draw)?.states ?? {};
  // When no other object is drawn this way, guess from the metasprites named after the draw method
  // rather than leave every frame blank
  const named = data.metasprites.filter(m => m.object === draw.name && m.frame);
  const group = named.length ? named : data.metasprites.filter(m => m.object && m.frame && draw.name.startsWith(m.object));
  const guess = state => {
    const matching = group.filter(m => m.frame.startsWith(state.name.toUpperCase()));
    const pool = matching.length ? matching : group;
    return Array.from({ length: state.frames }, (_, i) => pool.length ? metaspriteName(pool[Math.min(i, pool.length - 1)]) : "");
  };
  // States with a fallback are only kept when the object had them
  object.states = Object.fromEntries(draw.states.filter(state => state.fallback === undefined || own?.[state.name]).map(state => {
    const mine = own?.[state.name];
    const value = structuredClone((mine?.frames.length ? mine : model[state.name]) ?? { frames: guess(state) });
    if (state.animated) value.cycle ??= 16; else delete value.cycle;
    return [state.name, value];
  }));
}

// One row per state of the object's draw method: its frames and, if animated, how fast they cycle.
// States with a fallback can be left out. ENEMY states also get the flip, y_offset and facing options
function statesEditor(object) {
  const box = el("div", { className: "object" });
  const method = drawMethodOf(object);
  for (const state of method?.states ?? []) {
    const value = object.states[state.name];
    if (!value) {
      box.append(row(state.name, { description: `${state.description ?? ""} (not set: shows ${state.fallback})` }, button("+ Add", () => {
        const from = object.states[state.fallback]?.frames ?? [];
        object.states[state.name] = { frames: Array.from({ length: state.frames }, (_, i) => from[state.fallback_frame ?? i] ?? from[0] ?? "") };
        if (state.animated) object.states[state.name].cycle = 16;
        check(); draw();
      }, { className: "small" })));
      continue;
    }
    const frames = value.frames.map((_, i) => field(schema.$defs.metaspriteRef, value.frames, i));
    const cycle = state.animated ? field(schema.$defs.animationCycle, value, "cycle") : null;
    const options = [];
    if (method.name === "ENEMY") {
      const choose = (key, choices) => el("select", { title: schema.$defs.objectState.properties[key].description, onchange: e => {
        if (e.target.value) value[key] = e.target.value; else delete value[key];
        check();
      } }, ...["", ...choices].map(c => el("option", { value: c, textContent: `${key}: ${c || "default"}`, selected: (value[key] ?? "") === c })));
      options.push(choose("flip", ["metasprite", "oam"]), choose("facing", ["left", "right"]),
        el("input", { type: "number", min: -32, max: 31, size: 3, value: value.y_offset ?? 0, title: "y_offset: pixels down", onchange: e => {
          const v = Number(e.target.value);
          if (Number.isInteger(v) && v) value.y_offset = v; else delete value.y_offset;
          check();
        } }));
    }
    const remove = state.fallback !== undefined
      ? button("Remove", () => { delete object.states[state.name]; check(); draw(); }, { className: "small", title: `Show ${state.fallback} instead` })
      : null;
    box.append(row(state.name, { description: state.description }, el("span", { className: "inline" }, ...frames, cycle, ...options), remove));
  }
  return box;
}

// A spawn bounding box over the object's first frame. A behavior's box is shown on its first object
function bboxEditor(box) {
  const owner = v => v.spawn?.bbox === box;
  const behavior = data.behaviors.find(owner);
  const object = data.objects.find(owner) ?? (behavior && data.objects.find(o => o.behavior === behavior.name));
  const picture = preview(4, () => bboxImage(object, box));
  const input = key => el("input", { type: "number", min: 0, max: 255, size: 3, value: box[key],
    title: resolve(schema.$defs.boundingBox, schema).properties[key].description ?? "", oninput: e => {
      if (e.target.value === "") return;
      box[key] = Number(e.target.value);
      check();
      picture.paint();
    } });
  // The picture goes below the inputs: it grows with the box, which would move them while typing
  return el("div", {}, el("span", { className: "inline" }, ...["x", "y", "w", "h"].map(key => el("label", {}, `${key} `, input(key)))),
    el("div", {}, picture));
}

// The picture shown next to a metatile id
function metatilePreview(parent, key) {
  const metatile = () => data.metatiles.find(m => m.id === parent[key]);
  return preview(2, () => metatile() && metatileImage(metatile()));
}

// The picture that identifies a list entry
function entryPreview(value, scale) {
  if (currentTab === "metatiles") return preview(scale, () => metatileImage(value));
  if (currentTab === "landforms") {
    return preview(scale, () => metatileImage(data.metatiles.find(m => m.id === value.tiles.center)));
  }
  if (currentTab === "objects") return preview(scale, () => {
    const frame = gfx.objectFrame(value);
    return frame && metaspriteImage(frame, value);
  });
  return null;
}

function row(key, s, editor, remove, label) {
  const help = s.description ? el("div", { className: "help", textContent: s.description }) : null;
  const value = el("div", {}, remove ? el("span", { className: "inline" }, editor, remove) : editor, help);
  return el("div", { className: "row" }, el("label", { textContent: label ?? s.title ?? title(key) }), value);
}

// Fields the schema can't mark required because it depends on other values, matching the checks in src/project_settings.js
function requiredByBuild(value, key) {
  if (currentTab === "player") return key === "min_speed" && ["walk", "fast_walk", "run", "full_run"].includes(value.name);
  if (currentTab === "objects") return key === "states" && drawMethodOf(value) !== undefined;
  if (currentTab === "metasprites") {
    return key === "palette" && value.sprites !== undefined && !Number.isInteger(data.object_defaults[value.object]?.palette);
  }
  return false;
}

function objectEditor(s, value) {
  const box = el("div", { className: "object" });
  // Maps such as object_defaults, where the user names the entries
  if (!s.properties) {
    const items = resolve(s.additionalProperties, schema);
    for (const key of Object.keys(value)) {
      const remove = button("Delete", () => { delete value[key]; check(); draw(); }, { className: "small" });
      // Plain values fit on one line, the names are shown exactly as typed
      box.append(items.type === "object"
        ? card(value[key], key, () => field(s.additionalProperties, value, key), [remove])
        : row(key, {}, field(s.additionalProperties, value, key), remove, key));
    }
    const name = el("input", { placeholder: s["x-name-placeholder"] ?? "NEW_NAME", size: 32 });
    box.append(el("div", { className: "inline" }, name, button("Add", () => {
      if (!name.value || Object.hasOwn(value, name.value)) return;
      value[name.value] = makeDefault(s.additionalProperties, schema);
      if (items.type === "object") open.add(value[name.value]);
      check(); draw();
    })));
    return box;
  }

  const missing = [];
  // Metasprites and their defaults choose the window, bank and sheet together
  const paired = "vram" in s.properties && "bank" in s.properties;
  if (paired) box.append(row("vram", { description: "Sprite VRAM window and what it shows. The sheet in windows 2-3 is for previews: the game picks it by area type." },
    vramSelect(value), null, "VRAM / CHR"));
  for (const [key, childSchema] of Object.entries(s.properties)) {
    if (paired && ["vram", "bank", "chr"].includes(key)) continue;
    const child = resolve(childSchema, schema);
    // An object's draw select has a None choice, so the row is always shown and never removed
    const drawRow = currentTab === "objects" && key === "draw";
    // Normal enemies always show their movement, which defaults to the behavior's. Others have none
    const movementRow = currentTab === "objects" && key === "movement";
    if (movementRow && !behaviorOf(value)?.normal) continue;
    if (!Object.hasOwn(value, key) && !drawRow && !movementRow) { missing.push([key, child]); continue; }
    // Spawn values come and go with the behavior (behaviorSelect), not by hand
    const spawnRow = currentTab === "objects" && key === "spawn";
    const optional = !s.required?.includes(key) && !drawRow && !spawnRow && !movementRow && !requiredByBuild(value, key);
    const remove = optional && button("Remove", () => { delete value[key]; check(); draw(); }, { className: "small" });
    const editor = field(childSchema, value, key);
    box.append(row(key, child, editor, remove || null));
  }
  if (missing.length) {
    box.append(row("add field", {}, el("div", { className: "inline" }, ...missing.map(([key, child]) =>
      button("+ " + (child.title ?? title(key)), () => {
        if (key === "draw") setDraw(value, data.draw_methods[0].name);
        else value[key] = key === "sprites" ? [newSprite([])] : makeDefault(child, schema);
        check(); draw();
      }, { className: "small", title: child.description ?? "" })))));
  }
  return box;
}

// A collapsible entry. The contents are only built once opened, as some lists are long.
function card(value, label, build, tools = [], picture = null) {
  const details = el("details", {}, el("summary", {}, ...(picture ? [picture] : []), label));
  const fill = () => {
    if (details.children.length > 1) return;
    if (tools.length) details.append(el("div", { className: "tools" }, ...tools));
    details.append(build());
  };
  details.ontoggle = () => {
    if (details.open) { open.add(value); fill(); } else open.delete(value);
  };
  if (open.has(value)) { details.open = true; fill(); }
  return details;
}

function arrayEditor(s, parent, key) {
  const list = parent[key];
  const items = resolve(s.items, schema);
  const fixed = s.minItems !== undefined && s.minItems === s.maxItems;
  const redraw = () => { check(); draw(); };
  const add = () => {
    const value = key === "sprites" ? newSprite(list) : makeDefault(items, schema);
    if (items.properties?.id) value.id = Math.max(-1, ...list.map(v => v.id)) + 1;
    // The palette of a metatile is encoded in the id
    if (items.properties?.palette && items.properties?.top_left) value.palette = value.id >> 6;
    list.push(value);
    if (typeof value === "object") open.add(value);
    redraw();
  };
  const addButton = fixed || list.length >= s.maxItems ? null : button("+ Add", add, { className: "small" });

  // Flag lists show one checkbox per choice, named by the label's text before the colon (the rest is the tooltip)
  if (s.uniqueItems && items.enum) {
    const nameOf = (choice, label) => label?.split(":")[0]
      ?? String(choice).replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
    return el("div", { className: "inline" }, ...items.enum.map((choice, i) => {
      const label = items["x-enum-labels"]?.[i];
      return el("label", { className: "item", title: label?.split(":").slice(1).join(":").trim() ?? "" },
        el("input", { type: "checkbox", checked: list.includes(choice), onchange: e => {
          parent[key] = e.target.checked ? [...parent[key], choice] : parent[key].filter(v => v !== choice);
          redraw();
        } }), nameOf(choice, label));
    }));
  }

  if (items.type !== "object") {
    // The first color of a palette is never edited: sprites treat it as transparent, and the
    // background shows the global background color there, which has its own field
    const first = s.format === "nes-palette" ? 1 : 0;
    return el("div", { className: "inline" }, ...list.slice(first).map((_, i) => el("span", { className: "item" },
      field(s.items, list, first + i),
      fixed ? null : button("x", () => { list.splice(first + i, 1); redraw(); }, { className: "small", title: "Remove" }))), addButton);
  }

  const label = (v, i) => {
    const parts = (s["x-label"] ?? ["name"]).map(k => v[k]).filter(x => x !== undefined);
    if (!parts.length) return `${key === "sprites" ? "Sprite" : "Entry"} ${i + 1}`;
    return key === "area_types" ? title(v.name) : parts.join("  ");
  };
  // Cards are built when opened, by which time another metasprite may have been the last one built
  const context = spriteContext;
  const cards = list.map((v, i) => {
    const picture = scale => key === "sprites" ? preview(scale, () => spriteTileImage(context, v)) : entryPreview(v, scale);
    const move = to => { list.splice(to, 0, ...list.splice(i, 1)); redraw(); };
    const tools = fixed ? [] : [
      button("Up", () => move(i - 1), { className: "small", disabled: i === 0 }),
      button("Down", () => move(i + 1), { className: "small", disabled: i === list.length - 1 }),
      button("Duplicate", () => {
        const copy = structuredClone(v);
        if (items.properties?.id) copy.id = Math.max(...list.map(x => x.id)) + 1;
        list.splice(i + 1, 0, copy);
        open.add(copy);
        redraw();
      }, { className: "small" }),
      button("Delete", () => { list.splice(i, 1); redraw(); }, { className: "small" }),
    ];
    const vanilla = currentTab === "objects" && resolve(s, schema).default?.find(o => o.id === v.id);
    if (vanilla) tools.push(button("Reset", async () => {
      if (!await ask("Reset object", `Restore ${v.name} to its vanilla settings? Your changes to it are lost.`)) return;
      // Replaced in place so the card stays open
      for (const k of Object.keys(v)) delete v[k];
      Object.assign(v, structuredClone(vanilla));
      redraw();
    }, { className: "small", title: "Restore the vanilla settings", disabled: JSON.stringify(v) === JSON.stringify(vanilla) }));
    const build = () => {
      spriteContext = context;
      const large = key === "sprites" ? null : entryPreview(v, 6);
      const box = el("div", {}, ...(large ? [large] : []), objectEditor(items, v));
      if (currentTab === "objects" && v.id === BOWSER_ID) {
        box.append(el("div", { className: "object" }, paletteRow("bowser", "Bowser colors",
          "Replaces sprite palette 1 once the level reaches the axe.")));
      }
      if (currentTab === "area_types" && v.name === "ground") box.append(groundOverrides());
      return box;
    };
    return card(v, label(v, i), build, tools, picture(2));
  });
  const box = el("div", {}, ...cards, addButton);
  if (list.length > 10) {
    const id = currentTab + "." + key;
    const apply = () => cards.forEach((c, i) => {
      c.hidden = !label(list[i], i).toLowerCase().includes((filters[id] ?? "").toLowerCase());
    });
    const filter = el("input", { type: "search", className: "filter", placeholder: "Filter by name or id", value: filters[id] ?? "" });
    filter.oninput = () => { filters[id] = filter.value; apply(); };
    box.prepend(filter);
    apply();
  }
  return box;
}

// Metasprites grouped by object, each group holding the defaults its metasprites share
function metaspriteEditor() {
  const list = data.metasprites;
  const listSchema = resolve(schema.properties.metasprites, schema);
  const items = resolve(listSchema.items, schema);
  const defaultsSchema = resolve(schema.properties.object_defaults, schema).additionalProperties;
  const redraw = () => { check(); draw(); };
  const full = list.length >= listSchema.maxItems;
  // The object is the group a metasprite is listed in, so it isn't a field. Only ID 0 has no frame.
  const { object: _, frame, ...others } = items.properties;
  const formSchema = entry => entry === list[0] && entry.frame === undefined
    ? { ...items, properties: others, required: [] }
    : { ...items, properties: { frame, ...others }, required: ["frame"] };
  const names = [...new Set([...list.map(m => m.object), ...Object.keys(data.object_defaults)])]
    .filter(name => !needsMouse({ object: name }) && !list.some(m => m.object === name && needsMouse(m)));

  const group = name => {
    // The position in the whole list is the metasprite id, so moves swap places within the group
    const indices = list.flatMap((m, i) => m.object === name ? [i] : []);
    const defaults = data.object_defaults[name];
    const defaultsBox = defaults
      ? card(defaults, "Defaults", () => objectEditor(resolve(defaultsSchema, schema), defaults),
        [button("Delete defaults", () => { delete data.object_defaults[name]; redraw(); }, { className: "small" })])
      : button("+ Add defaults", () => {
        const value = data.object_defaults[name] = makeDefault(defaultsSchema, schema);
        open.add(value);
        redraw();
      }, { className: "small" });
    const cards = indices.map((i, n) => {
      const entry = list[i];
      const swap = j => { [list[i], list[j]] = [list[j], list[i]]; redraw(); };
      const tools = [
        button("Up", () => swap(indices[n - 1]), { className: "small", disabled: n === 0 }),
        button("Down", () => swap(indices[n + 1]), { className: "small", disabled: n === indices.length - 1 }),
        button("Duplicate", () => {
          const copy = structuredClone(entry);
          list.splice(i + 1, 0, copy);
          open.add(copy);
          redraw();
        }, { className: "small", disabled: full }),
        button("Delete", () => { list.splice(i, 1); redraw(); }, { className: "small" }),
      ];
      const picture = scale => preview(scale, () => metaspriteImage(metaspriteName(entry)));
      const node = card(entry, spriteLabel(entry.frame ?? name), () => {
        spriteContext = entry;
        return el("div", {}, picture(5), objectEditor(formSchema(entry), entry));
      }, tools, picture(2));
      node.dataset.metasprite = metaspriteName(entry);
      return node;
    });
    const add = button("+ Add metasprite", () => {
      const value = { object: name, frame: "" };
      list.splice(indices.length ? indices.at(-1) + 1 : list.length, 0, value);
      open.add(value);
      redraw();
    }, { className: "small", disabled: full });
    return el("div", {}, defaultsBox, ...cards, add);
  };

  const cards = names.map(name => {
    const strip = el("span", { className: "strip" },
      ...list.filter(m => m.object === name).map(m => preview(1, () => metaspriteImage(metaspriteName(m)))));
    return card(groupKeys[name] ??= {}, spriteLabel(name), () => group(name), [], strip);
  });

  const apply = () => {
    const text = filters.metasprites ?? "";
    cards.forEach((c, i) => {
      c.hidden = ![names[i], ...list.filter(m => m.object === names[i]).map(metaspriteName)]
        .some(n => matchesName(n, text));
    });
  };
  const filter = el("input", { type: "search", className: "filter", placeholder: "Filter by name", value: filters.metasprites ?? "" });
  filter.oninput = () => { filters.metasprites = filter.value; apply(); };
  apply();

  const name = el("input", { placeholder: "NEW_OBJECT" });
  const add = button("Add object", () => {
    // Hidden groups are not in names, so check the defaults too
    if (!name.value || names.includes(name.value) || Object.hasOwn(data.object_defaults, name.value)) return;
    data.object_defaults[name.value] = makeDefault(defaultsSchema, schema);
    open.add(groupKeys[name.value] ??= {});
    redraw();
  });
  return el("div", {}, filter, ...cards, el("div", { className: "inline" }, name, add));
}

// A row editing one entry of "palettes" from outside of its place in the file
function paletteRow(key, label, help) {
  const child = resolve(schema.properties.palettes, schema).properties[key];
  return row(key, { description: help }, field(child, data.palettes, key), null, label);
}

// Level headers select these in place of the area type's colors (GetBackgroundColor and
// GetAlternatePalette1). Nothing limits them to ground areas, but vanilla only uses them there.
function groundOverrides() {
  // bg_color_ctrl holds one background color for each of the control values 4 to 7
  const sky = (control, label, help) => row(label,
    { description: help }, field({ $ref: "#/$defs/nesColor" }, data.palettes.bg_color_ctrl, control - 4), null, label);
  return section("area_types.overrides", "Level overrides", () => el("div", { className: "object" },
    paletteRow("mushroom", "Mushroom palette", "Mushroom area style. Replaces background palette 0."),
    paletteRow("day_snow", "Day snow palette", "Background color control 5. Replaces background palette 0."),
    sky(5, "Day snow background", "Background color control 5."),
    paletteRow("night_snow", "Night snow palette", "Background color control 6. Replaces background palette 0."),
    sky(6, "Night snow background", "Background color control 6."),
    sky(4, "Control 4 background", "Changes only the background color."),
    sky(7, "Control 7 background", "Also loads all of the castle palettes.")));
}

const section = (id, heading, build, defaultOpen = true) => {
  const closedKey = "closed." + id;
  const node = el("details", { className: "section", open: !(filters[closedKey] ?? !defaultOpen) },
    el("summary", { textContent: heading }), build());
  node.ontoggle = () => { filters[closedKey] = !node.open; };
  return node;
};

function draw() {
  const main = $("content");
  const scroll = main.scrollTop;
  const s = resolve(schema.properties[currentTab], schema);
  let body;
  const groups = s.properties && Object.values(s.properties).every(p => resolve(p, schema).type === "object");
  if (currentTab === "metasprites") {
    body = metaspriteEditor();
  } else if (currentTab === "player") {
    const colors = resolve(schema.properties.palettes, schema).properties.player;
    body = el("div", {},
      section("player.physics", "Physics", () => field(s.properties.physics, data.player, "physics"), false),
      section("player.palettes", "Palettes", () => el("div", {},
        el("div", { className: "help", textContent: "These replace sprite palette 0. Fiery applies to both players." }),
        field(colors, data.palettes, "player")), false),
      section("player.animations", "Animations", playerAnimations, false),
      section("player.graphics", "Graphics", playerGraphics, false));
  } else if (groups) {
    body = el("div", {}, ...Object.entries(s.properties).map(([key, child]) =>
      section(currentTab + key, title(key), () => field(child, data[currentTab], key))));
  } else {
    body = field(schema.properties[currentTab], data, currentTab);
  }
  const help = s.description ? el("div", { className: "help", textContent: s.description }) : null;
  main.replaceChildren(el("h2", { textContent: title(currentTab) }), ...(help ? [help] : []), body);
  main.scrollTop = scroll;
}

function showTab(key) {
  const changed = key !== currentTab;
  currentTab = key;
  for (const tab of $("tabs").children) tab.classList.toggle("active", tab.dataset.key === key);
  draw();
  if (changed) $("content").scrollTop = 0;
}

// direction is "undo" or "redo"
function travel(direction) {
  const step = undoHistory?.[direction]();
  if (!step) return;
  $("picker")?.remove();
  // Show where the change happened
  showTab(step.tab);
  check();
}

// ---- Files ----

const JS65_RELEASES = "https://github.com/jsnesx/js65/releases/latest/download";
const read = name => Neutralino.filesystem.readFile(`${dir}/${name}`);
let chrReload;

async function readUserSettings() {
  const path = `${dir}/${USER_FILE}`;
  try {
    await Neutralino.filesystem.getStats(path);
  } catch (e) {
    if (e.code === "NE_FS_NOPATHE") return undefined;
    throw e;
  }
  return read(USER_FILE);
}

function reloadChr() {
  chrReload ??= (async () => {
    const results = await Promise.allSettled(CHR_FILES.map(async name =>
      new Uint8Array(await Neutralino.filesystem.readBinaryFile(`${dir}/chr/${name}.chr`))));
    const missing = [];
    chr = Object.fromEntries(results.map((result, i) => {
      const name = CHR_FILES[i];
      if (result.status === "rejected") missing.push(name + ".chr");
      return [name, result.status === "fulfilled" ? result.value : new Uint8Array(0)];
    }));
    $("missing").textContent = missing.length ? "Preview graphics missing" : "";
    $("missing").title = missing.join(", ");
    repaint();
    return missing;
  })().finally(() => { chrReload = undefined; });
  return chrReload;
}

// The editor may sit anywhere inside the repo, so search upwards for the settings
async function findProject() {
  let at = (await Neutralino.filesystem.getAbsolutePath(NL_PATH)).replaceAll("\\", "/").replace(/\/$/, "");
  while (at.includes("/")) {
    try {
      await Neutralino.filesystem.readFile(`${at}/${FILE}`);
      return at;
    } catch {
      at = at.slice(0, at.lastIndexOf("/"));
    }
  }
  throw new Error(`${FILE} was not found in this folder or any folder above it`);
}

async function load() {
  if (loading || saving) return;
  loading = true;
  try {
    dir ??= await findProject();
    const loadedProject = await read(FILE);
    const loadedUser = await readUserSettings();
    const overridesSource = await read("src/settings_overrides.js");
    const overrides = new Function(overridesSource + "\nreturn { parseProjectSettings, applySettingsOverrides, diffSettings };")();
    const loadedDefaults = overrides.parseProjectSettings(loadedProject, await read("src/player_animation_defaults.json"));
    const loadedData = overrides.applySettingsOverrides(structuredClone(loadedDefaults), loadedUser);
    schema = JSON.parse(await read(SCHEMA_FILE));
    loaderSource = overridesSource;
    for (const file of ["src/settings_reader.js", "src/settings_constants.js", "src/project_settings.js"]) {
      loaderSource += "\n" + await read(file);
    }
    landformSource = await read("src/gen/landform.js");
    chrBankDefines = readChrBankDefines(await read("inc/constants.inc"));
    loadGraphics(await read("src/gen/chr_tools.js"), await read("src/gen/ldtk_gen.js"));
    await prepareChr();
    projectText = loadedProject;
    userText = loadedUser;
    settingsOverrides = overrides;
    defaults = loadedDefaults;
    data = loadedData;
    savedData = JSON.stringify(data);
    undoHistory = createHistory(data);
  } catch (e) {
    $("file").textContent = "Could not load: " + (e.message ?? e.code);
    return;
  } finally {
    loading = false;
  }
  $("file").textContent = `${dir}/${USER_FILE}`;
  // The behavior catalogs are chosen from on the objects tab. They only change along with the asm.
  const hidden = ["$schema", "version", "object_defaults", "palettes", "draw_methods", "behaviors"];
  const keys = Object.keys(schema.properties).filter(k => !hidden.includes(k) && k in data);
  $("area").replaceChildren(...data.area_types.map(a => el("option", { value: a.name, textContent: title(a.name) })));
  $("area").value = currentArea().name;
  $("override").replaceChildren(...[["", { label: "None" }], ...Object.entries(OVERRIDES)]
    .map(([value, { label }]) => el("option", { value, textContent: label })));
  $("override").value = previewOverride;
  $("tabs").replaceChildren(...keys.map(key => {
    const tab = button(title(key), () => showTab(key));
    tab.dataset.key = key;
    return tab;
  }));
  showTab(keys.includes(currentTab) ? currentTab : keys[0]);
  check();
}

async function runJs65(args) {
  let executable = "js65";
  if (NL_OS !== "Windows") {
    try {
      const local = await Neutralino.filesystem.getStats(`${dir}/js65`);
      if (local.isFile) executable = "./js65";
    } catch (e) {
      if (e.code !== "NE_FS_NOPATHE") throw e;
    }
  }
  const { exitCode, stdOut, stdErr } = await Neutralino.os.execCommand(`${executable} ${args}`, { cwd: dir });
  if (exitCode === 0) return;
  const output = [stdErr.trim(), stdOut.trim()].filter(Boolean).join("\n\n");
  const missing = exitCode === 127 || exitCode === 9009;
  const summary = missing ? "js65 was not found. Install it on PATH or place its executable in the project root."
    : `js65 ${args} exited with code ${exitCode}.`;
  const error = new Error(output ? `${summary}\n\n${output}` : summary);
  if (missing) error.code = "JS65_NOT_FOUND";
  throw error;
}

function js65Asset() {
  if (NL_OS === "Windows") return "js65-bun-win-x64.zip";
  if (NL_OS === "Darwin") return NL_ARCH === "arm64" ? "js65-bun-osx-arm64.tar.gz" : undefined;
  if (["x64", "arm64"].includes(NL_ARCH)) return `js65-bun-linux-${NL_ARCH}.tar.gz`;
}

async function downloadJs65() {
  if (loading || saving) return;
  loading = true;
  const windows = NL_OS === "Windows";
  const asset = js65Asset();
  const archive = windows ? "js65-download.zip" : "js65-download.tar.gz";
  // Git's GNU tar on PATH cannot extract zip files
  const tar = windows ? "%SystemRoot%/System32/tar.exe" : "tar";
  const run = async command => {
    const { exitCode, stdErr } = await Neutralino.os.execCommand(command, { cwd: dir });
    if (exitCode !== 0) throw new Error(stdErr.trim() || `${command} exited with code ${exitCode}.`);
  };
  const button = $("fetch-js65");
  button.disabled = true;
  button.textContent = "Downloading...";
  try {
    await run(`curl -fsSL -o ${archive} ${JS65_RELEASES}/${asset}`);
    await run(`${tar} -xf ${archive} ${windows ? "js65.exe" : "js65"}`);
    await prepareChr();
  } catch (e) {
    e.offerDownload = true;
    showBuildError("Could not download js65.", e);
  } finally {
    // The archive is absent if curl failed
    await Neutralino.filesystem.remove(`${dir}/${archive}`).catch(() => {});
    button.disabled = false;
    button.textContent = "Download latest js65";
    loading = false;
    updateSaveStatus();
  }
}

function showBuildError(title, error) {
  $("build-error-title").textContent = title;
  const offer = error.offerDownload || error.code === "JS65_NOT_FOUND";
  $("js65-help").hidden = !offer;
  $("fetch-js65").hidden = !js65Asset();
  const message = error.message ?? error.code ?? String(error);
  const lines = message.split(/\r\n?|\n/, 5);
  const preview = lines.slice(0, 4).join("\n");
  const copy = $("copy-build-error");
  copy.textContent = "Copy error";
  copy.onclick = async function copyError() {
    let label = "Copied";
    try {
      await Neutralino.clipboard.writeText(message);
    } catch {
      label = "Copy failed. Retry";
    }
    if (copy.onclick === copyError) copy.textContent = label;
  };
  const output = $("build-error-output");
  output.textContent = "";
  $("build-error").hidden = false;
  output.textContent = lines.length > 4 ? `${preview}…` : preview;
}

async function prepareChr() {
  $("build-error").hidden = true;
  const missing = await reloadChr();
  try {
    await runJs65("--version");
  } catch (e) {
    e.offerDownload = true;
    e.message = `Download js65 into ${dir}, or install it manually.\n\n${e.message ?? e.code}`;
    showBuildError("Could not start js65.", e);
    return;
  }
  if (!missing.length) return;
  $("status").textContent = "Generating preview graphics...";
  try {
    await runJs65("build extract_chr");
  } catch (e) {
    showBuildError("Could not generate preview graphics.", e);
  }
  await reloadChr();
}

async function buildProject() {
  $("build-error").hidden = true;
  try {
    await runJs65("build");
  } catch (e) {
    showBuildError("Settings saved. ROM build failed.", e);
    return;
  }
  if (chrReload) await chrReload;
  await reloadChr();
}

async function save() {
  if (loading || saving || $("save").disabled) return;
  saving = true;
  try {
    try {
      if (await read(FILE) !== projectText) throw new Error(`${FILE} changed on disk. Reload before saving.`);
      if (await readUserSettings() !== userText &&
          !await ask("File changed", `${USER_FILE} was changed by another program. Overwrite those changes?`)) return;
      if ($("save").disabled) return;
      const snapshot = JSON.stringify(data);
      const out = JSON.stringify(settingsOverrides.diffSettings(defaults, data), null, 2) + "\n";
      await Neutralino.filesystem.writeFile(`${dir}/${USER_FILE}`, out);
      userText = out;
      savedData = snapshot;
    } catch (e) {
      await Neutralino.os.showMessageBox("Save failed", e.message ?? e.code, "OK", "ERROR");
      return;
    }
    building = true;
    updateSaveStatus();
    await buildProject();
  } finally {
    saving = false;
    building = false;
    updateSaveStatus();
  }
}

async function quit() {
  if (!dirty() || await ask("Unsaved changes", "Quit without saving?")) Neutralino.app.exit();
}

$("save").onclick = save;
$("dismiss-build-error").onclick = () => { $("build-error").hidden = true; };
$("fetch-js65").onclick = downloadJs65;
$("js65-download").onclick = async e => {
  e.preventDefault();
  const url = e.currentTarget.href;
  try {
    await Neutralino.os.open(url);
  } catch {
    await Neutralino.os.showMessageBox("Could not open download page", url, "OK", "ERROR");
  }
};
$("undo").onclick = () => travel("undo");
$("redo").onclick = () => travel("redo");
$("area").onchange = e => { previewArea = e.target.value; repaint(); };
$("override").onchange = e => { previewOverride = e.target.value; repaint(); };
$("reload").onclick = async () => {
  if (!saving && (!dirty() || await ask("Unsaved changes", "Discard your changes and reload the file?"))) load();
};
document.addEventListener("click", e => { if (!e.target.closest("#picker")) $("picker")?.remove(); });
document.addEventListener("change", () => undoHistory?.commit());
document.addEventListener("keydown", e => {
  if (e.key === "Escape") $("picker")?.remove();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); }
  const key = e.key.toLowerCase();
  // Filter and new name boxes (the ones with placeholders) are not part of the file, so keep their own undo
  if ((e.ctrlKey || e.metaKey) && (key === "z" || key === "y") && !e.target.matches("input[placeholder]")) {
    e.preventDefault();
    travel(key === "y" || e.shiftKey ? "redo" : "undo");
  }
});

Neutralino.init();
Neutralino.events.on("windowClose", quit);
window.addEventListener("focus", () => { if (data && !loading && !building) reloadChr(); });
load();
