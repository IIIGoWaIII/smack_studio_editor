# The character document

`<character>/character.txt` is the whole character as one JSON object: rig, layers, 60 animations, keyframes, variables and the movement stats, written by `UCharacterSaveAndLoadLib` around the `FCharacterData` struct next to `/texturesData.txt` / `/texturesDataBinary.txt`. The 16 shipped files total **457.7 MB**, median 20.3 MB: Fintail 7.66 MB, Ari 11.19 MB, **Buster 90.74 MB** (1,722,631 numeric tokens). The reader must tolerate very large `JSON.parse` inputs.

## Top-level schema

All 16 characters have **exactly 33 top-level keys, same order, same JSON types** (0 deviations); the 0.41/0.42 template copies and `Characters_special/Granbag` agree.

| key | type | observed across 16 characters | distinct |
| --- | --- | --- | --- |
| `uniqueId` | string | `""` in 16/16 | 1 |
| `name` | string | `""` in 16/16 | 1 |
| `versionNumber` | string | `"0.42"` in 16/16 | 1 |
| `stringIsCleaned` | bool | `true` in 16/16 | 1 |
| `globalVariables` | array | 0 (Antagon, Ari, Kaien) .. 31 (Lucille); 133 entries | 10 lengths |
| `walkSpeed` | number | 1.8300000429153442 (Buster) .. 3.5999999046325684 (Spry) | 13 |
| `runSpeed` | number | 4.599999904632568 (Buster, Eben & Flo) .. 6.800000190734863 (Spry) | 13 |
| `accel` | number | 20 (Ari, Nimbi) .. 40 (Tate) | 8 |
| `friction` | number | 10 (Ari) .. 24.5 (Granite) | 13 |
| `airSpeed` | number | 3.799999952316284 (Granite, Lucille) .. 5 (Ari) | 8 |
| `airFriction` | number | 1.5 (Nimbi) .. 2.5 (Ari) | 5 |
| `airAccel` | number | 15 (Dagen) .. 35 (Tate) | 10 |
| `fallSpeed` | number | `0` in 16/16 | 1 |
| `fastFallSpeed` | number | `0` in 16/16 | 1 |
| `accelY` | number | 0.6000000238418579 (Nimbi) .. 1.399999976158142 (Buster) | 9 |
| `jumpSpeed` | number | 7.5 (Nimbi) .. 11.199999809265137 (Katsuro) | 13 |
| `jump2Speed` | number | `0` in 16/16 | 1 |
| `maxJumps` | number (int) | 2 .. 5 (Lotus); 2 in 13/16, 3 in 2, 5 in 1 | 3 |
| `defenseMultiplier` | number | 1.2000000476837158 (Nimbi) .. 2.049999952316284 (Buster) | 13 |
| `ySize` | number | `0` in 16/16 | 1 |
| `xSize` | number | `0` in 16/16 | 1 |
| `scale` | number | 0.7699999809265137 (Ari) .. 1.0800000429153442 (Tate) | 6 |
| `shieldScale` | number | `1` in 16/16 | 1 |
| `gltfNodeIndexToBoneIndexMap` | object | `{}` in 16/16 | 1 |
| `animationRigs` | array | 1 rig (`AnimRig_0`), 6 bones (Fintail) .. 30 (Lucille) | 1 length |
| `localVariables` | array | 1 (Dagen) .. 10 (Katsuro, Nimbi); 90 entries | 10 lengths |
| `animationGroups` | array | 8 in 16/16, uniqueIds `0,1,7,2,3,4,6,8` | 1 |
| `animations` | array | 60 in 16/16 (960 total) | 1 length |
| `globalCanvasScale` | number | `1` in 16/16 | 1 |
| `globalCanvasOffsetX` | number | `0` in 16/16 | 1 |
| `globalCanvasOffsetY` | number | `0` in 16/16 | 1 |
| `globalCanvasOffsetZ` | number | `0` in 16/16 | 1 |
| `eventActionLists` | array | 3 (Buster, Dagen, Kaien) .. 7 (Ari, Lotus); 74 entries | 5 lengths |

