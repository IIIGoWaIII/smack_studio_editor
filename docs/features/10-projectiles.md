# Projectiles

Projectiles are **per-character sub-documents**, not a global library. Each character owns `Data/Characters/<Character>/Projectiles/<ProjectileName>/`, and every folder is a complete mini-character: `projectile.txt` + its own atlas + its own sprite-rect table. There is no character-level projectile list on disk; the character refers to a projectile only by **name string** inside the `FRAMEACTIONTYPE_CreateProjectile` action.

## On-disk layout

`106` projectile folders across the 15 characters that have a `Projectiles/` dir; `463` files, `23,100,924` bytes. `Antagon` has **no** `Projectiles/` folder and `0` CreateProjectile actions (its 150 "Projectile" string hits are all `reflectProjectiles` hitbox flags). Counts: Ari 4, Buster 4, Cora 11, Dagen 15, Eben & Flo 6, Fintail 8, Galvan 11, Granite 2, Kaien 2, Katsuro 6, Lotus 7, Lucille 10, Nimbi 5, Spry 7, Tate 8.

Inventory over all 106 folders: `projectile.txt` 106, `texturesDataBinary.txt` 106, `atlas0.png` 101, `atlas1.png` 100, `texturesData.txt` 50.

| Folder | atlas0 | atlas1 | projectile.txt | texturesData.txt | texturesDataBinary.txt |
|---|---|---|---|---|---|
| `Granite/Projectiles/Boulder` | 69,746 (1024²) | 41,899 (512²) | 60,440 | 19,813 | 880 |
| `Kaien/Projectiles/Fireball` | 10,687 (256²) | 97 (32²) | 25,115 | 6,673 | 345 |
| `Nimbi/Projectiles/sidestrong` | 395,508 (1024²) | 97 | 78,966 | 15,441 | 823 |
| `Ari/Projectiles/Omni Blade` | — | — | 1,119 | — | 59 |

- `atlas0.png` = colour atlas; sizes 32² (11), 64² (4), 128² (16), 256² (19), 512² (32), 1024² (14), 2048² (3), 4096² (2). `atlas1.png` = second channel (normal/depth): `20` are real (>32²), `80` are 32² placeholders. A real atlas1 means the same 2.5D/depth treatment as character layers.
- `texturesData.txt` is the editor-side rect table: `textureEntryList[]` of `{name, texture, atlasIndex, textureX, textureY, textureWidth, textureHeight, tag}` with `tag: "Editor"`, names `staticSprite_Animation_0_0`, and `texture` pointing at a **transient** texture (`Texture2D'/Engine/Transient.Texture2D_16082'`) — a source-import cache, not a runtime atlas map. `texturesDataBinary.txt` is the same data binary-serialized (magic `C1 83 2A 9E`, then zlib `78 9C`).
- 5 folders are sprite-less shells: `Ari/Omni Blade` (1,119 B, `animations: []`), `Dagen/UltraFireballddd`, `Fintail/waterShot`, `Fintail/Wave`, `Lucille/Icicle drop`.
- Editor scratch: `Data/Temp/CharacterEditor/Projectiles/` and `Data/Temp/CharacterEditor/Projectiles/Projectiles` (created on demand; this install has only `Data/Temp/CharacterEditor/SpriteExportPreview.png`).

## Document schema

All 106 files have **exactly the same 42 top-level keys**, all `versionNumber: "0.42"`:

```
uniqueId name versionNumber stringIsCleaned
physicsBasedMovementEnabled initialVelocityX initialVelocityY gravityScale maxFallSpeed
propulsionEnabled initialSpeed movementAngleDegrees airAcceleration groundAcceleration
maxSpeed minSpeed homingEnabled homingRange homingRotationRate keepHomingTarget
halfHeight destroyOnLanding maxFallSpeedToStartMovingOnGround floorBounceSpeedMultiplier
lifetime canHitOwnPlayer preventHitOwnPlayerTime destroyOnHittingPlayer hp destroyUltraFill
stickOnHittingPlayer scale
animationRigs localVariables animationGroups animations
globalCanvasScale globalCanvasOffsetX globalCanvasOffsetY globalCanvasOffsetZ eventActionLists
```

