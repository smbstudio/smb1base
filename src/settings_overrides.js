function parseProjectSettings(text, animationDefaultsText) {
  const settings = JSON.parse(text);
  const general = settings.build?.general;
  const backAndForth = general?.back_and_forth_player_animation;
  if (backAndForth !== undefined && typeof backAndForth !== "boolean") {
    throw new Error("project_settings.json build.general.back_and_forth_player_animation: expected true or false");
  }
  if (settings.player && settings.player.animation === undefined) {
    settings.player.animation = JSON.parse(animationDefaultsText);
  }
  if (backAndForth) {
    for (const size of ["big", "small"]) {
      for (const name of ["walking", "swimming", "climbing"]) {
        const action = settings.player?.animation?.[size]?.[name];
        if (isSettingsObject(action)) action.mode = "bounce";
      }
    }
  }
  if (backAndForth !== undefined) delete general.back_and_forth_player_animation;
  return settings;
}

function isSettingsObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// js65 globs allow the file to be absent. Only use the exact filename.
function userSettingsText(files) {
  return files.find(file => file.path.split(/[\\/]/).pop() === "user_settings.json")?.text;
}

// JSON Patch operations keep explicit null values distinct from deleted properties.
function diffSettings(base, edited) {
  const patch = [];
  const childPath = (path, key) => path + "/" + String(key).replaceAll("~", "~0").replaceAll("/", "~1");
  const compare = (before, after, path) => {
    if (before === after) return;
    if (Array.isArray(before) && Array.isArray(after)) {
      let start = 0, beforeEnd = before.length, afterEnd = after.length;
      if (beforeEnd !== afterEnd) {
        // Keep a shared prefix and suffix in place when items are inserted or removed.
        const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
        while (start < Math.min(beforeEnd, afterEnd) && same(before[start], after[start])) start++;
        while (beforeEnd > start && afterEnd > start && same(before[beforeEnd - 1], after[afterEnd - 1])) {
          beforeEnd--;
          afterEnd--;
        }
      }
      for (let i = start; i < Math.min(beforeEnd, afterEnd); i++) compare(before[i], after[i], childPath(path, i));
      for (let i = beforeEnd - 1; i >= afterEnd; i--) patch.push({ op: "remove", path: childPath(path, i) });
      for (let i = beforeEnd; i < afterEnd; i++) patch.push({ op: "add", path: childPath(path, i), value: after[i] });
    } else if (isSettingsObject(before) && isSettingsObject(after)) {
      for (const key of Object.keys(before)) {
        if (!Object.hasOwn(after, key)) patch.push({ op: "remove", path: childPath(path, key) });
      }
      for (const [key, value] of Object.entries(after)) {
        const target = childPath(path, key);
        if (Object.hasOwn(before, key)) compare(before[key], value, target);
        else patch.push({ op: "add", path: target, value });
      }
    } else {
      patch.push({ op: "replace", path, value: after });
    }
  };
  compare(base, edited, "");
  return patch;
}

// Applies the settings patch to a freshly parsed or cloned copy of the defaults.
function applySettingsOverrides(settings, text) {
  if (text === undefined) return settings;
  let patch;
  try {
    patch = JSON.parse(text);
  } catch (e) {
    throw new Error(`user_settings.json: ${e.message}`);
  }
  if (!Array.isArray(patch)) throw new Error("user_settings.json: expected an array of patch operations");

  for (const [index, entry] of patch.entries()) {
    const fail = message => { throw new Error(`user_settings.json operation ${index + 1}: ${message}`); };
    const { op, path, value } = entry ?? {};
    if (!["add", "replace", "remove"].includes(op)) fail("expected add, replace, or remove");
    if (typeof path !== "string" || !path.startsWith("/") || /~(?![01])/.test(path)) {
      fail("expected a JSON Pointer to a setting");
    }
    if (op !== "remove" && !Object.hasOwn(entry, "value")) fail(`${op} requires a value`);

    const keys = path.slice(1).split("/").map(key => key.replaceAll("~1", "/").replaceAll("~0", "~"));
    const key = keys.pop();
    let parent = settings;
    const hasChild = (node, child) => Array.isArray(node)
      ? /^(0|[1-9]\d*)$/.test(child) && Number(child) < node.length
      : isSettingsObject(node) && Object.hasOwn(node, child);
    for (const child of keys) {
      if (!hasChild(parent, child)) fail(`path ${path} does not exist`);
      parent = parent[child];
    }
    const exists = hasChild(parent, key);
    if (Array.isArray(parent)) {
      const append = op === "add" && (key === "-" || key === String(parent.length));
      if (!exists && !append) fail(`invalid array index in ${path}`);
      const at = append ? parent.length : Number(key);
      if (op === "remove") parent.splice(at, 1);
      else if (op === "add") parent.splice(at, 0, value);
      else parent[at] = value;
    } else if (isSettingsObject(parent)) {
      if (!exists && op !== "add") fail(`path ${path} does not exist`);
      if (op === "remove") delete parent[key];
      else Object.defineProperty(parent, key, { value, enumerable: true, writable: true, configurable: true });
    } else {
      fail(`path ${path} does not refer to a setting`);
    }
  }
  return settings;
}
