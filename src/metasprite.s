
.segment "METASPRITE"

.jsinclude "src/project_settings.js"
.jsbegin
emitMetasprites(a, defines, settingsDerived);
.jsend

; Extra sprite tiles that aren't using metasprites

; These aren't actually sprite tiles, they are the replacement tile for
; the rope when using a balance platform
BALANCE_PLATFORM_ROPE_1 = $7d
BALANCE_PLATFORM_ROPE_2 = $7e

; Brick chunks have a really custom movement and making them a metasprite
; wasn't worth the trouble for now.
BRICK_CHUNK_TILE = MetaspriteVramOffset($16, SPRITE_BANK_1)

; Used by the "small platform" which is the elevator platforms
; PLATFORM_GIRDER = $5b
PLATFORM_GIRDER = MetaspriteVramOffset($1a, SPRITE_BANK_1)

; The vine art (MISC_VINE_1/2) is in fixed enemy slots so these work in every area
VINE_TILE_1 = MetaspriteVramOffset(ENEMY_CHR_VINE_SLOT_1 * 2, SPRITE_BANK_2)
VINE_TILE_2 = MetaspriteVramOffset(ENEMY_CHR_VINE_SLOT_2 * 2, SPRITE_BANK_2)

; Used when drawing firebars (not when shooting fireballs which are metasprites)
FIREBALL_TILE1 = MetaspriteVramOffset($3c, SPRITE_BANK_0)
FIREBALL_TILE2 = MetaspriteVramOffset($3e, SPRITE_BANK_0)

PlayerBankTableReal: settings_bytes PLAYER_BANK_COUNT, "PLAYER_BANK_%d"
PlayerBankTable = PlayerBankTableReal - PLAYER_BANK_FIRST
.repeat PLAYER_BANK_COUNT, I
  PlayerBankCheck .set .ident(.sprintf("PLAYER_BANK_%d", I))
  .if .ident(.sprintf("PLAYER_BANK_USED_%d", I))
    .assert PlayerBankCheck >= CHR_BIGMARIO .and PlayerBankCheck < CHR_BIGMARIO + LUIGI_BANK_OFFSET, error, \
      .sprintf("player.animation: metasprite %d must use a player CHR page", PLAYER_BANK_FIRST + I)
  .endif
.endrepeat