Sample (`Kaien/Projectiles/Fireball/projectile.txt`, tab-indented JSON, same shape as `character.txt`): `uniqueId "Projectile1"`, `name "Fireball"`, `physicsBasedMovementEnabled:false`, `propulsionEnabled:true`, `initialSpeed 5`, `maxSpeed 6`, `minSpeed 6`, `movementAngleDegrees 0`, `gravityScale 0`, `halfHeight 20`, `destroyOnLanding:true`, `lifetime 2`, `hp 5`, `destroyUltraFill 5`, `destroyOnHittingPlayer:true`, `scale 1`. `Granite/Boulder`: `physicsBasedMovementEnabled:true`, `initialVelocityX 5`, `initialVelocityY 2.5`, `gravityScale 5`, `maxFallSpeed 8.3`, `minSpeed 1.6647`, `groundAcceleration -1`, `homingEnabled:true`, `halfHeight 50`, `floorBounceSpeedMultiplier 0.75`, `lifetime 2.5`, `canHitOwnPlayer:true`, `preventHitOwnPlayerTime 0.5`, `hp 6`, `destroyUltraFill 6`. `26` of 106 have `scale != 1` (0.31 … 1.4).

**The projectile carries a full animation set, like a character.** `animationGroups` is always the single `{"name":"Primary animations","uniqueId":0}`; `animations` is `Main` + `Destroy` in 105 of 106 (Omni Blade has none), `Main.numFrames` 0–321, and `37` projectiles have a **0-frame `Destroy`** (destroy instantly, no animation). Each animation reuses the character animation shape: `staticSpriteSheets[]`, `numFrames`, `bakedSpriteKeyframesDict_*`, `spriteKeyframesDict_keys|_timelineIds|_values`, `actionKeyframesDict_*`, `attackHitboxKeyframesDict_*`, `playerHitbox/triggerHitbox/animationRig/grabLocator/stageObjectTransformKeyframesDict_*`, `eventActionLists`, `animationTimelines`. `78` of 106 define `attackHitboxKeyframesDict` entries carrying the same attack-hitbox fields as characters (`damage, initPower, launchAngle, stun, hitStunOverrideSeconds, statusEffectName, reflectProjectiles, ignoreShield, …`). No projectile has a bone rig: `animationRigs` is `[]` in 90 files and one rig with `bones: []` plus 4 empty sprite layers (`Layer 1`…`Layer 4`) in 16.

Fields that exist **only as code, never on disk**: `isProjectile`, `projectileName`, `projectileUnqiueId` — note the shipped spelling `projectileUnqiueId`, `Unqiue` transposed — plus `projectileData`, `projectiles`, `ProjectileDatas`, `ProjectileIndex`, `ProjectileLookupDict` (+`_Key`), `ProjectileTextureIndicesInUse`, `ProjectileAnimationComponentInstances`, `TrackedProjectilesDictKeys/Values`, `ProjectilesAlreadyHit`. *Inference:* these form the character's runtime/editor registry (name→doc, id→index, atlas cells in use) rebuilt by scanning `Projectiles/*/projectile.txt`; the typo'd key is the id member of a registry entry while the document itself uses `uniqueId`/`name`.

Runtime names differ from file names for the same data: the document's `gravityScale` and `homingEnabled` surface on the spawned actor as `ProjectileGravityScale` and `bIsHomingProjectile`; `ProjectileMovement` is the `AmpProjectileMovementComponent` and `ProjectileRadius` the derived collision radius (*inference* — none of the four appears in any data file).

## State and movement

`EProjectileMovementMode` + `PROJECTILE_Inactive|Ground|Falling|Destruction` (binary strings; no `::Value` entries, so a plain enum whose members are these four names — *inference*). `SetToFallingMovementMode` confirms the naming style.

