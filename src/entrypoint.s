
; Single entrypoint that includes files to make building this easier


.macpack longbranch
.macpack generic
.macpack common

.linecont on
.feature force_range


.include "options.s"
.include "segments.s"


.include "inc/nes2header.inc"

;--------------------------------
; NES2.0 header

.if MAPPER_MMC5
nes2mapper 5 ; mmc5
.elseif MAPPER_MMC3
nes2mapper 4 ; mmc3
.endif
nes2prg $20000
nes2chr $10000
nes2bram $2000
nes2mirror 'V'
nes2tv 'N'
nes2end



_COMMON_DEFINE_SEGMENTS = 1
.include "inc/common.inc"

.include "inc/charmap.inc"
.include "inc/constants.inc"
.include "inc/vram.inc"
.include "hud.s"
.include "memory.s"

.if MAPPER_MMC5
.include "mmc5.s"
.endif
.if MAPPER_MMC3
.include "mmc3.s"
.endif

.include "metasprite_engine.s"
.include "metasprite.s"

.include "common.s"
.include "collision.s"
.include "level_common.s"
.if LEVEL_FORMAT_LDTK
.include "level_ldtk.s"
.else
.include "level_vanilla.s"
.endif
.include "reset.s"
.include "game.s"

.include "player.s"
.include "object.s"
.include "screen_render.s"
.include "sprite_render.s"


.include "music_drivers/audio.s"


; .segment "FIXED"

; FarcallTableLo:
; .repeat ::_FARCALL_COUNT, I
;   .byte .ident(.sprintf("_LEFT_%d_LO", I))
; .endrepeat
; FarcallTableHi:
; .repeat ::_FARCALL_COUNT, I
;   .byte .ident(.sprintf("METASPRITE_LEFT_%d_LO", I))
; .endrepeat
; FarcallTableBank:
; .repeat ::_FARCALL_COUNT, I
;   .byte .ident(.sprintf("METASPRITE_LEFT_%d_LO", I))
; .endrepeat

.segment "CHR"

; Water = 0
; Ground = 1
; UnderGround = 2
; Castle = 3

.incbin "chr/bg_common.chr"
.incbin "chr/bg_water.chr"
.incbin "chr/bg_common.chr"
.incbin "chr/bg_ground.chr"
.incbin "chr/bg_common.chr"
.incbin "chr/bg_underground.chr"
.incbin "chr/bg_common.chr"
.incbin "chr/bg_castle.chr"

.incbin "chr/sprites_misc.chr"

; 1kb pages: CHR_SPR_ENEMY, CHR_SPR_ENEMY+1, CHR_SPR_EXTRA
.incbin "chr/sprites_enemies.chr"
; 1kb page: CHR_SPR_MOUSE
.incbin "chr/sprites_mouse.chr"

.incbin "chr/sprites_castle.chr"

; Mario's sheets followed by Luigi's sheets in the same order.
.macro PlayerChrSheet path
  .local Start
Start:
  .incbin path
  .assert * - Start = $1000, error, "Player CHR sheets must be 4 KB"
.endmacro

PlayerChrSheet "chr/sprites_mario.chr"
PlayerChrSheet "chr/sprites_mario_extra.chr"
PlayerChrSheet "chr/sprites_luigi.chr"
PlayerChrSheet "chr/sprites_luigi_extra.chr"

.pushseg
.segment "TITLE"
TitleScreenData:
.incbin "chr/raw/titlescreen.bin"
.byte $00 ; add terminator byte in case the data editor didn't
.popseg

.segment "ENEMY_CHR_REPORT" :mem 0 :size $100000 :off 0 :out "build/enemy_chr_report.txt"
.jsinput enemyChrEnemiesFile, "chr/sprites_enemies.chr"
.jsinput enemyChrCastleFile, "chr/sprites_castle.chr"
.jsinput enemyChrLevelFile, "src/level_vanilla.s"
.jsinput enemyChrLevelCommonFile, "src/level_common.s"
.jsinput enemyChrCommonFile, "src/common.s"
.jsinput enemyChrPlayerFile, "src/player.s"
.jsinput enemyChrCollisionFile, "src/collision.s"
.jsinput enemyChrLdtkFiles, "levels/project.ldt?"
.jsinclude "src/gen/vanilla_decode.js"
.jsinclude "src/gen/enemy_chr.js"
.jsinclude "src/project_settings.js"
.jsbegin
enemyChrBuildReport(a, settingsValues, settingsDerived, {
  enemies: enemyChrEnemiesFile.bytes, castle: enemyChrCastleFile.bytes,
  level: enemyChrLevelFile.text, levelCommon: enemyChrLevelCommonFile.text, common: enemyChrCommonFile.text,
  player: enemyChrPlayerFile.text, collision: enemyChrCollisionFile.text, ldtk: enemyChrLdtkFiles[0]?.text,
});
.jsend
