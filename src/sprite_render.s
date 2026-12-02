
.segment "OBJECT"

;-------------------------------------------------------------------------------------
;$00 - offset to vine Y coordinate adder
;$02 - offset to sprite data

.proc DrawVine
  sty R0                     ;save offset here
  lda Enemy_Rel_YPos         ;get relative vertical coordinate
  clc
  adc VineYPosAdder,y        ;add value using offset in Y to get value
  ldx Vine_ObjOffset,y        ;get offset to vine
  ReserveSpr 6
  sty R2                    ;store sprite data offset here
  ; jsr SixSpriteStacker       ;stack six sprites on top of each other vertically
  ; inlined 
  
.repeat 6, I
  sta Sprite_Data + (I*4),y ;store X or Y coordinate into OAM data
.if I <> 5
  clc
  adc #$08           ;add eight pixels
.endif
.endrepeat

  lda Enemy_Rel_XPos         ;get relative horizontal coordinate
  sta Sprite_X_Position,y    ;store in first, third and fifth sprites
  sta Sprite_X_Position+8,y
  sta Sprite_X_Position+16,y
  clc
  adc #$06                   ;add six pixels to second, fourth and sixth sprites
  sta Sprite_X_Position+4,y  ;to give characteristic staggered vine shape to
  sta Sprite_X_Position+12,y ;our vertical stack of sprites
  sta Sprite_X_Position+20,y
  lda #%00100001             ;set bg priority and palette attribute bits
  sta Sprite_Attributes,y    ;set in first, third and fifth sprites
  sta Sprite_Attributes+8,y
  sta Sprite_Attributes+16,y
  ora #%01000000             ;additionally, set horizontal flip bit
  sta Sprite_Attributes+4,y  ;for second, fourth and sixth sprites
  sta Sprite_Attributes+12,y
  sta Sprite_Attributes+20,y
  ldx #$05                   ;set tiles for six sprites
VineTL:
  lda #VINE_TILE_2           ;set tile number for sprite
  sta Sprite_Tilenumber,y
  iny                        ;move offset to next sprite data
  iny
  iny
  iny
  dex                        ;move onto next sprite
  bpl VineTL                 ;loop until all sprites are done
UpdateOAMPosition
  ldy R2                     ;get original offset
  lda R0                     ;get offset to vine adding data
  bne :+                ;if offset not zero, skip this part
    lda #VINE_TILE_1
    sta Sprite_Tilenumber,y    ;set other tile number for top of vine
  :
  ldx #$00                   ;start with the first sprite again
ChkFTop:
    lda Vine_Start_Y_Position   ;get original starting vertical coordinate
    sec
    sbc Sprite_Y_Position,y    ;subtract top-most sprite's Y coordinate
    cmp #$64                   ;if two coordinates are less than 100/$64 pixels
    bcc :+                ;apart, skip this to leave sprite alone
      lda #$f8
      sta Sprite_Y_Position,y    ;otherwise move sprite offscreen
  :
    HudShiftOamY                 ;the check above needs world Y, so shift afterwards
    iny                        ;move offset to next OAM data
    iny
    iny
    iny
    inx                        ;move onto next sprite
    cpx #$06                   ;do this until all sprites are checked
    bne ChkFTop
  ldy R0                     ;return offset set earlier
  rts

VineYPosAdder:
  .byte $00, $30

.endproc

.proc SprObjectOffscrChk
  ldx ObjectOffset          ;get enemy buffer offset
  lda Enemy_OffscreenBits   ;check offscreen information
  asl
  bcc SprObjectOffscrChkExit
    lda Enemy_ID,x
    cmp #Podoboo              ;check enemy identifier for podoboo
    beq SprObjectOffscrChkExit                  ;skip this part if found, we do not want to erase podoboo!
      lda Enemy_Y_HighPos,x     ;check high byte of vertical position
      cmp #$02                  ;if not yet past the bottom of the screen, branch
      bne SprObjectOffscrChkExit
        jmp EraseEnemyObject      ;what it says
SprObjectOffscrChkExit:
  rts
.endproc

.proc DrawHammer
  lda #0
  sta Misc_SprAttrib,x
  lda #1
  sta Enemy_MovingDir + (Misc_SprAttrib - Enemy_SprAttrib),x
  ldy #METASPRITE_HAMMER_FRAME_1
  lda TimerControl
  bne ForceHPose
    lda Misc_State,x            ;otherwise get hammer's state
    and #%01111111              ;mask out d7
    cmp #$01                    ;check to see if set to 1 yet
    beq GetHPose                ;if so, branch
