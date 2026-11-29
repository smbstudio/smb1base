const FILE = "project_settings.json";
const SCHEMA_FILE = "project_settings.schema.json";

let dir, text, data, schema, loaderSource, landformSource, currentTab, undoHistory;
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
const dirty = () => data !== undefined && JSON.stringify(data) !== JSON.stringify(parseSpans(text).value);

async function ask(heading, message) {
  return await Neutralino.os.showMessageBox(heading, message, "YES_NO", "WARNING") === "YES";
}

// ---- Checking ----

// Runs the same code the build uses, so anything it rejects is reported before saving
function buildErrors(json) {
  const log = console.log;
  console.log = () => {};
  try {
    new Function(loaderSource + "\nreturn generateSettings;")()({ assign() {} }, json);
    const buildSets = new Function(landformSource + "\nreturn landformBuildSets;")();
    buildSets(data.landforms, new Set(data.metatiles.map(m => m.id)));
    return [];
  } catch (e) {
    return [{ path: [], message: e.message }];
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
    return el("li", { textContent: where ? `${where}: ${e.message}` : e.message, onclick: () => e.path.length && showTab(tabOf(e.path)) });
  }));
  for (const tab of $("tabs").children) tab.classList.toggle("bad", errors.some(e => tabOf(e.path) === tab.dataset.key));
  repaint();
  const changed = dirty();
  $("save").disabled = !changed || errors.length > 0;
  $("status").textContent = errors.length ? "Fix the errors below to save" : changed ? "Unsaved changes" : "Saved";
}

// ---- Form ----

// Names offered as suggestions for fields that refer to something else in the file
function suggestions(format) {
  const unique = list => [...new Set(list.filter(x => typeof x === "string"))].sort();
  const sources = {
    "metasprite-ref": () => data.metasprites.map(m => m.frame === undefined ? m.object : `${m.object}_${m.frame}`),
    "chr-bank": () => [...data.metasprites, ...Object.values(data.object_defaults)].map(m => m.bank),
    "object-chr": () => data.objects.map(o => o.chr),
    "object-default-ref": () => [...Object.keys(data.object_defaults), ...data.metasprites.map(m => m.object)],
  };
  return sources[format] && unique(sources[format]());
}

function colorButton(value, onclick) {
  const [r, g, b] = nesColor(value);
  const light = r * 3 + g * 6 + b > 1280;
  const node = button(value, onclick, { className: "swatch", title: value });
  node.style.cssText = `background:rgb(${r},${g},${b});color:${light ? "#000" : "#fff"}`;
  return node;
}

function pickColor(anchor, value, set) {
  $("picker")?.remove();
  const picker = el("div", { id: "picker" });
  for (let i = 0; i < 64; i++) {
    const color = "$" + i.toString(16).toUpperCase().padStart(2, "0");
    const choice = colorButton(color, () => { picker.remove(); set(color); });
    if (color === value.toUpperCase()) choice.classList.add("current");
    if (i === 0x0d) choice.title = "$0D is unsafe on some TVs";
    picker.append(choice);
  }
  document.body.append(picker);
  const at = anchor.getBoundingClientRect();
  picker.style.left = Math.max(8, Math.min(at.left, innerWidth - picker.offsetWidth - 8)) + "px";
  picker.style.top = Math.max(8, Math.min(at.bottom + 4, innerHeight - picker.offsetHeight - 8)) + "px";
}

// Editor for parent[key]
function field(rawSchema, parent, key) {
  const s = resolve(rawSchema, schema);
  const value = parent[key];
  const set = v => { parent[key] = v; check(); };
  const setAndRedraw = v => { set(v); draw(); };

  if (s.anyOf) {
    const match = s.anyOf.find(v => !validate(value, v, schema).length)
      ?? s.anyOf.find(v => resolve(v, schema).type === (typeof value === "object" ? "object" : "string"))
      ?? s.anyOf[0];
    const editor = field(match, parent, key);
    // A sprite tile is either "$XX" or an object with attributes
    if (!s.anyOf.some(v => v.properties?.tile)) return editor;
    if (typeof value === "string") {
      return el("span", { className: "item" }, editor,
        button("...", () => { const v = { tile: value }; open.add(v); setAndRedraw(v); }, { className: "small", title: "Add flip or palette options" }));
    }
    return el("div", {}, editor, button("Remove options", () => setAndRedraw(value.tile), { className: "small" }));
  }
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
  const input = el("input", { type: number ? "number" : "text", value, spellcheck: false });
  if (number) Object.assign(input, { min: s.minimum ?? "", max: s.maximum ?? "" });
  if (s.pattern?.startsWith("^\\$")) input.className = "hex";
  const mark = () => input.classList.toggle("invalid", validate(parent[key], s, schema).length > 0);
  input.oninput = () => { set(number && input.value !== "" ? Number(input.value) : input.value); mark(); };
  mark();
  const picture = fieldPreview(s.format, parent, key);
  const result = picture ? el("span", { className: "item" }, picture, input) : input;
  const list = suggestions(s.format);
  if (!list) return result;
  const id = "list-" + s.format;
  $(id)?.remove();
  document.body.append(el("datalist", { id }, ...list.map(v => el("option", { value: v }))));
  input.setAttribute("list", id);
  input.size = 32;
  return result;
}

