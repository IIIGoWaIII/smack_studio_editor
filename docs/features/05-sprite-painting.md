# Sprite painting

The editor paints into per-layer, per-configuration, per-side textures stored in the atlas (`Layer<id>_<config>_<side>` plus `_scaledUp_`, `_depth_`, `_boneWeight_`). No paint state is serialized in `character.txt`: `SpriteDrawing*`, `SpriteSelection*` and `InitialTextures` never occur there. The surface is `DrawingPane`, rendered through `/Game/Levels/CharacterEditor/LevelAssets/Materials/M_AnimationRigSpriteLayerCanvas` parameters `BlendColor` and `ColorBlendPercentage`. Everything below is inference from reflection names, string adjacency and atlas measurements unless marked Observed.

## Tools

`ESpriteDrawingMode` has ten values. Adjacent UI literals name the verbs "Draw on sprite layer", "Erase sprite layer", "Fill sprite layer", "Move sprite layer" and the actions "Move selection", "Resize selection", "Rotate selection".

| Mode | State it uses | Operation |
| --- | --- | --- |
| `_Paint` | `SpriteDrawingColor`, `SpriteDrawingRadius`, `SpriteDrawingPreviousBrushLocation`, `SpriteDrawingPreviousTexture` | Stamp a hard radius brush, interpolated from the previous location so fast drags are continuous. `PreviousTexture` is the pre-stamp canvas the stamp is composited onto (inference: no double-blending). |
| `_Erase` | Paint fields + `SpriteDrawingEraseOnAllLayers` | Alpha to 0; the flag applies the erase to every layer, not only the active one (inference). |
| `_Fill` | `SpriteDrawingColor`, `SpriteDrawingFillWithTransparent`, `GetSpriteRegionFromClick` | Connected-region fill at the click; the transparent flag clears instead of colouring. Guard: "Fill failed. Area is too large!". |
| `_Eyedropper` | `SpriteDrawingColor`, `PreviousSpriteDrawingMode` | Sample a texture pixel into the brush colour, then restore the previous mode. Guards: "Unable to select transparent pixel", "To get the color from an animation rig, first bake the frames". |
| `_Move` | `SpriteDrawingMoveAllSpritesInLayer`, mouse start positions, `SpriteDrawingInitialTextures*` | Translate content by the canvas delta, recomputed from the initial texture each update; the flag selects whole-layer vs current sprite. |
| `_Selection` | `SpriteSelectionBox`, `SpriteSelectionRegionTexture`, `SpriteSelectionScaledUpTexture` | Drag a marquee, cut the region into a float texture, show handles. |
| `_SelectionMove` | `SpriteSelectionStartedTransform`, start positions, region textures | Drag the float region. |
| `_SelectionResize` | `ClickedSelectionHandle` (`SELECTIONHANDLE_SCALE_*`) | Scale from one of eight edge/corner handles. |
| `_SelectionRotate` | `ClickedSelectionHandle` (`SELECTIONHANDLE_ROTATE`) | Rotate about the selection centre. |
| `_SelectionFinished` | `SpriteSelectionStartedTransform`, show/hide handles | Commit, drop handles, return to `_Selection`. |

`SetCurrentSpriteDrawingMode` is the single transition point; `PreviousSpriteDrawingMode` restores temporary modes (eyedropper, the three selection submodes). Layer commands outside the enum: `Clear image`, `Flip image`, `Copy image front/back`, `Copy all image back to front`, `FlipCurrentTexture`, `FlipSelectedSpriteX/Y` for a selection.

## State and lifecycle

`StartSpriteDrawing` → `UpdateSpriteDrawing` → `EndSpriteDrawing` is the session; `SpriteDrawingToolActive` gates it and `SetDrawingPane` binds the widget.