3 strings + 1 bool + 22 numbers + 7 composites = 33. Composites, briefly: `animations[]` has 33 keys — `staticSpriteSheets, uniqueId, name, numFrames, animationGroupUniqueId, enabled`, eight parallel `*KeyframesDict_keys/_timelineIds/_values` triplets (bakedSprite, sprite, action, playerHitbox, attackHitbox, triggerHitbox, animationRig, grabLocator, stageObjectTransform), `eventActionLists`, `animationTimelines`. `animationRigs[]` has 12 — `uniqueId, name, bones, meshes, gltfBoneToMeshKeys, gltfBoneToMeshValues, fbxAssetName, bindTransformList, temporaryBindTransformList, previewTransformList, animationRigLayers, outlineEnabled`; `temporaryBindTransformList` is `[]` in all 16. `eventActionLists[]` is `{eventType, actionContainer}`: `EPP_BeginPlay`, `EPP_Update`, `EPP_Death` (16 each), `EPP_LandOnGround` 11, `EPP_LedgeGrab` 6, `EPP_AttackHitOther`/`EPP_HitByAttack` 2 each, one each of `EPP_EndOrInterruptAnimation`, `EPP_WalkOffEdge`, `EPP_GotShielded`, `EPP_MoveIntoWall`, `EPP_EndDash`.

## Dead and misleading fields

| field | evidence | verdict |
| --- | --- | --- |
| `xSize`, `ySize` | `0` in 16/16 and in all 9 template/special files; `scale` carries size (0.77..1.08); no label string, no property getter by that name | dead (inference); present since 0.36, never written |
| `fallSpeed`, `fastFallSpeed` | `0` in 16/16, no label, no tooltip in the dump | dead; vertical motion is `accelY` + `jumpSpeed` (inference) |
| `jump2Speed` | `0` in 16/16, but has a tooltip: "Upward launch speed. If left at 0, the player's regular jump height will be used." | live field, unused by shipped content |
| `shieldScale` | `1` in 16/16, no label, no tooltip | written, not authored (inference) |
| top-level `uniqueId`, `name` | `""` in 16/16; identity is the folder (`charactersFolderName`, `CharacterLookupDict`, `CharacterName`) | never filled by the game |
| `globalCanvas*` | constant `1`/`0` in 16/16, yet keyframes override canvas **1,549 times** | baseline, not dead (see §14) |

**`versionNumber` gates schema migration — measured.** Key count is a function of it:

| version | keys | missing vs 0.42 | file |
| --- | --- | --- | --- |
| `"0.36"` | 26 | `stringIsCleaned`, `shieldScale`, `gltfNodeIndexToBoneIndexMap`, `globalCanvasScale/OffsetX/Y/Z` | `Characters_template/Blank - template` |
| `"0.40"` | 29 | `globalCanvasScale/OffsetX/Y/Z` | `Characters_template/Granite` |
| `"0.41"` | 33 | — | 6 template copies + `Characters_special/Granbag` |
| `"0.42"` | 33 | — | 16/16 shipped characters |

The 0.36 key order is a subsequence of the 0.42 order and the 0.40 fields sit *between* existing keys, so fields are emitted in struct-declaration order and were inserted in place, not appended. No version constant or comparator (`"0.42"`) exists in the binary.

**`stringIsCleaned`** is the only cleaning-related game string besides `SANITIZE` and `CleanUpAllUnusedHitboxes`. It appears exactly at the 0.40 bump and is `true` in all 17 files that have it. Inference: a one-shot migration flag (names/descriptions already cleaned), now inert and never read.

**Rotations are two independent channels.** Of 472,478 bone transforms, `rotation` is exactly `0` in 119,877, `tilt` in 288,159, `spin` in 317,427; 61,480 have all three Euler values `0` with a non-identity quat, 250 have all-zero Euler with an identity quat. `rotationQuat` has unit norm in **472,478/472,478** (0 violations). The two do not encode the same angle: of 27,105 rotations ≥ 1e10 only 167 reproduce the quat's y-yaw within 1°. Treat them as separate stored channels; never regenerate one from the other.

