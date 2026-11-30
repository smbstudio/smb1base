;;;;;;;;;;;;;;;;;
;
; Metasprite definitions
;
; A metasprite is a collection of 1 or more 8x16 sprite tiles and their offset from the point on the screen where
; they should be drawn. Every moving character like koopas or mario will have many different metasprites associated
; with them for each of the different animation frames.
;
; The metasprites are defined in project_settings.json and src/project_settings.js generates the tables from it at build time,
; so other tools can read and edit the same file.
;
; File format
;
;   "draw_methods": [ {name, label, states}, ... ]
;     Object draw routines (label). The routine picks one of its states and calls SetStateFrame or
;     SetAnimatedStateFrame with STATE_<name>_<state>, and the object decides which metasprites that state shows.
;     A state can stand for an index the code picks (jumpspring step, power-up type), not only an action.
;     Both helpers write EnemyMetasprite,x and read the frames of Enemy_ID,x.
;       states    - [{name, frames, animated, fallback, fallback_frame, description}]. Animated states have 2
;                   frames, the others 1. An object may leave out a state with a fallback: it then shows the
;                   fallback's frames and options (only frame fallback_frame, not animated, if given)
;
;   The ENEMY draw method (DrawEnemy) draws every normal enemy. Its states are fixed slots, picked from Enemy_State
;   and the behavior's draw hook:
;       move      - Default
;       alt       - State $05 for hatch objects (spiny egg) or the hook's DRAW_ALT (throwing, swim stroke). Default: move
;       shell     - Low nibble $04 (stomped shell, squished goomba). Objects with the squish flag also show it
;                   for state $02 and up (squished in mid air). Default: defeated
;       defeated  - d5 set. Objects that list a shell also show it for state $02 and up (knocked upside down).
;                   The second frame shows while waking up, or when killed with DRAW_ALT set. Default: move frame 1
;
;   "behaviors": [ {name, init, update, movement, normal, run, draw, draw_hook, flags, spawn, fixed_id}, ... ]
;     The code an object runs. The init, run, movement and draw JumpEngine tables (indexed by id) and ObjectFlags
;     are generated from these. Any behavior works at any id (0-127).
;       init      - Routine run when the object spawns, after InitEnemy set its spawn values. Optional, and not
;                   allowed when the movement has its own (modules, oscillate modes)
;       movement  - Normal enemies only: {vertical, horizontal} modes or {module}, see MOVE_VERTICAL and
;                   MOVE_MODULES in src/project_settings.js. The generator picks the init and update routines
;       update    - Behaviors with run: movement code, called through EnemyMovementSubs.
;                   Others, except normal enemies: the routine run every frame
;       normal    - true for normal enemies: RunNormalEnemies runs them (draw method, collisions, then movement),
;                   and they get OBJFLAG_NORMAL, which the engine checks in place of vanilla's "id below $15"
;       run       - Routine run every frame that calls update through EnemyMovementSubs (RunLargePlatform).
;                   Not for normal enemies
;       draw      - Draw method name. Required for normal enemies, whose draw table entry can call any draw method:
;                   this is the default for their objects. The others call their draw routine from their own code,
;                   so their objects have to use it
;       draw_hook - ENEMY objects only. Routine the draw table calls instead of DrawEnemy. It returns DRAW_* bits
;                   (alt, hold, still, behind, flip, see src/sprite_render.s) in A and jumps to DrawEnemyWith.
;                   For the bespoke movers whose look depends on timers or other objects at draw time
;       flags     - The vanilla flags: the default for objects given the behavior (see the object flags)
;       spawn     - The default spawn values for objects given the behavior (see the objects)
;       fixed_id  - The only id the behavior works with, because other code checks for it
;
;   Object flags are names of bits in ObjectFlags (OBJFLAG_<NAME>), ObjectFlags2 (OBJFLAG2_) and ObjectFlags3
;     (OBJFLAG3_). The engine tests these where vanilla compared ids. stomp_from_above: also stomped when the
;     player isn't falling but is 12 pixels above it. walker: lands on blocks and turns around on bumps. demote: a shell,
;     fireball or star turns it into its demote_to object. fireproof: fireballs do not hurt it. squish: goomba
;     (flattened when stomped, killed by a bumped block). fireball_pass: fireballs pass through it.
;     ledge_turn: turns around at ledges. spiky: hurts the player when stomped. shell: stunned, it's a
;     shell the player kicks, and kicked it kills enemies (otherwise a touch is always a stomp check).
;     no_enemy_collide: enemies and shells pass through it. despawn_on_defeat: erased when a shell,
;     star or fireball kills it. float_stun: rises slowly when stunned. keep_dir_on_stun: keeps its direction
;     when stunned. no_fall_slow: not slowed while falling.
;     no_offscreen_kill: never erased offscreen. early_despawn: erased 56 pixels sooner past the left edge.
;     no_right_despawn: not erased past the right edge
;
;   "objects": [ {id, name, aliases, behavior, flags, spawn, draw, states, palette, preview}, ... ]
;     The game's object (enemy) ids. Each name and alias becomes an asm constant with the id (inc/constants.inc).
;       behavior  - Name of a behavior
;       points    - {stomp, defeat} in points (100-8000). stomp: a stomp kills it for these points (StompPoints,
;                   0 when left out). defeat: points when a shell, star, fireball or block kills it (DefeatPoints,
;                   default 200)
;       demote_to - Object a stomp turns it into when it has no shell, squish or stomp points, and that the demote
;                   flag turns it into (DemoteTo). Default: itself
;       flags     - Object flag names (see above). Default: the behavior's flags
;       spawn     - {bbox, speed: {normal, hard}, state, dir, keep_y_speed}: what InitEnemy sets before the init
;                   routine. bbox {x, y, w, h} is the collision box from the object position: the build adds
;                   each different box to BoundBoxCtrlData after the vanilla ones and sets its index. speed the signed Enemy_X_Speed (hard: primary hard mode),
;                   state Enemy_State, dir "left" (default) or "right". The vertical speed is cleared unless
;                   keep_y_speed. A value left out keeps what the slot held. Default: the behavior's.
;                   Without spawn values InitEnemy doesn't run
;       draw      - Draw method name. Default: the behavior's. Kept, but unused, when the behavior draws nothing
;       states    - {state: {frames, cycle, flip, y_offset, facing}} for every state of the draw method, if there
;                   is one. cycle is the frames for the whole animation of animated states (2-256, a power of 2).
;                   An animated state may list 1 frame to not animate.
;                   ENEMY only: flip ("none", "metasprite" or "oam" for art that is upside down in CHR),
;                   y_offset (pixels down, -32-31) and facing ("left"/"right", forces Enemy_MovingDir)
;       palette   - Palette bits OR'd into the frame's palette (red koopas). Set in game for normal enemies only
;       preview   - Tools only: the frame to show objects the game doesn't draw with states. Not allowed on the
;                   others, which show their first state
;
;   "object_defaults": { NAME: defaults, ... }
;     Defaults shared by every metasprite with "object": NAME. Any of them can be overridden on a single frame.
;       vram      - 0-7 - Sprite window added to each tile (SPRITE_BANK_N). Default 0
;                   0   - Mario
;                   1   - Misc sprites (like powerups and coins)
;                   2-3 - Enemy Sprites (Banked by area type. Castles use CHR_SPR_CASTLE)
;                   4-7 - MMC5 ONLY! Don't use these for anything that needs to work on MMC3
;                   5   - Mouse CHR (also works on MMC3). Without mouse support, entries using it are left out
;                         and take no ID
;       chr       - Tools only: the sheet the art is on, for vram 2-3. "enemies" (default), "castle" (CHR_SPR_CASTLE)
;                   or "castle_end" (CHR_SPR_CASTLE_END in vram 3). The game picks the sheet by area type
;       bank      - CHR bank constant name (e.g. "CHR_BIGMARIO") or number. Only read for the player. Default $ff
;       palette   - 0-3 - Base palette for the metasprite. Required for frames with sprites
;       x_offset  - Pixels to shift the whole metasprite from the object position. Default 0
;       y_offset  - Pixels to shift the whole metasprite from the object position. Default 0
;       no_mirror - true to reuse the right facing data when facing left (the sprite never turns around)
;
;   "metasprites": [ entry, ... ]
;     The array index is the metasprite ID, exported as METASPRITE_<object>_<frame> (or METASPRITE_<object> when
;     there is no frame). ID 0 must stay an empty slot because it means "don't draw".
;       object    - string - Object name, used for the name and the defaults
;       frame     - string - Animation frame name, required except on ID 0. Spaces and lowercase are allowed:
;                   "Walking 1" is exported as WALKING_1, which is how other entries must refer to it
;     and at most one of the following (neither makes an empty slot):
;       sprites   - 1-64 sprites [{tile, x, y}, ...]. x/y are relative to the object (plus the offsets).
;                   The usual 2x2 box is x 0 and 8, y 8 and 24: top left, top right, bottom left, bottom right.
;                   The game's vertical flip swaps tiles by position in this list, so keep that order for it.
;                   The left facing copy (unless no_mirror) mirrors each sprite to x = 8 - x and flips it.
;       duplicate - Full name of an earlier metasprite to reuse (shares its data and CHR bank)
;
;   Each sprite has a tile, a "$XX" hex string ($00-$3F), and may set "vram", "flip_h", "flip_v" and
;   "force_palette" (0-3). force_palette uses that palette instead of the one the object is drawn with in game.
;
; Generated symbols: STATE_<draw method>_<state>, ObjectFrameStart, ObjectFrames, ObjectAnimMask, ObjectFrameFlip,
; ObjectFrameAttr and ATTR_<bit>, ObjectPalette,
; ObjectFlags, ObjectFlags2, ObjectFlags3 and OBJFLAG*_<flag>, StompPoints, DefeatPoints, DemoteTo,
; the object JumpEngine tables, METASPRITE_<name>, <object>_PALETTE, METASPRITES_COUNT, METASPRITE_<id>_BANK and the Metasprite*Table* tables.

