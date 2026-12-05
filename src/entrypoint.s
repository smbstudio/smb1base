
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

; holding space for CHR_SPR_EXTRA if you intended to increase the number of mario animations 
.res $400
; 1kb page: CHR_SPR_MOUSE
.incbin "chr/sprites_mouse.chr"

; CHR_ENEMY_PAGE_COUNT pages from CHR_ENEMY_PAGE_FIRST, packed from the enemy sheet
.jsinclude "src/gen/enemy_chr.js"
.jsinclude "src/project_settings.js"
.jsbegin
// output the raw CHR bytes for the packed enemies
enemyChrEmitPages(a, settingsDerived.enemyChr);
.jsend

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

.assert * = (CHR_BIGMARIO + 2 * LUIGI_BANK_OFFSET) * $400, error, "The CHR_* page constants do not match the CHR segment"
CHR_ENEMY_PAGES_AVAILABLE = $10000 / $400 - CHR_ENEMY_PAGE_FIRST - 2 * LUIGI_BANK_OFFSET
.assert CHR_ENEMY_PAGE_COUNT <= CHR_ENEMY_PAGES_AVAILABLE, error, .sprintf( \
  "The enemy CHR needs %d pages but only %d fit in the CHR segment (src/segments.s)", \
  CHR_ENEMY_PAGE_COUNT, CHR_ENEMY_PAGES_AVAILABLE)

.pushseg
.segment "TITLE"
TitleScreenData:
.incbin "chr/raw/titlescreen.bin"
.byte $00 ; add terminator byte in case the data editor didn't
.popseg

.segment "ENEMY_CHR_REPORT" :mem 0 :size $100000 :off 0 :out "build/enemy_chr_report.txt"
.jsbegin
enemyChrEmitReport(a, settingsDerived.enemyChr);
.jsend
