# Undo, redo and the clipboard

Evidence: the binary's reflection name table (`smack-strings.txt`) and the 16 shipped `character.txt` documents;
no runtime pass. `[obs]` = observed name, `[inf]` = inferred from that name plus shipped data.

## Undo architecture

One singleton, `CharacterEditUndoLibInstance` of class `UCharacterEditorUndoLib` `[obs]` — hand-rolled, not
UE transactions. There is **no single time-ordered history**; there are 21 independent typed stacks named
`UndoEntryStack_<family>` `[obs]`:

```
addTimeline  removeTimeline  revertTimeline  revertGlobalCanvasSettings  revertVariables
revertEventActions  revertCharacterProperties  animRigDetails_bindSprite/unbindSprite  revertAnimationRigChanges
addProjectile  removeProjectile  renameProjectile  revertProjectileProperties
inGameLevelEditor_undoAction/redoAction  voxelPlugin_undoAction/redoAction
stageEditor_attachActorsToParent/detachActorsFromParent/setCollisionAndAnimatedProperties
```

Each stack holds one entry struct; all derive from a base `UndoEntry` (the `FUndoEntry` symbol sits beside the 14
character-editor subtypes) `[obs]`. The base carries maps of affected objects: `UndoEntryAnimationKeys`,
`UndoEntryAnimationRigKeys`, `UndoEntryProjectileKeys`, `UndoEntryAnimatedObjectKeys`, `UndoEntryActorKeys`/`…Values`,
`UndoEntryVoxelWorldKeys`/`…Values` `[obs]`. An entry is thus "which objects changed" + a snapshot of their pre-edit
state, not a field diff `[inf]`; keys are stable ids, matching `AnimRig_0`, `Layer6`, `Layer12` in shipped values `[obs]`.

Machinery `[obs]`: `IsUndoAllowed`, `SetAllowUndo(bInAllowUndo)`, `AnyChangesToUndo`, `UpdateUndoAndRedoCounts`,
`undoCount`, `redoCount`, `registerUndoEvent`, `logUndoEvent`, `LogUndoAnimationAndColliderSettingsEvent`,
`bFromUndo` (re-entrancy flag: re-applying an entry pushes none `[inf]`). The `"Undo: "`/`"Redo: "`/`"…since last
SaveFrame"` strings belong to the Voxel plugin's buffer, not this editor `[inf]`.

| struct | stack | payload `[inf]` |
| --- | --- | --- |
| `AddAnimationTimeline_UndoEntry` | addTimeline | new timelineId; undo deletes it |
| `RemoveAnimationTimeline_UndoEntry` | removeTimeline | timeline record + its frames in all nine keyframe dicts + index |
| `RevertAnimationTimeline_UndoEntry` | revertTimeline | settings before `ApplySpriteLayerSettingsToCurrentTimeline` |
| `RevertGlobalCanvasSettings_UndoEntry` | revertGlobalCanvasSettings | `globalCanvasScale/OffsetX/Y/Z` + per-timeline override flags |
| `AnimRigDetails_BindSprite_UndoEntry` | bindSprite | layer/config → sprite binding created |
| `AnimRigDetails_UnbindSprite_UndoEntry` | unbindSprite | binding removed, with pivot/bind state |
| `RevertAnimationRigChanges_UndoEntry` | revertAnimationRigChanges | pre-`AcceptChangesToAnimationRig` rig snapshot (`AnimationRigCopy`) |
| `RevertCharacterProperties_UndoEntry` | revertCharacterProperties | movement/physics block ("Revert Character Stats To Default") |
| `RevertEventActions_UndoEntry` | revertEventActions | `eventActionLists` before `AcceptChangesToEventList` |
| `RevertVariables_UndoEntry` | revertVariables | `globalVariables` / `localVariables` |
| `AddProjectile_UndoEntry` | addProjectile | created projectile id |
| `RemoveProjectile_UndoEntry` | removeProjectile | removed projectile data (`DeletedProjectiles`) |
| `RenameProjectile_UndoEntry` | renameProjectile | old/new name, lookup key |
| `RevertProjectileProperties_UndoEntry` | revertProjectileProperties | props before `SetProjectilePropertyBool/Float` |

`Revert*` is snapshot-undo of an apply form: a pane loads settings, the user edits, `Apply`/`Accept` writes them into
the document, and the entry keeps the previous state; `Add*`/`Remove*`/`Rename*` are operation-undo. Stage families use
`StageEditor_AttachActorsToParentEntry_UndoEntry`, `…DetachActorsFromParentEntry_UndoEntry`,
`…SetCollisionAndAnimatedProperties_UndoEntry`, `InGameLevelEditor_UndoActionEntry`/`RedoActionEntry` and
`VoxelPlugin_UndoActionEntry`/`RedoActionEntry`, driven by `TriggerInGameLevelEditorUndo/Redo`. Undo is
**activity-scoped** (`"Undo isn't available while editing a depth texture"`, `"…not available in this activity yet"`)
`[obs]`: one stack per family and no ordering field means undo pops the active pane's stack, so edits in different
panes can be neither interleaved nor cross-undone `[inf]`.

