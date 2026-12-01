// Graphics previews. The NES palette, tile decoding and sprite layout come from the same scripts that
// render the LDtk tilesets, so the editor and LDtk always agree.

const CHR_FILES = [
  "bg_common", "bg_water", "bg_ground", "bg_underground", "bg_castle",
  "sprites_mario", "sprites_mario_extra", "sprites_luigi", "sprites_luigi_extra",
  "sprites_misc", "sprites_enemies", "sprites_castle", "sprites_mouse",
];
// Each player bank has the same 1 KB page in both characters' sheets.
const PLAYER_CHR_BANKS = {
  CHR_BIGMARIO:      { file: "sprites_mario", page: 0, label: "Big" },
  CHR_MARIOACTION:   { file: "sprites_mario", page: 1, label: "Action" },
  CHR_SMALLMARIO:    { file: "sprites_mario", page: 2, label: "Small" },
  CHR_SMALLFIRE:     { file: "sprites_mario", page: 3, label: "Glitch" },
  CHR_PLAYER_EXTRA_1: { file: "sprites_mario_extra", page: 0, label: "Extra 1" },
  CHR_PLAYER_EXTRA_2: { file: "sprites_mario_extra", page: 1, label: "Extra 2" },
  CHR_PLAYER_EXTRA_3: { file: "sprites_mario_extra", page: 2, label: "Extra 3" },
  CHR_PLAYER_EXTRA_4: { file: "sprites_mario_extra", page: 3, label: "Extra 4" },
};

let gfx;                 // functions shared with the LDtk generator
let chr = {};
let chrBankDefines;
let previewArea = "ground";
let previewOverride = "";

// What a level can load over the colors of its area (see GetBackgroundColor, GetAlternatePalette1 and
// AxeObj). control is the background color control value, palettes lists [key of "palettes", slot].
const OVERRIDES = {
  mushroom: { label: "Mushroom", tile: ["mushroom", 0] },
  day_snow: { label: "Day snow", control: 5, tile: ["day_snow", 0] },
  night_snow: { label: "Night snow", control: 6, tile: ["night_snow", 0] },
  control_4: { label: "Control 4", control: 4 },
  control_7: { label: "Control 7", control: 7, area: "castle" },
  bowser: { label: "Bowser", sprite: ["bowser", 1] },
};

function loadGraphics(chrToolsSource, ldtkSource) {
  gfx = new Function(chrToolsSource + "\n" + ldtkSource +
    "\nreturn { rgb: LDTK_NES_RGB, decode: decodeTile, sprites: ldtkObjectSprites, flipH: SPR_FLIP_H, flipV: SPR_FLIP_V,\n      name: ldtkMetaspriteName, objectFrame: ldtkObjectFrame };")();
}

// Read the sequential CHR assignments so numeric bank references use the same layout as the ROM.
function readChrBankDefines(source) {
  const defines = Object.create(null);
  for (const [, name, expression] of source.matchAll(/^(CHR_\w+|LUIGI_BANK_OFFSET)\s*=\s*([^;\r\n]+)/gm)) {
    let total = 0;
    let sign = 1;
    for (const term of expression.trim().split(/\s*([+-])\s*/)) {
      if (term === "+" || term === "-") {
        sign = term === "+" ? 1 : -1;
      } else {
        const value = /^\$[\da-f]+$/i.test(term) ? hexValue(term) : /^\d+$/.test(term) ? Number(term) : defines[term];
        if (!Number.isInteger(value)) throw new Error(`inc/constants.inc: cannot read CHR bank ${name}`);
        total += sign * value;
      }
    }
    defines[name] = total;
  }
  if ([...Object.keys(PLAYER_CHR_BANKS), "LUIGI_BANK_OFFSET"].some(name => !Number.isInteger(defines[name]))) {
    throw new Error("inc/constants.inc: missing player CHR bank constants");
  }
  return defines;
}

const hexValue = s => parseInt(String(s).replace("$", ""), 16);
const nesColor = s => gfx.rgb[hexValue(s)] ?? [255, 0, 255];
const currentArea = () => data.area_types.find(a => a.name === previewArea) ?? data.area_types[0];

// The colors on screen: those of the area with the selected override applied
function currentColors() {
  let { background_color, tile_palettes, sprite_palettes } = currentArea();
  const { control, area, tile, sprite } = OVERRIDES[previewOverride] ?? {};
  if (control) background_color = data.palettes.bg_color_ctrl[control - 4];
  if (area) ({ tile_palettes, sprite_palettes } = data.area_types.find(a => a.name === area));
  const replace = (set, [key, slot]) => set.with(slot, data.palettes[key]);
  if (tile) tile_palettes = replace(tile_palettes, tile);
  if (sprite) sprite_palettes = replace(sprite_palettes, sprite);
  return { background_color, tile_palettes, sprite_palettes };
}