## glTF rig import map

Shape and size, identical in all 16 characters:

```
"gltfNodeIndexToBoneIndexMap":\r\n\t{\r\n\t},   // 0 keys, 16/16
"meshes":\r\n\t\t\t{\r\n\t\t\t},               // 0 keys, 16/16
"gltfBoneToMeshKeys": [], "gltfBoneToMeshValues": [], "fbxAssetName": ""
```

Binary evidence naming the mechanism and types: `gltfNodeIndexToBoneIndexMap`, `gltfNodeIndexToBoneIndexMap_Key`, `gltfBoneToMeshKeys`, `gltfBoneToMeshValues`, `meshes`, `meshes_Key`, `fbxAssetName`, and the UStruct `FAnimationRigMeshData`. `AnimationRigCopy` is a different UStruct (rig copy/undo), serialised in no shipped file. The `_Key` suffixes prove both are `TMap`s, which the writer emits as JSON objects with stringified keys.

Role (inference — every shipped rig was authored in the editor, so the shape is unobservable): the top-level map is `source node index → rig boneIndex`, so an imported skeleton can be re-identified on re-import; `meshes` maps mesh name → `FAnimationRigMeshData`; `gltfBoneToMeshKeys/Values` is the parallel `boneIndex → mesh` lookup for bones driving more than one mesh. Keep all five fields, round-trip them verbatim, and treat a non-empty map as an imported rig that must not be re-indexed.

## Variables

Both scopes use one identical 10-key shape (133 global + 90 local = 223 entries):

```json
{"name":"sideB","description":"Description","uniqueId":1,"variableType":"CUSTOMVARIABLE_Boolean",
 "defaultBooleanValue":false,"defaultIntValue":0,"defaultFloatValue":0,"defaultStringValue":"",
 "resetOnDeath":true,"resetOnReturnToIdle":true}
```

