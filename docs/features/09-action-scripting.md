# Action scripting

The in-game visual scripting language: arrays of action nodes on **Action** timelines. Scope measured — 16 shipped characters, their 106 projectiles, and every hitbox `actionContent`:

| scope | scripts (`contentList`) | nodes |
| --- | --- | --- |
| character animation keyframes | 9,334 | 18,974 |
| event hooks (character + animation + projectile) | 326 | 400 |
| projectile animation keyframes | 695 | 1,103 |
| attack/player/trigger hitbox `actionContent` | 361 | 539 |
| **total** | **10,558** | **21,016** |

Every number below comes from a command run against that data or the reflection string dump; nothing was run in-game. Claims that go beyond the data are marked *inference*.

## The node model

All 21,016 nodes carry the same 17 keys in the same order — one distinct key set:

```json
{"actionString":"","uniqueId":1,"parentActionUniqueId":0,"hidden":false,"enabled":true,
 "actionType":"FRAMEACTIONTYPE_GoToAndPlay",
 "boolParams":[],"intParams":[],"floatParams":[],"vector2DParams":[],"stringParams":[],
 "boolActionParams":[{"enabled":true,"entryType":"PARAMENTRYTYPE_value","boolValue":false,"variableName":""}],
 "intActionParams":[{"enabled":true,"entryType":"PARAMENTRYTYPE_value","intValue":47,"variableName":""}],
 "floatActionParams":[],"vector2DActionParams":[],
 "stringActionParams":[{"enabled":true,"entryType":"PARAMENTRYTYPE_value","stringValue":"","variableName":""}],
 "inequalityActionParams":[]}
```

- `actionString` — **always `""`** (0 of 21,016). Dead field kept for serialization; *inference*: a pre-`actionType` textual call form.
- `hidden` — true on 9,808 nodes (46.7%). Presentation only: 1,668 of 2,016 `GoToAndPlay`, 661 of 711 `Else`, 752 of 1,056 `SetMoveSpeedH`, 1,283 of 3,257 `If2` are hidden, while `HealSelf`, `DamageSelf` and `SetMovementVelocityFromInputDirection` are never hidden. *Inference:* hidden nodes still run.
- `enabled` — exactly **one** node in all shipped data is `false` (Spry, `Down B`, `GoToAndPlay`).
- `boolParams`/`intParams`/`floatParams`/`vector2DParams`/`stringParams` — the legacy untyped arrays, used by **0 nodes**. `vector2DActionParams` is empty in all 21,016. Round-trip them anyway.
- `uniqueId` — identity **scoped to one script**, not to the animation: inside a single animation the same id maps to a different `actionType` in 9,815 cases. `-1` = unassigned: 5,228 nodes (24.9%), and 4,291 of 10,558 scripts are entirely `-1` (mostly single-node scripts). Assigned ids never repeat within a script (0 duplicates); 5,574 scripts are dense `0..n-1`, 693 have gaps (1:388, 2:270, 3:16, 4:9, 5:10), max id 32. *Inference:* allocation is `max+1`; deletion does not renumber.
- List order is sibling order. A parent always precedes its children (0 violations) and each subtree is a contiguous run (0 violations). Scripts are forests: 13,989 roots, 7,027 children, 2,367 scripts with more than one root. No label, icon or node comment exists; annotations are `Comment` nodes.

`actionKeyframesDict_keys` / `_timelineIds` / `_values` are parallel arrays keyed by `(frame, timelineId)`; each value is `{contentList:[…]}`. A real entry (Ari, `Idle`): `keys [0,39,55,80]`, `timelineIds [2,2,2,2]`, four `values`, each `{contentList:[...]}`. Frames are integers and may repeat across lanes but never within one lane. There are **1,601 Action timelines** across 960 animations, **405 animations use more than one**, and 9,576 keyframe entries with 0 duplicate `(frame, timelineId)` pairs. Names are author-chosen: `Actions` 778, `Comments` 222, `Sounds` 81, `Actions 2` 165, `Invincibility` 105, `Movement and animation` 98, `Actions 3` 35, `Combo` 14, then 50 one-offs (`Notes `, `SUPER ARMOR`, `Clear player hit flag`, …). A `Comments` lane holds only `Comment` nodes — the shipped way to annotate a frame (*inference* from content).