| State | Entered when | Exits |
|---|---|---|
| `PROJECTILE_Inactive` | created but unspawned / after Destruction | → `Falling` or `Ground` on spawn |
| `PROJECTILE_Falling` | airborne, or left the floor | → `Ground` when landing with \|vy\| ≤ `maxFallSpeedToStartMovingOnGround`; → `Destruction` on `destroyOnLanding`, `hp≤0`, `lifetime` expiry, `destroyOnHittingPlayer` |
| `PROJECTILE_Ground` | landed slowly; moves on the floor under `groundAcceleration`/`maxSpeed` | → `Falling` on leaving an edge; → `Destruction` |
| `PROJECTILE_Destruction` | any death trigger | plays `Destroy`, fires `EPP_Projectile_Destroyed`, → `Inactive` |

Motion is double-modeled: `propulsionEnabled` (velocity = `initialSpeed` × `movementAngleDegrees`, clamped by `minSpeed`/`maxSpeed`, steered by `airAcceleration`/`groundAcceleration`) versus `physicsBasedMovementEnabled` (`initialVelocityX/Y` + `gravityScale` + `maxFallSpeed`). Bounce: floor hit faster than `maxFallSpeedToStartMovingOnGround` reflects with `floorBounceSpeedMultiplier` (0 = no bounce). Homing: `homingEnabled`, `homingRange`, `homingRotationRate`, `keepHomingTarget` → `EPP_Projectile_StartHoming`. Collision body is `halfHeight`; `scale` multiplies the actor; ground contact is a floor trace, not physics.

## Editor surface

- Lifecycle: `LoadProjectileDataIntoEditor` / `UnloadProjectileDataIntoEditor` swap the editor's active document between character and projectile; `notEditingProjectile` (with `isProjectile`) gates every character-only pane; `ReloadProjectiles` rescans the folders.
- List editing: `AddProjectile`, `RemoveProjectile` (into `DeletedProjectiles`), `RenameProjectile` (folder + `name`), `SetNameForProjectile`.
- Property panel: `SetProjectilePropertiesVisible`, `SetProjectilePropertyBool`, `SetProjectilePropertyFloat`, `GetProjectilePropertyBool`, `GetProjectilePropertyFloat`, with `PreProjectilePropertiesApplied` fired before commit. Labels: `Add projectile`, `Remove projectile`, `Rename projectile`, `Update projectile properties`, `Create Projectile`, `Projectile Name`. There is **no** `ProjectilesPane` symbol; it is the generic `AddAndDeletePanel` / `SelectedObjectPane` plus `Name of the projectile to spawn. This list includes all created projectiles in the Projectiles pane on the right.`
- Preview: `SetVisualsForEditingProjectile` drives `SharedProjectileStaticRenderTarget` / `SharedProjectileStaticNormalMapRenderTarget` (members `sharedProjectileStaticRT`, `sharedProjectileStaticNormalMapRT`), parallel to the character's `SharedCharacterStaticRenderTarget` / `…StaticNormalMapRenderTarget`, with `BaseProjectileMaterial_Editor` vs `BaseProjectileMaterial_Battle`. The editor bakes the current sprite frame into a static colour RT **plus a normal map** — the same 2.5D treatment as character layers, which is why 20 folders ship a real `atlas1.png`.

## Undo

Four typed structs — `FAddProjectile_UndoEntry`, `FRemoveProjectile_UndoEntry`, `FRenameProjectile_UndoEntry`, `FRevertProjectileProperties_UndoEntry` — pushed onto `UndoEntryStack_addProjectile|removeProjectile|renameProjectile|revertProjectileProperties`. `UndoEntryProjectileKeys` is the parallel-array key list used to snapshot the projectile map; `DeletedProjectiles` and `LoadedProjectiles` are the bookkeeping lists that let remove/undo round-trip a whole folder. No entry covers animation or hitbox edits *inside* a projectile: scalar edits are coalesced into one `revertProjectileProperties` entry (*inference* from the entry name and the absence of finer-grained entries).