| Field | Role |
| --- | --- |
| `SpriteDrawingToolActive` | Session flag; input ignored while false. |
| `CurrentSpriteDrawingMode` / `PreviousSpriteDrawingMode` | Active mode and restore target. |
| `SpriteDrawingColor` | Brush RGBA; `SetPaintBrushColor` pushes it toward the canvas material. |
| `SpriteDrawingRadius` | Brush radius in canvas pixels (inference). No opacity/falloff field exists on this path, so the brush is hard-edged. |
| `SpriteDrawingEraseOnAllLayers` / `SpriteDrawingFillWithTransparent` / `SpriteDrawingMoveAllSpritesInLayer` | Scope and clear-mode options for Erase, Fill, Move. |
| `SpriteDrawingInitialTexturesKeys/Values` | Per-gesture snapshot; every update recomputes from it, so a drag is non-destructive inside the gesture. |
| `SpriteDrawingMouseScreenStartPosition` / `SpriteDrawingMouseCanvasStartPosition` | Screen anchor and exact canvas-pixel anchor. |
| `SpriteDrawingPreviousBrushLocation` / `SpriteDrawingPreviousTexture` | Last stamp centre and previous canvas image. |
| `SpriteSelectionBox` / `SpriteSelectionRegionTexture` / `SpriteSelectionScaledUpTexture` | Marquee, cut pixels, cut pixels from the scaled-up canvas. |
| `SpriteSelectionStartedTransform` / `ClickedSelectionHandle` | Transform in progress; handle chosen at mouse-down. |
| `SpriteLayerDragInitialTextures(_Key)` / `CopiedSelectedRegionTexture` | Pre-drag textures for viewport layer dragging; clipboard image for a copied selection. |

`ViewPaneMousePositionMultiplierX/Y` is the screen→canvas scale, observed in the same property block as `SpriteDrawingToolActive`, `SpriteDrawingEraseOnAllLayers` and `SpriteDrawingInitialTextures*`; `MouseIsDown` and `ShiftKeyIsDown` sit with the mode fields and are plausibly stroke state and a constraint modifier (inference). `DrawingCanvasBorder` and `SpriteSelectionBox` appear as raw widget-name literals, so both are UMG widgets looked up by name; `UpdateDrawingCanvasBorder` / `CallUpdateDrawingCanvasBorder` refresh the border after canvas scale/offset changes. `SetPixelGridVisible`, `PixelGrid`, `PixelGridMeshComponent` draw the pixel grid; `PointIsOverlappingCanvas` rejects presses outside the drawing rect; `ReleaseMouseOnPane` handles mouse-up after the cursor leaves. Cursor behaviour matches `EMouseCursor::Crosshairs/EyeDropper/GrabHand/GrabHandClosed/Resize*` and `Icons/eyedropper_16px` (inference). Front and back are separate canvases via `GetCurrentFrontOrBackForDrawing`; `ShowReverseSideSpriteGuide` overlays the other side; the status hint `- click to edit sprites` is the entry point.

## Selection and transforms

The marquee belongs to the screen widget, not the game mode: `SpriteSelectionBox`, `ClearSpriteSelectionRegion`, `ClickedSelectionHandle`, `Show/HideSpriteSelectionRegionHandles`, `FlipSelectedSpriteX/Y` and `AddSpriteToCurrentFrameAsSelection` share a function block with `CallUpdateDrawingCanvasBorder`. Handles are eight `SELECTIONHANDLE_SCALE_*` values plus `SELECTIONHANDLE_ROTATE` in `ESelectionHandleType`.

Flow (inference): a drag in `_Selection` fills `SpriteSelectionBox`; the rectangle is copied into `SpriteSelectionRegionTexture` and `SpriteSelectionScaledUpTexture`; source pixels are cleared and the float region is drawn at the box. Move/Resize/Rotate read the start snapshot while `SpriteSelectionStartedTransform` is true; `_SelectionFinished` composites the region back. "Delete selection" and "Copied sprite selection" are observed actions, the latter stored in `CopiedSelectedRegionTexture` (paste is not observed). `AddSpriteToCurrentFrameAsSelection` lifts the region into a new sprite; "Limit of 256 sprites per animation has been reached!" caps that path. `GetSpriteRegionFromClick` sits in a texture utility library beside `CopyTexture`, `TrimTextureToSize` and `GetTextureWithBackgroundRemoved`, so region extraction is shared code rather than selection-specific. The selection is albedo-only: there is no selection depth or boneWeight texture in the binary.

## Interaction with derived textures

