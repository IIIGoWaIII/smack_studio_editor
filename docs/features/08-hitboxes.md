# Hitboxes and hurtboxes

Static-evidence pass, 2026-12-08: reflection/UI strings (`...\Temp\opencode\smack-strings.txt`) plus `character.txt` of the 16 shipped characters (960
animations, 60 per character, one `animationRig`). Unlabelled claims are observed; **inference** is marked.

## The four categories

Hitboxes are a keyframe family like any other: `dict[frame] -> {contentList: [...]}` with parallel `..._keys` and `..._timelineIds`. The wrapper has exactly one
field, `contentList`, so a keyframe holds a *list* of boxes, not one box. They sit on their own timelines: `timelineType` = `PlayerHitbox` (named "Hurtboxes"),
`AttackHitbox`, `GrabLocator`, and a `TriggerHitbox` the UI names but no shipped content uses.

| category | dict | structs (binary) | box fields |
| --- | --- | --- | --- |
| hurtbox | `playerHitboxKeyframesDict` | `AnimationFramePlayerHitbox` / `PlayerHitboxFrameContent` | `x, y, width, height, dontRegisterHitToPlayer, actionContent` |
| attack | `attackHitboxKeyframesDict` | `AnimationFrameAttackHitbox` / `AttackHitboxFrameContent` | 25 fields, listed below |
| trigger | `triggerHitboxKeyframesDict` | `AnimationFrameTriggerHitbox` / `TriggerHitboxFrameContent` | no shipped box exists |
| grab | `grabLocatorKeyframesDict` | `AnimationFrameGrabLocator` / `GrabLocatorFrameContent` | `position{x,y,z}, rotation, flipDirection` |

Keyframes (dict entries) and boxes (summed `contentList` length) per character:

| character | hurt kf | hurtboxes | attack kf | attack boxes | grab kf | grab boxes |
| --- | --- | --- | --- | --- | --- | --- |
| Antagon | 798 | 1221 | 186 | 150 | 37 | 35 |
| Ari | 370 | 509 | 136 | 91 | 68 | 62 |
| Buster | 517 | 1038 | 105 | 64 | 267 | 243 |
| Cora | 443 | 561 | 131 | 85 | 38 | 33 |
| Dagen | 303 | 356 | 123 | 74 | 44 | 39 |
| Eben & Flo | 545 | 1705 | 98 | 65 | 51 | 45 |
| Fintail | 601 | 755 | 262 | 184 | 84 | 77 |
| Galvan | 475 | 785 | 98 | 62 | 79 | 74 |
| Granite | 571 | 2247 | 121 | 85 | 75 | 68 |
| Kaien | 426 | 528 | 92 | 59 | 30 | 28 |
| Katsuro | 770 | 1075 | 223 | 161 | 76 | 72 |
| Lotus | 309 | 317 | 121 | 76 | 68 | 63 |
| Lucille | 516 | 1069 | 172 | 123 | 69 | 60 |
| Nimbi | 267 | 221 | 256 | 217 | 103 | 93 |
| Spry | 481 | 602 | 114 | 80 | 33 | 27 |
| Tate | 583 | 568 | 177 | 100 | 84 | 73 |
| **total** | **7975** | **13557** | **2415** | **1676** | **1206** | **1092** |

- **Trigger hitboxes are dead content.** `triggerHitboxKeyframesDict_values` exists but is empty (`length === 0`) in all 960 animations; Ari, like every other
  character, has 0. The category still ships (`HITBOX_Trigger`, `AddEmptyTriggerHitboxKeyframe`, "- click to edit trigger hitboxes (green)").
- Per keyframe — hurtboxes: 0→587, 1→4354, 2→1564, 3→554, 4→357, 5→394, 6→146, 7→16, 9→3 (max 9, Eben & Flo "Block" frame 7); attack: 0→904, 1→1382, 2→95, 3→32,
  4→2 (max 4, Lucille "Side A" frame 212); grab locator never more than 1. Hurtboxes appear in 57–58 of 60 animations per character, attack hitboxes in 18–25,
  and one animation may hold 4 `PlayerHitbox`, 6 `AttackHitbox` and 1 `GrabLocator` tracks.
