
.segment "METASPRITE"

PATTERN_TABLE_0 = $00
PATTERN_TABLE_1 = $01
.if MAPPER_MMC5
SPRITE_BANK_0 = $00 | PATTERN_TABLE_0
SPRITE_BANK_1 = $40 | PATTERN_TABLE_0
SPRITE_BANK_2 = $80 | PATTERN_TABLE_0
SPRITE_BANK_3 = $c0 | PATTERN_TABLE_0
SPRITE_BANK_4 = $00 | PATTERN_TABLE_1
SPRITE_BANK_5 = $40 | PATTERN_TABLE_1
SPRITE_BANK_6 = $80 | PATTERN_TABLE_1
SPRITE_BANK_7 = $c0 | PATTERN_TABLE_1
.else
SPRITE_BANK_0 = $00 | PATTERN_TABLE_1
SPRITE_BANK_1 = $40 | PATTERN_TABLE_1
SPRITE_BANK_2 = $80 | PATTERN_TABLE_1
SPRITE_BANK_3 = $c0 | PATTERN_TABLE_1
; MMC3 has no extra sprite window. This points into the BG pattern table, so it only works if the
; current BG CHR has the tiles there (only used by the optional mouse cursor)
SPRITE_BANK_5 = $80 | PATTERN_TABLE_0
.endif


MSPR_VERTICAL_FLIP = %10000000
MSPR_OFFSET_MASK = %00111111
.define MetaspriteOffset(b) 0+((b) & MSPR_OFFSET_MASK)

; Sprite attribute bits used in metasprite data (also set by "flip_h", "flip_v" and "force_palette" in
; project_settings.json). If NO_PALETTE is set, then the palette value from the object in the game will not be
; applied, and the palette bits in the metasprite are used instead.
SPR_FLIP_H = %01000000 << 8
SPR_FLIP_V = %10000000 << 8
SPR_NO_PALETTE = %00100000 << 8

; Combines a 6 bit tile number with a sprite window (SPRITE_BANK_N)
.define MetaspriteVramOffset(b, vram) (((b) & %00111111) | vram)

.proc DrawAllMetasprites

LoopCount = M0

  lda #24 - 1 ; size of the different object update list
  sta LoopCount
  lda SpriteShuffleOffset
  clc
  adc #19
  cmp #24
  bcc :+
    ; implicit carry set
    sbc #24
:
  sta SpriteShuffleOffset
  lda FrameCounter
  lsr
  lda SpriteShuffleOffset
  bcc ObjectLoopNegative

ObjectLoopPositive:
    clc
    adc #13
    cmp #24
    bcc :+
      ; implicit carry set
      sbc #24
    :
    ; skip index zero since we draw the player first always.
    beq NextLoop
      ; TODO check offscreenbits to make sure they are onscreen still
      tay
      ldx ObjectMetasprite,y
      beq NextLoop
      cpx #METASPRITES_COUNT ; todo remove this after fixing all bugs
      bcs NextLoop
        sta SpriteShuffleOffset
        jsr DrawMetasprite
        lda SpriteShuffleOffset
  NextLoop:
    dec LoopCount
    bpl ObjectLoopPositive
  jmp HandleFloateyNumbers

ObjectLoopNegative:
    sec
    sbc #13
    bcs :+
      ; implicit carry clear
      adc #24
    :
    ; skip index zero since we draw the player first always.
    beq NextLoop2
      ; TODO check offscreenbits to make sure they are onscreen still
      tay
      ldx ObjectMetasprite,y
      beq NextLoop2
      cpx #METASPRITES_COUNT ; todo remove this after fixing all bugs
      bcs NextLoop2
        sta SpriteShuffleOffset
        jsr DrawMetasprite
        lda SpriteShuffleOffset
  NextLoop2:
    dec LoopCount
    bpl ObjectLoopNegative

HandleFloateyNumbers:
  sta SpriteShuffleOffset

  ldx #7-1
FloateyNumberLoop:
    lda FloateyNum_Control,x     ;load control for floatey number
    beq Skip                     ;if zero, branch to leave
      phx
        jsr FloateyNumberRender
      plx
  Skip:
    dex
    bpl FloateyNumberLoop
  
  lda CurrentOAMOffset
  pha

    ; put the player in slot 0 always
    lda #0
    sta CurrentOAMOffset
    
    ; draw the player first so it doesn't ever flicker
    ; first clear out the sprites that are reserved for the player
    lda #$f8
    sta Sprite_Y_Position + 0
    sta Sprite_Y_Position + 4
    sta Sprite_Y_Position + 8
    sta Sprite_Y_Position + 12

.if ::MOUSE_DISPLAY_CURSOR
    sta Sprite_Y_Position + 16
    sta Sprite_Y_Position + 20
    lda mouse
    bmi connected
      ; not connected so draw the alternate sprite at the middle of the screen
      lda #256 / 2 - 8
      sta mouse + kMouseX
      lda #240 / 2 - 8
      sta mouse + kMouseY

      lda FrameCounter
      and #%00100000
      beq useothersprite ; switch between connected and not connected
        ldy #1
        bne loadmetasprite ;unconditional
      useothersprite:
        ldy #0
        beq loadmetasprite