- Types: `CUSTOMVARIABLE_Boolean` 138, `_Integer` 47, `_Float` 37, `_String` 1 (Spry's `SideB_GrenadeThrowDirection`, `defaultStringValue: ""` — "Up"/"Down"/"Forward" are set at runtime).
- All four defaults always present regardless of type; unused ones hold `false`/`0`/`0`/`""`.
- `uniqueId` is scoped to its list and restarts at 1, so global and local ids collide (Buster: global 1..4, local 1..6). Order is insertion order, not id order — Ari locals are `4,5,1,2,3,6,7,8,9`, Lotus globals `1-4,6-8,10-15`. Allocate `max(id)+1` per scope.
- `description` is the only place `\"` escapes occur in the file.

Resolution, scoping and `PARAMENTRYTYPE_variable` binding belong to `docs/features/09-action-scripting.md`; this document owns storage only.

## Character properties UI

The binary calls the panel the **Stats** window (string `Stats`; the revert tooltip reads "…to the default values set in the Stats window"). Access is name-addressed, not one function per field: `SetCharacterPropertyFloat` / `SetCharacterPropertyInt` (74340, 74341) set, `GetCharacterPropertyFloat` / `GetCharacterPropertyInt` (45831, 45832) populate rows, `PreCharacterPropertiesApplied` (69006) fires on apply, and a `RevertCharacterProperties_UndoEntry` (71804) goes onto `UndoEntryStack_revertCharacterProperties` (82555). Action-script counterparts exist: `FRAMEACTIONTYPE_RevertCharacterPropertiesToDefault`, `_SetTemporaryCharacterProperties`, `_SetPropertyFloat/Int` (43235, 43251, 43246-47).

No `CharacterPropertiesPane` class and no `SetCharacterPropertiesVisible` exist — the only named properties pane is `USpriteLayerPropertiesPaneWidget`. So the rows are built inside `CharacterEditorScreenWidget` from a data-driven list (inference), with Apply/Revert semantics like the rig panes: apply fires `PreCharacterPropertiesApplied`, then pushes the revert undo entry; the revert action's tooltip is "Revert all character properties used to govern movement to the default values set in the Stats window. This is used to revert changes made using Set Character Properties."

Each row's tooltip states its intended range, and every stated range contains the shipped data — which identifies the label→field mapping:

| UI string | field | tooltip (line) | shipped |
| --- | --- | --- | --- |
| `Max Walk Speed` (61706) | `walkSpeed` | "Standard range: 2-4" (61995) | 1.83 .. 3.60 |
| `Run Speed` (72122) | `runSpeed` | "Dash speed … 4-8" (33199, inferred) | 4.60 .. 6.80 |
| `Acceleration` (20851) | `accel` | "20-40" (33920) | 20 .. 40 |
| `Friction` (44346) | `friction` | "10-30" (18619) | 10 .. 24.5 |
| `Max Air Speed` (61703) | `airSpeed` | "3-5" (61987) | 3.80 .. 5.00 |
| `Air Friction` (21445) | `airFriction` | "0.5-3" (18620) | 1.50 .. 2.50 |
| `Air Acceleration` (21443) | `airAccel` | "10-40" (33921) | 15 .. 35 |
| — (18617) | `accelY` | "accelerate downward … 0.5-2.0" | 0.60 .. 1.40 |
| `Jump Speed` (55515) | `jumpSpeed` | "5-20" (83766) | 7.50 .. 11.20 |
| — (82891) | `jump2Speed` | "if left at 0 …" | 0 |
| `Max Jumps` (61705) | `maxJumps` | "Standard value: 2" (61992) | 2 .. 5 |
| `Defense Multiplier` (33623) | `defenseMultiplier` | "1.0-2.5" (18616) | 1.20 .. 2.05 |

Not exposed: `fallSpeed`, `fastFallSpeed`, `xSize`, `ySize`, `shieldScale` (no label, no tooltip). `scale` and `globalCanvas*` are edited elsewhere (`RevertGlobalCanvasSettings_UndoEntry`). Authoring grids show in the data: `accel` on 1 (…33.5, 37, 40), speeds on 0.1, `defenseMultiplier` on 0.01 — all stored as float32 and written as 17-digit doubles, which is why `1.8` appears as `1.8000000715255737` (13/16 `defenseMultiplier`, 13/16 `scale`, 12/16 `walkSpeed`).

## Validation and sanitiser

Measured over the 16 shipped files (472,478 transforms, 8,554,907 numeric tokens):

| defect | count |
| --- | --- |
| `NaN`/`Infinity` literals | 0 in the 16; **7** in `Characters_template/Blank - template`, all `"tilt": -nan` (lines 16873, 18230, 20454, 22841, 24198, 26278, 28514) → `JSON.parse` throws at byte 449,160 |
| float32 **denormals** (`0 < abs(v) < 1.1754943508e-38`) | **315,625** (`tilt` 149,394, `rotation` 102,549, `spin` 63,682), e.g. `1.401298464324817e-45` (= bits 1), `6.488011889823903e-43` (= bits 47): integer memory read as float |
| Euler `abs(v) >= 1e10` | `spin` **20,475** (4.3%), `rotation` **27,105**, `tilt` **645** (Granite: 0 spin) |
| Euler `abs(v) >= 1e30` | `spin` 2,328, `rotation` 6,550; extremes `spin` ±3.4028234663852886e38, `rotation` -3.275482588753818e38, `tilt` -3.208597692252048e38 |
| exactly `±FLT_MAX` (3.4028234663852886e38) | **4**, all Lucille `spin` — the uninitialised-float signature |
| distinct absurd values | 19,484 `spin`, 10,588 `rotation` → garbage is unique per occurrence, no whitelist possible |
| Ari's `7.006e+29` | **4**: `7.0065592834823102e29`, `7.0062328735110142e29`, `7.0060998916708566e29`, `7.0060636238962682e29`, all in `animationRigs[0].bindTransformList` beside `tilt` denormals |
| dangling transient textures | **369** refs, 365 distinct, in **16/16** files (13 Katsuro/Spry .. 30 Galvan), all at `animations[].staticSpriteSheets[]`, e.g. `Texture2D'/Engine/Transient.Texture2D_2147479866'`; ids 878..2147480177 |
| empty `uniqueId` | **10,028** = 16 top-level + **10,012/10,012** sprite `contentList[].uniqueId`; sprites are keyed by `timelineId` only |
| sloppy floats | 99.7% of tokens carry 10+ significant digits, e.g. `0.76999998092651367` |

Sanitiser rules, in order (lossless for the shipped 16 except where noted):

1. **Tolerant parse**: rewrite `-nan`, `nan`, `inf`, `-inf` (defensively also trailing commas) before `JSON.parse`. `-nan` is glibc spelling, not MSVC `-nan(ind)`, so at least one shipped file was not written by the Windows build (inference).
2. **Euler**: map `abs(v) < FLT_MIN`, non-finite, and `abs(v) >= 1e10` to `0` with a warning. Never touch `rotationQuat`; never derive Euler from it.
3. **Quat**: assert `|norm(q) - 1| <= 1e-3` (0 violations shipped) and normalise; identity if the norm is 0.
4. **Dangling textures**: `/Engine/Transient` paths are runtime pointers with no on-disk meaning — drop the containing array element, report the count, never invent a name.
5. **Empty ids**: `""` is legal for sprite entries; do not "repair" it.
6. **Ranges**: tooltip ranges are UI hints only — never clamp silently on save; keep `maxJumps` integral and `scale > 0`.

## Round-trip and formatting

Byte grammar, verified over all 16 files:

- `{` + CRLF, one tab per depth, `": "` after every key (296,015 in Ari), `,\r\n` between members, closing `}` on its own line, **no trailing newline** (tail is `\r\n}`).
- Object-valued members put the brace on a **new line** (`"rotationQuat":\r\n\t\t\t\t\t{`); arrays keep the bracket on the key line (`"bones": [\r\n`). Ari: 8,452 newline-braces, 0 same-line braces.
- Empty array inline `[]` (32,245 in Ari); empty map `"key":\r\n\t{\r\n\t}` (2 in Ari); no `{}` anywhere.
- Strings: only `\"` (194 across all 16); zero non-ASCII bytes, zero `\u` escapes, no `\/`.
- Keys in struct order, fixed 33-key list, never sorted.
- **Numbers are `%.17g` of the exact double with round-half-even.** Proof: all **8,554,907** numeric tokens reproduce exactly (0 mismatches), including `-0` (20,159 occurrences — JS `String(-0)` loses the sign) and 604,304 exponent tokens (`e+37`, `e-43`; always ≥2 exponent digits, always signed). `toPrecision(17)` alone gets 99.75% of Ari right (413/164,767 differ in the last digit) because JS rounds ties up; correct writing needs exact BigInt decimal conversion.

Writer requirements: keep the **raw lexeme** of every number it did not edit (not the parsed double), preserve `-0`, the tab/CRLF grammar, fixed key order, empty-map vs empty-array forms, `\"` escaping, no trailing newline, and unknown keys in place. Save target is `Data/Characters_custom/<name>/character.txt` with the previous copy in `Data/Characters_custom_backups/` (strings 33214-33216).

## What our editor needs

1. **Typed schema** — `packages/core/src/format.ts` types `name`, `versionNumber`, `scale`, `shieldScale`, canvas, rigs, groups, animations but is missing 20 top-level fields. Add all 33 keys, `Variable`, `EventActionList`, and the rig's `meshes` / `gltfBoneToMesh*` / `fbxAssetName`.
2. **Tolerant reader** — pre-scan non-finite tokens, then parse; keep the raw source text beside the tree so untouched numbers re-emit verbatim and an unmodified character saves byte-identically.
3. **Sanitiser** — the six rules above, reporting per-field counts instead of silently mutating.
4. **Stats panel** — one row per exposed property, authored-grid numeric entry, tooltip range, Apply/Revert, one undo entry per apply; dead fields hidden from the UI but kept in the document.
5. **Variables editor** — two scoped lists, type picker, four defaults, description, `resetOnDeath`, `resetOnReturnToIdle`, `max(id)+1` allocation, revert-undo.
6. **Writer** — fixed key order, tab/CRLF grammar, exact `%.17g` half-even formatting, raw-token passthrough, unknown fields preserved.

## Open questions

- Is `Characters_template/Blank - template` (0.36, 7 `-nan`) still read when creating a character? If yes the shipped editor tolerates `-nan`; if no it is dead weight.
- What did `stringIsCleaned` clean? No reader string exists; only the 0.40 bump hints.
- `runSpeed`'s tooltip is inferred from "Dash speed"; there is no `Run Speed` tooltip.
- Does the game clamp absurd Euler at load, or merely never evaluate 2D mode for those bones? Static data cannot tell; zeroing is the only defensible sanitiser choice.
- `meshes` / `gltfBoneToMesh*` shapes are unobservable — every shipped rig is empty.
- Are sprite `contentList[].uniqueId` values ever filled at runtime, or permanently unused?

## Evidence

| claim | source | field / selector | number |
| --- | --- | --- | --- |
| 16 characters, identical 33-key order | `Data/Characters/*/character.txt` | `Object.keys` diff | 0 deviations |
| document size | same | `statSync().size` | 457.7 MB total; Buster 90.74 MB |
| constant scalars | same | `uniqueId, name, versionNumber, stringIsCleaned, shieldScale, fallSpeed, fastFallSpeed, jump2Speed, xSize, ySize, globalCanvas*` | 1 distinct each |
| schema versions | `Characters_template/*`, `Characters_special/Granbag` | `versionNumber` + key count | 0.36→26, 0.40→29, 0.41/0.42→33 |
| `stringIsCleaned` only at 0.40+ | same | key presence | 17/17 `true` |
| glTF fields empty | 16 characters | `gltfNodeIndexToBoneIndexMap, meshes, gltfBoneToMeshKeys/Values, fbxAssetName` | 0 / 0 / 0 / `""` |
| glTF type names | `smack-strings.txt` | `gltfNodeIndexToBoneIndexMap_Key`, `AnimationRigMeshData`, `meshes_Key` | 100333-100336, 21955 |
| variables | 16 characters | `globalVariables` + `localVariables` | 133 + 90, 1 shape, 4 types |
| ids collide across scopes | 16 characters | `uniqueId` sequences | both scopes start at 1 |
| property setters | `smack-strings.txt` | `Set/GetCharacterPropertyFloat/Int` | 74340-41, 45831-32 |
| panel is "Stats" | same | `Stats`, revert tooltip, `Revert Character Stats To Default` | 77003, 71799, 71798 |
| undo entries | same | `RevertCharacterProperties_UndoEntry`, `UndoEntryStack_revertCharacterProperties` | 71804, 82555 |
| `NaN` in shipped data | `Characters_template/Blank - template` | `"tilt": -nan` | 7 |
| denormals | 16 characters | `0 < abs(v) < FLT_MIN` on `tilt/rotation/spin` | 315,625 |
| absurd Euler | 16 characters | `abs(v) >= 1e10` | 20,475 / 27,105 / 645 |
| `±FLT_MAX` sentinel | Lucille | `spin` | 4 |
| Ari `7.006e+29` | Ari | `spin` in `bindTransformList` | 4 |
| quat always unit | 16 characters | `abs(norm-1) > 1e-3` | 0 of 472,478 |
| Euler ≠ quat | 16 characters | rotation ≥1e10 vs quat y-yaw <1° | 167 agree / 26,938 not |
| transient textures | 16 characters | value contains `/Engine/Transient` | 369 refs, 365 distinct |
| sprite ids empty | 16 characters | `spriteKeyframesDict_values[].contentList[].uniqueId == ""` | 10,012 / 10,012 |
| canvas overrides | 16 characters | `overrideCanvasScale/Offset*` non-default | 1,549 |
| number format | 16 characters | `(?<=: )(-?\d+\.?\d*(?:e[+-]?\d+)?)(?=[,\r\n])` re-rendered `%.17g` half-even | 8,554,907 tokens, 0 mismatches |
| `-0`, CRLF, tabs | 16 characters | token `-0`; tail bytes; indent scan | 20,159; tail `\r\n}`; 8,452 newline-braces, 0 `{}` |
