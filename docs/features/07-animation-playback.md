# Animation set, groups, playback

Corpus: the 16 folders under `SmackStudio\Data\Characters\*` (`character.txt`, 7.3–86.5 MB, all
`versionNumber` `"0.42"`) = **960 animations**, plus `Characters_template` (0.36–0.42) and
`Characters_special\Granbag` (0.41) for schema drift. Binary claims come from `smack-strings.txt`
(121,923 strings), marked *inference* where a name is all we have. Keyframe arrays and tweening are in
`06-timeline-keyframes.md`; referenced, not repeated.

## The animation set

All 16 characters carry the **same eight groups, the same array order and the same ids** — one identical
signature in 16/16 files: `Basic Movement|0`, `Attacks|1`, `Grab and Throw|7`, `Defense / Injury|2`,
`Knocked Down|3`, `Stage Interaction|4`, `Ultra|6`, `Cinematics|8`.

| idx | group | uniqueId | animations | frames (min–max) |
| --- | --- | --- | --- | --- |
| 0 | Basic Movement | 0 | 8 | 2–260 |
| 1 | Attacks | 1 | 17 | 14–321 |
| 2 | Grab and Throw | **7** | 6 | 10–280 |
| 3 | Defense / Injury | **2** | 13 | 1–283 |
| 4 | Knocked Down | **3** | 6 | 1–70 |
| 5 | Stage Interaction | **4** | 6 | 5–107 |
| 6 | Ultra | **6** | 1 | 46–288 |
| 7 | Cinematics | **8** | 3 | 49–314 |

- **Order is data, not derived.** Array order is not `uniqueId` order (Grab and Throw is third with id 7;
  ids run 0,1,7,2,3,4,6,8) yet positions are identical in 16/16 files. So index = display order, id =
  identity (*inference*, the only reading consistent with both). Id 5 is never used in 26
  characters/templates and 8 is highest: the list was extended, never renumbered.
- **The set is not fixed at eight.** 0.36/0.40/0.41 templates ship **seven** groups, `[0,1,7,2,3,4,6]`, 57
  or 59 animations; every 0.42 file ships eight. In the seven-group files `Match entrance` and `Victory`
  carry `animationGroupUniqueId: 0`, so they appear under **Basic Movement** — a group tag is a loose
  label, not an enum.
- All 60 names exist in **16/16** characters: **no optional animations**, `enabled` is `true` on
  **960/960** (`SetAnimationEnabled` exists, so the flag is authorable, but nothing ships false and no UI
  label uses it — semantics unproven). Ids are `Animation_0…Animation_61` with two gaps (**50, 51**), a
  creation counter; action scripts reference animations by **name**, so a rename breaks scripts.

Frame count per animation, min–max over the 16 characters (all present in all 16):

| group | animations with frame counts |
| --- | --- |
| Basic Movement | Idle 50–260 · Walk 17–135 · Dash 11–218 · Jump 10–166 · Jump 2 21–115 · Air Idle 2–179 · Land 3–233 · Crouch 21–200 |
| Attacks | A 17–297 · Side A 15–321 · Up A 16–117 · Down A 14–284 · Running A 20–233 · Side strong 26–276 · Up strong 27–148 · Down strong 24–116 · Neutral air 23–204 · Forward air 23–162 · Backward air 24–203 · Up air 18–137 · Down air 23–162 · B 33–289 · Side B 32–309 · Up B 29–275 · Down B 26–293 |
| Grab and Throw | Grab 15–214 · Grab holding 10–152 · Forward throw 20–280 · Backward throw 21–69 · Up throw 21–148 · Down throw 18–143 |
| Defense / Injury | Block 30–50 · Forward dodge 18–105 · Backward dodge 18–64 · Tech 13–18 · Forward Tech 22–66 · Backward Tech 22–61 · Injured weak 40–97 · Injured strong 3–10 · Shield broken 58–89 · Midair dodge 20–64 · Sidestep dodge 16–59 · Parry 1–283 · Locked in shield 1–282 |
| Knocked Down | Ground impact 10–64 · Lying on ground 1–66 · Get up 13–15 · Get up attack 24–70 · Forward roll up 16–22 · Backward roll up 16–24 |
| Stage Interaction | Edge 32–99 · Edge up 12–16 · Edge attack 22–107 · Edge jump 5–33 · Edge dodge 24–66 · Grab edge 20–21 |
| Ultra | Ultra 46–288 |
| Cinematics | Match entrance 52–193 · Victory 210–314 · Taunt 49–236 |

