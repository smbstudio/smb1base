; Declarations can't be inside the include guard
.jsinput objectsFile, "objects/objects.json"

.ifndef __CONSTANTS_INC
__CONSTANTS_INC = 1

;-------------------------------------------------------------------------------------
;DEFINES

;NES specific hardware defines

PPUCTRL               = $2000
PPUMASK               = $2001
PPUSTATUS             = $2002
OAMADDR               = $2003
OAMDATA               = $2004
PPUSCROLL             = $2005
PPUADDR               = $2006
PPUDATA               = $2007

SND_REGISTER          = $4000
SND_SQUARE1_REG       = $4000
SND_SQUARE2_REG       = $4004
SND_TRIANGLE_REG      = $4008
SND_NOISE_REG         = $400c
SND_DELTA_REG         = $4010
SND_MASTERCTRL_REG    = $4015

OAM                   = $02
OAM_DMA               = $4014
JOYPAD_PORT           = $4016
JOYPAD_PORT1          = $4016
JOYPAD_PORT2          = $4017
APU_FRAMECOUNTER      = $4017

OAM_FLIP_V            = %10000000
OAM_FLIP_H            = %01000000
OAM_BACKGROUND_PRIORTY= %00100000
OAM_PALLETE_0         = %00000000
OAM_PALLETE_1         = %00000001
OAM_PALLETE_2         = %00000010
OAM_PALLETE_3         = %00000011

;-------------------------------------------------------------------------------------
;CONSTANTS

;sound effects constants
Sfx_SmallJump         = %10000000
Sfx_Flagpole          = %01000000
Sfx_Fireball          = %00100000
Sfx_PipeDown_Injury   = %00010000
Sfx_EnemySmack        = %00001000
Sfx_EnemyStomp        = %00000100
Sfx_Bump              = %00000010
Sfx_BigJump           = %00000001

Sfx_BowserFall        = %10000000
Sfx_ExtraLife         = %01000000
Sfx_PowerUpGrab       = %00100000
Sfx_TimerTick         = %00010000
Sfx_Blast             = %00001000
Sfx_GrowVine          = %00000100
Sfx_GrowPowerUp       = %00000010
Sfx_CoinGrab          = %00000001

Sfx_Skid              = %10000000
Sfx_Wind              = %00000100
Sfx_BowserFlame       = %00000010
Sfx_BrickShatter      = %00000001

;music constants
Silence               = %10000000

StarPowerMusic        = %01000000
PipeIntroMusic        = %00100000
CloudMusic            = %00010000
CastleMusic           = %00001000
UndergroundMusic      = %00000100
WaterMusic            = %00000010
GroundMusic           = %00000001

TimeRunningOutMusic   = %01000000
EndOfLevelMusic       = %00100000
AltGameOverMusic      = %00010000
EndOfCastleMusic      = %00001000
VictoryMusic          = %00000100
GameOverMusic         = %00000010
DeathMusic            = %00000001

; Enemy object ids are defined in objects/objects.json
.jsbegin
const objects = JSON.parse(objectsFile.text).objects;
if (!Array.isArray(objects)) throw new Error("objects.json \"objects\" must be an array of entries");
const names = new Set();
const ids = new Set();
objects.forEach((object, index) => {
  const fail = message => {
    const what = typeof object?.name === "string" ? ` (${object.name})` : "";
    throw new Error(`objects.json object ${index + 1}${what}: ${message}`);
  };
  if (object === null || typeof object !== "object" || Array.isArray(object)) fail("expected an object");
  if (!Number.isInteger(object.id) || object.id < 0 || object.id > 255) fail("id must be an integer in 0-255");
  if (ids.has(object.id)) fail("duplicate id");
  ids.add(object.id);
  if (object.aliases !== undefined && !Array.isArray(object.aliases)) fail("aliases must be an array");
  for (const name of [object.name, ...(object.aliases ?? [])]) {
    if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail("names must be identifier strings");
    if (names.has(name)) fail(`duplicate name ${name}`);
    names.add(name);
    a.assign(name, object.id);
  }
  // The frames are checked against the metasprites in src/metasprite.s
  if (!Array.isArray(object.frames)) fail("frames must be an array of metasprite names");
});
.jsend
; powerup constants
PowerMushroom = $00
FireFlower    = $01
PowerStar     = $02
OneupMushroom = $03