## Action hooks

- `FRAMEACTIONTYPE_CreateProjectile` (category `FRAMEACTIONFUNCCAT_Projectile`): the only projectile spawn hook, usable from character actions. Identical shape in all 76 nodes across Kaien/Cora/Ari/Lucille: `boolActionParams 0, intActionParams 0, floatActionParams 2, stringActionParams 2`. `stringParams[0]` = projectile name (`"Fireball"`, `"ChargeShot4"`), `stringParams[1]` = optional tracker tag; `floatParams` = spawn X/Y offset (Kaien `130|40`, Lucille `0|900`). Tooltips: `Create a projectile with the given name.`, `Name of the projectile to spawn…`, `The horizontal/vertical offset of the projectile from the origin of the object it's spawning from.`, `An optional tracker tag. This allows the projectile to be referenced in other commands.` `AddProjectileActionToKeyframe` inserts the node; `STRINGPARAMDROPDOWN_ProjectileNames` is the name dropdown fed by the pane.
- `RemoveProjectile` / `Remove Projectile From Game`: `Remove the projectile from the game. Only usable in a projectile animation.` — projectile animations may only use a restricted action subset.
- Event hooks (`eventActionLists[].eventType`; 13 shipped projectiles use them): `EPP_Projectile_Created` (once at spawn), `EPP_Projectile_Update` (every frame), `EPP_Projectile_Destroyed` (after the Destroy animation), `EPP_Projectile_AttackHitOther` (hitbox vs any target), `EPP_Projectile_HitByAttack` (hitbox vs attack hitbox), `EPP_Projectile_GotShielded` (vs shield), `EPP_Projectile_GotParried` (hitbox parried), `EPP_Projectile_LandOnGround` (slow landing starts ground movement), `EPP_Projectile_LeaveGround`, `EPP_Projectile_MoveIntoGround`, `EPP_Projectile_MoveIntoWall`, `EPP_Projectile_MoveIntoCeiling`, `EPP_Projectile_MoveOffEdge`, `EPP_Projectile_Bounce`, `EPP_Projectile_StartHoming`.

## Combat constants

All are compile-time literals (SCREAMING_CASE; no data file contains them), so none is editable: `BASE_PROJECTILE_ACTOR_SCALE` (runtime actor scale, × doc `scale`); `BASE_PROJECTILE_ACTOR_SCALE_EDITOR` (the same at editor time — projectiles are deliberately drawn larger, mirroring `BASE_CHARACTER_ACTOR_SCALE`/`_EDITOR`); `PROJECTILE_HIT_STUN_MULTIPLIER` and `PROJECTILE_HITLAG_MULTIPLIER` (combat-time scaling of attack-hitbox `stun` and hitpause, alongside `BASE_HIT_STUN`); `PARRY_PROJECTILE_REFLECT_SPEED_MULTIPLIER` (parry reflect speed). Editor-time only: `BASE_PROJECTILE_ACTOR_SCALE_EDITOR` and `BaseProjectileMaterial_Editor`.

## What our editor needs

1. **Read/write a projectile folder** byte-faithfully: `projectile.txt` (42 keys + full animation subtree), `atlas0.png`, `atlas1.png` when present, `texturesDataBinary.txt`, and `texturesData.txt` when present. Round-trip untouched keys verbatim; preserve the transient-pointer `staticSpriteSheets` form and empty-array conventions.
2. **Per-character projectile list** from a folder scan, name-keyed, with an id counter that continues the shipped `Projectile<N>` sequence (folder order and ids already diverge — Cora 1…11, Dagen 3…15) and never renumbers on save.
3. **Property panel** over the 29 movement/combat scalars + `scale`, grouped propulsion vs physics, with typed bool/float rows and one undo entry per commit.
4. **Projectile timeline/preview**: full character timeline (sprite layers, effect layers, action track, attack-hitbox track) but no bone rig, rendered through a static colour RT + normal-map RT so depth and glow match battle.
5. **Create-projectile wiring**: the 2-float/2-string action node plus a name dropdown from the pane; renaming a projectile must rewrite that string in every action node.
6. **Atlas handling**: repack from `texturesData.txt` rects into `atlas0`/`atlas1`, track `ProjectileTextureIndicesInUse` so freed cells are reclaimed, and do not cap below 4096² (already shipped).