ForceHPose:
    lda #0
    beq RenderH                 ;do unconditional branch to rendering part
GetHPose:
    lda FrameCounter            ;get frame counter
    lsr                         ;move d3-d2 to d1-d0
    lsr
    and #%00000011              ;mask out all but d1-d0 (changes every four frames)
RenderH:
  sta R2
  ; if bit 0 is set, then use the horizontal hammer sprite
  lsr
  bcc CheckForVerticalFlip
    ldy #METASPRITE_HAMMER_FRAME_2
CheckForVerticalFlip:
  lsr
  bcc WriteMetasprite
    ; if bit 1 is also set, then apply vertical flip too
    ; but if only bit 2 is set, apply the horizontal flag
    lda R2
    lsr
    bcs :+
      lda Misc_SprAttrib,x
      ora #OAM_FLIP_H
      sta Misc_SprAttrib,x
    :
    lda Misc_SprAttrib,x
    ora #OAM_FLIP_V
    sta Misc_SprAttrib,x

    ; and use the sprite that faces the other way
    lda #2
    sta Enemy_MovingDir + (Misc_State - Enemy_State),x
WriteMetasprite:
  tya
  sta MiscMetasprite,x
  rts
.endproc

;-------------------------------------------------------------------------------------

DrawLargePlatform:
  ldx ObjectOffset            ;get enemy object buffer offset
  ldy AreaType
  cpy #$03                    ;check for castle-type level
  beq ShrinkPlatform
    ldy SecondaryHardMode       ;check for secondary hard mode flag set
    bne ShrinkPlatform          ;branch if its hardmode
      ldy #STATE_LARGE_PLATFORM_GIRDER_LARGE
      lda CloudTypeOverride
      beq ProcessTiles      ;if cloud level override flag not set, use
        ldy #STATE_LARGE_PLATFORM_CLOUD_LARGE
        jmp ProcessTiles
ShrinkPlatform:
  ldy #STATE_LARGE_PLATFORM_GIRDER_SMALL
  lda CloudTypeOverride
  beq ProcessTiles      ;if cloud level override flag not set, use
    ldy #STATE_LARGE_PLATFORM_CLOUD_SMALL
ProcessTiles:
  ; Alternate frames every frame for sprite shuffling
  lda #0
  jmp SetAnimatedStateFrame

;-------------------------------------------------------------------------------------

.proc JCoinGfxHandler
  lda Misc_State,x            ;get state of misc object
  cmp #$02                    ;if 2 or greater, 
  bcs DrawFloateyNumber_Coin  ;branch to draw floatey number
    lda FrameCounter            ;get frame counter
    lsr                         ;divide by 2 to alter every other frame
    and #%00000011              ;mask out d2-d1
    tay                         ;use as graphical offset
    lda JumpingCoinTiles,y      ;load tile number
    sta MiscMetasprite,x
    rts                         ;leave

DrawFloateyNumber_Coin:
  lda #0
  sta Misc_SprAttrib,x
  lda FrameCounter          ;get frame counter
  lsr                       ;divide by 2
  bcs @NotRsNum             ;branch if d0 not set to raise number every other frame
    dec Misc_Y_Position,x     ;otherwise, decrement vertical coordinate
@NotRsNum:
  lda #METASPRITE_NUMBER_200
  sta MiscMetasprite,x
  ; Force the number metasprite to always face the correct direction
  lda #1
  sta Enemy_MovingDir+12,x
  rts

JumpingCoinTiles:
  .byte METASPRITE_COIN_FRAME_1, METASPRITE_COIN_FRAME_2
  .byte METASPRITE_COIN_FRAME_3, METASPRITE_COIN_FRAME_4

.endproc
;-------------------------------------------------------------------------------------
;$00-$01 - used to hold tiles for drawing the power-up, $00 also used to hold power-up type
;$02 - used to hold bottom row Y position
;$03 - used to hold flip control (not used here)
;$04 - used to hold sprite attributes
;$05 - used to hold X position
;$07 - counter

