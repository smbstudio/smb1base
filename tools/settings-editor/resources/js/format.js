// Writes edited data back into the original text so that hand made layout (one record per line,
// aligned columns) survives a save and diffs only show real changes.

// Like JSON.parse, but every node also remembers where it came from in the text
function parseSpans(text) {
  let pos = 0;
  const space = () => { while (/\s/.test(text[pos])) pos++; };
  const token = re => { re.lastIndex = pos; const m = re.exec(text); pos = re.lastIndex; return m[0]; };
  const string = () => JSON.parse(token(/"(?:[^"\\]|\\.)*"/y));
  const node = () => {
    space();
    const start = pos;
    const open = text[pos];
    let value, kids;
    if (open === "{" || open === "[") {
      pos++;
      kids = [];
      for (space(); text[pos] !== "}" && text[pos] !== "]"; space()) {
        let key = kids.length;
        if (open === "{") { key = string(); space(); pos++; }
        kids.push({ key, node: node() });
        space();
        if (text[pos] === ",") pos++;
      }
      pos++;
      value = open === "[" ? kids.map(k => k.node.value) : Object.fromEntries(kids.map(k => [k.key, k.node.value]));
    } else {
      value = open === "\"" ? string() : JSON.parse(token(/[^\s,\]}]+/y));
    }
    return { start, end: pos, value, kids };
  };
  return node();
}

// Single line in the same style the file already uses
function inline(v) {
  if (Array.isArray(v)) return `[${v.map(inline).join(", ")}]`;
  if (v !== null && typeof v === "object") {
    return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(", ")}}`;
  }
  return JSON.stringify(v);
}

function serialize(data, text) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const lineIndent = at => /[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at) + 1))[0];
  const newline = text.includes("\r\n") ? "\r\n" : "\n";

  const render = (value, node) => {
    const original = text.slice(node.start, node.end);
    if (same(value, node.value)) return original;
    const isArray = Array.isArray(value);
    if (!node.kids || value === null || typeof value !== "object" || isArray !== Array.isArray(node.value)) {
      return inline(value);
    }
    const keys = Object.keys(value);
    // Same shape: only replace the children, keeping all spacing between them. Fields appended to a
    // single line object go on the end so that its aligned columns survive too.
    const oldKeys = Object.keys(node.value);
    const appended = keys.slice(oldKeys.length);
    if (same(keys.slice(0, oldKeys.length), oldKeys) &&
        (!appended.length || (!isArray && oldKeys.length && !original.includes("\n")))) {
      let out = "", at = node.start;
      for (const { key, node: kid } of node.kids) {
        out += text.slice(at, kid.start) + render(value[key], kid);
        at = kid.end;
      }
      out += appended.map(k => `, ${JSON.stringify(k)}: ${inline(value[k])}`).join("");
      return out + text.slice(at, node.end);
    }

    // Entries were added, removed or moved. Pair each new entry with an old one to reuse its text.
    const old = new Map(node.kids.map(k => [k.key, k.node]));
    let pairs;
    if (isArray) {
      const unused = new Set(node.kids.map(k => k.node));
      const take = kid => { unused.delete(kid); return kid; };
      pairs = value.map(v => {
        const match = [...unused].find(k => same(k.value, v));
        return match && take(match);
      });
      pairs = pairs.map((p, i) => p ?? (unused.has(old.get(i)) ? take(old.get(i)) : undefined));
    } else {
      pairs = keys.map(k => old.get(k));
    }
    const parts = keys.map((k, i) => {
      const body = pairs[i] ? render(value[k], pairs[i]) : inline(value[k]);
      return isArray ? body : `${JSON.stringify(k)}: ${body}`;
    });
    const [open, close] = isArray ? "[]" : "{}";
    if (!original.includes("\n") || !parts.length) return open + parts.join(", ") + close;
    const indent = lineIndent(node.start);
    const childIndent = lineIndent(node.kids[0].node.start);
    return open + newline + parts.map(p => childIndent + p).join("," + newline) + newline + indent + close;
  };

  const root = parseSpans(text);
  return text.slice(0, root.start) + render(data, root) + text.slice(root.end);
}

if (typeof module !== "undefined") module.exports = { parseSpans, serialize };