// The picture shown next to a field that names some graphics
function fieldPreview(format, parent, key) {
  const metatile = () => data.metatiles.find(m => m.id === parent[key]);
  if (format === "bg-tile") return preview(3, () => bgTileImage(parent[key], parent.palette));
  if (format === "metatile-ref") return preview(2, () => metatile() && metatileImage(metatile()));
  if (format === "metasprite-ref") {
    const object = currentTab === "objects" ? data.objects.find(o => o.frames === parent) : undefined;
    return preview(2, () => metaspriteImage(parent[key], object));
  }
  if (format === "sprite-tile") {
    const entry = spriteContext;
    // A plain "$XX" in a tile list has no attributes of its own
    return preview(2, () => spriteTileImage(entry, Array.isArray(parent) ? { tile: parent[key] } : parent));
  }
  return null;
}

// The picture that identifies a list entry
function entryPreview(value, scale) {
  if (currentTab === "metatiles") return preview(scale, () => metatileImage(value));
  if (currentTab === "landforms") {
    return preview(scale, () => metatileImage(data.metatiles.find(m => m.id === value.tiles.center)));
  }
  if (currentTab === "objects" && value.frames) return preview(scale, () => metaspriteImage(value.frames[0], value));
  return null;
}

function row(key, s, editor, remove, label) {
  const help = s.description ? el("div", { className: "help", textContent: s.description }) : null;
  const value = el("div", {}, remove ? el("span", { className: "inline" }, editor, remove) : editor, help);
  return el("div", { className: "row" }, el("label", { textContent: label ?? s.title ?? title(key) }), value);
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
  for (const [key, childSchema] of Object.entries(s.properties)) {
    const child = resolve(childSchema, schema);
    if (!Object.hasOwn(value, key)) { missing.push([key, child]); continue; }
    const optional = !s.required?.includes(key);
    const remove = optional && button("Remove", () => { delete value[key]; check(); draw(); }, { className: "small" });
    const editor = field(childSchema, value, key);
    box.append(row(key, child, editor, remove || null));
  }
  if (missing.length) {
    box.append(row("add field", {}, el("div", { className: "inline" }, ...missing.map(([key, child]) =>
      button("+ " + (child.title ?? title(key)), () => {
        value[key] = makeDefault(child, schema);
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
    const value = makeDefault(items, schema);
    if (items.properties?.id) value.id = Math.max(-1, ...list.map(v => v.id)) + 1;
    // The palette of a metatile is encoded in the id
    if (items.properties?.palette && items.properties?.tl) value.palette = value.id >> 6;
    list.push(value);
    if (typeof value === "object") open.add(value);
    redraw();
  };
  const addButton = fixed || list.length >= s.maxItems ? null : button("+ Add", add, { className: "small" });

  // Flag lists show one checkbox per choice
  if (s.uniqueItems && items.enum) {
    return el("div", { className: "inline" }, ...items.enum.map(choice => el("label", { className: "item" },
      el("input", { type: "checkbox", checked: list.includes(choice), onchange: e => {
        parent[key] = e.target.checked ? [...parent[key], choice] : parent[key].filter(v => v !== choice);
        redraw();
      } }), choice)));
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
    if (!parts.length) return `Entry ${i + 1}`;
    return key === "area_types" ? title(v.name) : parts.join("  ");
  };
  const cards = list.map((v, i) => {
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
    const build = () => {
      const large = entryPreview(v, 6);
      const box = el("div", {}, ...(large ? [large] : []), objectEditor(items, v));
      if (currentTab === "objects" && v.id === BOWSER_ID) {
        box.append(el("div", { className: "object" }, paletteRow("bowser", "Bowser colors",
          "Replaces sprite palette 1 once the level reaches the axe.")));
      }
      if (currentTab === "area_types" && v.name === "ground") box.append(groundOverrides());
      return box;
    };
    return card(v, label(v, i), build, tools, entryPreview(v, 2));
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
  const names = [...new Set([...list.map(m => m.object), ...Object.keys(data.object_defaults)])];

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
      return card(entry, entry.frame ?? name, () => {
        spriteContext = entry;
        return el("div", {}, picture(5), objectEditor(items, entry));
      }, tools, picture(2));
    });
    const add = button("+ Add metasprite", () => {
      const value = { ...makeDefault(items, schema), object: name };
      list.splice(indices.length ? indices.at(-1) + 1 : list.length, 0, value);
      open.add(value);
      redraw();
    }, { className: "small", disabled: full });
    return el("div", {}, defaultsBox, ...cards, add);
  };

  const cards = names.map(name => {
    const strip = el("span", { className: "strip" },
      ...list.filter(m => m.object === name).map(m => preview(1, () => metaspriteImage(metaspriteName(m)))));
    return card(groupKeys[name] ??= {}, name, () => group(name), [], strip);
  });

  const apply = () => {
    const text = (filters.metasprites ?? "").toLowerCase();
    cards.forEach((c, i) => {
      c.hidden = ![names[i], ...list.filter(m => m.object === names[i]).map(metaspriteName)]
        .some(n => n.toLowerCase().includes(text));
    });
  };
  const filter = el("input", { type: "search", className: "filter", placeholder: "Filter by name", value: filters.metasprites ?? "" });
  filter.oninput = () => { filters.metasprites = filter.value; apply(); };
  apply();

  const name = el("input", { placeholder: "NEW_OBJECT" });
  const add = button("Add object", () => {
    if (!name.value || names.includes(name.value)) return;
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

const section = (id, heading, build) => {
  const node = el("details", { className: "section", open: !filters["closed." + id] },
    el("summary", { textContent: heading }), build());
  node.ontoggle = () => { filters["closed." + id] = !node.open; };
  return node;
};

function draw() {
  const main = $("content");
  const scroll = main.scrollTop;
  const s = resolve(schema.properties[currentTab], schema);
  let body;
  // The top groups of a tab start expanded
  const groups = s.properties && Object.values(s.properties).every(p => resolve(p, schema).type === "object");
  if (currentTab === "metasprites") {
    body = metaspriteEditor();
  } else if (groups) {
    body = el("div", {}, ...Object.entries(s.properties).map(([key, child]) =>
      section(currentTab + key, title(key), () => field(child, data[currentTab], key))));
  } else {
    body = field(schema.properties[currentTab], data, currentTab);
  }
  if (currentTab === "player") {
    const colors = resolve(schema.properties.palettes, schema).properties.player;
    body.append(section("player.palettes", "Palettes", () => el("div", {},
      el("div", { className: "help", textContent: "These replace sprite palette 0. Fiery applies to both players." }),
      field(colors, data.palettes, "player"))));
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

const read = name => Neutralino.filesystem.readFile(`${dir}/${name}`);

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
  try {
    dir ??= await findProject();
    const loaded = await read(FILE);
    schema = JSON.parse(await read(SCHEMA_FILE));
    loaderSource = await read("src/project_settings.js");
    landformSource = await read("src/gen/landform.js");
    const missing = [];
    const files = {};
    for (const name of CHR_FILES) {
      try {
        files[name] = new Uint8Array(await Neutralino.filesystem.readBinaryFile(`${dir}/chr/${name}.chr`));
      } catch {
        // Previews of this file stay blank
        files[name] = new Uint8Array(0);
        missing.push(name + ".chr");
      }
    }
    loadGraphics(await read("src/gen/chr_tools.js"), await read("src/gen/ldtk_gen.js"), files);
    $("missing").textContent = missing.length ? `Run js65 build to get previews (missing ${missing.join(", ")})` : "";
    data = JSON.parse(loaded);
    text = loaded;
    undoHistory = createHistory(data);
  } catch (e) {
    $("file").textContent = "Could not load: " + (e.message ?? e.code);
    return;
  }
  $("file").textContent = `${dir}/${FILE}`;
  const hidden = ["$schema", "version", "object_defaults", "palettes"];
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

async function save() {
  if ($("save").disabled) return;
  try {
    if (await read(FILE) !== text &&
        !await ask("File changed", "The file was changed by another program. Overwrite those changes?")) return;
    const out = serialize(data, text);
    // Never write something that does not read back as what is on screen
    if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(data)) throw new Error("internal formatting error");
    await Neutralino.filesystem.writeFile(`${dir}/${FILE}`, out);
    text = out;
    check();
  } catch (e) {
    await Neutralino.os.showMessageBox("Save failed", e.message ?? e.code, "OK", "ERROR");
  }
}

async function quit() {
  if (!dirty() || await ask("Unsaved changes", "Quit without saving?")) Neutralino.app.exit();
}

$("save").onclick = save;
$("undo").onclick = () => travel("undo");
$("redo").onclick = () => travel("redo");
$("area").onchange = e => { previewArea = e.target.value; repaint(); };
$("override").onchange = e => { previewOverride = e.target.value; repaint(); };
$("reload").onclick = async () => {
  if (!dirty() || await ask("Unsaved changes", "Discard your changes and reload the file?")) load();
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
load();
