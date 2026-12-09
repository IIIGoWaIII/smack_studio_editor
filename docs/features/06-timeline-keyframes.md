# Timeline and keyframes

Pass over the installed game, 2026-12-08, shipped static evidence only. Corpus: `Ari-character_ref\character.txt`
plus the 16 folders under `SmackStudio\Data\Characters\*`; the ref file is byte-identical to `Characters\Ari\`
(SHA-256 `E47816C8A55BCAC9…`, 11,190,131 bytes), so **16 unique characters / 960 animations**. Numbers below are
counts over that set; claims from names alone are marked *inference*.

## Storage model

Each animation owns nine keyframe dicts. Eight are timeline-backed and serialize as three parallel arrays —
`_keys` (frames), `_timelineIds` (row), `_values` (payload); the ninth has two.

| dict prefix | payload fields | `timelineType` | keys | animations |
| --- | --- | --- | --- | --- |
| `spriteKeyframesDict` | `contentList, overrideCanvasScale/OffsetX/Y/Z, tweenDisabled` | `Sprite` | 11,025 | 318/960 |
| `actionKeyframesDict` | `contentList` | `Action` | 9,576 | 919 |
| `playerHitboxKeyframesDict` | `contentList` | `PlayerHitbox` | 7,975 | 928 |
| `attackHitboxKeyframesDict` | `contentList` | `AttackHitbox` | 2,415 | 368 |
| `triggerHitboxKeyframesDict` / `stageObjectTransformKeyframesDict` | `contentList` | `TriggerHitbox` / `StageObjectTransform` | 0 | 0 |
| `animationRigKeyframesDict` | `contentList, overrideCanvasScale/OffsetX/Y/Z, tweenDisabled` | `AnimationRig` | 14,157 | 959 |
| `grabLocatorKeyframesDict` | `contentList, tweenDisabled` | `GrabLocator` | 1,206 | 99 |
| `bakedSpriteKeyframesDict` | `uniqueId, x, y` (no `_timelineIds`) | — | 50,184 | 960 |

`TriggerHitbox` / `StageObjectTransform` never occur in shipped data; they exist because of
`AddEmptyTriggerHitboxKeyframe`, `AddEmptyStageObjectTransformKeyframe`, `TriggerHitboxFrameContent`,
`StageObjectTransformFrameContent`, `AnimationFrameTriggerHitbox`, `AnimationStageObjectTransform`. Those two
`timelineType` strings are *inference*; the other six are observed verbatim.

**Alignment.** 46,354 timeline-backed keys; `_keys.length == _timelineIds.length == _values.length` in 46,327. All 27
exceptions are `animationRig`, and in each `_values.length == _keys.length` while `_timelineIds` is *longer* (Fintail
`Idle` 31/32, `Walk` 8/17, `Jump 2` 7/9): that array is a stale buffer the game never truncates and the rig row is
implied by the content. Treat it as unreliable (27/960 = 2.8 %) and re-derive; the other categories have 0 mismatches
in 32,197 keys.

**Ordering.** `_keys` ascends by frame but is not canonically sorted. 3,881 same-frame adjacencies exist (sprite 2,218
· action 1,395 · attackHitbox 223 · animationRig 24 · playerHitbox 17 · grabLocator 4) and are legitimate: two rows
keyed on one frame, e.g. Fintail `A` frame 32 twice with ids `[0,4]`. **157** strict descents exist (action 48 ·
playerHitbox 68 · animationRig 36 · attackHitbox 5), all "a low frame after a high one"
(`Grab edge/action/tid0: 19→0`) — map iteration order. True `(frame, timelineId)` collisions: exactly 2, both
animationRig; the reader must define last-wins. So a key is addressed by `(timelineId, frame)` alone.

**Degenerate data.** 550 rig values have `contentList: []`; Dagen omits all three `stageObjectTransform*` arrays in
60/60 animations. 0 of 96,538 keys exceed `numFrames`, and `numFrames - maxKey >= 1` in all 959 animations with rig
keys (== 1 in 625).

## Timelines and rows

`animationTimelines[]` is a flat array; all 4,673 entries carry 14 fields, none optional: `timelineId, timelineType,
name, enabledInGame, visibleInEditor, animationRigUniqueId, isEffectLayer, overrideGlobalCanvasSettings,
effectGlowMultiplier, effectOpacity, effectScale, effectOffsetX/Y/Z`.

- 4,673 rows, mean **4.87** per animation; histogram 2:36 · 3:236 · 4:209 · 5:191 · 6:150 · 7:57 · 8:33 · 9:14 · 10:15
  · 11:4 · 12:3 · 13:1 · 14:3 · 15:3 · 16:3 · 17:1 · 18:1.
- Types: `Action` 1,601 · `PlayerHitbox` 945 · `AnimationRig` 962 · `Sprite` 614 · `AttackHitbox` 450 · `GrabLocator` 101, i.e. 1.67 / 0.98 / 1.00 / 0.64 / 0.47 / 0.11 rows per animation; only `GrabLocator` is capped at one.
- Flags: `enabledInGame == false` 37 · `visibleInEditor == false` 230 · `isEffectLayer == true` 349 (all `Sprite`) ·
  `overrideGlobalCanvasSettings == true` 69 · `effectOpacity == -1` on all 4,673 · `effectGlowMultiplier` and
  `effectScale` both `1` on 2,058 and `-1` on 2,615 — the `-1`s read as "not overridden" (*inference*).

**`timelineId` is a per-animation counter, not an index.** Range 0..18; 841/960 animations are exactly `0..n-1`, 119
carry holes from deletions (Fintail `A` is `0,1,2,3,4,5,7`), id 0 exists in 942/960. New ids must be `max+1` and must
survive reload, because keyframes reference them.

**Row order is array order, not id order.** Sorted by id in 434/960, permuted in 526 — `Fintail Idle` `[1,0,2,3]`,
Buster `Neutral air` `[0,5,6,1,2,3,4,7,8,9]`. No other ordering field exists and
`RepositionTimelineInCurrentAnimation` takes a `newTimelinePosition`, so array index is row position (*inference*).
Rows are not grouped by type: Lotus `Locked in shield` is `Action, PlayerHitbox, PlayerHitbox, AnimationRig, Action,
PlayerHitbox, AnimationRig, Action, PlayerHitbox, AnimationRig`.

**Row object model** (*inference*): `TimelineWidget` is the pane — ruler, playhead (`HandleTimelineScrubbed`), one
`TimelineFrameWidget` per (row, frame); `TimelineParentPaneWidget` is the row container (`ParentTimeline`);
`TimelineTitleOptionWidget` is a row's left gutter (name, `SetIconBasedOnTimelineType`, the `Set timeline enabled` /
`Set timeline visible in editor` checkboxes); `TimelineFrameWidget` is one cell (`KeyframeSymbolVisual`,
`EmptyKeyframeSymbolVisual`, `KeyframeBorder`).

Ops by scope: `AddNewTimelineToCurrentAnimation`, `ReloadAddTimelinesPane`, `CloseAddTimelinesPane`,
`DeleteTimelineFromCurrentAnimation`, `DeleteSelectedTimelines` add/remove rows (removal takes their keys);
`RepositionTimelineInCurrentAnimation` + `newTimelinePosition` moves a row; `GetAnimationTimeline`, `GetTimelineId`,
`CurrentTimelineId`, `ParentTimeline`, `SetTimelineName`, `SetTimelineInfoText` handle lookup and metadata;
`SetTimelineLength`, `SetTimelineLengthMode`, `GetTimelineLength`, `LoadSettingsForCurrentTimeline` handle clip
length, whose only stored form is `numFrames`; `SelectFirstTimelineOfType`,
`GetSpriteAndAnimRigTimelinesForCurrentAnimation`, `UpdateNonTimelineWidgetsBasedOnSelectedTimeline`,
`ToggleAllTweensOnTimeline`, `ApplySpriteLayerSettingsToCurrentTimeline`, `skipSpriteTimelineCreation`,
`keyframeGuideTimelineId` drive navigation, the bake path and row actions. `ETimelineLengthMode` / `TL_TimelineLength`
/ `TL_LastKeyFrame` / `TimelineComponent` are Unreal engine names — **not** evidence about Smack's model.

**Guard rails.** `"Position timelines cannot be deleted"` — "position" is the user-facing name of the pose timeline
(`Add empty position keyframe`, `SetAddPositionKeyframeButtonVisible` beside `Add empty animation rig keyframe`). It
cannot mean "one rig row per animation": Lotus `Locked in shield` holds three `AnimationRig` rows (ids 3, 6, 9), so the
guard protects the primary row only (*inference*). `"Tried to paste frames, but only one timeline of this type is
allowed"` is **not** a global type rule: same-type rows within one animation peak at Action 9, Sprite 9, AttackHitbox
6, PlayerHitbox 4, AnimationRig 3 — only `GrabLocator` is ever one (101 rows, never two per animation).

