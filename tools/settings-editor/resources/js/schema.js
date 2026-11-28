// The subset of JSON Schema that project_settings.schema.json uses

// Follows $ref. Keywords next to the $ref win over the referenced ones.
function resolve(schema, root) {
  while (schema.$ref) {
    const { $ref, ...rest } = schema;
    schema = { ...root.$defs[$ref.split("/").pop()], ...rest };
  }
  return schema;
}

// Returns a list of {path, message}, path being an array of keys
function validate(value, schema, root, path = []) {
  schema = resolve(schema, root);
  const fail = message => [{ path, message }];
  if (schema.anyOf) {
    const results = schema.anyOf.map(s => validate(value, s, root, path));
    return results.some(r => !r.length) ? [] : results[0];
  }
  const type = Array.isArray(value) ? "array" : value === null ? "null"
    : Number.isInteger(value) ? "integer" : typeof value;
  if (schema.type && schema.type !== type) return fail(`expected ${schema.type}`);
  if ("const" in schema && value !== schema.const) return fail(`must be ${schema.const}`);
  if (schema.enum && !schema.enum.includes(value)) return fail(`must be one of: ${schema.enum.join(", ")}`);
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
    return fail(value === "" ? "is empty" : `"${value}" is not in the expected format`);
  }
  if (value < schema.minimum || value > schema.maximum) {
    return fail(`must be from ${schema.minimum} to ${schema.maximum}`);
  }
  const errors = [];
  if (type === "array") {
    if (value.length < schema.minItems) errors.push(...fail(`needs at least ${schema.minItems} entries`));
    if (value.length > schema.maxItems) errors.push(...fail(`allows at most ${schema.maxItems} entries`));
    if (schema.uniqueItems && new Set(value).size !== value.length) errors.push(...fail("has repeated entries"));
    if (schema.items) value.forEach((v, i) => errors.push(...validate(v, schema.items, root, [...path, i])));
  }
  if (type === "object") {
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) errors.push(...fail(`is missing "${key}"`));
    }
    if (schema.not?.anyOf?.some(s => s.required.every(k => Object.hasOwn(value, k)))) {
      errors.push(...fail("only one of tiles, sprites or duplicate may be set"));
    }
    for (const [key, v] of Object.entries(value)) {
      const names = schema.propertyNames?.pattern;
      if (names && !new RegExp(names).test(key)) errors.push(...fail(`"${key}" is not a valid name`));
      const child = schema.properties?.[key] ?? schema.additionalProperties;
      if (child === false) errors.push(...fail(`unknown field "${key}"`));
      else if (child) errors.push(...validate(v, child, root, [...path, key]));
    }
  }
  return errors;
}

// A starting value for a newly added field
function makeDefault(schema, root) {
  schema = resolve(schema, root);
  if ("default" in schema) return schema.default;
  if (schema.anyOf) return makeDefault(schema.anyOf[0], root);
  if (schema.enum) return schema.enum[0];
  if (schema.type === "boolean") return false;
  if (schema.type === "integer") return Math.max(schema.minimum ?? 0, 0);
  if (schema.type === "array") {
    return Array.from({ length: schema.minItems ?? 0 }, () => makeDefault(schema.items, root));
  }
  if (schema.type === "object") {
    return Object.fromEntries((schema.required ?? []).map(k => [k, makeDefault(schema.properties[k], root)]));
  }
  if (schema.format === "nes-color") return "$0F";
  return schema.pattern?.startsWith("^\\$") ? "$00" : "";
}

if (typeof module !== "undefined") module.exports = { resolve, validate, makeDefault };