- Attack field order as serialized: `x, y, width, height, damage, initPower, powerMultiplier, launchAngle, stun, impactSoundName, impactSoundVolume,
  impactSoundPitch, impactEffectName, statusEffectName, onlyHitGrounded, onlyHitAir, ignoreShield, reflectProjectiles, hitStunOverrideSeconds,
  extraEnemyHitstunSeconds, grabPlayer, limitToOneTarget, dontPlayActionsIfBlocked, actionContent, preventDI`. All 1676 boxes carry exactly these keys.

## Units and coordinate space

`x, y` are the **centre** of the box, `width`/`height` are **full extents**, `y` points up, and the origin is the ground line at `y = 0` between the feet.

- 3,837 of 13,557 hurtboxes (28.3%) satisfy `y ≈ height/2` within 0.15, i.e. the bottom edge rests on the ground plane; only 22 have `y ≈ 0`. Were `y` the
  bottom edge, that cluster would not exist.
- 1,654 hurtboxes (12.2%) sit within 0.15 of `x = 0` (body axis) versus 296 at `x = -width/2` and 411 at `x = +width/2`. Ari "Idle" frame 0 — `(0.85, 6.79,
  2.44, 2.89) (0.46, 2.96, 2.38, 4.59) (0.24, 1.46, 4.00, 2.82)` — is head/torso/legs spanning 5.34..8.23, 0.67..5.26, 0.05..2.87: contiguous, standing on 0.
  Read as corners the boxes would float and overlap wrongly.

The unit is the **rig/world unit used by bones**, not pixels: Ari's 12 bones are 0.42–1.28 long (11.94 total reach) and its idle hurtbox stack is 8.18 units
tall; Granite (17 bones, 0.37–1.81, sum 16.20) uses boxes up to 14.6 wide. A hurtbox is 2–9 bone lengths long — impossible in a 256 px cell.

**Grab locators are in canvas pixels.** `position` is 2–3 orders of magnitude larger (over the 16 characters `x` −604..1449, `y` −500..1521; Ari's first is
`(94.62, 271.99)`). Same-frame regression of `grab.position.y` on the top hurtbox `y`, where both exist: Buster n=58 slope 29.4 r=0.47; Katsuro n=25 slope 37.8
r=0.54; Tate n=37 slope 31.7 r=0.42; Galvan n=16 slope 46.4 r=0.73; Antagon n=22 slope 38.2 r=0.26. Where the correlation is real the slope is 29–46 px per rig
unit and **positive** — same axis, different unit. Derived check: 256 px cell ÷ 8.2-unit Ari body ≈ 31 px/unit, so **inference:** `HITBOX_POSITION_CONVERSION`
is that factor (~32).

Grab `rotation` is degrees (−360..405, 75 distinct values). Grab `z` shares the pixel space but is barely used: 0, ±1, ±5, ±10, ±20, ±30 plus sentinels (Nimbi
999999, Tate 10000000, Lucille −440). `flipDirection` is a bool; `ySize`/`xSize` are 0 and `globalCanvasScale` is 1 in all 16 documents.

**The grab pixel space is per-character fitted and is not the layer canvas space.** The
median `grab.y / topHurtboxY` ratio measured across the whole cast runs from 22.56
(Nimbi) to 41.59 (Buster), Ari 30.37 (`npx tsx tools/grab-scale-all.ts`), so there is no
single px-per-rig-unit constant; each character's grab cell is scaled to its own body.
The layer canvas is a different space entirely: 256 px covers **26 rig units**, i.e.
**9.84 px per unit**, pinned to 0.46 px mean error by the pivot contract
(`npx tsx tools/pivot-contract-fit.ts`, `docs/03-editor-feature-inventory.md` §2.7). So a
grab point and a hitbox in the same frame must be converted separately, and Ari's
head-height grab at y=261 px legitimately sits just past the 256 cell edge. An earlier
estimate of ~31 px/unit for the layer canvas came from dividing the whole 256 px cell by
the body height; that is wrong because the character occupies only 87 px of the cell.

## Editor interaction