## Tweening

Three serialized locations, nothing else: `tweenDisabled` (bool) on a keyframe *value*, only on `sprite`,
`animationRig`, `grabLocator`; and inside a rig `contentList[i]`, `tweenEnabled` (bool) and `tweenStepSize` (int).
`action`, `playerHitbox`, `attackHitbox` values are `contentList` only — those categories cannot express a per-key
tween. `tweenDisabled` kills interpolation on the segment ending at that key; `tweenStepSize` quantises it.

| measure | value |
| --- | --- |
| rig / sprite / grab `tweenDisabled == true` | **176 / 14,157 (1.24 %)** · **52 / 11,025 (0.47 %)** · **2 / 1,206 (0.17 %)** |
| rig `contentList[i].tweenEnabled` / `tweenStepSize` | `true` 25,095 · `false` **0** · missing 0 / `1` on 25,095 — no other value |
| disabled-key position | rig: mid 166 · first 8 · last 2 — sprite: mid 51 · first 1 |

Tweening is on everywhere, step size is never anything but 1, and `tweenDisabled` is a **hold marker in the middle of
a clip** (94 % of uses are interior keys). Controls that write it: `Toggle tween`,
`ToggleTweenForPreviousOrCurrentKeyframe`, `ToggleAllTweensOnTimeline`, `SetAnimationRigTweenEnabledForCurrentFrame`,
`SetAnimationRigTweenStepSizeForCurrentFrame`. Never serialized: `tweenEnabledForTimeline`,
`tweenEnabledForPreviousKeyframe`. `TweenLineVisual` / `TweenEndVisual` draw the tweened span and its end marker;
`TweenSettingsPane` / `TweenSettingsWidget` / `LoadTweenSettings` / `SetTweenSettingsPane` are its pane;
`CharacterEditorCreateTweensByDefault` decides whether a new key gets `tweenDisabled: false`.