## Nesting and control flow

Nesting is `parentActionUniqueId` → another node's `uniqueId` in the same script; `-1` is root. There is no `childActions` array in the save format, although the binary declares `UFAnimationChildActionContainer` and `UFAnimationFrameAction` structs — nesting is expressed only by the parent id plus list order. Branching is a **flat chain at one level**: `If2`, then `ElseIf`*, then optional `Else`, all sharing the same `parentActionUniqueId`, with each branch body as that branch's children. Real script — Antagon, `B`, frame 1, 7 nodes:

```
0 StartInputDetection  parent -1  "Press Special"  ints [9,16]
  1 If2                parent 0   UpKeyDownForFrameEvent == true (Boolean)  [hidden]
    2 GoToAndPlay      parent 1   target "" (current anim)  frame 47        [hidden]
  3 ElseIf             parent 0   DownKeyDownForFrameEvent == true (Boolean) [hidden]
    4 GoToAndPlay      parent 3   target ""  frame 75                      [hidden]
  5 Else               parent 0                                            [hidden]
    6 GoToAndPlay      parent 5   target ""  frame 25                      [hidden]
```

The same shape reaches depth 5 (Ari, `Side A`, frame 5, 24 nodes): root `If2 (Combo stage == 0)`; four sibling `If2` heads on `Jump/Up/Down/Right KeyDownForFrameEvent`, each containing `StartInputDetection` → `ClearPlayerAlreadyHitArray` → `GoToAndPlay`, two of them with a nested `If2 (FacingRight)` → `FlipX`. Depth histogram: 13,989 / 3,956 / 2,019 / 927 / 124 / 1 for depths 0–5.

- `If2` — 3,257 uses, one condition container, no other params. 440 scripts combine it with `ElseIf`/`Else`; 893 keyframe scripts use it alone. `ElseIf` 245, `Else` 711 (no params at all); no script in any scope has an `Else`/`ElseIf` without an `If2` (0 of 440).
- `If` — **0 uses**. Indistinguishable from `If2` in data; *inference*: the older single-condition form. `GoToAndStop` also **0 uses**.
- `EmptyLine` 116 — no params, but it has an id and parent, so it can sit inside a branch as a spacer. `Comment` 1,188 — one string slot.
- `StartInputDetection` 685 (571 hidden) — 2 ints + 1 string, e.g. `Press Attack`, `[9,16]`, `[0,300]`; also the standard grouping parent for a branch body.
- `GoToAndPlay` 2,016 — string = target animation, int = frame (0..298). 994 have an empty target (31 with frame 0); of 1,022 named targets 988 land inside the target's `numFrames`, 22 do not, 12 name an animation that does not exist (`2`×7, `1`×2, `3`×2, `Hang on rope`). The always-false bool and a disabled float slot are unexplained.
- Whole scripts are duplicated across frames rather than shared: Ari `A` lanes hold byte-identical `contentList` arrays at frames 1, 2, 3, 25 and 26 (ids `[16,0,1,6,2,3,7,8,9,5,13,14,15,4,10,11,12]`, parents `[-1,16,0,1,1,16,3,7,7,16,5,13,13,16,4,10,10]`). Any edit model must therefore treat each (frame, lane) script as independent.

## Parameters

The editor never uses the plain arrays; it uses five typed arrays plus the condition array. Exact key sets (no other keys ever appear):