`HitboxEditWidget`, `GrabLocatorEditWidget`, `AAmpHitbox` + `HitboxComponent` (one actor per box), `ReceiveHitBoxClick|BeginCursorOver|EndCursorOver|Release`,
`SelectedHitboxData` with parallel `SelectedHitboxIndexes` / `SelectedHitboxTypes` (`HitboxIndex`, `HitboxType`), `SetSelectedHitboxStats` /
`GetSelectedHitboxStats`, `SetHitboxEditPaneWidget`, `AddHitBox`, `AddNewHurtbox`, `RemoveSelectedHitbox`, `DeselectHitboxes`, `CleanUpAllUnusedHitboxes`,
`forceUpdateHitboxes`, `UpdateHitboxDrag`, `HitboxClicked`, `HitboxDragging`, `HitboxDragMouseStartScreenPos`, `HitboxDragMouseStartWorldPos`,
`HitboxStartDragThreshhold`, `CurrentHitboxDragMode`, `EHitboxType` = `HITBOX_Player|Attack|Trigger`, `EHitboxDragMode` =
`HITDRAG_None|2DMovement|2DRotation|Scale|Width|Height|HITDRAG_MAX`.

Drag model reconstructed from those names, the data shape and the identically shaped `BONEDRAG_*` / `SPRITEDRAWING_*` families (**inference**):

1. Each box is an `AAmpHitbox` actor whose `HitboxComponent` answers hover and click; legend is hitboxes red, hurtboxes blue, trigger green, grab locator green.
2. Click → `ReceiveHitBoxClick` → `HitboxClicked` writes `HitboxIndex` + `HitboxType` into `SelectedHitboxData` (parallel arrays, so multi-select exists) and
   loads the struct into the pane via `SetHitboxEditPaneWidget`; `GetSelectedHitboxStats` fills the fields.
3. Drag start snapshots `HitboxDragMouseStartScreenPos` *and* `HitboxDragMouseStartWorldPos`, and only begins after the pointer passes
   `HitboxStartDragThreshhold` pixels — that is how click-to-select and drag-to-move coexist, and why `HitboxDragging` is a flag separate from selection.
4. `CurrentHitboxDragMode` picks the gesture: `HITDRAG_2DMovement` for the body, `HITDRAG_Width` / `HITDRAG_Height` for edges, `HITDRAG_Scale` /
   `HITDRAG_2DRotation` for corners. `UpdateHitboxDrag` converts the live pointer to world with `HITBOX_POSITION_CONVERSION` and applies the delta to the
   *start* world position, so the box tracks the cursor without drift.
5. Commit writes through `SetSelectedHitboxStats`; `forceUpdateHitboxes` rebuilds the overlay; `UnusedHitboxQueue` + `CleanUpAllUnusedHitboxes` collect boxes
   whose actors died. `ActivePlayerHitboxes` / `ActiveAttackHitboxes` with `ActivePlayerHitboxActors`, `ActiveAttackHitboxActors` and their `...Copy` snapshots
   are the runtime registration sets; `HitboxesAlreadyHit` is the one-hit-per-target guard.
6. Grab locator mirrors it: `GrabLocatorClicked` → `StartGrabLocatorDrag` → `UpdateGrabLocatorDragging` → `SetSelectedGrabLocatorStats`, with hints "Drag grab
   locator" and "Add grab locator to frame". Overlay visibility is `bShowHitBoxDebugInfo`, not serialized.

## Attack parameters and knockback model