Deferrable: homing target acquisition and bounce physics (runtime only); CPU/AI tending fields `ProjectileReactDistance`, `ProjectileNearReactDistance`, `SafeProjectileDistance`, `ProjectileRadius`, `ProjectileUseFrequency`, `ProjectileBackwardJumpUseFrequency`, `ProjectileUpwardDistance`, `ProjectileDownwardDistance` (in the binary, absent from every data file, *inference:* AI values); `TrackedProjectilesDict*`; `ProjectileAnimationComponentInstances` pooling.

## Open questions

1. `textureX/Y` in `texturesData.txt` (e.g. `239,4072`) match neither `atlasX/atlasY` in `projectile.txt` (multiples of 256; `cellIndex = x/256 + 8·y/256`) nor the shipped 256² `atlas0.png` — which is authoritative on load?
2. `texturesDataBinary.txt` begins `C1 83 2A 9E`, then repeated pairs `297/1620`, then zlib — is that a packed rect list keyed to the same cells, and does it supersede `texturesData.txt`?
3. `isProjectile`/`projectileUnqiueId` never appear on disk — are they written only by an editor session file, and does the game accept ids that disagree with folder order?
4. Does `PROJECTILE_Ground` require `propulsionEnabled`? Boulder uses physics movement with `groundAcceleration -1`.
5. `halfHeight` vs `ProjectileRadius`: is radius derived (`halfHeight × scale`) or an independent AI/runtime hit radius?

## Evidence

| Claim | Source | Path/field | Number |
|---|---|---|---|
| Per-character projectile folders | filesystem | `Data/Characters/*/Projectiles/*` | 106 folders, 15 chars, Antagon 0 |
| File types | filesystem | name counts | projectile.txt 106, atlas0 101, atlas1 100, binary 106, texturesData 50 |
| Stable schema | filesystem | top-level key union | 42 keys × 106 files, all v0.42 |
| Own animation set | data | `Kaien/…/Fireball/projectile.txt` | `Main` 34f + `Destroy` 9f |
| No bone rigs | data | `animationRigs[0].bones` | 0 bones in all 106; `[]` in 90 |
| Attack hitboxes on projectiles | data | `attackHitboxKeyframesDict_values` | 78/106 files |
| Four-state movement enum | strings | `PROJECTILE_Inactive\|Ground\|Falling\|Destruction` | 4 names + `EProjectileMovementMode` |
| CreateProjectile param shape | data | `floatActionParams` / `stringActionParams` | 2/2 in 76 nodes (Kaien `130\|40`, `"Fireball"`, `""`) |
| 15 projectile event hooks | strings + data | `EPP_Projectile_*` | 15 names, used by 13 files |
| Editor bakes static RT + normal map | strings | `SharedProjectileStaticRenderTarget`, `sharedProjectileStaticRT` | 2 RTs, editor/battle materials |
| Typo'd id key | strings | `projectileUnqiueId` | 1 symbol, absent from all data |
| Undo structs | strings | `FAddProjectile_UndoEntry` … `UndoEntryStack_revertProjectileProperties` | 4 structs / 4 stacks |
| Constants are compile-time | strings | `BASE_PROJECTILE_ACTOR_SCALE(_EDITOR)`, `PROJECTILE_HIT_STUN_MULTIPLIER`, `PROJECTILE_HITLAG_MULTIPLIER`, `PARRY_PROJECTILE_REFLECT_SPEED_MULTIPLIER` | 5 symbols, 0 data hits |
| Editor temp path | strings | `Data/Temp/CharacterEditor/Projectiles/` | 2 path strings |
| Scale distribution | data | `scale` | 26/106 ≠ 1 |