.segment "METASPRITE"

.jsbegin
settingsTables.metasprites(a, defines);
.jsend

FIRE_MARIO_OFFSET = METASPRITE_FIRE_MARIO_STANDING - METASPRITE_BIG_MARIO_STANDING
SWIMMING_ANIMATION_FRAME_COUNT = METASPRITE_BIG_MARIO_SWIMMING_1_HOLD - METASPRITE_BIG_MARIO_SWIMMING_1_KICK
; Update this with the first and last metasprite if more are added before or after
TOTAL_MARIO_METASPRITES = METASPRITE_SMALL_FIRE_SWIMMING_STILL_2 - METASPRITE_BIG_MARIO_STANDING + 1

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

; Vine drawing is probably possible to do as a metasprite but not worth the trouble
VINE_TILE_1 = MetaspriteVramOffset($28, SPRITE_BANK_3)
VINE_TILE_2 = MetaspriteVramOffset($2a, SPRITE_BANK_3)

; Used when drawing firebars (not when shooting fireballs which are metasprites)
FIREBALL_TILE1 = MetaspriteVramOffset($3c, SPRITE_BANK_0)
FIREBALL_TILE2 = MetaspriteVramOffset($3e, SPRITE_BANK_0)

PlayerBankTable = PlayerBankTableReal - METASPRITE_BIG_MARIO_STANDING
PlayerBankTableReal:
.repeat TOTAL_MARIO_METASPRITES, I
  .byte .lobyte(.ident(.sprintf("METASPRITE_%d_BANK", I + METASPRITE_BIG_MARIO_STANDING)))
.endrepeat