; CHR rom tile constants. PPU address to be specific

CHR_BG_WATER = $00
CHR_BG_GROUND = CHR_BG_WATER + $04
CHR_BG_UNDERGROUND = CHR_BG_GROUND + $04
CHR_BG_CASTLE = CHR_BG_UNDERGROUND + $04
CHR_BIGMARIO = CHR_BG_CASTLE + $04
CHR_MARIOACTION = CHR_BIGMARIO + $01
CHR_SMALLMARIO = CHR_MARIOACTION + $01
CHR_SMALLFIRE = CHR_SMALLMARIO + $01
CHR_MISC = CHR_SMALLFIRE + $01
CHR_SPR_ENEMY = CHR_MISC + $01       ; 2 pages
CHR_SPR_EXTRA = CHR_SPR_ENEMY + $02  ; MMC5 maps it to SPRITE_BANK_4
CHR_SPR_MOUSE = CHR_SPR_EXTRA + $01
CHR_SPR_CASTLE = CHR_SPR_MOUSE + $01 ; 2 pages
CHR_SPR_CASTLE_END = CHR_SPR_CASTLE + $02 ; replaces CHR_SPR_CASTLE+1 after bowser dies

; Swap the castle's second enemy page from bowser to toad/peach/lakitu.
.macro SwapCastleEndCHR
.local Skip
  lda EnemyChrBank+1
  cmp #CHR_SPR_CASTLE+1
  bne Skip
    lda #CHR_SPR_CASTLE_END
    sta EnemyChrBank+1
    inc ReloadCHRBank
Skip:
.endmacro

; Metatile constants
.global BUSH_LEFT_METATILE
.global BUSH_MIDDLE_METATILE
.global BUSH_RIGHT_METATILE
.global BUSH_TOPLEFT_METATILE
.global BUSH_TOPMIDDLE_METATILE

.global MOUNTAIN_MIDLEFT_METATILE
.global MOUNTAIN_MIDMID_METATILE
.global MOUNTAIN_MIDTOP_METATILE
.global MOUNTAIN_MIDRIGHT_METATILE
.global MOUNTAIN_BOTRIGHT_METATILE
.global MOUNTAIN_BOTMID_METATILE
.global MOUNTAIN_TOPRIGHT_METATILE

.global CRACKED_BRICK_NONSOLID
.global CLOUD_METATILE
.global CRACKED_BRICK_METATILE
.global CRACKED_BRICK_METATILE2
.global BRIDGE_METATILE

MUSHROOM_BOX_METATILE   = $c0
FIREFLOWER_BOX_METATILE = $c1

.enum
  VramSrcQueue
  WaterPaletteDataOffset
  GroundPaletteDataOffset
  UndergroundPaletteDataOffset
  CastlePaletteDataOffset
  VramSrcUnused1
  VramSrcColumn
  VramSrcUnused2
  BowserPaletteDataOffset
  DaySnowPaletteDataOffset
  NightSnowPaletteDataOffset
  MushroomPaletteDataOffset
  MarioThanksMessageOffset
  LuigiThanksMessageOffset
  MushroomRetainerSavedOffset
  PrincessSaved1Offset
  PrincessSaved2Offset
  WorldSelectMessage1Offset
  WorldSelectMessage2Offset
  TitleScreenDataOffset
.endenum

.enum
  World1
  World2
  World3
  World4
  World5
  World6
  World7
  World8
.endenum

.enum
  Level1
  Level2
  Level3
  Level4
.endenum

.enum
  MODE_TITLESCREEN
  MODE_GAMEPLAY
  MODE_VICTORY
  MODE_GAMEOVER
.endenum


WarmBootOffset        = <DisplayDigits
ColdBootOffset        = <WarmBootValidation


A_Button              = %10000000
B_Button              = %01000000
Select_Button         = %00100000
Start_Button          = %00010000
Up_Dir                = %00001000
Down_Dir              = %00000100
Left_Dir              = %00000010
Right_Dir             = %00000001

.endif ;__CONSTANTS_INC
