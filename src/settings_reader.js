function reader(value, path = "") {
  return new SettingsReader(value, path);
}

class SettingsReader {
  constructor(value, path) {
    this.value = value;
    this.path = path;
  }

  fail(message) {
    throw new Error(`project_settings.json${this.path ? " " + this.path : ""}: ${message}`);
  }

  check(ok, message) {
    if (!ok) this.fail(message);
    return this;
  }

  at(key) {
    const path = typeof key === "number" ? `${this.path}[${key}]` : this.path ? `${this.path}.${key}` : key;
    return new SettingsReader(this.value?.[key], path);
  }

  // Dotted path with [i] indexes, e.g. "player.physics.jump[2].y_speed"
  get(path) {
    let r = this;
    for (const [, key, index] of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
      r = index !== undefined ? r.array().at(Number(index)) : r.object().at(key);
    }
    return r;
  }

  // Same value, with a note after the path: "objects[3] (Goomba)"
  note(text) {
    return new SettingsReader(this.value, `${this.path} (${text})`);
  }

  has(key) {
    return this.object().value[key] !== undefined;
  }

  object() {
    const v = this.value;
    return this.check(v !== null && typeof v === "object" && !Array.isArray(v), "expected an object");
  }

  // Fails on the first key that isn't allowed
  keys(allowed) {
    for (const key of Object.keys(this.object().value)) {
      if (!allowed.includes(key)) this.at(key).fail("unknown setting");
    }
    return this;
  }

  // Calls fn with the child reader when the key is present
  optional(key, fn) {
    return this.has(key) ? fn(this.at(key)) : undefined;
  }

  // Maps fn over [reader, key] of each property
  entries(fn) {
    return Object.keys(this.object().value).map(key => fn(this.at(key), key));
  }

  // { length } or { min, max } entries
  array({ length, min = 0, max = Infinity } = {}) {
    const v = this.value;
    if (length !== undefined) return this.check(Array.isArray(v) && v.length === length, `expected an array of ${length} entries`);
    this.check(Array.isArray(v), "expected an array");
    const ok = v.length >= min && v.length <= max;
    return this.check(ok, max === Infinity ? `expected at least ${min} entries` : `expected ${min}-${max} entries`);
  }

  list(fn, size) {
    return this.array(size).value.map((_, i) => fn(this.at(i), i));
  }

  int(min, max) {
    const v = this.value;
    this.check(Number.isInteger(v) && v >= min && v <= max, `expected an integer in ${min}-${max}`);
    return v;
  }

  pow2(max) {
    const v = this.int(1, max);
    this.check((v & (v - 1)) === 0, "expected a power of two");
    return v;
  }

  // "$xx" strings
  hex() {
    const v = this.value;
    this.check(typeof v === "string" && /^\$[0-9A-F]{2}$/i.test(v), `expected a hex string from "$00" to "$FF", got ${JSON.stringify(v)}`);
    return parseInt(v.slice(1), 16);
  }

  color() {
    const color = this.hex();
    this.check(color <= 0x3f, `NES colors range from "$00" to "$3F", got "${this.value}"`);
    if (color === 0x0d) console.log(`warning: project_settings.json ${this.path}: color $0D is unsafe on some TVs`);
    return color;
  }

  bool() {
    this.check(typeof this.value === "boolean", "expected true or false");
    return this.value;
  }

  // choices is an array or an object whose keys are the choices
  oneOf(choices) {
    const names = Array.isArray(choices) ? choices : Object.keys(choices);
    this.check(names.includes(this.value), `must be one of: ${names.join(", ")}`);
    return this.value;
  }

  string(pattern = /./, what = "a nonempty string") {
    this.check(typeof this.value === "string" && pattern.test(this.value), `expected ${what}`);
    return this.value;
  }
}