// A canvas that redraws itself from the current data on every repaint()
function preview(scale, render) {
  const canvas = el("canvas", { className: "preview" });
  canvas.paint = () => {
    let image;
    // Half typed values can't be drawn
    try { image = render(); } catch { /* leave it blank */ }
    image ??= new ImageData(8, 8);
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.style.width = image.width * scale + "px";
    canvas.style.height = image.height * scale + "px";
    canvas.getContext("2d").putImageData(image, 0, 0);
  };
  canvas.paint();
  return canvas;
}

const repaint = () => { for (const c of document.querySelectorAll("canvas.preview")) c.paint(); };

function blank(width, height) {
  const image = new ImageData(width, height);
  const color = [...nesColor(currentColors().background_color), 255];
  for (let i = 0; i < width * height; i++) image.data.set(color, i * 4);
  return image;
}

// Draws one 8x8 tile, leaving color 0 as the background
function drawTile(image, bytes, palette, x, y, flipH = false, flipV = false) {
  const px = gfx.decode(bytes);
  for (let i = 0; i < 64; i++) {
    if (!px[i]) continue;
    const tx = flipH ? 7 - (i & 7) : i & 7, ty = flipV ? 7 - (i >> 3) : i >> 3;
    image.data.set([...nesColor(palette[px[i]]), 255], ((y + ty) * image.width + x + tx) * 4);
  }
}

// The three visible colors of a sprite palette. Color 0 is transparent.
function spritePaletteImage(index) {
  const colors = currentColors().sprite_palettes[index].slice(1);
  const image = new ImageData(colors.length * 16, 16);
  for (let i = 0; i < image.width * image.height; i++) {
    image.data.set([...nesColor(colors[(i % image.width) >> 4]), 255], i * 4);
  }
  return image;
}

function drawBgTile(image, tile, palette, x, y) {
  const t = hexValue(tile);
  const source = chr[t < 128 ? "bg_common" : "bg_" + currentArea().name];
  drawTile(image, source.subarray((t & 127) * 16, (t & 127) * 16 + 16), palette, x, y);
}

function bgTileImage(tile, paletteIndex) {
  const image = blank(8, 8);
  drawBgTile(image, tile, currentColors().tile_palettes[paletteIndex], 0, 0);
  return image;
}

function metatileImage(m) {
  const image = blank(16, 16);
  const palette = currentColors().tile_palettes[m.palette];
  for (const [quad, x, y] of [["top_left", 0, 0], ["top_right", 8, 0], ["bottom_left", 0, 8], ["bottom_right", 8, 8]]) {
    drawBgTile(image, m[quad], palette, x, y);
  }
  return image;
}

// The CHR file and 1KB page within it mapped into a sprite window. chrSet is the "chr" of a metasprite.
function playerBankName(bank) {
  if (Number.isInteger(bank)) return Object.keys(PLAYER_CHR_BANKS).find(name => chrBankDefines[name] === bank);
  return Object.hasOwn(PLAYER_CHR_BANKS, bank) ? bank : undefined;
}

function spriteSource(vram, bank, chrSet, character = "mario") {
  if (vram === 0) {
    // Other objects sharing the player window preview with the boot bank.
    const { file, page } = PLAYER_CHR_BANKS[playerBankName(bank) ?? "CHR_SMALLMARIO"];
    return [file.replace("mario", character), page];
  }
  const castle = chrSet === "castle" || chrSet === "castle_end";
  return [
    undefined,
    ["sprites_misc", 0],
    [castle ? "sprites_castle" : "sprites_enemies", 0],
    [castle ? "sprites_castle" : "sprites_enemies", chrSet === "castle_end" ? 2 : 1],
    ["sprites_enemies", 2],
    ["sprites_mouse", 0],
    ["sprites_castle", 0],
    ["sprites_castle", 1],
  ][vram];
}

function spritePage(vram, bank, chrSet, character) {
  const [file, page] = spriteSource(vram, bank, chrSet, character);
  return chr[file].subarray(page * 0x400, (page + 1) * 0x400);
}

// Draws an 8x16 sprite: the even tile on top, a vertical flip swaps the halves too
function drawSprite(image, page, sprite, x, y, palettes = currentColors().sprite_palettes) {
  const flipH = !!(sprite.attr & gfx.flipH), flipV = !!(sprite.attr & gfx.flipV);
  const halves = [sprite.tile & 0x3e, (sprite.tile & 0x3e) + 1];
  if (flipV) halves.reverse();
  const palette = palettes[sprite.palette];
  halves.forEach((t, half) => drawTile(image, page.subarray(t * 16, t * 16 + 16), palette, x, y + half * 8, flipH, flipV));
}

const metaspriteName = m => gfx.name(m);

// The sheet the art is on, for vram 2-3
const chrSetOf = entry => entry.chr ?? data.object_defaults[entry.object]?.chr ?? "enemies";