| field | observed range | distribution / note |
| --- | --- | --- |
| `damage` | 0..40 int | modal 5 (301), then 2 (216), 6 (159), 4 (144), 8 (127) |
| `initPower` | 0..18 | modal 6 (241), 7 (240), 8 (228), 5 (218); half-steps 4.5, 7.5, 9.5 exist |
| `powerMultiplier` | 0..0.18 | 0.01 steps; 554 boxes are 0; 0.10 (168), 0.01 (91), 0.07 (90) |
| `launchAngle` | −1.7453..6.1086 rad | = −100°..350°; 81.2% within 0.02° of a multiple of 5 |
| `stun` | 0..50 | 10 (747), 15 (501), 20 (364) — frames at the 40 FPS editor rate |
| `hitStunOverrideSeconds` | 0..0.7 s | 1275/1676 are 0; else 0.001, 0.1, 0.2, 0.3, 0.4, 0.5 |
| `extraEnemyHitstunSeconds` | 0..0.8 s | 1514/1676 are 0; else 0.1, 0.03, 0.08, 0.2 |
| `impactSoundVolume` / `impactSoundPitch` | 0..4 / 0.45..1.5 | defaults 1 / 1; `statusEffectName` set in 2 of 1676 |
| flags | `grabPlayer` 84, `ignoreShield` 72, `limitToOneTarget` 42, `reflectProjectiles` 38, `onlyHitGrounded` 7, `dontPlayActionsIfBlocked` 6, `onlyHitAir` 0, `preventDI` 0 | counts over all 1676 boxes |

`launchAngle` is stored in radians, authored in degrees: values land on round degrees (`1.0471799` = 60.000°, `6.1085501` = 350.000°, `−1.7453001` = −100.000°),
and the binary carries "Angle in degrees" plus `SetHitboxAngle`/`GetHitboxAngle`. Degrees↔radians must round-trip exactly.

The editor getters are the panel names; mapping (**inference**): BKB→`initPower`, KBS→`powerMultiplier`, Damage→`damage`, Angle→`launchAngle`,
HitEffectName→`impactEffectName`, HitSoundName→`impactSoundName`, StatusEffectName→`statusEffectName`, Transform→`x, y, width, height`. **`hitpause` has no data
field** — no document among the 16 has the key — yet `Set/GetHitboxHitpause` exist, so it is an alias of `stun` or lives outside the serialized struct.

The model is Smash-Bros-shaped. Constants in the binary: `BASE_HIT_STUN`, `HIT_STUN_KNOCKBACK_MULTIPLIER`, `SMASHED_INITIAL_SPEED_MULTIPLIER`,
`SMASHED_SPEED_DECREASE_RATE`, `SMASHED_DIRECTIONAL_INFLUENCE_ANGLE`, `SMASHED_DI_ACCELERATION`, `HITLAG_MULTIPLIER`, `VICTIM_HITLAG_MULTIPLIER`,
`SHIELDED_INIT_POW_MULTIPLIER`, `SHIELDED_POW_MULT_MULTIPLIER`, `SHIELD_HEALTH_DAMAGE_MULTIPLIER`. **Inference:** launch speed ≈ `f(initPower + powerMultiplier
× victimDamage)` scaled by `defenseMultiplier` and decayed linearly per frame; hitstun in frames follows the same quantity plus the two second-based overrides;
shields re-scale the hit by the `SHIELDED_*` factors; `preventDI` disables directional influence. The exact curve is not in the data.

## Per-hitbox actions

`actionContent` is the same wrapper as any action list, so a hitbox owns a full script that runs when that box connects. Model and node shape live in
`09-action-scripting.md` — not duplicated here.

- **318 of 1676 attack hitboxes (19.0%)** carry actions. Most used: `FRAMEACTIONTYPE_PlaySound` 122, `SetPropertyInt` 39, `SetTemporaryAirControlSettings` 38,
  `GoToAndPlay` 37, `Comment` 33, `StartGrabHoldingAnimation` 27, `SetPropertyBool` 23, `SetMoveSpeedH` 21, `SetMovementVelocityInDirection` 16,
  `CreateProjectile` 14, `AddToVariable` 9, `If2` 8.
- Example: Ari "Side B" frame 159, one box `(0.99, 4.29, 4.00, 4.00)`, `damage 0`, `initPower 0`, `stun 10`, whose 10-node script is 5× `If2` each followed by
  `GoToAndPlay` — a zero-damage box that only branches into follow-up animations.
- Grab boxes use `StartGrabHoldingAnimation` (27 uses), documented as "Call this from a hitbox in the Grab animation to transition to the Grab Holding
  animation". Katsuro "Land" frame 41 is a `grabPlayer: true` box, `damage 7`, one `GoToAndPlay`.