**Linear, stepped or smoothed?** Linear per segment with an optional hold, rotations slerped. No curvature data
exists: no tangent, bezier, handle or smoothing value in any array. `smooth` occurs **0** times in Buster's
90,738,981-byte `character.txt`, `TweenSmoothing` likewise 0; the only knobs are `tweenEnabled` (always true) and
`tweenStepSize` (always 1). `SetAnimationRigTweenSmoothingForCurrentFrame` has **no storage and cannot round-trip**,
so the inventory's "no smoothing field is serialized" is **confirmed** and smoothing cannot survive a save at all.
`packages/core/src/rig.ts#sampleRig` already matches — lerp offsets/scale, slerp quats, step when the *next* key has
`tweenDisabled`.

## No move operation

No keyframe move, insert or reorder symbol exists. Over `smack-strings.txt`:

- `MoveKey|MoveFrame|InsertKeyframe|InsertFrame|MoveSelected` → **0 hits**.
- `Reposition|Reorder` → `RepositionTimelineInCurrentAnimation` (a *row*), `ReorderAction`, `Reorder actions`,
  `ReorderPlaneFlags`, `REORDER_CODE` (action tree, engine/audio internals).
- `DragKey` is one isolated string whose sorted neighbours are `DragCoefficientScale` and `DragScale` — physics
  parameters; the only editor drag verbs are `Drag bone` and `Drag grab locator` (viewport).
- Keyframe verbs: `AddEmpty…Keyframe` ×8, `AddAnimationRigKeyframe`, delete, copy, paste, select-all,
  `ToggleTweenForPreviousOrCurrentKeyframe`, `LockKeyframesToGrid` — no insert, which is why `Add empty … keyframe` is
  the only way to create one.
- Timeline undo: `AddAnimationTimeline_UndoEntry`, `RemoveAnimationTimeline_UndoEntry`,
  `RevertAnimationTimeline_UndoEntry`, `AnimationFrameSnapshot`, `UndoEntryAnimationKeys`,
  `UndoEntryAnimationRigKeys` — nothing expresses "key moves 12 → 18".

**Why a move is trivial for us.** A key is `(int frame, int timelineId, value)` in three parallel arrays; moving it
writes a different integer into `_keys[i]`, and nothing else references a key by position. The only work is
canonicalisation: sort by frame, break ties by `timelineId`, collapse a `(frame, timelineId)` collision — and the
shipped format already forces the reader to sort (157 out-of-order pairs, 2 collisions).

## No per-bone keys