Sum over 960 animations: **55,941 frames**, min 1, max 321, median 33, mean 58.3; per-animation medians run
31 (`Jump`) to 300 (`Victory`). The wild tail (`Parry` 1–283, `Locked in shield` 1–282, `Air Idle` 2–179,
`Land` 3–233) is mostly characters leaving the template default while one animation is real — never infer a
clip's purpose from its length. `numFrames` is the timeline length (Cora `- template` ships a `numFrames: 0`
`Taunt`, so empty is representable), frames are integers `0…numFrames-1`, and over all nine keyframe
categories `numFrames == maxKey + 1` in **959/960**; the exception is Dagen `Grab holding`, `numFrames: 20`
with a key at frame 20.

## Frame rate

The rate is **not in the document**: 0 of 34 animation keys and 0 of 33 top-level keys look like a rate
(only physics `walkSpeed` etc. and `numFrames`), `frameRate|"fps"|FPS|targetFrameRate` over **every** `.txt`
under `Data\` gives **0 matches**, and no `Saved\` or `Config\` ships either — preferences live on
`USmackGameUserSettings` (a `UGameUserSettings` subclass), outside `Data\`.

- Resolution is a getter, **`GetTargetFrameRateForCharacterEditor`**, over `EFixedFrameRate` with exactly
  three values: `FIXEDFRAMERATE_20FPS`, `FIXEDFRAMERATE_40FPS`, `FIXEDFRAMERATE_60FPS`. The name states the
  scope: *for the character editor*, one value per session — not per character, not per animation.
  `docs/01` reads **40 FPS** off the shipped UI.
- Look-alikes that are runtime, not document: `AnimationRate` + `SetAnimationRate` (`UAnimationComponent`
  multiplier, *inference*); `AnimationSpeed` (one occurrence, no field); `FRAMEACTIONTYPE_SetAnimRate`
  (mid-clip rate change, **0 uses** in 960 animations); `SavedPlayRate`, `PlayRateBasis`,
  `AnimationTransitionBetweenStates`, `bLoopAnimation` (Unreal anim-graph members, no counterpart);
  `ApplyFrameRateFixAfterLoadAnimation` (import-time reconciliation, *inference*).

So the rate is per *editor*: our rebuild keeps it in its own project file, default **40**, choices 20/40/60,
consumed by the real-time clock (`frame = seconds × rate`), curve baking, and sheet export timing.

## Playback and scrubbing

- **Scrub.** `HandleTimelineScrubbed` is the only playhead entry point (one occurrence, no sibling);
  `HandleFrames` and `timelineFramePool` are the handles and pooled widgets around it (*inference*).
  Playhead → time → sample nine dicts → pose; no playhead is serialized.
- **Sampling and ticking.** `FAnimationFrameContent` is the base with `FAnimationFrameAction`, `…Sprite`,
  `…Rig`, `…PlayerHitbox`, `…AttackHitbox`, `…TriggerHitbox`, `…GrabLocator`, `…BakedSprite` as registered
  payloads — exactly the `contentList` heterogeneity per category. `AnimationFrameData` /
  `GetAnimationFrameData` are the accessors; `AnimationFrameSnapshot` has no `CppStructOps` registration
  (runtime-only, *inference*). Playback runs on `AnimationTickManager` + `AnimationPlayer` +
  `UCharacterAnimationComponent` over a shared `UAnimationComponent`, one player per actor.
- **Do not mistake the engine for the editor.** `EAnimationMode`
  (`AnimationBlueprint|AnimationSingleNode|AnimationCustomMode`) is stock `USkeletalMeshComponent`; the
  editor's modes are `EAnimationRigDetailsMode` (`3D|Bind|Bones|Preview|Sprites`) plus `ECharacterEditorMode`.
  `TimelineComponent`, `SetTimelineLength`, `SetTimelineLengthMode`, `ETimelineLengthMode`,
  `TL_LastKeyFrame` are Unreal `UTimelineComponent`; `GetKeyFrameIndexAtTime`, `GetNumKeyFrames`,
  `IsValidKeyFrameIndex` are Paper2D `UPaperFlipbook`; `AnimationActiveTransitionEntry`,
  `AnimationPotentialTransition`, `AnimationStateEntry`, `AnimationStaticData` are the Unreal anim state
  machine — none carries a `CppStructOps` registration, the marker every *serialized* Smack struct has. No
  transition system exists in the format; `GetKeyFrameValuesForTable` owns an unknown table.
- **Lifecycle.** `LoadAllCharacterDataIntoLocalMemory` → `LoadCharacterDataForNextCharacterInDirectory` →
  `LoadCharacterDataIntoPlayer` splits "whole directory into memory" from "bind one character to a player";
  `FixTimelineBlockingIssueOnEnterAnimation` patches a state leak on animation entry (*inference*).
- **Looping is an action, not a flag.** No loop field exists. `FRAMEACTIONTYPE_GoToAndPlay` appears
  **1,694** times, always with three params: `boolActionParams[0]`, `intActionParams[0]` (target frame),
  `stringActionParams[0]` (target animation, empty = stay). Measured: 254 self-targeting loops, 113 on the
  last frame, 1,581 mid-clip branches, 856 with an empty target, bool `true` on 31. Ari `Idle` jumps
  `Idle:1` at frame 39 of 82; Ari `Walk` jumps `Walk:4` at frame 23 of 24. **The playable loop window can be
  far shorter than `numFrames`**; looping the whole clip replays frames the character never reaches.
- **Rotation must come from the quaternion.** Over **471,866** rig transforms, `rotationQuat` is unit length
  in 471,866/471,866 (0 missing, 0 non-finite). The Euler trio is junk: `rotation` is the sentinel
  `0xE6464660` (−431,602,080) on **112,548 (23.9 %)**, a denormal <1e-30 on **110,747 (23.5 %)**, exactly 0
  on **119,644 (25.4 %)**, plausible on only **128,927 (27.3 %)**, and disagrees with the quaternion angle on
  98,574 of 212,650 transforms (first five characters). `packages/core/src/rig.ts#sampleRig` already reads
  only `rotationQuat`; keep that and sanitise on load.