| array | entry keys |
| --- | --- |
| `boolActionParams` | `enabled, entryType, boolValue, variableName` |
| `intActionParams` | `enabled, entryType, intValue, variableName` |
| `floatActionParams` | `enabled, entryType, floatValue, variableName` |
| `stringActionParams` | `enabled, entryType, stringValue, variableName` |
| `vector2DActionParams` | never instantiated (0 nodes) |
| `inequalityActionParams` | `enabled, hidden, inequalities[], bitwiseOperators[]` |
| `inequalities[]` item | `enabled, entryType, dataType, firstOperand, actionOperator, secondOperandBool, secondOperandInt, secondOperandFloat, secondOperandString` |

`entryType` is `PARAMENTRYTYPE_value` or `PARAMENTRYTYPE_variable` (`PARAMENTRYTYPE_none` exists in the enum, unused). A `_variable` entry keeps a stale literal in `<typed>Value` and resolves by `variableName`; a condition keeps its operand name in `firstOperand` and has no `variableName`.

`enabled` is the per-slot "argument supplied" flag. Slot counts are **data, not schema**: `SetTemporaryAirControlSettings` is always `bool(4) int(1) float(7) string(1)`, but `SetMoveSpeedH` is `float(1)` in 1,046 nodes and `float(2)` in 10, and `PlaySound` is `string(1)` in 2,825 and `string(2)` in 4. Disabled slots keep stale values (`-4`, `-1000000`, `99999997952`), so a writer must preserve array length and contents exactly.

Condition model — 3,502 containers, 3,502 comparisons:

- exactly one comparison per container (0 with more); `bitwiseOperators` is empty in all 3,502 even though the array exists; container `enabled` is true and `hidden` false in all 3,502;
- every operand is `PARAMENTRYTYPE_variable` (3,502 of 3,502) — no shipped condition compares two literals;
- `dataType`: Boolean 2,639, Float 515, Integer 344, String 4 (a string comparison exists although no character defines a string variable);
- `actionOperator`: `Equals` 2,808, `LessThan` 328, `GreaterThan` 273, `GreaterThanOrEqualTo` 59, `LessThanOrEqualTo` 32, `NotEquals` 2;
- type × operator: Boolean `Equals` 2,637 / `NotEquals` 1 / `GreaterThan` 1; Float `LessThan` 231 / `GreaterThan` 230 / `≥` 33 / `≤` 18 / `Equals` 3; Integer `Equals` 164 / `LessThan` 97 / `GreaterThan` 42 / `≥` 26 / `≤` 14 / `NotEquals` 1; String `Equals` 4. All six operators are offered for every type (*inference*: the dropdown is untyped in the UI).

`PARAMENTRYTYPE_variable` appears 5,128 times: 1,992 local, 308 global, and **2,828 built-in engine properties** (`FacingRight` 848, `RightAxisValue` 446, `OnGround` 261, `*KeyDownForFrameEvent` 1,189 across 8 names, `MovementVelocityX/Y`, `Damage`, `Lives`, `MaxAirSpeed`). Resolution is by name, one namespace; each projectile's 6 local variables (6 projectiles define any) are extra names in scope. By array: float 1,623, int 3, inequality operand 3,502 — bools and strings are never variable-bound.

## Variables

`ECustomVariableType` / `CUSTOMVARIABLE_*`: `None`, `Boolean`, `Integer`, `Float`, `String`. `localVariables[]` and `globalVariables[]` share one struct, 10 fields, all present on every entry:

```json
{"name":"DodgeSpeed","description":"Speed used in all forward dodge animations…",
 "uniqueId":4,"variableType":"CUSTOMVARIABLE_Float","defaultBooleanValue":false,
 "defaultIntValue":0,"defaultFloatValue":9,"defaultStringValue":"",
 "resetOnDeath":false,"resetOnReturnToIdle":false}
```