`value = { contentList[], overrideCanvasScale/OffsetX/Y/Z, tweenDisabled }`, `content = { animationRigName,
animationRigUniqueId, layerFrameDatas[], boneTransformList[], tweenEnabled, tweenStepSize }`, and
`boneTransformList` is one 14-field transform per bone: `boneIndex, x, y, z, rotation, tilt, spin,
rotationQuat{x,y,z,w}, scaleX, scaleY, scaleZ, applyScaleToChildren, depthOffset, parentBoneIndex`.

| measure | value |
| --- | --- |
| rig keyframes / content entries / transforms | 14,157 / 25,095 (550 keys empty, rest carry 1..14) / **471,866** |
| transforms per content entry | exactly the rig bone count: 6 (Fintail) 905 · 12 (Ari) 639 · 14 (Galvan) 849 · 15 (Tate) 1,127 · 17 (Buster) 7,799 · 18 3,929 · 20 2,435 · 21 (Antagon, Dagen) 4,364 · 27 (Eben & Flo) 754 · 28 (Katsuro) 1,425 · 30 (Lucille) 869 |
| `contentList` length | 0:550 · 1:11,243 · 2:526 · 3:35 · 4:6 · 6:59 · 7:1,704 · 9:7 · 10:1 · 12:24 · 14:2 |

Ari: 645 keys × 12 bones = 7,668 transforms (639 non-empty keys). Buster: 1,110 keys → 5,874 contents × 17 bones =
99,858. The only per-bone affordance is `boneIndex`, and the list is ordered by it: across 3,838 content entries
(Ari, Fintail, Katsuro, Lucille) 100 % ascend by `boneIndex` with no repeats, matching `animationRigs[0].bones`
element for element. Indices are **not contiguous** — Ari's 12 bones are `0,1,2,4,5,6,7,8,9,11,12,13` (holes at 3 and
10) — so a per-bone track must key on `boneIndex`. Editing a wrist at frame 40 rewrites a record carrying all 29 other
bones; `AnimationFrameRigBoneTransform` and `AnimationFrameRigUserFriendlyBoneTransform` exist inside the editor but
neither is serialized nor keyed per bone.

`contentList` may also repeat one rig: 2,364 keys hold more than one entry and **all 2,364 reference exactly one
`animationRigUniqueId`**. Buster `Neutral air` frame 45 holds seven copies of `AnimRig_0` at 17 bones, differing only
in float noise (`boneIndex: -1747525376`, `rotation: -431602080`); the pattern fills whole animations (Buster and Dagen
`Idle`: 1,704 keys). Reading entry 0 suffices (*inference*); we emit exactly one entry per rig.

## Clipboard

Runtime-only; no `character.txt` field holds it. Structures: `CopiedKeyframes`, `CopiedValues`,
`CopiedKeyframesForTimeline[]`, `CopiedValuesForTimeline[]`, `CopiedSpriteTextures`,
`CopiedSpriteTexturesForTimeline[]`, `CopiedTimelineData { CopiedTimelineData_Keys, CopiedTimelineData_Values }`,
`CopiedAnimationTimeline`, `ECopyAndPasteContext { COPYANDPASTE_Animation, COPYANDPASTE_Object }`,
`CurrentCopyAndPasteContext`, `CopyAndPasteContextDuringLastCopy`, `CopyActionTriggered`, `PasteActionTriggered`,
`DeleteActionTriggered`, `SelectAllActionTriggered`, `DeleteActionNotHandled`.

A copy captures the selected **frames** (numbers, not indices), their values, and a per-row breakdown so a paste can
split a multi-row selection back into rows. `CopiedSpriteTextures*` exist because a sprite keyframe references an atlas
cell, so cross-character paste must carry pixels. Paste is a frame-keyed write replacing the destination row's value at
each copied frame — the same three-array model as a move. `COPYANDPASTE_Animation` / `COPYANDPASTE_Object` are the
scopes; `CopyAndPasteContextDuringLastCopy` gates mixing them (*inference*: the pair raising the paste error).

## Our model and export algorithm

```
Track      = { timelineId, timelineType, name, enabledInGame, visibleInEditor, animationRigUniqueId, isEffectLayer,
               overrideGlobalCanvasSettings, effectGlow/Opacity/Scale/OffsetX/Y/Z, keys: TimelineKey[] }
TimelineKey = { frame, value, easing }   BoneTrack = { timelineId, boneIndex, keys: { frame, pose: Partial<Pose>, easing }[] }
Pose       = { x, y, z, rotationQuat, scaleX, scaleY, scaleZ, applyScaleToChildren, depthOffset, parentBoneIndex }
RigFrame   = { frame, layerFrameDatas, overrideCanvas*, tweenDisabled }
```