## Preview

Two unrelated surfaces share the word. **The in-editor rig preview** is `ANIMATIONRIGDETAILSMODE_Preview`,
one of five rig-detail tabs, backed by `PreviewBoneSettingsPane`, `LoadBoneSettingsIntoPreviewUI`,
`ApplyToPreview`, `ActivatePreviews` / `DeactivatePreviews` and `animationRigs[0].previewTransformList` (Ari:
12 transforms, same 14-field shape as `bindTransformList`). It is a **static pose** surface — no time input,
no keyframe dict, no scrub. `AnimationFrameRigUserFriendlyBoneTransform` vs `…RigBoneTransform` is that split
one level down: both are registered structs, the document serialises the user-friendly shape (14 fields per
bone: `x/y/z`, `rotation/tilt/spin`, `rotationQuat`, `scaleX/Y/Z`, `applyScaleToChildren`, `depthOffset`,
`parentBoneIndex`) and the compact struct feeds the compositor (*inference*).

**The 2D baked preview** is `GetCurrentAnimationSpriteSheetPreview`, baking the current animation to
`/Data/Temp/CharacterEditor/SpriteExportPreview.png`. That file ships: **2048 × 2048**, an **8 × 8 grid of
256 × 256 cells**, **64/64 occupied** with near-identical ink coverage (556–587 sampled pixels per cell), one
frame per cell — the preview *is* the sheet `ExportCurrentAnimationToSpriteSheet` writes. Caveat: Ari `Idle`
has 68 `bakedSprite` keys but the sheet has 64 cells, a cap or a stale artifact (unresolved).
`Baked_Animation_<anim>_<frame>` atlas entries are the in-atlas form of the same bake, and
`packages/app/src/App.tsx` already draws one frame via `drawFrame` — the seed for this preview. The
`ShowAllDynamicSprites` / `HideDynamicSprites` toggles cover the rig-deformed sprites
(`DynamicSpriteInitial/ScaledUp/Normal/Height/BoneWeight` families), i.e. the bound layers, not effects. The
shipped editor has **no onion skin**: `Onion` has 0 matches in the string table.

## Effect layers

An effect layer is a **sprite timeline flagged `isEffectLayer: true`**, drawn outside the rig: **349** of
4,673 timelines, **all `Sprite`** (265 sprite timelines are not), 8 (Granite) to 43 (Galvan) per character
over 3–20 animations each. They are drawn actor-per-effect rather than baked — `BP_EffectLayer` (opaque) and
`BP_EffectLayerTransparent`, pooled by `EffectLayers_opaque` / `EffectLayers_transparent` with
`Active…EffectLayers` and `Unused…Queue`, oriented by `EEffectLayerDirection`
(`EFFECTLAYERDIRECTION_Forward|Backward`), shaded with `BaseTextureAtlasMaterial_effectLayers`. *Inference:*
each becomes a quad in one of two material buckets, so draw order within a bucket is not authored — hence a
flag instead of "last sprite row".

- The knobs are **per sprite instance**, on each `contentList[]` of a sprite keyframe: `effectGlowMultiplier`
  (up to 10; 6,511 of 10,012 at 1), `effectOpacity` (9,507 at 1, 105 at 0), `effectScale` (8,418 at 1) and
  `effectOffsetX/Y/Z` (0 in ~7,500–7,900) — all four oscillate per frame per sprite.