connected:
    ldy MouseState
loadmetasprite:
    ldx MouseStateMetasprite,y
    lda MetaspriteTableLeftLo,x
    sta R0 ; Ptr
    lda MetaspriteTableLeftHi,x
    sta R1 ; Ptr
    lda #0
    sta R3 ; Atr
    lda mouse + kMouseX
    sta R4 ; Xlo
    lda #0
    sta R5 ; Xhi
    lda mouse + kMouseY
    sta R6 ; Ylo
    lda #1
    sta R7 ; Yhi
    jsr MetaspriteRenderLoop
.endif

    ldx ObjectMetasprite
    ; unless the player is currently flickering due to damage taken
    beq DoneDrawingPlayer
      ; Load the bank for the player if it changed
      lda PlayerBankTable,x
      ldy CurrentPlayer
      beq :+
        clc
        adc #LUIGI_BANK_OFFSET
      :
      cmp PlayerChrBank
      beq :+
        sta PlayerChrBank
        inc ReloadCHRBank
      :
      ldy #0
      jsr DrawMetasprite
  DoneDrawingPlayer:
    
  ; Clear sprites up to the offset
  ; Calculate CurrentOAMOffset / 4 * 3 and add that to the OAM clear to jump
  ; the middle of the clear routine based on how many we need to clear
  pla ; CurrentOAMOffset
  lsr 
  sta M0
  lsr 
  ; clc - always cleared
  adc M0
  ; clc - always cleared
  adc #<OAMClear
  sta M0
  lda #>OAMClear
  adc #0
  sta M1
  lda #$f8
  jmp (M0)

.if ::MOUSE_DISPLAY_CURSOR
MouseStateMetasprite:
  .byte METASPRITE_MOUSE_POINTER
  .byte METASPRITE_MOUSE_DISCONNECTED
  .byte METASPRITE_MOUSE_PINCH
.endif
.endproc

MoveAllSpritesOffscreen:
  ldy #0
  sty CurrentOAMOffset
  lda #$f8
OAMClear:
.repeat 64, I
    sta Sprite_Y_Position + I*4 ; write 248 into OAM data's Y coordinate
.endrepeat
  rts


.proc DrawMetasprite
Ptr = R0
; OrigOffset = R2
Atr = R3
Xlo = R4
Xhi = R5
Ylo = R6
Yhi = R7
LoopCount = M0
VFlip = M1
  
  lda PlayerFacingDir,y
  lsr
  bne FacingLeft
    lda MetaspriteTableRightLo,x
    sta Ptr
    lda MetaspriteTableRightHi,x
    sta Ptr+1
    bne DrawSprite ; unconditional
  FacingLeft:
    lda MetaspriteTableLeftLo,x
    sta Ptr
    lda MetaspriteTableLeftHi,x
    sta Ptr+1
DrawSprite:

  ; sty OrigOffset

  lda SprObject_X_Position,y
  sec
  sbc ScreenLeft_X_Pos
  sta Xlo
  lda SprObject_PageLoc,y
  sbc ScreenLeft_PageLoc
  sta Xhi
  lda SprObject_Y_HighPos,y
  sta Yhi
  
  lda #0
  sta VFlip
  cpy #7
  bcs SkipVerticalFlipCheck
    lda ObjectVerticalFlip,y
    bpl NoVFlip
      ; Object has a vertical flip attribute set
      sta VFlip
  NoVFlip:
      ; Object has an added Y offset
      ; The negative flag is bit 5 in our number, so sign extend the value
      and #%00111111
      cmp #%00100000
      bcc PositiveYOffset
        ; subtracting a small negative offset here
        ora #%11000000
        clc
        adc SprObject_Y_Position,y
        ; adding a negative number means if carry is clear, then "wrapped"
        bcs SetYOffset
          dec Yhi
          bcc SetYOffset ; unconditional
    PositiveYOffset:
      adc SprObject_Y_Position,y
      bcc SetYOffset
        ; If the carry is set, then we need to inc Yhi ... TODO
        ; this probably doesn't handle underflow properly?
        inc Yhi
        bcs SetYOffset ; unconditional
SkipVerticalFlipCheck:
    lda SprObject_Y_Position,y
SetYOffset:
  HudShiftMetaspriteY Yhi
  sta Ylo

  lda VFlip
  beq DontSetFlipBit
    lda #OAM_FLIP_V
    .byte $2c ; masks the next lda #0