.proc DrawPowerUp
  ldx ObjectOffset
  ldy PowerUpType,x            ;get power-up type
  beq SkipPaletteCycle       ; Don't cycle the palettes for mushroom and 1-up
  cpy #3
  beq SkipPaletteCycle
    lda FrameCounter           ;get frame counter
    lsr                        ;divide by 2 to change colors every two frames
    and #%00000011             ;mask out all but d1 and d0 (previously d2 and d1)
    sta R2
    lda Enemy_SprAttrib,x      ;add background priority bit if any set
    and #%11100000
    ora R2
    sta Enemy_SprAttrib,x
SkipPaletteCycle:
  lda PowerUpStates,y
  tay
  jsr SetStateFrame
  jmp SprObjectOffscrChk

PowerUpStates:
  .byte STATE_POWERUP_MUSHROOM
  .byte STATE_POWERUP_FIRE_FLOWER
  .byte STATE_POWERUP_STAR
  .byte STATE_POWERUP_ONE_UP
.endproc

.proc EnemyGraphicsEngine
  jsr RunEngine
  jmp SprObjectOffscrChk

RunEngine:
  lda Enemy_ID,x
  jsr JumpEngine
  ; Noop for objects without a draw method
  settings_jump_table OBJECT_ID_COUNT, "OBJ_%d_DRAW"
.endproc

Noop:
  ; debug me! this shouldn't be hit!
  brk
  nop
  rts

; The metasprites each object draws its states with, see deriveObjectFrames in src/project_settings.js
ObjectFrameStart: settings_bytes OBJECT_ID_COUNT, "OBJ_%d_FRAME_START"
ObjectFrames: settings_bytes OBJ_FRAME_COUNT, "OBJ_FRAME_%d"
ObjectAnimMask: settings_bytes OBJ_FRAME_COUNT, "OBJ_FRAME_ANIM_MASK_%d"
ObjectFrameFlip: settings_bytes OBJ_FRAME_COUNT, "OBJ_FRAME_FLIP_%d"
ObjectFrameAttr: settings_bytes OBJ_FRAME_COUNT, "OBJ_FRAME_ATTR_%d"