- The **timeline-level** twins are near-dead: `effectOpacity` is `-1` on all 4,673 rows and
  `effectGlowMultiplier`/`effectScale` are `1` on 2,058 and `-1` on 2,615 (same as `06-timeline-keyframes.md`);
  `AnimationRigLayerFront/BackTexture*` is the rig layer path, so effects never touch depth or bone weight.

## What our editor needs

1. **Catalogue.** Ship the 60 names and 8 groups with ids `[0,1,7,2,3,4,6,8]` in the order above as the
   project default; index = display order, id = identity. Import must accept seven groups, an animation
   tagged with a semantically wrong group, and unseen ids.
2. **Per animation.** `numFrames` authoritative, frames `0…n-1` integer; preserve `enabled`, `uniqueId`
   (with its gaps) and the group tag verbatim, and never rename an animation silently.
3. **Frame rate.** One project setting, default 40, choices 20/40/60, never written to `character.txt` — it
   is the only place seconds exist.
4. **Playback and scrub.** `requestAnimationFrame`, `frame = elapsed × rate`, sample the integer frame,
   reuse `sampleRig`'s lerp/slerp/`tweenDisabled` semantics; slider + typed frame + single-step, one
   playhead shared by all rows, never mutating the document. Take loop points from self-targeting
   `GoToAndPlay` nodes and let the user override the out-point instead of looping `numFrames`.
5. **Onion skin** is new, not parity: sample `sampleRig` at `frame ± k`, draw ghosts at low alpha (free —
   `sampleRig` is pure). Preview is the live rig canvas (`Viewport.tsx`) plus a sheet preview at the measured
   geometry (8 columns × 256 px cells); effect layers draw in a second pass, never reaching `bakedSprite`.
6. **Export.** Rebuild `animationGroups` (name, `uniqueId`, order) and each `animationGroupUniqueId`; never
   emit the 12 bogus `FAnimation`-shaped blocks the shipped writer puts on every `animationRigLayers[i]`
   (`numFrames: 1065353216`, the bits of `1.0f`; 72 `numFrames` keys per file where 60 would do).

## Open questions

- Is 40 FPS compiled in or a user value on `USmackGameUserSettings`? No settings file ships.
  `enabled: false` on an animation is never observed, so its effect is unknown.
- Why 64 cells in `SpriteExportPreview.png` when Ari `Idle` has 68 baked frames? Does the runtime read
  `numFrames` or derive length from the last key (they agree in 959/960)?
- `GoToAndPlay`'s bool param (`true` on 31 of 1,694), `GetKeyFrameValuesForTable`, `ReferenceBoneFrame` /
  `ReferenceBoneIndex` (absent from all 26 documents), `HandleFrames`, `BreakFrameRate`: semantics unknown.

## Evidence

| claim | source | field | number |
| --- | --- | --- | --- |
| 60 animations, same set everywhere | `Characters/*/character.txt` | `animations[].name` | 60 names × 16 = 960 |
| 8 groups, identical order and ids; id 5 unused | `character.txt` + templates | `animationGroups[]` | 16/16 identical; 0 / 26 use id 5; 0.36–0.41 = 7 groups, 0.42 = 8 |
| `numFrames` = last key + 1 | `character.txt`, 9 categories | `numFrames` | 959 / 960 (Dagen `Grab holding`) |
| frame rate is in no data file, only in an enum | every `.txt` under `Data\` / strings | `frameRate\|fps\|FPS`, `EFixedFrameRate` | 0 matches / 20, 40, 60 |
| loop is an action | `character.txt` | `FRAMEACTIONTYPE_GoToAndPlay` | 1,694 nodes, 254 self-loops |
| rig Euler rotation is garbage | `character.txt` | `boneTransformList[].rotation` | 112,548 sentinel + 110,747 denormal of 471,866 |
| quaternion is trustworthy | `character.txt` | `rotationQuat` | 471,866 / 471,866 unit |
| effect layers are sprite rows | `character.txt` | `animationTimelines[].isEffectLayer` | 349 / 4,673, all `Sprite` |
| per-instance effect values animate | `character.txt` | sprite `contentList[]` | glow 1–10, opacity 0–1 over 10,012 |
| baked preview geometry | `Data\Temp\…\SpriteExportPreview.png` | file | 2048×2048, 8×8 of 256, 64 filled |
| no onion skin; timeline names are Unreal's | `smack-strings.txt` | `Onion`, `TL_LastKeyFrame` | 0 matches / `ETimelineLengthMode` |
| layer structs carry junk animation data | `character.txt` | `animationRigLayers[].numFrames` | 1065353216, 12 × 16 |