DontSetFlipBit:
    lda #0
  ora SprObject_SprAttrib,y
  sta Atr

  jsr MetaspriteRenderLoop


  lda VFlip
  beq DontShiftPositions
    ldy #0
    lda (Ptr),y
    cmp #8 + 1
    bcc DontShiftPositions
    cmp #12
    beq Flip3
      ; otherwise flip all 4 sprites
      lda Sprite_Tilenumber-4,x     ;with first or second row tiles
      pha                         ;and save tiles to the stack
        lda Sprite_Tilenumber-8,x
        pha
          lda Sprite_Tilenumber-12,x  ;exchange third row tiles
          sta Sprite_Tilenumber-4,x     ;with first or second row tiles
          lda Sprite_Tilenumber-16,x
          sta Sprite_Tilenumber-8,x
        pla                         ;pull first or second row tiles from stack
        sta Sprite_Tilenumber-16,x  ;and save in third row
      pla
      sta Sprite_Tilenumber-12,x
      rts
  Flip3:
    ; Custom flip code for bowser's front since he is weird.
    lda Sprite_Y_Position-4,x
    pha
      lda Sprite_Y_Position-12,x
      sta Sprite_Y_Position-8,x
      sta Sprite_Y_Position-4,x
    pla
    sta Sprite_Y_Position-12,x
DontShiftPositions:
  rts

.endproc

.proc MetaspriteRenderLoop
Ptr = R0
Atr = R3
Xlo = R4
Xhi = R5
Ylo = R6
Yhi = R7

  ldx CurrentOAMOffset
  ldy #0
  lda (Ptr),y
  tay
  bpl RenderLoop

; Offscreen sprites end up here

Skip4:   ; X Offscreen
    dey
Skip3:   ; Y Offscreen
    dey
Skip2:
    dey
    ; Move this sprite offscreen
    lda #$f8
    sta Sprite_Y_Position,x
    inx
    inx
    inx
    inx
    dey
    beq LoopEnded
RenderLoop:
    ; load the x position and make sure its on screen
    clc
    lda (Ptr),y
    bpl PositiveX
      adc Xlo
      sta Sprite_X_Position,x
      lda Xhi
      adc #$ff
      beq ContinueAfterX
      bne Skip4
  PositiveX:
    adc Xlo
    sta Sprite_X_Position,x
    lda Xhi
    adc #0
    bne Skip4
  ContinueAfterX:
    dey

    ; load the y position and also make sure its on screen
    clc
    lda (Ptr),y
    bpl PositiveY
      ; NegativeY
      adc Ylo
      sta Sprite_Y_Position,x
      lda Yhi
      adc #$ff
      cmp #1      ; page 1 is the "main" y position
      beq ContinueAfterY
      bne Skip3
  PositiveY:
    adc Ylo
    sta Sprite_Y_Position,x
    lda Yhi
    adc #0
    cmp #1      ; page 1 is the "main" y position
    bne Skip3
  ContinueAfterY:
    dey

    ; Mix attributes but if the NO_PALETTE bit is set, prevent
    ; the palette from changing.
    lda (Ptr),y
    bit NoPaletteBitMask
    beq AllowPaletteChange
      ; No palette change bit set, so pull the byte and
      ; mask off the palette from the attribute byte
      lda Atr
      and #%11111100
      ora (Ptr),y
      bne WritePalette ; unconditional
AllowPaletteChange:
    ora Atr
WritePalette:
    sta Sprite_Attributes,x
    dey

    ; set the tile number and move to the next sprite
    lda (Ptr),y
    sta Sprite_Tilenumber,x
    inx
    inx
    inx
    inx
    dey
    bne RenderLoop
LoopEnded:
  stx CurrentOAMOffset
  rts

NoPaletteBitMask:
  .byte (SPR_NO_PALETTE >> 8)
.endproc

; ;-------------------------------------------------------------------------------------
.proc FloateyNumberRender
Ptr = R0
; OrigOffset = R2
Atr = R3
Xlo = R4
Xhi = R5
Ylo = R6
Yhi = R7

  lda FloateyNum_Y_Pos,x       ;get vertical coordinate for
  cmp #$18                     ;floatey number, if coordinate in the
  bcc SetupNumSpr              ;status bar, branch
    sbc #$01
    sta FloateyNum_Y_Pos,x       ;otherwise subtract one and store as new
SetupNumSpr:
  HudStoreFloateyY Ylo, Yhi
  lda #0
  sta Atr
  sta Xhi
  lda FloateyNum_X_Pos,x
  sta Xlo
  ldy FloateyNum_Control,x
  ldx FloateyNumMetasprites-1,y
  lda MetaspriteTableRightLo,x
  sta Ptr
  lda MetaspriteTableRightHi,x
  sta Ptr+1
  jmp MetaspriteRenderLoop
  ; implicit rts

FloateyNumMetasprites:
  .byte METASPRITE_NUMBER_100
  .byte METASPRITE_NUMBER_200
  .byte METASPRITE_NUMBER_400
  .byte METASPRITE_NUMBER_500
  .byte METASPRITE_NUMBER_800
  .byte METASPRITE_NUMBER_1000
  .byte METASPRITE_NUMBER_2000
  .byte METASPRITE_NUMBER_4000
  .byte METASPRITE_NUMBER_5000
  .byte METASPRITE_NUMBER_8000
  .byte METASPRITE_NUMBER_1UP

.endproc