- Hurtboxes are almost always script-free: **43 of 13,557 (0.3%)**, 45 nodes (`SetPropertyBool` 24, `AddToVariable` 12, `CreateEffect` 7, `GoToAndPlay` 2).
  `EPP_AttackHitOther`, `EPP_HitByAttack` and `EPP_GotParried` (+ projectile variants) hook the collision events themselves.

## What our editor needs

1. Viewport manipulation: place, move, resize, rotate, multi-select, delete, with a drag threshold and edge/corner handle modes mirroring
   `HITDRAG_Width|Height|Scale|2DRotation`. Geometry stays centre-anchored `x, y`, full `width`/`height`, y-up, ground at 0, rig units — no pixel snapping for
   hitboxes.
2. Four categories as multi-track timelines per animation (shipped data reaches 6 attack tracks), with **per-box keys** so one box can be keyed and moved on its
   own track: improvement 2, and the machinery improvement 1 needs. Curves on `x, y, width, height` (improvement 3) replace the shipped one-snapshot-per-frame
   model — 13,557 hurtboxes over 7,975 keyframes is manual labour.
3. A panel for all 25 attack fields with the ranges above, degrees in the UI, radians on disk, plus a per-hitbox action editor reusing `09-action-scripting.md`,
   including `StartGrabHoldingAnimation`.
4. Grab locator editing in **canvas pixels** via the game's conversion constant, `rotation` in degrees, a `z` field tolerant of junk, plus the switches
   "Animation has no hurtboxes:", `animHurtboxesFail`, `hitboxStrengthsFail`, `allowHurtboxes`, `allowGrabLocator` and unused-box GC.

## Open questions

- Exact `HITBOX_POSITION_CONVERSION`: 29–46 px per rig unit measured, ~31–32 physically consistent for a 256 px cell; needs a runtime read or a controlled
  in-game comparison.
- Is `y` the visual centre or does collision subtract `height/2` itself? Does `GetHitboxHitpause` read `stun` or a field that never reaches disk?
- What does `powerMultiplier` multiply — victim damage, raw damage, or launch speed? 0–0.18 is far too small to be a Smash-style KBS number.
- Trigger hitbox semantics are unknowable from shipped content (0 boxes in 960 animations); whether runtime registration preserves `contentList` order decides
  if per-box keys can be flattened back losslessly.

## Evidence

| claim | source | field | number |
| --- | --- | --- | --- |
| four categories, one-field wrapper | 16 `character.txt` | `{player,attack,trigger,grab}Hitbox*KeyframesDict_values[]` | `contentList` only |
| 6 / 25 / 3 box fields | data + binary | `PlayerHitbox` / `AttackHitbox` / `GrabLocatorFrameContent` | 13,557 / 1,676 / 1,092 boxes |
| trigger unused | 16 chars × 60 anims | `triggerHitboxKeyframesDict_values` | 0 keyframes / 960 anims |
| one grab box per keyframe | all chars | `grabLocatorKeyframesDict_values[].contentList` | max 1 |
| y is centre, ground at 0 | 16 chars | hurtbox `y, height` | 3,837 at `y≈height/2` vs 22 at `y≈0` |
| x is centre | 16 chars | hurtbox `x` | 1,654 boxes with abs(x)<0.15 |
| rig-unit scale | Ari / Granite rig | bone `length`, box extents | bones 0.42–1.28 / 0.37–1.81; boxes 1–14.6 wide |
| grab is pixels | same-frame regression | `grab.position.y` vs top hurtbox `y` | slopes 29.4–46.4 px/unit, r 0.26–0.73 |
| angle authored in degrees | 1,676 boxes | `launchAngle` | 81.2% within 0.02° of a multiple of 5 |
| stun in frames | 1,676 boxes | `stun` | 10→747, 15→501, 20→364, max 50 |
| per-box actions | 1,676 attack boxes | `actionContent.contentList` | 318 boxes (19.0%) |
| hurtbox actions rare | 13,557 hurtboxes | `actionContent.contentList` | 43 boxes (0.3%), 45 nodes |
| multi-track hitboxes | all chars | `animationTimelines[].timelineType` | max 6 `AttackHitbox`, 4 `PlayerHitbox`, 1 `GrabLocator` |