Editing coverage invalidates derived data, and there is a dedicated library for it: `UCharacterEditorDirtyHandlingLib` exposes exactly `AnyDirtySpritesRequireFullRebind` (does this dirty set need a full rebind?) and `RebindAllDirtySprites` (perform it). `RegenerateSpriteLayerVisualObjects` rebuilds the `BP_SpriteLayer` actors and `DestroyCurrentSpriteLayerVisualObjects` tears them down; both sit beside `StartSpriteDrawing`/`UpdateSpriteDrawing` in `AnimationEditorLib`, and `RebindAllDirtySprites` is listed with painting in the master inventory. Painting therefore ends in a dirty check, a rebind and visual regeneration (Observed names, inferred call order). `AnimationRigLayerUniqueIdsToRevert` + `RevertAnimationRigLayers` in `RevertAnimationRigChanges_UndoEntry` restore whole layers and their textures; `SpriteDrawingInitialTextures*` and `SpriteLayerDragInitialTextures` are the per-gesture version of the same snapshot/preview/commit idea, not an undo stack.

Depth and boneWeight are not painted by the brush: they are independent per-pixel maps (authored by `DepthDrawingTool*` and by binding), and height/normal maps are derived from depth at runtime. Consequence (inference): new pixels have no depth, and a selection transform desynchronises the maps, so the editor must default or rebuild them and then rebind (`GetDefaultDepthTexture`, `RestoreDefaultDepthTexture`, `SetMaxDepth`). Painting persists by writing layer cells into `atlasN.png` plus the index; `character.txt` is untouched.

**Resolution.** The paint surface is the current side's `_scaledUp_` texture at 256×256: it is the only current-albedo getter (`GetCurrentScaledUpTexture`, sibling of `GetCurrentDepthTexture`), it has its own selection variant (`SpriteSelectionScaledUpTexture`), and the depth map painted on the 256 canvas aligns with its silhouette, not with the plain entry. The plain `Layer<id>_<config>_<side>` is the same art at an integer 2–32× smaller size (bbox ratios 2/4/8/16/32 on 455 of 483 pairs) and is not a byte-identical nearest resample, so an export downscale is filtered; whether the plain texture is the imported source or the saved downsample is not settled.

**The zoom clips.** `_scaledUp_` is the art re-rendered at 2x-32x and then clipped to the 256
window, top-left anchored in 55 of 59 configurations (`04-sprite-atlas.md`). So painting
while zoomed in loses any pixel that falls outside that window: the 256 cap is not only a
quality limit, it is destructive. That is the strongest argument for requirement 4 in
`../05-improvements-spec.md`.

**Undo coverage.** There is no paint/selection entry in any undo stack: the 17 character-editor `*_UndoEntry` structs and their `UndoEntryStack_*` instances cover timelines, bind/unbind sprite, revert animation rig changes (which restores whole layers via `AnimationRigLayerUniqueIdsToRevert`), projectiles, variables, event actions, global canvas settings, character properties and stage-object attach/detach, and nothing else. The only explicit warning is for depth ("Undo isn't available while editing a depth texture"); for sprite paint the conclusion that strokes, fills, moves, flips, "Delete selection" and "Copied sprite selection" are not undoable is inference from that closed list, not a message. Our editor must therefore treat every paint gesture as a first-class undo transaction.

## What our editor needs

- A real paint surface per layer, per configuration, per side, at 512², with 256² as export target; store pixels in a texture sidecar, not `character.txt`, and round-trip untouched fields.
- All ten tools, plus fill tolerance and a configurable area cap, and an eraser that can cut through all layers.
- Undo the shipped editor lacks: one entry per stroke, fill, transform, delete and flip, using dirty-rect tile snapshots so 512² stays cheap; each gesture previews from its start snapshot, so cancel changes nothing.
- Selection as a first-class float: copy, cut, delete, flip X/Y, nudge, lift to a new layer, and paste (not evidenced in the shipped build).
- Derived-map policy: on any canvas change mark depth/boneWeight stale, offer "move/resample with selection" or "fill default", recompute height/normal, rebind.
- Atlas export: pack 256² cells, filtered downscale from 512², regenerate `texturesDataBinary.txt` so a shipped character folder still loads. All 2,036 layer entries measured across the 16 characters are 256², so 512 is editor-only.

## Open questions