**90 local variables** across 16 characters (1,2,3,3,3,5,5,6,6,6,7,7,7,9,10,10 per character); Float 34, Boolean 28, Integer 28, String 0. **133 global variables** in 13 characters (Boolean 110, Integer 19, Float 3, String 1 — Spry's `SideB_GrenadeThrowDirection`); Antagon, Ari and Kaien have none. Defaults are non-neutral for 50 of 223. `uniqueId` is 1..n per file (max 10) and reused across characters, and no param ever references it — binding is by name only. `resetOnDeath` true 44/90, `resetOnReturnToIdle` 27/90. Descriptions exist 223/223 but 173 are the placeholder `"Description"`.

183 distinct names are referenced, mixing user variables (`DodgeSpeed`, `Ultra Count down`, `UD jab 1`), built-ins and typos (`dwon b cooldown`, `downbeed`, `______TriggerSideBProj`). Renaming therefore has to rewrite param strings; the editor exposes only `SetActionParamVariableName`, no remap pass, so a rename most likely breaks references (*inference* from the absence of id references).

`SetProperty*` also takes a free-form name: 1,141 uses resolve to declared variables (739 global, 402 local) and 530 are built-ins (`Invincible` 451, `SuperArmor` 31, `CurrentJumpCount` 14, `_speed` 8, `MovementVelocityX` 5, `PhysicsBasedMovementEnabled`, `CanHitOwnPlayer`, `Lifetime`, `InitialMaxAirSpeed`). The legal name set is not enumerable from data.

## Event hooks

56 `EPP_*` strings: 2 sentinels (`None`, `MAX`), 15 `EPP_Projectile_*`, 39 character/animation. Storage is always `eventActionLists: [{eventType, actionContainer:{contentList:[…]}}]`, hosted on `character.txt`, each animation, and each `projectile.txt` (the binary also names `globalEventActionLists` and `animationEventActionLists`). 13 distinct non-projectile hooks are used, 11 projectile ones; empty hooks are materialized too.

| host | blocks | nodes | empty | hooks used (blocks/nodes) |
| --- | --- | --- | --- | --- |
| character | 74 | 186 | 27 | BeginPlay 16/1, Update 16/74, Death 16/65, LandOnGround 11/20, LedgeGrab 6/10, HitByAttack 2/6, AttackHitOther 2/1, GotShielded 1/4, MoveIntoWall 1/3, EndOrInterruptAnimation 1/1, EndDash 1/1, WalkOffEdge 1/0 |
| animation | 209 | 93 | 172 | EndOrInterruptAnimation 68/22, Update 56/34, AttackHitOther 49/0, LandOnGround 26/16, HitByAttack 4/4, MoveIntoWall 2/8, GotParried 2/6, GotShielded 1/2, WalkOffEdge 1/1 |
| projectile | 43 | 121 | — | Projectile_Update 14/55, Destroyed 5/10, GotParried 5/9, LandOnGround 4/16, MoveIntoGround 4/5, LeaveGround 3/7, HitByAttack 3/6, Bounce 2/10, Created 1/1, GotShielded 1/1, MoveIntoWall 1/1 |

Never used with nodes: DropThroughPlatform, EndAttackCharge, EndRespawnPlatform, EndShield, FastFall, JumpFromGround, LandFromTumble, LeaveGround, LedgeDrop, LedgeGetUp, LedgeJump, LedgeTrump, LedgeTrumped, MoveIntoCeiling, ParryAttack, Respawn, ShieldBroken, ShieldedAttack, ShortHop, StartAttackCharge, StartDash, StartShield, StartWaveDash, StoppedAtEdge, Tech, BeginLyingOnGround (26 of 39), plus Projectile_AttackHitOther, Projectile_MoveIntoCeiling, Projectile_MoveOffEdge, Projectile_StartHoming.

A fourth container is per-hitbox: every hitbox entry has `actionContent:{contentList:[…]}`. 361 of 15,233 hitbox entries are non-empty (318 attack, 43 player), 539 nodes — the hit reaction. `StartGrabHoldingAnimation` appears 27 times there, `HealSelf` twice, with `PlaySound` 153, `SetPropertyBool` 52, `GoToAndPlay` 44.

Hooks are **per animation**, not per character only: `EndOrInterruptAnimation` is opened 68 times at animation level against 1 at character level, so the same event can be scripted differently in every animation. 199 of the 283 character+animation hook blocks are empty placeholders, and the 74 character blocks are near-fixed per character (`BeginPlay` and `Death` exist exactly 16 times).

## Action type reference

61 names, 50 used, 11 unused (9 real + sentinels `Null`, `MAX`). Counts are over all 21,016 nodes. "dead" = slots exist but are never enabled. Slot meanings are *inference* unless a literal proves them.

**Control flow / structure (10).** `If` 0 · `If2` 3,257 cond · `ElseIf` 245 cond · `Else` 711 none · `GoToAndPlay` 2,016 bool(dead-false)+int frame+string anim · `GoToAndStop` 0 · `EndAnim` 1,029 float(dead) · `EmptyLine` 116 none · `Comment` 1,188 string (+1 dead float) · `StartInputDetection` 685 int/int/string (input name from `STRINGPARAMDROPDOWN_Inputs`).

**Movement (12).** `MovePlayerX` 1,940 float (−10..60, variable-bound 1,555×) · `MovePlayerY` 21 float (−50..200) · `SetMoveSpeedH` 1,056 float (−13..17; 10 nodes carry a second `0` slot) · `SetMoveSpeedV` 110 float (−20..20) · `EditSpeedH` 91 float (−7..14) · `EditSpeedV` 31 float (−20..25) · `SetMovementVelocityToZero` 47 none · `SetMovementVelocityInDirection` 37 speed 5..15 + angle 0..310 · `SetMovementVelocityFromInputDirection` 98 speed 0..150 + angle −90..90 · `SetExtraVelocityToZero` 12 none · `SetExtraVelocityInDirection` 1 floats 16/−30 · `SetExtraVelocityFromInputDirection` 0.

**Jump / air / edge (4).** `BeginJump` 103 bool(4) (shipped `false,true,true,true` and all-false) + float speed 0..10 · `BeginAirAction` 0 · `JumpFromEdge` 17 none · `BeginLyingOnGround` 17 none.

**State and properties (8).** `SetPropertyBool` 1,520 bool+string · `SetPropertyInt` 140 int (−1..200)+string · `SetPropertyFloat` 108 float (−10..1e6)+string · `SetPropertyString` 0 · `SetTemporaryCharacterProperties` 30 int(dead) + float(11), only slots 0,2,3,4,5,7,8,9 ever enabled (1.1..40) · `RevertCharacterPropertiesToDefault` 15 none · `SetTemporaryAirControlSettings` 533 bool(4)+int(0..240)+float(7)+string (enabled in 115 and always an animation name: `Up air`, `Neutral air`, `Side B`) · `SetTemporaryGroundControlSettings` 66 bool(2)+float(3).

**Combat / special states (5).** `StartChargingSmashAttack` 141 none · `StartUltraPause` 16 none · `EndUltraPause` 16 none · `HealSelf` 2 float (6, 15) · `DamageSelf` 1 float 150.

**Audio / effects (5).** `PlaySound` 2,829 string name (2,550 enabled, 2,549 non-empty) + float volume 0..10 + float pitch 0.3..5 + int(dead); 4 nodes have a second string slot, one holding the text `OnGround,PlaySound(RockCrumble3,)` (Granite) · `PlaySoundFromList` 149 five (sound, volume, pitch) triples = float(10)+string(5) · `CreateEffect` 736 bool + float x (−380..650) + float y (−120..700) + string name (728 enabled, 723 named, 5 empty), plus a second string slot enabled in 736 and empty in 725, one 4-slot variant · `DestroyEffect` 8 string · `SetAnimRate` 0.

**Projectiles (2).** `CreateProjectile` 202 float x + float y (−200..700) + string name (192 enabled, all named, 10 disabled), second string slot non-empty in exactly one, one 4+4 variant · `AccelerateTowardOwningPlayer` 17 float accel 10..1500 + float speed 5..1500, projectile-only.

**Grab (4).** `StartGrabHoldingAnimation` 29 none (27 inside attack-hitbox `actionContent`) · `LaunchHeldPlayers` 79 int 0..20 + float 0..12 + float 0..0.18 + float −90..270 · `ReleaseHeldPlayers` 14 none · `DetachFromActor` 0.

**Variables and math (5).** `AddToVariable` 254 float amount 0..30 + string target (the amount can itself be variable-bound) · `SubtractFromVariable` 36 float+string · `MultiplyVariable` 0 · `DivideVariable` 2 float+string · `SetRandomValue` 1 float 40 + string `Random`.

**Misc (4) and sentinels.** `FlipX` 204 none · `ClearPlayerAlreadyHitArray` 920 int(dead)+float(dead) · `Destroy` 120 float(dead), projectile-only · `LogMsg` 0 · `Null` 0 · `MAX` 0.

Categories exist as `FRAMEACTIONFUNCCAT_Null/_General/_Character/_GeneralIncludingStage/_Projectile`, but the type→category map lives in config, not the save file. Observed split (`Destroy` and `AccelerateTowardOwningPlayer` appear only in projectile scripts, while `MovePlayerX`, `SetMoveSpeedH`, `LaunchHeldPlayers` appear only in character scripts; `DetachFromActor` has 0 uses anywhere) is the *inference* that `GetCurrentAllowedFrameActionTypes` enforces `_Projectile` vs `_Character`.

## Editor UI

Widgets: `UActionsPaneWidget` (instance `actionsPaneWidget`), `PointActionsPane`, `UEventActionsWidget`. The pane is a flat **indented** list, not a tree control: `GetActionOptionInset` supplies indentation, `GetFriendlyActionName` the label (the save file stores only the enum name), `GetActionPriority` an ordering hint. Reconstructed flow (*inference* from function names, all present in the binary):

1. `LoadDefaultActionConfig` reads `ActionConfig.cfg` from `Data/Configs/ActionTypeDefConfigs/`; `PopulateActionTypeDefinitions` fills `FActionTypeDef` records (friendly name, params, category, defaults), looked up via `GetActionTypeDefForActionType`; `FFrameActionFunctionCategory` is the picker grouping.
2. `AddEmptyActionKeyframe` creates the keyframe; `SetAddActionKeyframeButtonVisible` / `SetAddPositionKeyframeButtonVisible` show/hide the add buttons per selection.
3. `LoadActionsIntoUI` renders a `contentList`; `SetActionsPane` switches the edited container; `LoadCurrentlySelectedAttackHitboxActionsIntoUI` loads a hitbox's `actionContent` into the same pane (the 361 hitbox scripts above).
4. `CreateActionInstance` appends a type filtered by `GetCurrentAllowedFrameActionTypes`; three shortcuts prefill from the current selection — `AddEffectActionToKeyframe`, `AddProjectileActionToKeyframe`, `AddSoundActionToKeyframe` — which explains the 2,829 `PlaySound`, 736 `CreateEffect` and 202 `CreateProjectile` nodes and the 10 projectile nodes whose name slot was never filled.
5. `PointActionsPane` edits the selected node via `SetActionBoolParam`, `SetActionIntParam`, `SetActionFloatParam`, `SetActionStringParam`, `SetActionVectorParam`, `SetActionParamEnabled`, `SetActionParamEntryType`, `SetActionParamVariableName`, `SetActionParamInequalityOperator`. Labels come from `GetBoolActionParameterName` / `Get*ActionParameterName` (config-driven). Pickers: `STRINGPARAMDROPDOWN_` + `AnimationNames`, `SoundNames`, `MusicNames`, `EffectNames`, `CollisionEffectNames`, `ProjectileNames`, `Inputs`, `BoolVariable`, `IntVariable`, `FloatVariable`, `StringVariable`, `None`.
6. Deletion: `DeleteActionNotHandled` (a delete nothing claimed), undo entry `RevertActions`, event editor `CreateEventOptionUIAndReturnActionList`. The only copy/paste-looking strings (`CopyActionTriggered`, `PasteActionTriggered`, `MoveAction`, `RemoveAction`) are input-mapping names; **no in-script move or reorder operation is evidenced**, matching the inventory's finding that keyframes cannot be moved either.

`ActionConfig.cfg` sits inside `Content/Paks/SmackStudio-WindowsNoEditor.pak` (8,803,384,309 bytes). The footer decodes (version 11, index at 8,801,653,576, size 777,904) but the index block does not start with a valid `FString` (first int32 = 96,778,736), so it is encrypted/encoded. Consequence: **parameter labels, slot names, per-type slot counts and category assignment are unknown**; only positions and observed values are.

## What our editor needs

1. **Ordered forest, not a tree**: list order is execution/sibling order, `parentActionUniqueId` gives depth, `-1` is root, 2,367 scripts have multiple roots.
2. **Ids per script**: allocate `max+1`, allow gaps and `-1`, never reuse, never renumber on delete.
3. **Key scripts by (owner, animation, frame, timelineId)**: owners are character, animation, projectile and hitbox `actionContent`; multiple Action lanes per animation are normal (405/960 animations) and lane name/type/visibility/enabled are editable.
4. **Round-trip verbatim**, including `actionString`, the five legacy `*Params` arrays, `vector2DActionParams`, `hidden`, `enabled`, `bitwiseOperators`, stale disabled slots and any extra trailing slots; unknown `actionType` values must survive as opaque.
5. **Offer all 61 types** with our own parameter definitions; the 11 unused ones must be *authored* (their layouts cannot be inferred) and marked unverified.
6. **Typed slot editor** (`enabled`, `entryType`, value, `variableName`) with a picker over local + global + built-in names — a user-variable-only picker is wrong for 2,828 of 5,128 references. Renaming a variable must rewrite references or warn.
7. **Condition editor**: one comparison, 4 data types, 6 operators, `hidden` flag; disable multi-condition authoring until semantics are known (0 shipped multi-conditions, empty `bitwiseOperators`).
8. **Do not promise runtime execution.** Display, edit and re-serialize are safe; execution needs the interpreter's evaluation order, which is not in the data.
9. Keep `hidden` a view flag and `enabled` a real skip flag, and add node copy/paste/move, which the shipped editor does not evidence.

## Open questions

- **`If2` vs `If`**, and **`ElseIf`/`Else` binding**: the chain is flat siblings, so a reader must attach `Else` to the preceding `If2`/`ElseIf` at the same level; no end-of-chain marker exists. 0 scripts have `Else` without `If2`, so the pairing rule is consistent but unverified in the negative direction.
- **`GoToAndPlay`**: meaning of the always-false bool; what an empty target with a non-zero frame means (994 nodes); whether the int is a frame of the current or the target animation (988/1,022 fit the target, 22 do not, 12 name missing animations, which argues against compile-time validation). `GoToAndStop` has 0 uses.
- **`StartInputDetection`**: are the two ints (0..170 and 0..300) a frame window, a window plus buffer, or something else; how the window relates to the following `If2` on `*KeyDownForFrameEvent` (the shipped idiom).
- **Unrecoverable slot meanings**: the 4 `BeginJump` bools; `GoToAndPlay`'s bool; the 4 bools / 7 floats of `SetTemporaryAirControlSettings`; the 11 floats of `SetTemporaryCharacterProperties` (only 8 of 11 slots ever used); 3 floats of `LaunchHeldPlayers`; `ClearPlayerAlreadyHitArray`'s dead slots.
- **Extra trailing slots** on `CreateEffect` (4/4), `CreateProjectile` (4/4), `PlaySound` (2 strings), `SetMoveSpeedH/V`, `EditSpeedH`: newer schema, legacy schema, or user-added arguments? One contains a script-like string, hinting at an importer path.
- **Runtime effect of `hidden`, `enabled`, and `-1` ids.**
- **Parameter labels, canonical slot counts and categories** are locked in `ActionConfig.cfg` inside the encrypted pak.
- **Legal `SetProperty*` names** (free-form strings) and how `Invincible`, `SuperArmor` etc. map to engine state.

## Evidence

| claim | source | field / string | number |
| --- | --- | --- | --- |
| 61 action types exist | `smack-strings.txt` | `^FRAMEACTIONTYPE_` unique | 61 |
| used in shipped data | 16 characters + 106 projectiles | `actionType` | 50 |
| nodes / scripts measured | same | every `contentList` | 21,016 / 10,558 |
| node key set fixed | same | 17 keys, 1 order | 1 |
| `actionString` empty | same | `actionString` | 0 |
| legacy + vector2D params unused | same | `*Params`, `vector2DActionParams` | 0 |
| `hidden` / `enabled:false` | same | `hidden`, `enabled` | 9,808 / 1 |
| unassigned ids | same | `uniqueId:-1` | 5,228 (4,291 whole scripts) |
| id uniqueness / density | same | duplicates, gaps | 0 dup, 5,574 dense, 693 gapped, max 32 |
| parent-before-child / contiguity | same | index comparison | 0 / 0 violations |
| roots / multi-root scripts | same | `parentActionUniqueId:-1` | 13,989 / 2,367 |
| depth histogram | same | parent chain | 13,989/3,956/2,019/927/124/1 |
| id namespace per script | same | same id, different type, one animation | 9,815 |
| action timelines | same | `animationTimelines[type=Action]` | 1,601 (405 animations >1) |
| keyframe entries | same | `actionKeyframesDict_keys` | 9,576 |
| conditions / containers | same | `inequalities` | 3,502 / 3,502 |
| types never used | same | `actionType` | 11 (incl. `If`, `GoToAndStop`, `LogMsg`) |
| slot-count variance | same | typed array length | `SetMoveSpeedH` 1,046×1 vs 10×2 |
| multi-condition / bitwise | same | `length>1`, `bitwiseOperators` | 0 / 0 |
| condition operands all variables | same | `entryType` | 3,502 |
| dataType / operator spread | same | `CUSTOMVARIABLE_*`, `ACTIONOPERATOR_*` | 2,639/515/344/4 · 2,808/328/273/59/32/2 |
| variable references | same | `PARAMENTRYTYPE_variable` | 5,128 = 1,992 local / 308 global / 2,828 built-in |
| local / global variables | 16× `character.txt` | `localVariables`, `globalVariables` | 90 / 133 in 13 chars |
| local variable types and flags | same | `variableType`, `reset*`, `uniqueId` | Float 34/Bool 28/Int 28/String 0; 44+27 resets; 1..10 |
| placeholder descriptions | same | `description == "Description"` | 173 / 223 |
| event hook strings | `smack-strings.txt` | `^EPP_` unique | 56 (15 projectile, 2 sentinels) |
| event hook blocks/nodes | data | `eventActionLists` | 74+209+43 blocks, 400 nodes, 199 empty (char+anim) |
| hitbox action containers | data | `actionContent` | 361 of 15,233 entries, 539 nodes |
| `GoToAndPlay` targets | data | `stringActionParams[0]`, `intActionParams[0]` | 2,016 · 994 empty · 988/1,022 in range |
| property names | data | `SetProperty*` string | 1,141 resolve to variables, 530 built-in |
| hooks per animation | data | animation-level `eventActionLists` | 68 EndOrInterruptAnimation blocks |
| config is external | `smack-strings.txt` | `ActionConfig.cfg`, `Data/Configs/ActionTypeDefConfigs/` | 1 |
| pak index unreadable | `SmackStudio-WindowsNoEditor.pak` | footer v11, index @8,801,653,576 | first int32 96,778,736 |