Keys live on the track, never at an array position; the rig has one `BoneTrack` per `boneIndex` plus `RigFrame`
markers. `easing` is `linear | hold | step(n) | bezier(…)`; only the first two are representable, the rest bake.

**Export, per animation:**

1. **Clamp.** Reject `frame < 0 || frame > numFrames - 1`; frames are integers (40 FPS per `EFixedFrameRate` /
   `GetTargetFrameRateForCharacterEditor`, doc 03).
2. **Bake easing per bone channel.** `linear`: endpoints only, `tweenDisabled: false` on the end key. `hold`: same with
   `tweenDisabled: true`. `bezier` / `step(n)`: a key at every integer frame in `(a,b)` with the sampled value and
   `tweenDisabled: false` (`step(n)` samples at `a + floor((f-a)/n)*n`).
3. **Dirty frames and rows.** Union of authored frames, baked frames, and frame 0 when the clip has rig content
   (935/960 shipped animations key frame 0); for non-rig categories this *is* the key list. Group by `timelineId`, sort
   ascending by frame, keep the last write on a duplicate `(timelineId, frame)` and log it.
4. **Materialise rig snapshots.** Per dirty frame and rig: `boneTransformList` = every bone of `animationRigs[*].bones`
   in that order, each pose sampled from its own `BoneTrack` (lerp / slerp, hold otherwise), `boneIndex` copied from the
   bone; `layerFrameDatas` one entry per layer (counts differ — 6/6 in Fintail, 20/21 in Antagon); `animationRigName`
   from the row, `animationRigUniqueId` from the rig. Exactly one content entry per rig.
5. **Collapse.** A frame survives for a track only if the value differs from the last surviving frame by more than eps —
   `1e-5` absolute for `x/y/z/depthOffset` and scale, `1e-6` per quaternion component. A rig frame survives if any bone,
   layer, canvas override or `tweenDisabled` bit changed; empty `contentList` is never emitted. Snapshots are complete, so
   dropping a frame only removes a repeat of the previous pose.
6. **Write arrays.** Sort surviving entries by `frame` then `timelineId`, emit `_keys[i]` / `_timelineIds[i]` /
   `_values[i]` in that order — canonically, so our files never need a sort on load.
7. **Preserve ids.** `timelineId` comes from the track; new rows use `max+1` (ids are never reused — 119/960 animations
   keep holes after deletion). Never renumber on delete; never exceed `numFrames`.
8. **Untouched categories.** `triggerHitbox` and `stageObjectTransform` emit `[]`/`[]`/`[]` even where the source omitted
   them (Dagen); `bakedSprite` is copied verbatim unless the user bakes.

**Unit-testable invariants**, asserted on every export: `keys.length == timelineIds.length == values.length` for all eight
categories; `keys` strictly ascending with `keys[i] == keys[i+1]` implying `timelineIds[i] < timelineIds[i+1]`; every
`timelineId` present in `animationTimelines` with a matching `timelineType`; `0 <= frame < numFrames`; every
`boneTransformList` equal in length to the rig bone count and ascending by `boneIndex`. Round-trip fixture: load all 16
characters, export, reload, diff `(timelineId, frame, value)` sets — expected diff only the 27 stale
`animationRig._timelineIds`, the 2 duplicate rig collisions, the 1,704 seven-fold `contentList` duplicates and Dagen's
missing `stageObjectTransform` arrays.

## What our editor needs

1. **Per-track keys, per-bone tracks.** One track per timeline row, and for the rig timeline
   one sub-track per bone per channel. A key is `{frame, value, easing}`; there is no dict
   renumbering anywhere in the model.
2. **Movable keys as a first-class operation.** Drag a key (single or marquee) to a new
   frame; move a whole row; ripple or overwrite on collision. This is the operation the
   shipped editor has no symbol for (zero hits for `MoveKey*`, `InsertKeyframe*`,
   `MoveSelected*`).
3. **A tolerant reader.** Accept the shipped defects without corrupting them: 27 stale
   `animationRig._timelineIds` (longer than `_keys`), 2 true `(frame, timelineId)`
   collisions, 157 descending key runs, non-monotonic `timelineId`s with holes, and
   `contentList` entries that repeat the same rig up to 7 times. Canonicalise in memory,
   and re-emit canonically only when the user edits that animation.