const bankOf = entry => entry.bank ?? data.object_defaults[entry.object]?.bank;

function originalMetasprite(entry) {
  const seen = new Set();
  while (entry?.duplicate) {
    if (seen.has(entry)) return undefined;
    seen.add(entry);
    entry = data.metasprites.find(m => metaspriteName(m) === entry.duplicate);
  }
  return entry;
}

function isPlayerMetasprite(entry) {
  const original = originalMetasprite(entry);
  if (!original?.sprites?.length || needsMouse(original) || playerBankName(bankOf(original)) === undefined) return false;
  const vram = original.vram ?? data.object_defaults[original.object]?.vram ?? 0;
  return original.sprites.every(s => (s.vram ?? vram) === 0);
}

function metaspriteArt(name, object) {
  const entry = originalMetasprite(data.metasprites.find(m => metaspriteName(m) === name));
  return { entry, sprites: entry?.sprites?.length ? gfx.sprites(data, { preview: name, palette: object?.palette }) : [] };
}

function spriteBounds(sprites) {
  return {
    left: Math.min(...sprites.map(s => s.x)), top: Math.min(...sprites.map(s => s.y)),
    right: Math.max(...sprites.map(s => s.x + 8)), bottom: Math.max(...sprites.map(s => s.y + 16)),
  };
}

function playerPreviewPalettes(look) {
  const palettes = currentColors().sprite_palettes.slice();
  palettes[0] = data.palettes.player[look.palette];
  return palettes;
}

function renderMetasprite({ entry, sprites }, bounds, look) {
  const { left, top, right, bottom } = bounds;
  const image = blank(right - left, bottom - top);
  if (!sprites.length) return image;
  const palettes = look ? playerPreviewPalettes(look) : currentColors().sprite_palettes;
  for (const s of sprites) {
    const page = spritePage(s.vram, bankOf(entry), chrSetOf(entry), look?.character);
    drawSprite(image, page, s, s.x - left, s.y - top, palettes);
  }
  return image;
}

// object is the entry of "objects" to draw it as, if any
function metaspriteImage(name, object, look) {
  const art = metaspriteArt(name, object);
  return art.sprites.length ? renderMetasprite(art, spriteBounds(art.sprites), look) : blank(16, 16);
}

function playerPageImage(bank, character) {
  const image = blank(64, 64);
  const page = spritePage(0, bank, undefined, character);
  const palettes = playerPreviewPalettes({ palette: character });
  for (let i = 0; i < 32; i++) {
    drawSprite(image, page, { tile: 2 * i, palette: 0, attr: 0 }, (i % 8) * 8, (i >> 3) * 16, palettes);
  }
  return image;
}

// An object's first frame placed at the object position (0, 0), as the game draws it, with a bounding box
// {x, y, w, h} from that position outlined
function bboxImage(object, box) {
  const name = object && gfx.objectFrame(object);
  const entry = originalMetasprite(name && data.metasprites.find(m => metaspriteName(m) === name));
  // gfx.sprites places sprites from the entity box top, which is 8 pixels below the object position
  const sprites = entry?.sprites ? gfx.sprites(data, { preview: name, palette: object.palette }).map(s => ({ ...s, y: s.y + 8 })) : [];
  const left = Math.min(0, box.x, ...sprites.map(s => s.x)), top = Math.min(0, box.y, ...sprites.map(s => s.y));
  const right = Math.max(16, box.x + box.w + 1, ...sprites.map(s => s.x + 8));
  const bottom = Math.max(16, box.y + box.h + 1, ...sprites.map(s => s.y + 16));
  const image = blank(right - left, bottom - top);
  for (const s of sprites) drawSprite(image, spritePage(s.vram, bankOf(entry), chrSetOf(entry)), s, s.x - left, s.y - top);
  // Right and bottom are box.x + w and box.y + h, the values the collision code compares
  const dot = (x, y) => image.data.set([255, 0, 64, 255], ((y - top) * image.width + x - left) * 4);
  for (let x = box.x; x <= box.x + box.w; x++) { dot(x, box.y); dot(x, box.y + box.h); }
  for (let y = box.y; y <= box.y + box.h; y++) { dot(box.x, y); dot(box.x + box.w, y); }
  return image;
}

// A single sprite tile as it appears within a metasprite. spec holds the tile and its attributes.
function spriteTileImage(entry, spec) {
  const defaults = data.object_defaults[entry.object] ?? {};
  const get = field => spec[field] ?? entry[field] ?? defaults[field] ?? 0;
  const image = blank(8, 16);
  drawSprite(image, spritePage(get("vram"), bankOf(entry), chrSetOf(entry)), {
    tile: hexValue(spec.tile),
    attr: (spec.flip_h ? gfx.flipH : 0) | (spec.flip_v ? gfx.flipV : 0),
    palette: spec.force_palette ?? get("palette"),
  }, 0, 0);
  return image;
}
