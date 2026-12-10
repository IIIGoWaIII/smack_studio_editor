# Depth and the 2.5D/3D pipeline

How Smack Studio stores and renders depth, from shipped static evidence only: 16
`Data/Characters/*/character.txt` documents, 748 shipped depth textures, the 121,923-string
reflection dump, and the repro tools in `tools/`. **[OBSERVED]** = read from shipped bytes;
**[INFERRED]** = a reading the game's own code was not observed doing. Every number below came
from a command listed in Evidence.

## What the shipped editor has

Five cooperating mechanisms; only three are serialized document state:

| # | Mechanism | In `character.txt`? | Volume |
| --- | --- | --- | --- |
| 1 | Per-bone `z`, position along the view axis | yes | 471,866 transforms / 14,157 frames; −17.84..19.05 |
| 2 | Per-bone `depthOffset`, independent layer bias | yes | −406.08..409.46; 53.9% of transforms ≥0.1 |
| 3 | Per-pixel depth maps, one per side, per configuration | **no** — atlas `Layer<id>_<cfg>_depth_0/_1` | 748 textures, all 256×256, grey 0..255 |
| 4 | Per-config range `maxDepthFront`/`maxDepthBack` | yes | 376 configs, 0..22.95002, 91.2% symmetric |
| 5 | Depth brush + derived height/normal/boneWeight maps | editor/runtime only | `DepthDrawingTool*`, `DynamicSprite*Textures` |

Cameras: `EEditorCameraMode` = `EDITORCAMERAMODE_2D | _25D | _3D`, driven by `bIsOrthographic`,
`CameraOrthoWidth`, `CamOrthoZoom`, `CameraFOV`, `CameraOrbitDistance`, `DefaultCameraPosition`,
with `3DBoneObject`/`3DBoneSphere` and `AnimCameraActor`. Camera state is session state
(`SavedCameraMode`, `CameraModePane`); the document has no camera field.

## The depth data model

`tools/depth-json-keys.ts` walks the whole document: the serialized surface of depth is exactly
the keys below. Per configuration also `boneCenterOfRotationFractionXs/Ys` and its back-side twin
`backSideBoneCenterOfRotationFractionXs/Ys` (differ in 35/376 configs, 9.3%).

| Field | Exact JSON path | Measured |
| --- | --- | --- |
| `z` | `animations[].animationRigKeyframesDict_values[].contentList[].boneTransformList[].z` | −17.8401..19.05; `BONEDRAG_ZPosition` |
| `depthOffset` | same `.depthOffset` | −406.081..409.455; `BONEDRAG_DepthOffset` |
| `scaleZ` | same `.scaleZ` | ≠1 in 9,015/471,866; 594 distinct |
| `applyScaleToChildren` | same `.applyScaleToChildren` | `false` in 471,866/471,866 keyframe and 303/303 bind transforms |
| `boneScaleZs` | `animationRigs[].animationRigLayers[].configurationList[].boneScaleZs` | `[1]` per Ari config |
| `maxDepthFront/Back` | same `configurationList[]` | 0..22.95001983642578; 264/263 distinct |
| `depth` (bone) | `animationRigs[].bones[].depth` | −6..5, 11 distinct — bone-list sort key only |

**Two independent channels [OBSERVED].** `tools/depth-channel-fit.ts` over Ari's 7,668 pairs:
`slope=0.000058, intercept=0.001636, r=0.0215, maxErr=0.9668`; z −0.7443..0.9677, depthOffset
−207.854..203.400. Character usage diverges too: Granite authors `z` on 14,208 transforms but
`depthOffset` on 609; Fintail 2,136 vs 957. **[OBSERVED, shipped UI text]** `z` moves the bone (and
every layer bound to it) along the view axis in rig space; `depthOffset` is a draw-order bias and
does not move anything. The in-app tooltip reads: "depth offset mode positions the sprite in front of
or behind other sprites on the z axis. this setting only changes the ordering in which sprites are
drawn, and doesn't change the actual position of the bone. this is useful if your character has
certain body parts that always need to be rendered in front of or behind other sprites, regardless of
the bone's rotation." That is also why `depthOffset`'s magnitude could never be fitted from the data:
an ordering key has no physical scale. Corroborated by two drag modes (`BONEDRAG_ZPosition`,
`BONEDRAG_DepthOffset`) and the bulk helpers `ApplyDefaultDepthOffsetsToAnimationRig`,
`ConvertPositionToDepthOffsetForAnimationTriggered`.

**z is sparse, depthOffset is not [OBSERVED]** (`tools/depth-magnitude.ts`,
`tools/depth-keyframe-stats.ts`): `z` is exactly 0 in 21.5%, below 1e-6 float dust in another
30.2%, ≥0.1 in only 19.6%; `depthOffset` is 0 in 42.7%, ≥0.1 in 53.9%. At 33.3 bones/frame the
median is 5 bones with |z| ≥ 0.01 (p90 21) and 14 with |depthOffset| ≥ 0.01 (p90 50). Ari Idle
frame 0: 12 bones, 6 with a nonzero `depthOffset` (head −96.30, hair −8.73, larm −3.30, rarm
+1.80, lleg +32.64, rleg +3.00), exactly one with a real `z` (lfoot −0.2951).

**depthOffset is a rig default, not per-frame animation.** Per bone across all frames
(`tools/depth-habits.ts`, 303 bones) the modal value covers 79% of frames (median 86%), and 41.6%
of bones keep one value in ≥90% of frames. Ari's Idle, Walk and "Down strong" begin
byte-identically — the default was stamped once.

**scaleZ / applyScaleToChildren.** `scaleZ` is rare but real (values clustered at 1.0075 /
1.0225 / 1.0250 / 1.0375 — drag-quantised). `applyScaleToChildren` is never enabled in any
shipped character, so no chain ever propagates a z-scale; each bone's depth extent is its own.
Both are per-bone-transform, hence keyframable per frame; propagation semantics **[INFERRED]**.