- Which texture is authoritative, plain or `_scaledUp_`? Evidence says the brush writes the 256² scaled-up canvas, but the direction of derivation is not settled.
- Exact export downscale: the ratio is an integer 2–32, but pixels are not a nearest resample and anchors differ; the filter and anchoring rule are unknown.
- Brush shape/hardness: no opacity, falloff or softness fields exist on this path.
- Fill: 4- vs 8-connected, colour tolerance, numeric area cap.
- What `SpriteDrawingMoveAllSpritesInLayer` moves exactly; Ari has no static sprite sheets to test.
- Selection vs depth/boneWeight: moved with the pixels, or invalidated and defaulted? Resize/rotate resampling (nearest vs bilinear) and whether it runs at 512 or 256 are also open.
- Paste target for `CopiedSelectedRegionTexture`; only copy is evidenced.
- Eyedropper source (canvas vs composite) and the alpha threshold behind "Unable to select transparent pixel".
- Whether a hidden paint undo path exists; no named entry does.

## Evidence

| Claim | Source | String / field |
| --- | --- | --- |
| Tool set is ten modes | exe strings | `ESpriteDrawingMode`, `SPRITEDRAWING_Paint..SelectionFinished` |
| Paint state is runtime-only | `Ari-character_ref/character.txt` | no `SpriteDrawing` / `SpriteSelection` / `InitialTextures` keys |
| Canvas is a material-backed widget | exe rodata | `M_AnimationRigSpriteLayerCanvas`, `BlendColor`, `ColorBlendPercentage`, `DrawingCanvasBorder` |
| Screen→canvas scaling | exe property block | `ViewPaneMousePositionMultiplierX/Y`, `SpriteDrawingMouseScreen/CanvasStartPosition` |
| Stroke snapshot and interpolation | exe property block | `SpriteDrawingInitialTexturesKeys/Values`, `SpriteDrawingPreviousBrushLocation`, `SpriteDrawingPreviousTexture` |
| Erase/fill/move options | exe | `SpriteDrawingEraseOnAllLayers`, `SpriteDrawingFillWithTransparent`, `SpriteDrawingMoveAllSpritesInLayer` |
| Fill is region-based and capped | exe | `GetSpriteRegionFromClick`, `Fill failed. Area is too large!` |
| Eyedropper restrictions | exe | `Unable to select transparent pixel`, "To get the color from an animation rig, first bake the frames" |
| Selection handles and flow | exe | `ESelectionHandleType`, `SELECTIONHANDLE_*`, `ClickedSelectionHandle`, `SpriteSelectionStartedTransform` |
| Selection is albedo-only | exe | `SpriteSelectionRegionTexture`, `SpriteSelectionScaledUpTexture`, no selection depth/weight texture |
| Selection copy and lift | exe | `CopiedSelectedRegionTexture`, "Copied sprite selection", `AddSpriteToCurrentFrameAsSelection` |
| Sprite cap | exe | "Limit of 256 sprites per animation has been reached!" |
| All layer textures are 256² | all 16 `texturesDataBinary.txt` | 2,036 `Layer*` entries, every one 256×256 |
| Art lives in `_scaledUp_` | `atlas0/1.png` + index | 492 of 508 base/scaledUp pairs: scaledUp coverage higher; 0 the reverse |
| Pairs are exact integer ratios | atlas measurement | bbox ratios 2/4/8/16/32 on 455 of 483 pairs |
| Plain entry is not a nearest copy | atlas measurement | mean silhouette \|ΔRGB\| 26–109 at the exact integer factor |
| Depth aligns with scaledUp, not plain | atlas measurement | `Layer1_0_depth_0` bbox [3,3..149,109] vs scaledUp [0,0..151,111], plain [118,82..136,95] |
| Current albedo getter is the scaled-up one | exe function block | `GetCurrentScaledUpTexture`, `GetCurrentDepthTexture`, `GetCurrentFrontOrBackForDrawing` |
| Paint ends in dirty/rebind and visual regen | exe | `UCharacterEditorDirtyHandlingLib`, `AnyDirtySpritesRequireFullRebind`, `RebindAllDirtySprites`, `RegenerateSpriteLayerVisualObjects` |
| Revert restores layer textures | exe | `RevertAnimationRigLayers`, `AnimationRigLayerUniqueIdsToRevert` |
| No paint undo entry exists | exe | 17 character-editor `*_UndoEntry` structs and matching stacks, none for drawing |
| Depth paint is explicitly not undoable | exe | "Undo isn't available while editing a depth texture" |
| Layer image commands | exe | `Clear image`, `Flip image`, `Copy image front to back`, `Copy all image back to front`, `FlipCurrentTexture` |
