; Updates the layers and entities of levels/project.ldtk and renders the metatile tileset images.
; Part of the normal `js65 build` (after extract_chr, which it needs); to run it alone:
;   js65 build ldtk_tools

; Nothing is written unless the data the outputs are generated from (metatiles, enemy ids, palettes, BG chr,
; generator code) differs from the hash in build/ldtk_tools.stamp, or a tileset image is missing. Delete the
; stamp to force a rebuild. Generated definitions use reserved UIDs.
; Each level's tileset and background color follow its areaType and paletteVariant fields: the .ldtk is
; rewritten whenever those were edited, even if everything else is up to date.
; Each output file needs its own segment here so the file list is static. To add an area type,
; add a segment for it and each paletteVariant tileset (ldtkTilesets) and a name in TILESET_AREAS below.

.segment "LDTK_PROJECT"       :mem 0 :size $4000000 :off 0 :out "levels/project.ldtk"
.segment "TILESET_WATER"      :mem 0 :size $20000  :off 0 :out "levels/tilesets/gen_water.png"
.segment "TILESET_GROUND"     :mem 0 :size $20000  :off 0 :out "levels/tilesets/gen_ground.png"
.segment "TILESET_UNDERGROUND" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_underground.png"
.segment "TILESET_CASTLE"     :mem 0 :size $20000  :off 0 :out "levels/tilesets/gen_castle.png"
.segment "TILESET_WATER_SNOW"       :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_water_snow.png"
.segment "TILESET_GROUND_SNOW"      :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_ground_snow.png"
.segment "TILESET_UNDERGROUND_SNOW" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_underground_snow.png"
.segment "TILESET_CASTLE_SNOW"      :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_castle_snow.png"
.segment "TILESET_WATER_NIGHT_SNOW" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_water_night_snow.png"
.segment "TILESET_GROUND_NIGHT_SNOW" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_ground_night_snow.png"
.segment "TILESET_UNDERGROUND_NIGHT_SNOW" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_underground_night_snow.png"
.segment "TILESET_CASTLE_NIGHT_SNOW" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_castle_night_snow.png"
.segment "TILESET_WATER_CASTLE"     :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_water_castle.png"
.segment "TILESET_GROUND_CASTLE"    :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_ground_castle.png"
.segment "TILESET_UNDERGROUND_CASTLE" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_underground_castle.png"
.segment "TILESET_CASTLE_CASTLE"    :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_castle_castle.png"
.segment "TILESET_WATER_MUSHROOM"   :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_water_mushroom.png"
.segment "TILESET_GROUND_MUSHROOM"  :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_ground_mushroom.png"
.segment "TILESET_UNDERGROUND_MUSHROOM" :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_underground_mushroom.png"
.segment "TILESET_CASTLE_MUSHROOM"  :mem 0 :size $20000 :off 0 :out "levels/tilesets/gen_castle_mushroom.png"
.segment "TILESET_OBJECTS"    :mem 0 :size $40000  :off 0 :out "levels/tilesets/gen_objects.png"
.segment "STAMP"              :mem 0 :size $100    :off 0 :out "build/ldtk_tools.stamp"

.jsmodule png
.jsinput chrfiles, "chr/bg_*.chr"
.jsinput sprchrfiles, "chr/sprites_*.chr"
.jsinput ldtkfile, "levels/project.ldtk"
.jsinput settingsFile, "project_settings.json"
.jsinput userSettingsFiles, "user_settings.jso?"
.jsinput playerAnimationDefaultsFile, "src/player_animation_defaults.json"
; Globs so that a missing file is an empty list instead of an error
.jsinput stampfiles, "build/ldtk_tools*.stamp"
.jsinput tilesetfiles, "levels/tilesets/gen_*.png"
.jsinput landformsource, "src/gen/landform.js"
.jsinput chrtoolssource, "src/gen/chr_tools.js"
.jsinput ldtkgensource, "src/gen/ldtk_gen.js"
.jsinclude "src/gen/landform.js"
.jsinclude "src/gen/chr_tools.js"
.jsinclude "src/gen/ldtk_gen.js"
.jsinclude "src/settings_overrides.js"
.jsbegin

// A single a.byte call with too many bytes overflows the call stack
function emitBytes(segment, bytes) {
  a.segment(segment);
  a.org(0);
  for (let i = 0; i < bytes.length; i += 0x4000) a.byte(Array.from(bytes.subarray(i, i + 0x4000)));
}

const chrBytes = name => {
  const f = [...chrfiles, ...sprchrfiles].find(f => f.path.split(/[\\/]/).pop() === name + ".chr");
  if (!f) throw new Error("chr/" + name + ".chr is missing, run `js65 build` once to extract it from the base rom");
  return f.bytes;
};

// 32 bit FNV-1a
function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

// The area types that have a TILESET_ segment above
const TILESET_AREAS = ["water", "ground", "underground", "castle"];
const defaults = parseProjectSettings(settingsFile.text, playerAnimationDefaultsFile.text);
const settings = applySettingsOverrides(defaults, userSettingsText(userSettingsFiles));
const ctx = ldtkBuildContext(JSON.stringify(settings));
// Checked here too: this project runs first and would otherwise rewrite the .ldtk from a bad list
if (ctx.areas.join() !== TILESET_AREAS.join()) {
  throw new Error(`project_settings.json area_types must be ${TILESET_AREAS.join(", ")}: ` +
    "each one needs a tileset segment in src/gen/ldtk_tools.s");
}
const chr = [...["common", ...ctx.areas].map(name => "bg_" + name), "sprites_misc", "sprites_enemies", "sprites_castle"]
  .map(name => Array.from(chrBytes(name)));
const code = [landformsource, chrtoolssource, ldtkgensource].map(f => f.text.replace(/\r/g, ""));
const hash = hashText(JSON.stringify([ctx, chr, code]));

const tilesets = ldtkTilesets(ctx);
const upToDate = stampfiles.some(f => f.text.trim() === hash) &&
  [...tilesets.map(t => t.name), "objects"].every(name => tilesetfiles.some(f => f.path.endsWith("gen_" + name + ".png")));

// js65 leaves the output file of an empty segment untouched
const project = JSON.parse(ldtkfile.text);
if (!upToDate) ldtkApplyGenerated(project, ctx);
if (ldtkApplyLevelPalettes(project, ctx) || !upToDate) {
  emitBytes("LDTK_PROJECT", new TextEncoder().encode(ldtkSerialize(project)));
}
if (!upToDate) {
  for (const t of tilesets) {
    const image = ldtkRenderTileset(png, ctx, t.area, t.variant, chrBytes("bg_common"), chrBytes("bg_" + t.area));
    emitBytes("TILESET_" + t.name.toUpperCase(), image);
  }
  emitBytes("TILESET_OBJECTS", ldtkRenderObjects(png, ctx,
    { misc: chrBytes("sprites_misc"), enemies: chrBytes("sprites_enemies"), castle: chrBytes("sprites_castle") }));
  emitBytes("STAMP", new TextEncoder().encode(hash + "\n"));
}
.jsend