**What is deliberately absent.** The depth textures are not in the document (`DepthTexture`
index −1, `TextureKeys` −1 in Ari's JSON); they exist only as atlas entries keyed by layer id and
config index, so a character is only portable as a folder. There is also **no per-layer depth
field**: 287 layers over 16 rigs, zero configs bind more than one bone, and exactly one bone
carries two layers (Spry `Head`+`Scarf`). A layer's depth is its bone's `z`/`depthOffset` plus its
own map and `maxDepthFront/Back`.

## Per-pixel depth maps

`Layer<layer.uniqueId>_<configIndex>_depth_<side>`, 256×256, side `_0`/`_1`. Ari's 22 configs ×
2 sides × 4 families (albedo, `_scaledUp_`, `_depth_`, `_boneWeight_`) = 176 cells, all 256×256.
RGB is pure grayscale (`nonGray=0` across 748 corpus cells); alpha is 255 on 639/748 and 249..255
on the rest, so **alpha never encodes the silhouette**. The convention is RGB=0 outside — only 516
stray nonzero pixels in 49M — so neutral 0 means "no depth authored".

Per-layer values, Ari (`tools/depth-map-measure.ts`, silhouette = `_scaledUp_` alpha > 8):

| texture | maxDepthF/B | sil px | min | max | mean |
| --- | --- | --- | --- | --- | --- |
| `Layer4_0_depth_0` head Default | 17.513 / 13.034 | 36,588 | 0 | 199 | 100.1 |
| `Layer4_0_depth_1` head Default | 17.513 / 13.034 | 36,460 | 0 | 255 | 121.1 |
| `Layer6_0_depth_0` hair Default | 8.936 / 8.936 | 9,260 | 0 | 250 | 119.2 |
| `Layer2_0_depth_0` torso Default | 10.308 / 13.818 | 12,972 | 0 | 219 | 77.8 |
| `Layer10_0_depth_0` rarm Default | 3.909 / 3.909 | 19,628 | 0 | 255 | 121.0 |
| `Layer12_1_depth_0` lleg "front on" | **0 / 0** | 10,476 | 0 | 241 | 98.0 |
| `Layer1_0_depth_0` hip Default | 7.705 / 7.826 | 12,396 | 0 | 245 | 105.4 |

Corpus over 13,989,362 silhouette pixels: values span 0..255, mean 113.4, exactly 0 on 3.14% and
exactly 255 on 2.29%; saturation is not a single-layer artefact.

**The maps are geometric puffs [OBSERVED].** `tools/depth-edge-fit.ts` builds a chamfer
distance-to-edge field and fits value ≈ a·dist + b over the 3–10 px band. Front maps ramp from ~0
at the boundary: 1-px value 0.1..8.9, slope 5.28..10.94/px, r 0.55..0.96 (18/22 configs r ≥ 0.7),
interior plateau 97..189. Back maps are flatter: 1-px value 5.6..54.4, slope up to 6.49, r as low
as −0.01. Rows: head front 0.3→32.1 over 1→6 px, head back 22.7→35.2.

**Proposed value→depth mapping [INFERRED]** — inference, not observed shader code:

```
depth_px(x, y, side) = (value(x, y) / 255) * maxDepth_side
side 0 (front) positive toward the camera, side 1 (back) negative away from it
```

1. 25 configs have `maxDepth = 0` while the map holds full-range art (`Layer12_1`: 0/0, values
   0..241, mean 98.0) — a normalised multiplier explains that, an absolute reading cannot.
2. The front map reaches ~0 at the boundary and rises inward: a closed surface whose rim lies on
   the layer plane, the same statement as RGB=0 outside.
3. Both maps share support but differ in the interior in 97.1% of configs: two surfaces of one
   slab, not two drawings.
4. Scale: `maxDepth / maxSpriteExtent` is 0.018..0.072 (mean 0.044). In rig units the head (17.5)
   would be 13.6× its bone length (1.2813), so depth is canvas space — 1 unit ≈ 1 px on a 256
   canvas (`tools/depth-maxdepth-ratio.ts`).

**Front vs back.** Side interiors are independent authoring: Pearson r between the maps is
0.278..0.996, against the mirrored back map −0.30..0.87 and mostly negative — the back is not a
mirror. Only 11/374 configs (2.9%) have byte-identical side maps while 256/374 (68.4%) have
identical front/back *albedo*: the art is reused, the depth repainted. Feet are the exception —
`Layer14_0_depth_0` and `Layer15_0_depth_0` are byte-identical (hand-copied between layers).

`EAnimationRigFrontOrBack` = `None | Front | Back` with `GetCurrentFrontOrBack`,
`GetCurrentFrontOrBackForDrawing`, `DepthTextureEditingFrontSide`, `ShowReverseSideSpriteGuide`;
with suffixes `_0`/`_1`, `_0`=front and `_1`=back is the only consistent assignment **[INFERRED]**.
The side is a *view/drawing* state, not animation data: rig keyframe values hold only
`contentList`, `overrideCanvasScale`, `overrideCanvasOffsetX/Y/Z`, `tweenDisabled`, plus per-content
`layerFrameDatas`/`boneTransformList`/`tween*` — no side flag exists [OBSERVED]. The back is the
far surface of the same layer, with its own pivots (differ in 9.3% of configs) and its own
`maxDepthBack` (asymmetric in 33/376); `CopyAllTexturesFrontToBack` duplicates it, and it is what
makes a mostly symmetric drawing behave like a slab once the camera leaves the front view. The side
that feeds a draw is chosen per draw call from the front/back state **[INFERRED]**.

## Two framings inside one 256 cell

The plain albedo and the `_scaledUp_` texture do **not** share a framing, and this is the
single most dangerous detail in the layer pipeline. Both are 256x256 cells, but the art
occupies a very different share of each: Ari's `Layer4_0_0` has 573 opaque pixels while
`Layer4_0_scaledUp_0` has 36,588, and the depth maps sit on the scaled-up framing.

Measured with `npx tsx tools/depth-support-frame.ts` (support IoU against each albedo
silhouette):

| layer | plain px | scaledUp px | depth px | IoU(depth, plain) | IoU(depth, scaledUp) |
| --- | --- | --- | --- | --- | --- |
| Layer6 hair | 584 | 9,260 | 8,774 | 0.055 | **0.948** |
| Layer4 head | 573 | 36,588 | 35,447 | 0.016 | **0.969** |
| Layer9 lhand | 129 | 32,684 | 31,990 | 0.004 | **0.979** |
| Layer12 lleg | 163 | 10,348 | 9,821 | 0.000 | **0.949** |

So `_depth_` and `_boneWeight_` are authored in the scaled-up framing, while the **geometry
is in the plain framing**: fitting the pivot contract against plain albedo gives 0.46 px mean
error, against `_scaledUp_` it gives 84.37 px mean error and 169.10 px worst
(`npx tsx tools/pivot-which-texture.ts`). A consumer therefore has to remap depth/weight
UVs from the scaled-up bbox to the plain bbox before compositing, or the depth will be
sampled from an image that does not line up with the drawn pixels.

Why this happens: the paint surface is the `_scaledUp_` texture, re-rendered at 2x-32x zoom
and clipped to the 256 window (`04-sprite-atlas.md`), and the depth tool paints on that same
surface. Whether the shipped runtime applies the inverse remap, or simply accepts the
misalignment, is not established statically. For our editor the safe model is one canonical
framing: author albedo, depth and bone weight on the same grid, and emit the game's framing
only after a render comparison.

## The depth painting tool

Verbatim fields: `DepthDrawingToolActive`, `…Color`, `…Size`, `…Opacity`, `…Falloff`,
`…RetainClosedOutline`, `…ClosedOutlineSlope`, `…DistancesToEdge`, `…CurrentLocation`,
`…PrevLocation`, `…PreviousTexture`, `…CurrentTextureWithoutClosedEdges`, `DepthDrawingOperation`;
lifecycle `InitializeDepthDrawing`, `StartDepthTextureDrawing`, `UpdateDepthTextureDrawing`,
`UpdateDepthTexturePreview`, `EndDepthTextureDrawing`, `ApplyClosedEdgesToDepthTexture`; surface
`DepthTexturePaneOpened`/`DepthTexturePaneClosed`, `DepthTextureEditingFrontSide`,
`GetCurrentDepthTexture`, `GetDefaultDepthTexture`, `GetDefaultMaxDepth`, `GetMaxDepth`,
`SetMaxDepth`, `RevertDepthTexture`, `RestoreDefaultDepthTexture`, `CopyAllTexturesFrontToBack`,
`CopyCurrentTextureFrontToBack`, `CopyCurrentTextureBackToFront`. Strings: `"Set depth"`,
`"Restore default depth"`, `"Update depth texture"`.

| Field | Role [INFERRED] |
| --- | --- |
| `Color` | painted grayscale magnitude (0..255) |
| `Size` / `Opacity` / `Falloff` | brush radius, per-stamp strength, radial profile |
| `DistancesToEdge` | cached distance-to-silhouette field for the layer canvas |
| `RetainClosedOutline` / `ClosedOutlineSlope` | clamp to the closed silhouette and re-impose the 0-at-edge ramp at a chosen value/px |
| `CurrentLocation` / `PrevLocation` | stroke endpoints so stamps follow a segment, not dots |
| `PreviousTexture` / `…WithoutClosedEdges` | pre-stroke snapshot and raw stroke result before the outline pass — a per-stroke mini-undo |

Interaction: open pane → `InitializeDepthDrawing` + `StartDepthTextureDrawing` (load side, build
`DistancesToEdge`) → each move paints into `CurrentTextureWithoutClosedEdges`,
`UpdateDepthTexturePreview` shows it, `ApplyClosedEdgesToDepthTexture` re-imposes the boundary →
release commits in `EndDepthTextureDrawing`. `RevertDepthTexture` returns to the last saved map and
`RestoreDefaultDepthTexture` regenerates from `GetDefaultDepthTexture` — the same distance-transform
puff the shipped art already is, so a layer's depth can be rebuilt without painting.

**Depth painting is outside undo.** Literal string: `"Undo isn't available while editing a depth
texture"` (sibling: `"Undo isn't available in this activity yet"`). Revert-to-save is the only
recovery — no per-stroke history. Cross-side transfer is copy-only and unmirrored: the UI offers
`"Copy image front to back"`, `"Copy image back to front"` and `"Copy all image back to front"` over
only three function symbols, so at least one action is a parameterised direction — which is why back
maps are either near-copies (r up to 0.996) or independent.

## Compositing and sorting

**Superseded in part by "What the pak actually contains" below.** The name-level pipeline in
this section is still the best reading of the exe, but the shipped materials were extracted and
contain no depth inputs, so the last step ("shading via BaseTextureAtlasMaterial") is not the
battle render path.

`BaseTextureAtlasMaterial`, `BaseTextureAtlasMaterial_effectLayers`, `BaseSpriteLayerMaterial`;
`StaticSpriteSheetRenderTarget1..4`; shared targets `sharedCharacterStaticRT`,
`sharedCharacterStaticNormalMapRT`, `sharedDynamicRT`, `SharedDynamicRenderTarget_baking`,
`sharedProjectileStaticRenderTarget`, `SharedProjectileStaticNormalMapRenderTarget`; effect lanes
`EffectLayers_opaque` / `EffectLayers_transparent` with `ActiveOpaqueEffectLayers` /
`ActiveTransparentEffectLayers`; outline path `outlineEnabled`, `OutlineThickness`,
`GetDynamicOutlineMaterial`. All eight per-layer texture dictionaries exist and mirror the atlas
names — `AnimationRigLayer{Front,Back}{Texture,ScaledUpTexture,DepthTexture,BoneWeightTexture}
{Keys,Values}` — so each side's render inputs are albedo, scaled-up albedo, depth, bone weight.

**Pipeline [INFERRED, names only]** source sprite → `scaledUp` 256² canvas → `depth` (painted, or
generated from `DistancesToEdge`) → `DynamicSpriteHeightTextures` (depth rescaled through
`maxDepthFront/Back`) → `DynamicSpriteNormalTextures` → shading via `BaseTextureAtlasMaterial`, with
`sharedCharacterStaticNormalMapRT` holding the per-frame result and `sharedDynamicRT` (plus
`_baking`) the per-tick one. `DynamicSpriteInitialTextures` is the unmodified source and
`DynamicSpriteBoneWeightTextures` the deformation weights; `HideDynamicSprites` /
`ShowAllDynamicSprites` prove the path is a real, switchable runtime stage.

**boneWeight is a binary mask in shipped art [OBSERVED]:** R=0, G=0, A=255 everywhere, **B only 0 or
255** — 100% of silhouette pixels are 255 (head cell: 53,504 of 65,536 px, so the mask covers the
painted region, not just opaque alpha). Correct for one-bone binding; no shipped character has a
graded weight.

**Sorting.** There is no game-specific sort symbol in the reflection table; draw order lives in
material/blueprint logic the strings do not expose, so the sort key itself is unproven. What the
data forces: 2D order is `animationRigLayers` array order (no field reorders it), and 3D order can
only be `bone z + depthOffset + per-pixel depth`. That is the structural hole — a layer cannot be
biased against another layer on the same bone, because `depthOffset` exists once per bone
transform. Spry's `Head`+`Scarf` is the only shipped case that would need it.

**Camera coupling.** One document, three views: `_2D` (flat, depth invisible), `_25D` (orthographic
tilt, depth reads as offset/parallax while layers stay billboards), `_3D` (free camera via
`AnimCameraActor`, `CameraOrbitDistance`, `DefaultCameraPosition`, `CameraFOV`). `bIsOrthographic` +
`CameraOrthoWidth` + `CamOrthoZoom` switch projections without touching data, so depth is never
baked into a projection; `3DBoneObject`/`3DBoneSphere` make the 3D view a real 3D scene.
`Full3DBackgroundsEnabled` / `ignore3DBackgroundSetting` add background geometry for parallax —
the only depth that is not the character's own.

## What our editor needs

1. **A real depth model.** Per-layer front/back depth as float32 at our canvas resolution (512²,
   4× shipped), `maxDepthFront/Back` multipliers, and export matching the game's contract: grey
   RGB, alpha 255, RGB=0 outside the silhouette, `Layer<id>_<cfg>_depth_<side>`, plus `maxDepth`.
2. **A depth brush that fixes the three shipped failures:** full undo/redo per stroke and per side
   (shipped has none), linked/mirrored painting across sides and layers (shipped only copies
   front→back), and a live `DistancesToEdge` + `ClosedOutlineSlope` ramp with numeric readout.
3. **Distance-transform authoring as a button.** Shipped maps are puffs (front slope 5.3..10.9/px,
   plateau 97..189): generate with slope, plateau and edge falloff, then paint deltas over it.
4. **Both channels, keyframable, plus the missing one.** `z` and `depthOffset` as separate per-bone
   tracks, `scaleZ`/`applyScaleToChildren` as controls, and a **per-layer depth bias** so two layers
   on one bone can be ordered without geometry hacks.
5. **A 2.5D/3D viewport that shows the depth.** Ortho/perspective with a `CameraOrthoWidth`
   equivalent, per-layer depth from `z + depthOffset + map`, a real depth buffer instead of
   layer-order compositing, and debug-sorted draw output.
6. **Depth diagnostics:** height view, normal view, silhouette-edge profile, per-layer stats (min/max/
   mean, ramp slope, saturation %), front/back split — none of which the shipped tool shows.
7. **Folder-level compatibility,** since depth lives outside `character.txt`: handle index + atlases,
   and warn when `maxDepth` is 0 while a full-range map exists (shipped "front on" does).

## Open questions

**Static work is exhausted for the numeric mapping.** The exe has no symbols, the pak index is
encrypted, the key is not a static array in the image (42.9 M windows tested), and the pak's
materials contain no depth inputs. Every remaining question below, except 5, needs the game
running: either a Frida hook on the pak-encryption routine to decrypt the index, or a memory
capture of the dynamic height/normal textures (`sharedCharacterStaticNormalMapRT`) while the
`_3D` rig-detail view is open. Both are runtime steps, not static ones.

1. **Units of `z`, `depthOffset`, `maxDepth`, and sign.** `maxDepth` fits canvas px; `depthOffset`
   (±207) fits neither rig units (~2–4) nor obviously canvas px; which way is +z is unproven.
   *Experiment:* drag one bone with `BONEDRAG_ZPosition` and one with `BONEDRAG_DepthOffset` by the
   same screen distance, diff the saved JSON, then set z=+1 and depthOffset=+100 on one layer in
   `_3D` and screenshot, and measure parallax at two known `CameraOrthoWidth` values.
2. **Where the layer plane sits** (front surface forward of the plane, or mid-thickness).
   *Experiment:* render one frame under both conventions, diff against a game screenshot of a frame
   with non-zero `depthOffset`.
3. **Back-map role:** far surface vs mirrored view. *Experiment:* paint an asymmetric mark on the
   back map, enable `ShowReverseSideSpriteGuide`, orbit 180°, see which way it lands.
4. **Height→normal kernel.** *Experiment:* capture `sharedCharacterStaticNormalMapRT` for a layer
   with a known plateau and ramp and solve the filter (Sobel vs central difference, blur radius).
5. **Is `boneWeight` ever graded?** *Experiment:* build a two-bone layer in the shipped editor, save,
   dump `_boneWeight_` channel by channel.
6. **Does 2D ignore depth, and does 2.5D use the maps or only the bone channels?** *Experiment:*
   2D/2.5D/3D screenshots of one frame with large `z` and `maxDepth`, measuring whether the
   silhouette shifts per-pixel or as a whole.
7. **What `ConvertPositionToDepthOffset*` computes.** Ari's defaults (head −96.30) match neither
   layer order, bone `depth` (±6) nor canvas position. *Experiment:* run both bulk helpers on a fresh
   rig, save, correlate against bind matrices and world positions.

## Evidence

| Claim | Source | Exact string / field / path | Number |
| --- | --- | --- | --- |
| depth sign vs authored stack | `tools/depth-sign-order.ts` | `animationRigLayers` order vs `z + depthOffset*0.01` | 18,618 pairs: 60.0% inversions as used, 40.0% negated; `depthOffset` alone 63.3% / 36.7% |
| z and depthOffset are independent | `tools/depth-channel-fit.ts` | Ari keyframe pairs | 7,668; slope 0.000058, r 0.0215, maxErr 0.9668 |
| ranges, Ari vs corpus | same + `tools/depth-keyframe-stats.ts` | `boneTransformList[].{z,depthOffset}` | z −0.7443..0.9677 / −17.8401..19.05; d −207.854..203.400 / −406.081..409.455 |
| z vs depthOffset magnitude | `tools/depth-magnitude.ts` | `z` / `depthOffset` | 21.5% = 0, 30.2% < 1e-6, 19.6% ≥ 0.1 / 42.7% = 0, 53.9% ≥ 0.1 |
| per-frame sparsity, per-bone variety | `tools/depth-habits.ts` | bones/frame with \|z\|≥0.01; distinct values per bone | mean 12.43, median 5, p90 21; 52.2 distinct, max 399; modal share 0.79 |
| scaleZ / applyScaleToChildren | `tools/depth-keyframe-stats.ts` | `[].scaleZ`, `[].applyScaleToChildren` | 9,015/471,866 ≠ 1; 0/471,866 true; 0/303 bind transforms |
| complete serialized surface | `tools/depth-json-keys.ts` | Ari document | 8 keys: z, scaleZ, applyScaleToChildren, depthOffset, boneScaleZs, maxDepthFront/Back, depth |
| depth textures not serialized | same | Ari JSON search | `DepthTexture` −1, `TextureKeys` −1 |
| maxDepth range, symmetry, coverage | `tools/depth-json-probe.ts`, `tools/depth-corpus.ts` | `configurationList[].maxDepth*` | 376 configs, 0..22.9500198; 343 equal, 20 F>B, 13 B>F, 25 both 0; 2 with no depth texture |
| all layer maps 256×256, grayscale | `tools/depth-family-sizes.ts`, `tools/depth-alpha-scan.ts` | atlas sizes, RGBA | 44 × 4 families = 176 cells; `nonGray`=0/748; alpha 255 on 639/748, never <249 |
| RGB=0 outside; silhouette stats | `tools/depth-corpus.ts` | 748 cells vs `_scaledUp_` | 516 nonzero of 49M outside; 13,989,362 px, mean 113.4, 3.14% = 0, 2.29% = 255 |
| front maps ramp, back maps flat | `tools/depth-edge-fit.ts` | value vs distance, 3–10 px | front slope 5.28..10.94/px, r 0.55..0.96 (18/22 ≥0.7), plateau 97..189; back r −0.01..0.84 |
| maxDepth=0 disables a live map | `tools/depth-map-measure.ts` | `Layer12_1_depth_0` vs config | maxDepth 0/0, values 0..241, mean 98.0 |
| sides authored independently | `tools/depth-side-correlate.ts`, `tools/depth-corpus.ts`, `tools/depth-dup-hash.ts` | depth_0 vs depth_1 and h-flip; SHA-1 | r 0.278..0.996 / −0.30..0.87; 11/374 identical (2.9%); 256/374 albedo identical; rfoot = lfoot |
| one bone per layer | `tools/depth-side-config.ts`, `tools/depth-layer-bone.ts` | `configurationList[].boneIndices` | 287 layers, 0 multi-bone, 1 shared bone (Spry Head+Scarf) |
| boneWeight is a 0/255 blue mask | `tools/depth-boneweight-channel.ts` | `Layer4_0_boneWeight_0` | R=0,G=0,A=255,B∈{0,255}; 36,588/36,588 sil px = 255; 53,504/65,536 cell px = 255 |
| painting tool fields | string dump | `DepthDrawingTool{Active,Color,Size,Opacity,Falloff,RetainClosedOutline,ClosedOutlineSlope,DistancesToEdge,CurrentLocation,PrevLocation,PreviousTexture,CurrentTextureWithoutClosedEdges}` | 12 fields + `DepthDrawingOperation` |
| depth edits outside undo | string dump | `"Undo isn't available while editing a depth texture"` | literal |
| lifecycle and copy ops | string dump | `InitializeDepthDrawing`, `StartDepthTextureDrawing`, `UpdateDepthTextureDrawing`, `UpdateDepthTexturePreview`, `ApplyClosedEdgesToDepthTexture`, `EndDepthTextureDrawing`; `CopyAllTexturesFrontToBack`, `CopyCurrentTexture{FrontToBack,BackToFront}` | 6 + 3 calls |
| derived maps, dictionaries, RTs | string dump | `DynamicSprite{Initial,ScaledUp,Height,Normal,BoneWeight}Textures(_array)`; `AnimationRigLayer{Front,Back}{Texture,ScaledUpTexture,DepthTexture,BoneWeightTexture}{Keys,Values}`; `sharedCharacterStaticNormalMapRT`; `SharedDynamicRenderTarget(_baking)`; `StaticSpriteSheetRenderTarget1..4` | 10 + 8 + 4 symbols |
| camera controls | string dump | `EDITORCAMERAMODE_2D/_25D/_3D`, `bIsOrthographic`, `CameraOrthoWidth`, `CamOrthoZoom`, `CameraFOV`, `CameraOrbitDistance`, `Full3DBackgroundsEnabled`, `3DBoneSphere` | 8 symbols |

## What the pak actually contains (observed, not inferred)

The claim that a character-editor material performs the per-pixel depth composite was tested
against the shipped `Content/Paks/SmackStudio-WindowsNoEditor.pak` (8.8 GB) and **does not
hold**. The pak index is AES-encrypted, but package data is plaintext, so the material
vocabulary is readable by content (tools: `tools/pak_probe.py`,
`tools/pak_index_scan.py`, `tools/pak_string_scan.py`, `tools/pak_paths.py`,
`tools/pak_list_assets.py`, `tools/pak_nametable_dump.py`).

Evidence:

| What | Observation |
| --- | --- |
| Pak footer | version 11, index at 8,801,653,576, size 777,904, 204-byte `FPakInfo` (no GUID/encryption fields in this build's layout) |
| Index | entropy **7.997 bits/byte**, zero plaintext paths, no zlib block at any offset -> encrypted |
| Key | not embedded as a raw 32-byte array: 42,939,096 windows of `.rdata/.data/.rodata/_RDATA/.text` tested against known plaintext, no hit (`tools/pak_key_search.py`) |
| Package data | plaintext: 22,239 `0x9E2A83C1` package tags, 37 readable editor asset paths, `/Game/Levels/CharacterEditorAssets/...` |
| `BaseTextureAtlasMaterial` | **0 hits in 8.8 GB** -> not a cooked asset name; it is a code-side identifier |
| Editor materials | `M_AnimationRigSpriteLayerCanvas`, `M_ActionPlane`, `M_BoneCanvas`, `M_BoneCircleCanvas`, `M_PixelGrid`, `M_SingleColor`, `M_SmackStudioGridBase`, `RT_AnimationRigDetailsView` - **no depth material exists** |
| Character materials | `/Game/SharedAssets/Materials/SpriteRendering/M_CharacterSprite`, `M_CharacterSprite_MultiAtlas`, `M_EffectSprite` (names confirmed at runtime; the pak-time read truncated them) |

Name tables of the two character materials (only identifiers that survive the cooked
package; offsets are pak file positions):

```
M_CharacterSprite        @0x16ff458be  alphaMultiplier, Offset, BLEND_AlphaComposite, BlendMode,
                                        ColorInput, Shading, Emissive, Linear, Sample2D, SM_Unlit,
                                        SamplingScale, DepthBias, StateId, VChannel
M_CharacterSprite_MultiAtlas @0x16ff468d2  UVParams, BLEND_*, BlendMode, ColorRow1, Constant,
                                        Metallic, Specular, SamplingScale, AlphaMask, StateId,
                                        TwoSided, VChannel, Vector, WhiteWithBorder,
                                        /Engine/Functions_Material02/Math/InverseTransformMatrix
```

A separate parameter block in the same pool reads `RenderTarget`, `NumCharacterTilesSquare`,
`CharacterTileX`, `CharacterTileY`, `ColorTransformRow1..3` (see the runtime section). Which
of the two assets owns which list is not established, but **neither list contains a depth,
height, normal or bone-weight texture parameter**.

Neither material exposes a depth, height, normal or bone-weight **texture parameter**, and
no such parameter name exists anywhere in the pak (`FrontDepth`, `BoneWeightTexture`,
`HeightTexture`, `NormalTexture` all return 0 hits; `AnimationRigLayerFrontDepthTexture*`
exists only as a C++ `TMap<FName, UTexture2D>` key in the exe).

**Conclusion, observed:** the shipped character sprite materials are flat, unlit,
alpha-composite sprite materials. Per-pixel depth is **not** part of the battle render path.
The depth maps instead feed the editor-side derived data that the exe names:
`DynamicSpriteHeightTextures`, `DynamicSpriteNormalTextures`,
`DynamicSpriteBoneWeightTextures` and `AnimationRigMeshData` - i.e. height/normal generation,
skinning weights and the 3D rig-detail preview (`ANIMATIONRIGDETAILSMODE_3D`,
`3DBoneSphere`). **Inference:** `maxDepthFront/Back` bound that height field, which is
consistent with their magnitude (2-7% of the sprite extent) but is still not the exact
coefficient.

**Sort key, observed:** each rig layer is a separate spawned actor (`BP_SpriteLayer`), so
draw order is UE's per-actor sorting at the layer's world Z, which the C++ sets from bone `z`
and the `depthOffset` bias. The materials carry an engine `DepthBias` property but no
per-pixel depth sampling, so per-pixel depth does not participate in sorting either.

**Still open:** the exact depth→height coefficient and the normal kernel live in the C++ that
fills those dynamic textures (`AnimationRigMeshData`) or in the editor-preview shader, not in
a readable material. Closing it needs either the AES key captured from a running process
(Frida on `FAES`, or a memory scan with the same known-plaintext test used above) or the
specific shader mapped by hash, and both are runtime work rather than static work.

## Runtime memory observation (Frida, observed)

Frida is usable on this host (`list_frida_devices` reports `local`; a spawned `cmd.exe`
script round-trips a message). The MCP `instrument_with_frida` attach path times out at
`load_frida_script` on the 4.4 GB game, so the scan was done with the Frida Python bindings
(`frida 17.31.1`) and `tools/frida_scan_pattern.py` / `tools/frida_dump.py` against the
running process.

The game was launched through Steam (`steam://rungameid/1739300`), then a UTF-16 scan for
`M_Character` over all readable ranges (8.7 GB scanned) returned 6 hits. Dumping 256 KB
around one hit produced the engine's FName string pool and the material parameter blocks:

```
Material asset names actually in the build
  /Game/SharedAssets/Materials/SpriteRendering/M_CharacterSprite.M_CharacterSprite
  /Game/SharedAssets/Materials/SpriteRendering/M_CharacterSprite_MultiAtlas.M_CharacterSprite_MultiAtlas
  /Game/SharedAssets/Materials/SpriteRendering/M_EffectSprite.M_EffectSprite
  /Game/Levels/CharacterEditor/LevelAssets/Materials/M_AnimationRigSpriteLayerCanvas.M_AnimationRigSpriteLayerCanvas

M_CharacterSprite_MultiAtlas parameters (ASCII FNames at pool offset 0xfe0)
  RenderTarget, NumCharacterTilesSquare, CharacterTileX, CharacterTileY,
  ColorTransformRow1, ColorTransformRow2, ColorTransformRow3

Editor FNames in the same pool
  GlowMultiplier, SpriteTexture, AtlasUVParams, staticSprite_, _0_0, _BackSide,
  "Limit of 256 sprites per animation has been reached!", Rig , AnimationRig_,
  depthOffset, Projection, EffectGenerator, /Projectiles/, Battle, Primary animations,
  UVParams, _scaledUp_0/_1, _depth_0/_1, _boneWeight_0/_1
  NormalMapMultiplier, HeightTextures, NormalTextures, BoneWeightTextures,
  AnimationRigLayerFront/BackDepthTextureKeys/Values,
  ...Front/BackBoneWeightTextureKeys/Values,
  BaseMeshMaterial, MeshMaterialInstances, CameraMesh
```

What this settles, as observation rather than inference:

1. The character sprite material composites a **pre-rendered render target** in a square
   tile grid (`RenderTarget`, `NumCharacterTilesSquare`, `CharacterTileX/Y`,
   `ColorTransformRow1..3`). It has **no depth, height, normal or bone-weight input**, so
   per-pixel depth does not reach the character render path. The earlier pak-time names were
   truncated; the real assets are `M_CharacterSprite`, `M_CharacterSprite_MultiAtlas`,
   `M_EffectSprite`.
2. Side selection is a **texture swap**, not a blend: the pool carries `_0_0`, `_BackSide`
   and the `_0`/`_1` suffix pair, and the material takes one `SpriteTexture` + `AtlasUVParams`.
3. A 3D mesh path exists and is editor-side: `BaseMeshMaterial`, `MeshMaterialInstances`,
   `CameraMesh`, `AnimationRigMeshData`, plus the dynamic `HeightTextures` / `NormalTextures`
   arrays. That is where per-pixel depth is consumed, which is consistent with everything
   above.
4. The 256-sprite message sits in the same FName pool as the atlas suffixes, i.e. it is an
   editor content-count string, not a texture dimension. The code trace is in
   `04-sprite-atlas.md`.

**Still not observed:** the exact `value -> height` coefficient and the normal kernel, which
live in the C++ that fills `HeightTextures` / `NormalTextures` and builds
`AnimationRigMeshData`. Reaching it needs either the AES key (to decrypt the pak index and
extract the material/shader cleanly) or a hook on the mesh build while the `_3D` rig view is
open. The material question is now answered; only this numeric constant remains.

## Runtime record size (binary evidence)

`Apply zero depth offsets` in the shipping image walks an array of **80-byte (0x50)** records
and writes a zero dword at **offset 0x40** of each, bounded by a count at `[rdi+0xc0]`:

```
0x01416943ce  cmp   edx, dword ptr [rdi + 0xc0]
0x01416943d6  mov   rax, qword ptr [rbx + 0x30]
0x01416943da  mov   dword ptr [rax + r8 + 0x40], r14d   ; r14d = 0
0x01416943e1  sub   r8, 0x50
```

So the in-memory per-bone transform is an 80-byte record and the field zeroed by that helper
sits at +0x40. Which field it is (`z` or `depthOffset`) is **inference**: both are 4-byte
floats, and the serializer order does not determine the in-memory offset without padding
rules. See `../06-binary-evidence.md` for how the site was found and what the exe can and
cannot answer.


## How a depth map becomes 3D (observed names, 2026-12-08)

The question "how does the shipped editor turn a painted depth map into something that can be
rotated and still look like pixel art" is answered by the reflection names, which describe a
**displaced plane per rig layer**, not a voxel or slice stack:

| Role | Observed names |
| --- | --- |
| Per-layer mesh | `AnimationRigMeshData`, `bRenderMeshDataInWireframe`, `bGenerateCollisionForMeshData` |
| Mesh materials | `BaseMeshMaterial`, `MeshMaterial`, `MeshMaterialInstance`, `MeshMaterialInstances`, `PlaneMeshMaterialInstance` |
| Displacement | `WorldPositionOffset`, `WorldDisplacement`, `MaxDisplacement`, `bLimitDisplacement`, `MP_WorldDisplacement`, `TC_Displacementmap` |
| Runtime maps | `DynamicSpriteHeightTextures(_array)`, `DynamicSpriteNormalTextures(_array)`, `DynamicSpriteInitialTextures(_array)`, `DynamicSpriteScaledUpTextures(_array)`, `DynamicSpriteBoneWeightTextures(_array)` |
| Per-side inputs | `AnimationRigLayer{Front,Back}{Texture,ScaledUpTexture,DepthTexture,BoneWeightTexture}{Keys,Values}` |

Reading: the depth cell is converted into a **height texture** at runtime, the layer is a
**plane mesh** whose material offsets it along the normal by that height (`WorldPositionOffset`
/ `WorldDisplacement`, bounded by `MaxDisplacement`), and the matching **normal texture**
performs the shading. The albedo and normals are sampled nearest, so the surface stays pixel
art. Front and back are separate texture sets, giving the two shells of a slab. Bone weights
are the third map, so the displaced surface deforms with the skeleton instead of rotating
rigidly.

The voxel/slice names in the binary (`NumSlices`, `SliceMaterial`,
`SliceProceduralMesh`, `ConvertMeshToVoxels`, …) belong to the bundled Voxel plugin used by
stage terrain, not to the character rig. There is no depth-slice stack in the sprite path.

### Framing correction

Relief must be sampled through the plain-to-scaledUp bbox mapping. The depth cell shares the
`_scaledUp_` framing (support IoU 0.948..0.979) while the drawn geometry uses the plain cell
(0.000..0.055); `tools/depth-support-frame.ts`. Sampling depth directly in cell space puts the
displacement in the wrong place, which is why the first extrusion pass looked flat and
misaligned.

### What our editor does now

`packages/app/src/viewport/sprites.ts` gives each layer two displaced shells: a grid over the
art bbox for the front (`_depth_0`, +`maxDepthFront`) and one for the back (`_depth_1`,
-`maxDepthBack`). Each vertex carries the depth map as a normalized height attribute, sampled
through the plain→scaledUp bbox remap; the albedo is sampled nearest, so the art stays crisp.
The height is displaced in the vertex shader by `uMaxDepth * uRelief`, so the relief slider
updates a uniform instead of rebuilding geometry. The fragment shader passes the albedo through
unlit, because the shipped rig-detail view shows the drawn pixels unchanged at every angle; the
slider defaults to 0 (the shipped captures show no visible puff) and reaches 2 for volume. The
shells depth-test and depth-write like a real mesh.

The cards stay in the world (fixed planes); `?bb=yaw|full` switches to billboarding for a flat
look. Only bone `z` moves a card along the view axis: the shipped in-app tooltip says `depthOffset`
"only changes the ordering in which sprites are drawn, and doesn't change the actual position of the
bone ... regardless of the bone's rotation", so the head's -96.30 no longer slides it off the neck at
a wide yaw. `depthOffset` is carried separately and used only to order draws
(`compareLayerDrawOrder`: bias first, bone z as the tie-break; `tools/depth-sign-order.ts` scores
this at 37.0% stack inversions against 39.8% for the old additive key). A card's plane follows the
root bone's bind -> pose delta (`quat3d`), so spinning or tilting the hips carries the art with the
skeleton, and each layer shows the front or back surface according to which way its card faces.
Per-joint out-of-plane rotation is still projected to in-plane, because joints carry large
out-of-plane values that would turn their art edge-on (Ari's left leg: 93 degrees).

The whole stack is normalised to 0.8 rig units, but the reference is the animation's widest frame,
not the current frame. Per-frame normalisation made the body accordion: Ari `Down strong` authors
0.98..4.63 rig units across its frames, so every frame was rescaled by up to 4.7x relative to its
neighbour (`tools/depth-spread-probe.ts`). `tools/check-depth-scale.mjs` pins the constant scale.

Layers are painted back to front in the authored stack order (`orderSpriteLayers`), not from the
hardware depth buffer: that keeps a head puff from punching through the hair in front of it, and makes
2.5D and 3D read as the same picture as 2D. `?sort=depth|depthneg` swaps in the draw-order key and
`?depthtest=1` turns the buffer on, both for measurement only.

The 2D mode is untouched: flat quads, one 256x256 target, nearest upscale, 1 px dynamic
outline. 2.5D and 3D draw the shells straight into the scene.

### Viewport compositing (what actually makes it look like the game)

The shipped viewport is a rig-only 256x256 target, upscaled nearest with a dynamic outline,
drawn over the room. Reproducing that needed four separate rules, each verified against the
`Character Editor - Ari` screenshots by capturing the running app
(`node tools/capture-app.mjs "<url>" out.png 1600 1000 canvas`):

- **One 256x256 target, plain cell.** The game draws the plain cell, not `_scaledUp_`; its
  art pixels are ~8 screen px. Sampling `_scaledUp_` makes our render measurably finer than
  the game, which reads as "softer". `tools/dump-cell.ts` shows each layer's art occupies a
  ~30x35 px box inside its 256 cell and 27-42% of those pixels are pure black: that black is
  the art's own line work, not a pipeline fault.
- **Square target frustum in 2D.** The target is blitted as a square, so the 2D pass renders a
  square world slice into it. Rendering the full wide frustum squeezed the rig horizontally
  against the native-resolution overlays.
- **`renderer.autoClear = false`.** Two passes share one frame (room, then the upscaled rig).
  Three's automatic clear before every `render()` wiped the room, the grid and the bone
  overlays, leaving only the flat clear colour behind the rig.
- **Dynamic outline.** The 1 px ring takes the neighbouring sprite colour darkened
  (`GetDynamicOutlineMaterial`), not one flat colour. Its offset is one *screen* pixel
  (`screenTexel = 1/min(w, h)`); sizing it in target texels made it ~5 px thick on a large
  viewport.

Colour is passthrough end to end: `ColorManagement.enabled = false`, atlas textures
`NoColorSpace` with `NearestFilter`, `outputColorSpace = LinearSRGBColorSpace`. With that the
composited palette matches the game exactly; the same top colours appear in both captures
(244,218,171 / 53,53,53 / 213,141,77 / 232,185,130 / 255,211,189).

The room itself is `GridHelper` floor + back wall in the game's yellow-green (0xc9d96a on
0x8e9c46) over a near-black ground plane, shown in 2D as well as 3D; `docs/img/compare-ari-app.png`
is the game crop against the app capture at the same character height.

### The room: measured, not eyeballed

The screenshots show a corner of a grid room, so the 2D viewport is a *perspective* view of a
floor and back wall while the rig stays orthographic. Both are needed at once: perspective for
converging grid lines, orthographic for the layer billboards (a pitched camera would foreshorten
them). `StageState.render` therefore runs three passes — rig target on `rigCam` (face-on, square
frustum), room on `state.persp`, then the bone/axis overlays back on `rigCam` so they sit on the
art — before the composite.

Colours and framing were fitted to the game by sampling matching patches of the in-game
editor and of a capture of our own viewport (`node tools/palette-rect.mjs`):

| patch | game | ours |
| --- | --- | --- |
| wall median | 105,128,102 | 112,128,108 |
| floor median | 118,128,113 | 112,128,108 |
| grid line peak | 241,246,203 | 242,246,204 |
| grid line stroke | 4-6 px at 1476 wide (~3 px normalised) | 2-3 px at 1270 wide |
| character height / viewport | 0.85 | ~0.82 |

Three findings from that fit. `GridHelper` applies its first colour only to the two centre
lines, so a bright/soft pair renders almost the whole grid soft (the game's is uniformly bright).
The floor plane has to end at the wall, otherwise it covers it and there is no seam at all. And
the line weight cannot come from geometry or a texture: `GridHelper` is capped at one pixel, a
repeating texture mips away to dashes in the distance, and world-space quads thin out as the
floor recedes. `gridMaterial` therefore evaluates the grid from screen-space derivatives
(`fwidth`) and defines the line width in pixels, so it holds 2-3 px at every depth. The wall and
floor share one tone (`0x70806c`); in the game they differ by under 14/255 and the corner is read
from the line, not the shading. Other constants: `0xf2f6cc` lines, 1.5-unit cells, wall 7 units
behind the rig, warm radial glow behind the character, perspective camera `fov 30` at
`dist 18.9` with `ROOM_UP` tilting the seam to the game's height.

### Calibration and the difference map

Framing and the room are now measured, not estimated. Three tools do the work:

- `?bare=1` renders the composited rig alone on the flat clear colour, so the silhouette is
  measurable exactly instead of inferred from a colour mask over the grid.
- `?bones=0` drops the rig overlays (bones and the axis gizmo), so a capture can be compared
  against the game viewport without editor chrome in it.
- `tools/diff-viewport.mjs` derives the scale from the two silhouettes, registers the pair by a
  coarse-to-fine translation search, writes `docs/img/diff-viewport-pair.png` and an amplified
  `diff-viewport-map.png`, and prints per-region mean absolute error.

Calibration is direct: at `zoom 12.5` the silhouette measured 472 px, so `zoom` for a target
height is `12.5 * 472 / target`. `zoom = 10.19` with `dist = 19.01` (holding
`zoom = 2*dist*tan(fov/2)`) puts the character at 581 px = **0.874 of the viewport height**
against the game's 0.868, centred at **54.4 %** against 54.5 % (`RIG_UP = -0.35`).

The game's wall lines turned out to be *evenly* spaced — 92 px apart at a 1476 px viewport
(0.0623 of width) — so its room is one-point perspective with yaw 0, not the oblique view I had
built. Ours now measures 0.0630, i.e. 1.1 % off, with `ROOM_CELL = 1.63`. Stroke weight is 3-4 px
at 1270 px against the game's 4-6 px at 1476 px. The shipped grid also carries dim half-cell
lines, which `gridMaterial` reproduces at 45 % intensity.

Residual after best-case registration (`tools/diff-viewport.mjs`), 0-255:

| region | pixels | MAE |
| --- | --- | --- |
| room background | 636446 | 32.7 |
| grid lines | 118959 | 89.1 |
| silhouette | 244383 | 45.0 |
| whole viewport | 999788 | 42.4 |

The grid residual is dominated by phase and softness: the grid's world origin is arbitrary, so
each line lands a few pixels off its counterpart, and the game's lines are 5 px antialiased bands
against our 3-4 px crisp ones. Background error is the glow falloff, which the game shapes with a
scene light rather than a single radial sprite.

#### Registration pinned, and what that changed

`tools/diff-viewport.mjs` now aligns on the character box only; `--search` opts back into the
free translation search. The search was moving the pair up to 38 px and re-partitioning pixels
between regions, which made the whole-image number unattributable — the previous configuration
scored better *because of where the search landed*, not because the scene matched better.

Pinned numbers for the current scene (game viewport 1476x780 vs ours 1270x665, 0-255):

| region | pinned | free search |
| --- | --- | --- |
| room background | 34.9 | 31.9 |
| grid lines | 85.3 | 84.4 |
| silhouette | 47.5 | 52.2 |
| whole viewport | 44.1 | 43.3 |

Two grid fits were tried against the aligned frame and **rejected** because neither reduced the
metric: `ROOM_CELL` 1.63 -> 1.60 with a wall phase offset of +/-0.31 cells. The measurement that
motivated them: the shipped wall lines sit 92 px apart at every row from y 300 to 460 (constant),
while ours drift 95.5 -> 93.1 px, and ours are phase-shifted 0.31 cells left. A wall phase shift
in either direction moved the grid MAE up (85.3 -> 87.6 -> 88.0), so the phase difference is not
the error that dominates that region.

The unit-free comparison that does hold: in grid cells, the character is 7.45 cells tall in the
game (685 px / 92 px) and 7.27 cells in ours (685 aligned px / 94.3 px), i.e. 2.4 % apart. That
expresses height in a unit measurable in both images instead of two different masks.

#### Room camera fit

The 2D room camera's distance and fov were coupled by hand; fov is now derived from them
(`fov = 2*atan(zoom/(2*dist))`), so `dist` can be swept without changing the character's size.
A sweep against the pinned diff metric (`?cam=dist,pitch` overrides both):

| dist, pitch | background | grid | silhouette | whole |
| --- | --- | --- | --- | --- |
| 19.01, -14 (previous) | 34.9 | 85.3 | 47.5 | 44.1 |
| 19.01, -10 | 35.0 | 86.3 | 49.5 | 44.8 |
| 19.01, -8 (fitted) | 33.6 | 83.5 | 49.6 | 43.6 |
| 19.01, -6 | 35.2 | 87.4 | 49.7 | 45.1 |
| 16, -8 | 34.4 | 84.8 | 50.6 | 44.5 |
| 26, -8 | 33.5 | 85.8 | 49.6 | 43.8 |
| 34, -8 | 34.2 | 88.4 | 49.0 | 44.4 |

Pitch 8 degrees at the existing distance is the minimum on every room region. Pulling the camera
back (26, 34) to flatten the wall's spacing drift made the grid *worse*, so the drift is not what
dominates that error; the fit was rejected and the previous distance kept.

Wall spacing across the measured rows, before and after (`game` is constant 92.0 px):

| row | before ours | after ours |
| --- | --- | --- |
| 300 | 95.5 | 94.3 |
| 340 | 94.9 | 93.7 |
| 380 | 94.3 | 93.1 |
| 420 | 93.7 | 93.1 |
| 460 | 93.1 | 92.6 |

The drift is down from 2.6 % to 1.9 % of the spacing; a residual tilt remains at the top of the
frame. `?cam=dist,pitch` is kept as a calibration override next to `?bare=1` and `?bones=0`.

#### The wall grid follows the room, not the glass [EDITOR]

The first version of the room reproduced the shipped view-space construction literally: the wall
shader took its spacing and origin from the viewport, so the grid was pinned to the glass. That
matched the game's 2D screenshot, but it broke the moment the view moved — zooming the 2D canvas
rescaled the character and the floor while the wall grid stayed at a fixed pixel spacing, and the 3D
orbit showed a flat wall grid on a room that recedes.

The room is now one lattice in world rig units: every plane (floor, back wall, left and right walls)
projects its own world axes onto the same 1.63-unit cells, so lines continue through the corners and
the floor/wall seam in both modes, and zooming or orbiting moves the grid with the room. At the
default 2D framing the lattice lands on 83 px cells at 1270 px wide (0.065 of width) against the
game's 92 px at 1476 px (0.0623), i.e. within 5 %, so the calibrated backdrop is unchanged. Two
consequences worth recording: world-space lines fade out once a cell falls under ~6 px, which is what
keeps a wall seen at a grazing angle from turning into a cream wash, and the room is now a finite box
(back and two side walls), so the 3D camera needs its own near/far planes, a pitch clamp at the floor
and an orbit radius inside the walls.

### The editor grid is a mesh, not a projected plane [OBSERVED, exe strings]

Searching `SmackStudio-Win64-Shipping.exe` for grid symbols gives the shipped construction:

```
PixelGrid                       PixelGridMeshComponent
CreateGridMeshWelded            CreateGridMeshTriangles         CreateGridMeshSplit
ExplicitGridSize                GridSize                        GridSpacing
GridManager                     GetUGridPosition                GetUGridViewportPosition
CharacterEditorGridBrightnessMultiplier
CharacterEditorGridHueShift
CharacterEditorGridSaturationMultiplier
prioritizeEditorGrid
```

Three consequences that settle the fitting questions:

1. **The viewport grid is generated geometry (`PixelGridMeshComponent`), positioned per viewport
   (`GetUGridViewportPosition`, `GridManager`).** That is why its spacing is constant down the
   frame to the pixel: the lines are not a plane seen through a pitched camera, they are placed in
   view space. Our room draws its wall from the same world lattice as the floor instead (see "The
   wall grid follows the room, not the glass"), which matches the game's 2D spacing at the default
   framing and also survives zoom and the 3D orbit; what differs is the mesh's line width and where
   the grid is anchored.
2. **Its colour is a tint, not a fixed cream.** Brightness, hue and saturation multipliers are
   applied to a base colour. Fitting a literal line colour (242,246,204) can only ever be close;
   the shipped value is derived.
3. **Snapping is a first-class feature** (`GridSpacing`, `LockKeyframesToGrid`,
   `PrioritizeSnapToGrid`), which is worth remembering for the dopesheet work.

The pak index is AES-encrypted and the key is not present statically (recorded in
`docs/features/02-depth-3d-pipeline.md`), so the mesh's *parameters* — line width, base colour,
multiplier defaults — are not readable without either a runtime hook (Frida on the running game)
or the decrypted index. The material itself therefore stays out of reach statically.

### Runtime attempt at the grid parameters [OBSERVED]

The shipped grid's construction is known from the executable (`PixelGridMeshComponent`, tinted by
`CharacterEditorGridBrightnessMultiplier` / `HueShift` / `SaturationMultiplier`). Reading its
*defaults* needs the class default object, so the runtime route was attempted:

- Launch: the exe started directly exits (Steam DRM). `steam://rungameid/17393000` works; the
  shipping process attached cleanly with Frida 17.31.1.
- `CharacterEditorGridBrightnessMultiplier` exists in live memory in 8 places (6 heap, 2 in the
  module image), which proves the reflection strings are present.
- **But none of the heap copies is an `FNameEntry`**: the int16 header before each string decodes
  to 0, 29797, 2538 and 0, never to the string length (39), and no pointer from the module's data
  references any of them. They are ordinary string copies, not the global name pool.
- Locating `GNames`/`GObjects` therefore needs a signature scan for UE4's object array in an
  unsymbolised shipping build, which is a reverse-engineering task in its own right rather than a
  probe step.

Tools left in place: `tools/frida_grid_probe.py` (attach + string scan), 
`tools/frida_gnames_probe.py` (FNameEntry header decode + module cross-reference).

Consequence: the grid's line width, base colour and multiplier defaults stay unread. The room's
line colour and band width in our render remain fitted to measurements taken from the screenshots
(peak 252,246,204; 5-6 px band), which are consistent with a mesh grid tinted by multipliers but
cannot be resolved further without the object walk.

### The 3D lens, measured against the shipped capture

The 3D view opened on a 30 degree lens, chosen so a 26-unit layer cell stays inside the frustum
without shear. That was a framing *assumption*, and it is the one value that changes how a card
seen at an angle is compressed across its own width without moving the silhouette's outline, so
it was swept. `?fov=N` sets the lens and `SMACK_FOV=N` makes `tools/diff-shipped.mjs` capture on
it at the same pixel scale (the tool corrects the orbit distance from the ppu the app reports, so
the character's size never changes across the sweep).

Silhouette IoU with the bone overlay excluded to 2 art px, and mask widths 55/39/23 x 85 on both
sides in every cell:

| lens | yaw 0 | yaw 40 | yaw 64 | mean | line work 0/40/64 (shipped 8774/7813/5428) |
| --- | --- | --- | --- | --- | --- |
| 30 | 85.9 | 80.4 | 68.2 | 78.2 | 8959 (+2%) / 8222 (+5%) / 5399 (-1%) |
| 24 | 85.7 | 80.5 | 67.8 | 78.0 | 9043 (+3%) / 8363 (+7%) / 5340 (-2%) |
| **20** | **86.2** | **81.3** | **70.0** | **79.2** | **8762 (+0%) / 8124 (+4%) / 5277 (-3%)** |
| 14 | 86.0 | 79.7 | 66.8 | 77.5 | 8612 (-2%) / 7493 (-4%) / 5462 (+1%) |
| 10 | 86.2 | 79.2 | 71.1 | 78.8 | 8491 (-3%) / 7527 (-4%) / 5477 (+1%) |

20 degrees is the best mean and the best at 40 degrees, and it brings the front view's line work to
within 0.1% of the shipped count. 10 is better at 64 and worse at 40, and the difference there is
inside the +/-2 point phase uncertainty the ppu sweep measured, so the sweep does not resolve a
lens shorter than 20. The installed build keeps its camera values in code and has no settings file
to read them from (`SavesDir` holds only the Steam autocloud stub), so the lens is fitted from the
captures.