4. **A strict writer.** The eight export steps above, with the invariants asserted: aligned
   array lengths, ascending keys, `(frame, timelineId)` unique, every id resolving to a
   timeline of the matching type, frames inside `numFrames`, bone lists complete and
   ascending.
5. **Tween UI with curves.** Linear, stepped, and hold are the shipped vocabulary; our
   model adds per-segment bezier/easing and bakes to integer frames at the project rate.
   `tweenStepSize` is emitted where a segment is stepped. Smoothing has no storage in the
   format, so it must never be promised as a round-tripping feature.
6. **Clipboard with a defined payload and target.** Copy captures the selected keys per
   row plus their tween state; paste resolves the target by timeline type and refuses
   ambiguous rows explicitly instead of silently choosing one.
7. **One undo stack that covers timeline edits.** Insert, delete, move, tween toggle, paste
   and row add/delete/reorder all push one command, with redo. The shipped editor covers
   only add/remove/revert of whole timelines.

## Open questions

1. `tweenStepSize`: every value is 1, so "sample every N frames" and "hold N frames" are indistinguishable;
   `tweenEnabled: false` never occurs (0/25,095) — rig-content twin of `tweenDisabled`, or an independent override?
2. Does `tweenDisabled` on key K govern `[prev,K]` or `[K,next]`? Name and our sampler say `[prev,K]`; no evaluator code
   was read. And where does `SetAnimationRigTweenSmoothingForCurrentFrame` store its value at all?
3. Which type is the paste guard's "only one allowed"? Measured maxima rule out Action (9), Sprite (9), AttackHitbox
   (6), PlayerHitbox (4), AnimationRig (3); GrabLocator is the only 1-per-animation type.
4. `"Position timelines cannot be deleted"` versus Lotus owning three `AnimationRig` rows, and 592 of 962 rig rows having
   an empty `animationRigUniqueId` while their keyframes reference `AnimRig_0`.
5. Is array order really row order, or does the UI sort by type? And do `action` / `playerHitbox` / `attackHitbox` keys
   tween at all, having no `tweenDisabled` field?

## Evidence

| claim | source | field | number |
| --- | --- | --- | --- |
| corpus | `Data/Characters/*/character.txt` | — | 16 characters, 960 animations, 17 files; ref copy SHA-256 identical |
| nine dicts, eight timeline-backed | `character.txt` | `*KeyframesDict_*` | 8×3 + 1×2 arrays |
| rig `_timelineIds` stale; others aligned | `character.txt` | `_keys` vs `_timelineIds` | 27/960 rig (Fintail 31/32, 8/17, 7/9); 0 in 32,197 |
| keys not canonically sorted | `character.txt` | `_keys` | 157 descents, 3,881 same-frame pairs, 2 collisions |
| timelines | `character.txt` | `animationTimelines[]` | 4,673, mean 4.87, range 2..18 |
| type totals, max same type in one animation | `character.txt` | `timelineType` | Action 1,601 (9) · PlayerHitbox 945 (4) · Rig 962 (3) · Sprite 614 (9) · Attack 450 (6) · Grab 101 (1) |
| multi-rig rows | Lotus `Locked in shield` | `timelineId` 3/6/9 | frames 0 / 9..41 / 99..131 |
| `timelineId` counter / array order | `character.txt` | `timelineId`, array order | 841 seq, 119 holed, 0..18, id 0 in 942; 526/960 permuted |
| tween flag use / content flags | `character.txt` | `tweenDisabled`, `tweenEnabled`, `tweenStepSize` | rig 176/14,157 · sprite 52/11,025 · grab 2/1,206; 25,095 true, 0 false, step 1 |
| no smoothing anywhere | Buster `character.txt` (90,738,981 B) | `smooth`, `TweenSmoothing` | 0 occurrences of either |
| rig key is a full snapshot | `character.txt` | `contentList[].boneTransformList` | 471,866 transforms over 14,157 keys |
| bone list ordered / indices holed | Ari/Fintail/Katsuro/Lucille | `boneTransformList[].boneIndex` | 3,838/3,838 ascending; Ari `0,1,2,4,5,6,7,8,9,11,12,13` |
| no move / no insert / only row reorder | `smack-strings.txt` | `MoveKey*`, `InsertKeyframe*`, `Reposition*` | 0 hits; `RepositionTimelineInCurrentAnimation` |
| timeline undo + clipboard shape | `smack-strings.txt` | `UndoEntryStack_*`, `Copied*`, `ECopyAndPasteContext` | 3 timeline stacks; 7 `Copied*` members, 2 contexts |