## Coverage matrix

| operation | undoable | evidence |
| --- | --- | --- |
| add / delete timeline(s), timeline settings apply | yes | `AddAnimationTimeline_UndoEntry`, `RemoveAnimationTimeline_UndoEntry`, `RevertAnimationTimeline_UndoEntry` |
| timeline rename / reorder / length | unknown | `SetTimelineName`, `RepositionTimelineInCurrentAnimation`, `SetTimelineLength`; no entry |
| accept rig changes | yes | `RevertAnimationRigChanges_UndoEntry` |
| bind / unbind sprite | yes | two entries, two stacks |
| layer add/delete/reorder, bone create/delete/reparent | unknown | `DeletedAnimationRigLayerUniqueIds`, `DeletedConfigurationUniqueIds`, `DeletedBoneIndices` only |
| bone transform drag | no | no entry type; only apply-paths carry `bFromUndo` |
| add/delete keyframe, tween toggle, paste frames | no | no `*Keyframe*_UndoEntry`; `PasteActionTriggered` records nothing |
| global canvas settings | yes | `RevertGlobalCanvasSettings_UndoEntry` |
| character properties / variables / event actions | yes | three `Revert*` entries |
| projectile add/remove/rename/properties | yes | four entries |
| hitbox add / remove / stat edit | no | `ActiveAttackHitboxesCopy` is a drag snapshot |
| sprite / depth painting | no (stroke-local; depth explicit) | `SpriteDrawingPreviousTexture`, `SpriteDrawingInitialTexturesKeys/Values`, `"Undo isn't available while editing a depth texture"` |
| bake / export | no | no entry type |

Guard rails: `"Position timelines cannot be deleted"`, `"An action cannot be copied into its own child hierarchy!"` `[obs]`.

## Clipboard model

`ECopyAndPasteContext` has exactly two values, `COPYANDPASTE_Animation` and `COPYANDPASTE_Object` `[obs]`. The last
copy's context is pinned in `CopyAndPasteContextDuringLastCopy`, the live one in `CurrentCopyAndPasteContext`, so a
frame copy cannot later be pasted as an object `[inf]`. Entry points: `CopyActionTriggered`, `PasteActionTriggered`,
`DeleteActionTriggered`, `SelectAllActionTriggered`; object mode uses `SaveCopiedObjectData` /
`ApplyPastedObjectData` with `copiedActor` / `pastedActor` `[obs]`.

```
CopiedKeyframes  CopiedKeyframesForTimeline  CopiedValues  CopiedValuesForTimeline
CopiedTimelineData  CopiedTimelineData_Keys/_Values  CopiedAnimationTimeline
CopiedSpriteTextures  CopiedSpriteTexturesForTimeline  CopiedSelectedRegionTexture
```

A copy captures a contiguous run of frames, each holding per-timeline keyframe values, the per-frame sprite pixels
(`…SpriteTextures…`, so a frame whose atlas cell is not yet shared still carries its image), and optionally whole
timelines (`CopiedAnimationTimeline`, `CopiedTimelineData` as a keyed map) `[inf]`. Verbs are user-facing: `"Frames
copied"`, `"Paste frames"`, `"Delete frames"`, `"Copied sprite selection"` `[obs]`.

Paste targets the current frame on the selected timeline: keys are stored as `<category>KeyframesDict_keys` (frame
numbers) parallel to `_timelineIds` and `_values`, so pasting writes new frame numbers into the target timeline
`[inf]`. `"Tried to paste frames, but only one timeline of this type is allowed"` means the destination is resolved
*by timeline type* and refused when the target holds more than one timeline of that type, the choice being ambiguous
`[inf; alternate reading: a single-instance type such as position]`.

Paste cannot be a byte copy `[obs, Ari/Antagon/Buster/Cora]`: values embed `timelineId`, rig values embed
`animationRigUniqueId` + `layerUniqueId` per layer, and action values embed `uniqueId`/`parentActionUniqueId`
that restart at 0 in every animation (observed max 23). Rig and layer ids stay valid within a character; action
node ids must be regenerated. `COPYANDPASTE_Object` covers stage editors (placed actors): own callables, own
actor snapshots; the two modes never share a payload `[inf]`.

## Selection

Selection is session state, never serialized `[obs]`. Multi-select is parallel arrays: `SelectedHitboxIndexes` +
`SelectedHitboxTypes` (index within frame; category from `HITBOX_Player|Attack|Trigger` plus grab locator), with
`SelectedHitboxes`, `SelectedHitboxData`, `DeselectHitboxes`, `RemoveSelectedHitbox`, `SetSelectedHitboxStats`
`[obs]`. Elsewhere `DeleteSelectedTimelines`, `DeleteSelectedAnimationRigLayers`, `DeleteSelectedConfiguration`,
`UpdateNonTimelineWidgetsBasedOnSelectedTimeline`; bones via `DeselectAnimationRigBones`, `AllBonesDeselected`,
`SelectBoneByClickingOption`, `SelectedBoneActors`, `SetBoneColorForSelectedBones` (plural = multi); sprite pixels
via `ClearSpriteSelectionRegion`, `SpriteSelectionBox`, `CopiedSelectedRegionTexture`; `SelectAllActionTriggered`
for select-all. `ClickToDeselect` and an observed `bShift` are the deselect/additive-select conventions `[inf]`.