;-------------------------------------------------------------------------------------
; Draw methods pick a state (a STATE_* constant from the draw method's states in project_settings.json),
; and the object's settings decide which metasprites that state shows.

; Y = STATE_* constant. Sets the state's first frame as the object's metasprite.
; Keeps X, clobbers A and Y
.proc SetStateFrame
  lda #1
  FALLTHROUGH SetAnimatedStateFrame
.endproc

; Y = STATE_* constant of an animated state, A = 0 to animate or non zero to hold the first frame
; (timers stopped, defeated...). Sets the first frame, or the second for the half of the object's animation
; cycle where its FrameCounter bit is clear. Keeps X, returns the ObjectFrames index of the frame in Y
.proc SetAnimatedStateFrame
  pha
  tya
  ldy Enemy_ID,x
  clc
  adc ObjectFrameStart,y
  tay
  pla
  bne Write
    lda FrameCounter
    and ObjectAnimMask,y
    bne Write
      iny
Write:
  lda ObjectFrames,y
  sta EnemyMetasprite,x
  rts
.endproc

; Bits a draw hook returns in A for DrawEnemyWith
DRAW_ALT    = %00000001 ; show the alt slot instead of move
DRAW_HOLD   = %00000010 ; keep the previous metasprite
DRAW_STILL  = %00000100 ; hold the first frame of the slot
DRAW_BEHIND = %00100000 ; OAM background priority
DRAW_FLIP   = %10000000 ; OAM vertical flip

; The draw method for ENEMY type objects. The slot comes from Enemy_State, or from the draw hook:
;   defeated - d5 set, or state >= $02 (knocked upside down) for objects with ATTR_STUN_DRAW.
;              Its second frame shows while waking up, or when killed with DRAW_ALT set (hammer bro mid-throw)
;   alt      - state $05 for hatching objects (spiny egg), or DRAW_ALT
;   shell    - low nibble $04 (stomped shell, squished goomba), or state >= $02 for objects with
;              ATTR_STUN_SHELL (a goomba squished in mid air falls in state $02, then lands in $03)
;   move     - otherwise
.proc DrawEnemy
  lda #0
  FALLTHROUGH DrawEnemyWith
.endproc
.proc DrawEnemyWith
  sta R0
  and #DRAW_BEHIND | DRAW_FLIP
  ora Enemy_SprAttrib,x
  sta Enemy_SprAttrib,x
  lda R0
  and #DRAW_HOLD
  beq :+
    rts
  :
  lda Enemy_State,x
  and #%00100000
  bne Defeated
  lda Enemy_State,x
  cmp #$05                  ;the egg state shows alt for hatching objects (spiny egg),
  bne :+                    ;move for the others
    ldy Enemy_ID,x
    lda ObjectFlags3,y
    and #OBJFLAG3_HATCH
    bne Alt
    beq Move
: and #%00001111
  cmp #$04
  beq Shell
  lda Enemy_State,x
  cmp #$02
  bcc Move
    ; The object's first frame holds the flags for the whole object
    ldy Enemy_ID,x
    lda ObjectFrameStart,y
    tay
    lda ObjectFrameAttr,y
    and #ATTR_STUN_SHELL
    bne Shell
    lda ObjectFrameAttr,y
    and #ATTR_STUN_DRAW
    bne Defeated
Move:
  ldy #STATE_ENEMY_MOVE
  lda R0
  and #DRAW_ALT
  beq Animate
Alt:
  ldy #STATE_ENEMY_ALT
  jmp Animate
Shell:
  ldy #STATE_ENEMY_SHELL
  jmp Revive
Defeated:
  ldy #STATE_ENEMY_DEFEATED
  lda R0
  and #DRAW_ALT
  beq Revive
    iny
    jmp Hold
Revive:
  ; Shells and upside down koopas only wiggle in the last frames before waking up
  lda EnemyIntervalTimer,x
  cmp #$05
  bcs Hold
Animate:
  ; d7 or d5 of the state, timers stopped or DRAW_STILL hold the first frame
  lda Enemy_State,x
  and #%10100000
  ora TimerControl
  bne Write
  lda R0
  and #DRAW_STILL
  jmp Write
Hold:
  lda #1
Write:
  jsr SetAnimatedStateFrame
  lda ObjectFrameFlip,y
  sta EnemyVerticalFlip,x
  lda ObjectFrameAttr,y
  and #ATTR_OAM_FLIP_V
  ora Enemy_SprAttrib,x
  sta Enemy_SprAttrib,x
  lda ObjectFrameAttr,y
  and #ATTR_FACING
  beq Exit
    sta Enemy_MovingDir,x
Exit:
  rts
.endproc

; Throwing (d3) shows alt. Jumping or stunned holds the first walking frame
.proc HammerBroDrawState
  lda Enemy_State,x
  beq Draw
  and #%00001000
  bne Throw
    lda #DRAW_STILL
    jmp DrawEnemyWith
Throw:
  lda #DRAW_ALT
Draw:
  jmp DrawEnemyWith
.endproc

; Alt is the push of a swim stroke
.proc BlooperDrawState
  lda EnemyIntervalTimer,x
  cmp #$05
  bcs Drift
  cmp #$01
  beq Drift
  lda Enemy_State,x
  and #%10100000
  ora TimerControl
  bne Drift
    lda #DRAW_ALT
    jmp DrawEnemyWith
Drift:
  lda #0
  jmp DrawEnemyWith
.endproc

; Alt while about to throw a spiny
.proc LakituDrawState
  lda FrenzyEnemyTimer
  cmp #$10
  lda #0
  bcs :+
    lda #DRAW_ALT
  :
  jmp DrawEnemyWith
.endproc

; Behind the background while leaving the cannon
.proc BulletBillDrawState
  lda EnemyFrameTimer,x
  beq :+
    lda #DRAW_BEHIND
  :
  jmp DrawEnemyWith
.endproc

; Upside down while falling or defeated
.proc PodobooDrawState
  lda Enemy_State,x
  and #%00100000
  bne Flip
  lda Enemy_Y_Speed,x
  bmi Up
Flip:
  lda #DRAW_FLIP
  jmp DrawEnemyWith
Up:
  lda #0
  jmp DrawEnemyWith
.endproc

; Always behind the background to look like it is inside the pipe. Keeps its metasprite while timers are
; stopped, or while it waits in the pipe
.proc PiranhaPlantDrawState
  lda TimerControl
  bne Hold
  lda PiranhaPlant_Y_Speed,x
  bmi Draw
  lda EnemyFrameTimer,x
  beq Draw
Hold:
  lda #DRAW_BEHIND | DRAW_HOLD
  jmp DrawEnemyWith
Draw:
  lda #DRAW_BEHIND
  jmp DrawEnemyWith
.endproc

; GreenKoopa            = $00
; BuzzyBeetle           = $02
; RedKoopa              = $03
; HammerBro             = $05
; Goomba                = $06
; Bloober               = $07
; BulletBill_FrenzyVar  = $08
; GreyCheepCheep        = $0a
; RedCheepCheep         = $0b
; Podoboo               = $0c
; PiranhaPlant          = $0d
; GreenParatroopaJump   = $0e
; RedParatroopa         = $0f
; GreenParatroopaFly    = $10
; Lakitu                = $11
; Spiny                 = $12
; FlyCheepCheepFrenzy   = $14
; FlyingCheepCheep      = $14  .word MoveFlyingCheepCheep

;-------------------------------------------------------------------------------------

.proc DrawBlock
  ldx ObjectOffset              ;get block object offset
  ldy #METASPRITE_MISC_BRICK_GROUND
  lda #3
  sta Block_SprAttrib,x
  lda AreaType
  cmp #1                        ;check for ground level type area
  beq CheckReplacement          ;if found, branch to next part
    ldy #METASPRITE_MISC_BRICK_OTHER
CheckReplacement:
  lda Block_Metatile,x          ;check replacement metatile
  cmp #$c4                      ;if not used block metatile, then
  bne DrawBlockExit                 ;branch ahead to use current graphics
    ldy #METASPRITE_MISC_BLOCK
    lda AreaType
    cmp #1
    beq DrawBlockExit
      lda #1
      sta Block_SprAttrib,x
DrawBlockExit:
  tya
  sta BlockMetasprite,x
  rts
.endproc

;-------------------------------------------------------------------------------------
;$00 - used to hold palette bits for attribute byte or relative X position

.proc DrawBrickChunks
  lda #$02                    ;set palette bits here
  sta R0 
;  lda #$75                   ;set tile number for ball (something residual, likely)
  ldy GameEngineSubroutine
  cpy #$05                    ;if end-of-level routine running,
  beq :+                      ;use palette and tile number assigned
    lda #$03                   ;otherwise set different palette bits
    sta R0 
    ;  lda #$84                   ;and set tile number for brick chunks
    lda #BRICK_CHUNK_TILE
:
  ; lazy way to keep the sprite tile here.
  pha
AllocSpr 4
  pla
  iny                        ;increment to start with tile bytes in OAM
  jsr DumpFourSpr            ;do sub to dump tile number into all four sprites
  lda FrameCounter           ;get frame counter
  asl
  asl
  asl                        ;move low nybble to high
  asl
  and #$c0                   ;get what was originally d3-d2 of low nybble
  ora R0                     ;add palette bits
  iny                        ;increment offset for attribute bytes
  jsr DumpFourSpr            ;do sub to dump attribute data into all four sprites
  dey
  dey                        ;decrement offset to Y coordinate
  lda Block_Rel_YPos         ;get first block object's relative vertical coordinate
  HudShiftSpriteY
  jsr DumpTwoSpr             ;do sub to dump current Y coordinate into two sprites
  lda Block_Rel_XPos         ;get first block object's relative horizontal coordinate
  sta Sprite_X_Position,y    ;save into X coordinate of first sprite
  lda Block_Orig_XPos,x      ;get original horizontal coordinate
  sec
  sbc ScreenLeft_X_Pos       ;subtract coordinate of left side from original coordinate
  sta R0                     ;store result as relative horizontal coordinate of original
  sec
  sbc Block_Rel_XPos         ;get difference of relative positions of original - current
  adc R0                     ;add original relative position to result
  adc #$06                   ;plus 6 pixels to position second brick chunk correctly
  sta Sprite_X_Position+4,y  ;save into X coordinate of second sprite
  lda Block_Rel_YPos+1       ;get second block object's relative vertical coordinate
  HudShiftSpriteY
  sta Sprite_Y_Position+8,y
  sta Sprite_Y_Position+12,y ;dump into Y coordinates of third and fourth sprites
  lda Block_Rel_XPos+1       ;get second block object's relative horizontal coordinate
  sta Sprite_X_Position+8,y  ;save into X coordinate of third sprite
  lda R0                     ;use original relative horizontal position
  sec
  sbc Block_Rel_XPos+1       ;get difference of relative positions of original - current
  adc R0                     ;add original relative position to result
  adc #$06                   ;plus 6 pixels to position fourth brick chunk correctly
  sta Sprite_X_Position+12,y ;save into X coordinate of fourth sprite
  lda Block_OffscreenBits    ;get offscreen bits for block object
  ; jsr ChkLeftCo              ;do sub to move left half of sprites offscreen if necessary
  and #%00001000                ;check to see if d3 in offscreen bits are set
  beq :+                    ;if not set, branch, otherwise move sprites offscreen
    lda #$f8                   ;move offscreen two OAMs
    sta Sprite_Y_Position,y    ;on the left side (or two rows of enemy on either side
    sta Sprite_Y_Position+8,y  ;if branched here from enemy graphics handler)
:
  lda Block_OffscreenBits    ;get offscreen bits again
  asl                        ;shift d7 into carry
  bcc :+                ;if d7 not set, branch to last part
    lda #$f8
    jsr DumpTwoSpr             ;otherwise move top sprites offscreen
:
  lda R0                     ;if relative position on left side of screen,
  bpl DrawBrickChunksExit                 ;go ahead and leave
  lda Sprite_X_Position,y    ;otherwise compare left-side X coordinate
  cmp Sprite_X_Position+4,y  ;to right-side X coordinate
  bcc DrawBrickChunksExit                 ;branch to leave if less
    lda #$f8                   ;otherwise move right half of sprites offscreen
    sta Sprite_Y_Position+4,y
    sta Sprite_Y_Position+12,y
DrawBrickChunksExit:
  rts                        ;leave
.endproc
;-------------------------------------------------------------------------------------

.proc DrawFireball
  lda FrameCounter         ;get frame counter
  lsr                      ;divide by four
  lsr
  pha                      ;save result to stack
    ;and #$01                 ;mask out all but last bit
    ; eor #FIREBALL_TILE1                 ;set either tile $64 or $65 as fireball tile
    ; sta Sprite_Tilenumber,y  ;thus tile changes every four frames
    lsr
    lda #METASPRITE_FIREBALL_FRAME_1
    bcc :+
      lda #METASPRITE_FIREBALL_FRAME_2
    :
    sta FireballMetasprite,x
  pla                      ;get from stack
  lsr                      ;divide by four again
  lsr
  lda #$02                 ;load value $02 to set palette in attrib byte
  bcc FireA                ;if last bit shifted out was not set, skip this
  ora #%11000000           ;otherwise flip both ways every eight frames
FireA:
  sta Fireball_SprAttrib,x  ;store attribute byte and leave
  rts
.endproc

.proc DrawSingleFireball
  lda FrameCounter         ;get frame counter
  lsr                      ;divide by four
  lsr
  pha                      ;save result to stack
    ;and #$01                 ;mask out all but last bit
    ; eor #FIREBALL_TILE1                 ;set either tile $64 or $65 as fireball tile
    ; sta Sprite_Tilenumber,y  ;thus tile changes every four frames
    lsr
    lda #FIREBALL_TILE1
    bcc :+
      lda #FIREBALL_TILE2
    :
    sta Sprite_Tilenumber,y
  pla                      ;get from stack
  lsr                      ;divide by four again
  lsr
  lda #$02                 ;load value $02 to set palette in attrib byte
  bcc FireA                ;if last bit shifted out was not set, skip this
  ora #%11000000           ;otherwise flip both ways every eight frames
FireA:
  sta Sprite_Attributes,y  ;store attribute byte and leave
  rts
.endproc

;-------------------------------------------------------------------------------------

DrawSmallPlatform:
      ;  ldy Enemy_SprDataOffset,x   ;get OAM data offset
    AllocSpr 6
       lda #PLATFORM_GIRDER        ;load tile number for small platforms
       iny                         ;increment offset for tile numbers
       jsr DumpSixSpr              ;dump tile number into all six sprites
       iny                         ;increment offset for attributes
       lda #$02                    ;load palette controls
       jsr DumpSixSpr              ;dump attributes into all six sprites
       dey                         ;decrement for original offset
       dey
       lda Enemy_Rel_XPos          ;get relative horizontal coordinate
       sta Sprite_X_Position,y
       sta Sprite_X_Position+12,y  ;dump as X coordinate into first and fourth sprites
       clc
       adc #$08                    ;add eight pixels
       sta Sprite_X_Position+4,y   ;dump into second and fifth sprites
       sta Sprite_X_Position+16,y
       clc
       adc #$08                    ;add eight more pixels
       sta Sprite_X_Position+8,y   ;dump into third and sixth sprites
       sta Sprite_X_Position+20,y
       lda Enemy_Y_Position,x      ;get vertical coordinate
       tax
       pha                         ;save to stack
       cpx #$20                    ;if vertical coordinate below status bar,
       bcs TopSP                   ;do not mess with it
       lda #$f8                    ;otherwise move first three sprites offscreen
TopSP: HudShiftSpriteY
       jsr DumpThreeSpr            ;dump vertical coordinate into Y coordinates
       pla                         ;pull from stack
       clc
       adc #$80                    ;add 128 pixels
       tax
       cpx #$20                    ;if below status bar (taking wrap into account)
       bcs BotSP                   ;then do not change altered coordinate
       lda #$f8                    ;otherwise move last three sprites offscreen
BotSP: HudShiftSpriteY
       sta Sprite_Y_Position+12,y  ;dump vertical coordinate + 128 pixels
       sta Sprite_Y_Position+16,y  ;into Y coordinates
       sta Sprite_Y_Position+20,y
       lda Enemy_OffscreenBits     ;get offscreen bits
       pha                         ;save to stack
       and #%00001000              ;check d3
       beq SOfs
       lda #$f8                    ;if d3 was set, move first and
       sta Sprite_Y_Position,y     ;fourth sprites offscreen
       sta Sprite_Y_Position+12,y
SOfs:  pla                         ;move out and back into stack
       pha
       and #%00000100              ;check d2
       beq SOfs2
       lda #$f8                    ;if d2 was set, move second and
       sta Sprite_Y_Position+4,y   ;fifth sprites offscreen
       sta Sprite_Y_Position+16,y
SOfs2: pla                         ;get from stack
       and #%00000010              ;check d1
       beq ExSPl
       lda #$f8                    ;if d1 was set, move third and
       sta Sprite_Y_Position+8,y   ;sixth sprites offscreen
       sta Sprite_Y_Position+20,y
ExSPl: ldx ObjectOffset            ;get enemy object offset and leave
       rts

;-------------------------------------------------------------------------------------
;$00-$01 - used to hold tile numbers ($01 addressed in draw floatey number part)
;$02 - used to hold Y coordinate for floatey number
;$03 - residual byte used for flip (but value set here affects nothing)
;$04 - attribute byte for floatey number
;$05 - used as X coordinate for floatey number


.proc FlagpoleGfxHandler
  ldy #STATE_FLAGPOLE_FLAG_FLAG
  jsr SetStateFrame

  lda FlagpoleCollisionYPos
  beq FlagpoleGfxHandlerExit
    ; there is no need to un-hardcode the floatey number as Mario can only interact 
    ; with one flagpole
    lda MiscMetasprite+5
    bne AlreadyInitializedScore
      ; Initialize the score position

      ldy FlagpoleScore
      lda FlagpoleScoreNumTiles,y
      sta MiscMetasprite+5
      lda #1
      sta Misc_Y_HighPos+5
      lda Enemy_X_Position,x
      clc
      adc #20 ; add 20px to align with vanilla
      sta Misc_X_Position+5
      lda Enemy_PageLoc,x
      adc #00
      sta Misc_PageLoc+5

  AlreadyInitializedScore:

    lda FlagpoleFNum_Y_Pos
    sta Misc_Y_Position+5
FlagpoleGfxHandlerExit:
  rts

FlagpoleScoreNumTiles:
  .byte METASPRITE_NUMBER_5000
  .byte METASPRITE_NUMBER_2000
  .byte METASPRITE_NUMBER_800
  .byte METASPRITE_NUMBER_400
  .byte METASPRITE_NUMBER_100
.endproc

;-------------------------------------------------------------------------------------

MoveSixSpritesOffscreen:
  lda #$f8                  ;set offscreen coordinate if jumping here

DumpSixSpr:
  sta Sprite_Data+20,y      ;dump A contents
  sta Sprite_Data+16,y      ;into third row sprites

DumpFourSpr:
  sta Sprite_Data+12,y      ;into second row sprites

DumpThreeSpr:
  sta Sprite_Data+8,y

DumpTwoSpr:
  sta Sprite_Data+4,y       ;and into first row sprites
  sta Sprite_Data,y

ExitDumpSpr:
  rts