Keyboard: `EditorKeyBindings` persists in `EditorSettings` with `EditorLayout` `[obs]` and is a name → key map
(`BindingName`, `KeyName`, `InputChord`, `InputChord_GetDisplayName`) `[obs]`, so it is remappable `[inf]`.
`CharacterEditorBackspaceWorksAsDelete` is a user option `[obs]`; `DeleteActionTriggered` / `DeleteActionNotHandled`
show Delete goes to the focused widget first and only falls through to "delete selection" when unhandled `[inf]`.

## What our editor needs

1. One global, ordered command stack with merge keys (bone, timeline, property) and a drag-merge window.
2. Full coverage including depth and albedo painting; a stroke is one command holding before/after tiles.
3. Multi-level redo discarded only by a new edit, plus a named history panel — the shipped tool has bare counts.
4. Transactions: paste, delete-selection, bake and settings-apply are each one command, so one undo reverses it.
5. Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y, Ctrl+C/V/X, Delete, optional Backspace-as-delete, Ctrl+A, all remappable.
6. A typed clipboard with both modes, explicit id remapping (timelineId, rig, layer, action node), and a
   validation error rather than a silent refusal when the target is ambiguous.

## Open questions

- Are the 21 stacks truly independent, or is there an unobserved order index that interleaves them?
- Undo depth cap, and diff vs snapshot. `AnimationRigCopy` hints snapshots, which is memory-heavy at 512.
- Does undo restore the dirty flag? `UCharacterEditorDirtyHandlingLib`/`ClearDirtyData` exist with no coupling.
- Do `Revert*` entries store the state before an Apply, or the discarded state when the user reverts? Does pasting a
  sprite frame insert atlas cells or fail when the cell is absent?
- Are `.Undo`/`.Redo`/`.Copy`/`.Paste`/`.SelectAll` menu labels, Slate style suffixes, or both? Do hitbox drags create
  a hidden entry? Only `Active*HitboxesCopy` is visible.

## Evidence

| claim | source | string/field |
| --- | --- | --- |
| undo is a singleton library, 21 typed stacks, shared base entry | binary | `UCharacterEditorUndoLib`, `CharacterEditUndoLibInstance`, `UndoEntryStack_*`, `UndoEntry`, `UndoEntryAnimationKeys`, `UndoEntryAnimationRigKeys`, `UndoEntryActorKeys/Values` |
| counts drive the UI, undo can be gated, re-apply flagged | binary | `undoCount`, `redoCount`, `UpdateUndoAndRedoCounts`, `IsUndoAllowed`, `SetAllowUndo`, `bFromUndo` |
| undo is activity-scoped | binary | `"Undo isn't available while editing a depth texture"`, `"Undo isn't available in this activity yet"` |
| rig accept is snapshot-undoable, timeline settings are an apply form | binary | `AcceptChangesToAnimationRig`, `AnimationRigCopy`, `RevertAnimationRigChanges_UndoEntry`, `ApplySpriteLayerSettingsToCurrentTimeline` |
| two copy modes only, context pinned | binary | `ECopyAndPasteContext`, `COPYANDPASTE_Animation`, `COPYANDPASTE_Object`, `CopyAndPasteContextDuringLastCopy` |
| payload = frames, per-timeline data, textures | binary | `CopiedKeyframes`, `CopiedKeyframesForTimeline`, `CopiedTimelineData(_Keys/_Values)`, `CopiedSpriteTexturesForTimeline`, `CopiedAnimationTimeline` |
| object copy path, type-resolved paste that can refuse | binary | `SaveCopiedObjectData`, `ApplyPastedObjectData`, `copiedActor`, `pastedActor`, `"Tried to paste frames, but only one timeline of this type is allowed"` |
| keys are frame → timelineId → value arrays; values carry ids needing remap | data | `spriteKeyframesDict_keys/_timelineIds/_values` + 8 siblings; `timelineId`, `animationRigUniqueId:"AnimRig_0"`, `layerUniqueId:"Layer6"`, action `uniqueId`/`parentActionUniqueId` |
| painting undo is stroke-local | binary | `SpriteDrawingPreviousTexture`, `SpriteDrawingInitialTexturesKeys/Values`, `RevertDepthTexture` |
| selection is per-category arrays | binary | `SelectedHitboxIndexes`, `SelectedHitboxTypes`, `SelectedHitboxes` |
| bindings are persisted and remappable | binary | `EditorSettings`, `EditorKeyBindings`, `BindingName`, `InputChord` |
| Delete is routed, not global | binary | `DeleteActionTriggered`, `DeleteActionNotHandled`, `CharacterEditorBackspaceWorksAsDelete` |
| no keyframe move and no keyframe undo exist | binary + data | only `AddEmpty*Keyframe`; no move op; no `*Keyframe*_UndoEntry` |
