# Canvas settings

The canvas is the 256x256 character-space frame every layer is drawn in
(`docs/01-smack-studio-editor-analysis.md`, addendum). Three field sets move it: one
on the document, one on every rig and sprite keyframe, one switch per timeline.
Measured over 16 characters (960 animations, 4,673 timelines, 96,538 keyframes), 106
projectile documents, 9 templates and 1 special character.

## The three levels

| level | fields | where | shipped state |
| --- | --- | --- | --- |
| document | `globalCanvasScale`, `globalCanvasOffsetX/Y/Z` | top level of `character.txt`, `projectile.txt` | in 130 of 131 parseable documents, `[1,0,0,0]` in all 130 |
| keyframe | `overrideCanvasScale`, `overrideCanvasOffsetX/Y/Z` | `animationRigKeyframesDict_values[]`, `spriteKeyframesDict_values[]` | all 14,157 rig keys, all 11,025 sprite keys |
| timeline | `overrideGlobalCanvasSettings` | `animationTimelines[]` | all 4,673 timelines, `true` on 69 |

The four override fields never appear on `actionKeyframesDict_values` (9,576),
`playerHitboxKeyframesDict_values` (7,975), `attackHitboxKeyframesDict_values` (2,415),
`grabLocatorKeyframesDict_values` (1,206) or `bakedSpriteKeyframesDict_values` (50,184),
so the grab locator is not a canvas carrier. `triggerHitbox` and `stageObjectTransform`
arrays are empty in all 16.

The feature is versioned. `Characters_template/Granite - template` reports
`versionNumber 0.40` and has none of the nine names: no document block, 0 of 488 rig
keys, 0 of 212 timelines. At 0.41 and 0.42 all three levels exist, so our loader
defaults those fields to `1/0/0/0`.

### Editor operations

`GlobalSettingsPane` (canvas, grid, music) owns the document level. `Update canvas settings`
sits with `Update character stats`, `Update depth texture` and `Update projectile properties`,
so canvas edits are staged and committed by a button, and the commit lands as one
`FRevertGlobalCanvasSettings_UndoEntry` in `UndoEntryStack_revertGlobalCanvasSettings`.

`overrideGlobalCanvasSettings` makes a timeline's keyframe values live. The cost is
exclusivity: the binary ships `otherTimelineAlreadyOverridesGlobalCanvasSettings`, and no
animation flags two timelines, so enabling the switch on a second timeline fails or takes
ownership from the first.

`DrawingCanvasBorder` with `CallUpdateDrawingCanvasBorder` / `UpdateDrawingCanvasBorder`
redraws the frame rectangle after a settings change; `PointIsOverlappingCanvas` sits beside
`PointIsInsideBounds` in the hit test; `BoneCanvases` is the per-bone map of layer canvases,
one frame shared by all of them. `TextCanvasOffset` is a text widget property, unrelated.

## Measured values

| quantity | measured |
| --- | --- |
| document values | scale 1 and offsets 0,0,0 in all 130 documents |
| `overrideCanvasScale` | 1 on 14,153 keys, 0.6 / 0.5 / 0.4 on 4 (Katsuro `B`, Spry `Side B`) |
| non-zero offset components | 1,545; 85.0% multiples of 20, 92.4% integers, 5..2,000, 1,055 in 200..600 |
| non-identity keys | 921 rig (6.5%), 486 sprite (4.4%), 1,407 of 96,538 (1.5%) |
| flagged timelines | 69 of 4,673 (1.5%), 67 `AnimationRig` + 2 `Sprite`, at most one per animation, 69 of 960 animations |
| tweening | `tweenDisabled` false on 1,388 of 1,407, true on 19 |
| sign split | X 118 positive / 41 negative, Y 837 / 4, Z 25 / 5 |

Dagen, Granite, Kaien, Lotus and Tate override nothing. Katsuro has 216 rig keys on 14
timelines, Lucille 200 on 19, Eben & Flo 162 on 11, Buster 112 rig and 4 sprite on 5,
Antagon 100 rig plus 94 sprite on 6, Fintail 75 on 7, Nimbi 53 on 3, Cora, Galvan and
Spry 1 each. Ari has 0 rig keys and 39 sprite keys on its single flagged timeline.

43 of the 69 flagged timelines hold one constant value, so the canvas is a static
placement for that animation: Lucille's `Up strong` is `[1,0,460,0]` on all 16 keys. 26
animate it, up to 11 distinct values. 3 flag identity values and do nothing. 45 unflagged
timelines hold non-identity values, which are inert.

Ari `Victory` goes `[-1300,-1000]` at f138 to `[-800,0..220]`, then `[920,0]` at f275 and
`[1500,-1000]` at f294. Antagon `Victory` f275 is `[1,40,819.9997,2000]`. Lucille `Midair dodge`
uses Z 380/500/100, Eben & Flo `Sidestep dodge` 260/280, Nimbi `Victory` -240 and 240.

Disagreement is real: 42 frame positions have two timelines holding different values, for
example Antagon `Ultra` f13 to 21, where the rig timeline carries `500` and sprite timelines
4, 5 and 6 carry `500` or `0`. Never two flagged, so the flag decides.

## Transform semantics

Structure first. The levels are one transform, not three, since only one timeline may own
it. Values are absolute, not deltas: Lucille's 460 repeats on every key and the next
animation starts again from `1/0/0/0`.

Inference 1: the offset translates the whole frame in canvas pixels, not rig units. Rig
units span -5.7 to 20.4 in bone transforms, offsets reach 2,000, and our two independent
constants both give about 0.1 rig units per canvas pixel, `depthScale: 0.1` in
`packages/core/src/scene.ts` and a 20 px quantum that is then exactly 2 units. Our geometry
constant is `canvasSize: 24.8` per 256 px, i.e. 0.0969 units per pixel.

That 0.0969 is close to, but not exactly, the measured value. Fitting the pivot contract
across all 12 Ari layers gives S = 9.8378 px per rig unit, i.e. **26.02 rig units per
256 px canvas and 0.1017 units per px**, with 0.46 px mean error
(`npx tsx tools/pivot-contract-fit.ts`). So the `24.8` constant in our code is about 5%
low. The layer canvas and the grab locator pixel space are different scales; see
`08-hitboxes.md`.

Inference 2: scale about the frame centre, then translate, so `world = offset + scale * (p - 128)`.
Offset 0 must be the bind placement, because the bind render matches the game's own bake at
zero (`docs/01` addendum), which forces the pivot to the centre. Katsuro `B` then holds
`overrideCanvasOffsetX = 340` while the scale drops 1 to 0.6 to 0.5 at f77, 79 and 81; applied
before the scale the pan would shrink with the zoom and the value would have needed to double.
It did not, so the translation is unscaled.

Inference 3: +X right, +Y up, +Z towards the viewer, the rig's own axes, since head bones
sit at y around 9.7. Y is positive on 837 of 841 non-zero components; all four negatives
(-1000, -310, -180, -1000 at Ari `Victory` frames 138, 146, 290, 294) belong to one aerial
cinematic that lifts the frame and drops it. Untestable: whether an override replaces or
adds to a non-identity document value, since every global block is `1/0/0/0`; "override"
and the revert entry name suggest replacement.

## Interaction with depth

`globalCanvasOffsetZ` is 0 in all 130 documents. `overrideCanvasOffsetZ` is non-zero on
30 components, the same translation channel on the third axis, not a fourth depth
mechanism.

Composition, outermost first: (1) canvas `scale`, then `offsetX/Y/Z` in canvas px, over
the whole frame; (2) bone `z` in rig units, moving bone and layer; (3) `depthOffset` in
canvas px, sliding the layer inside its own depth field; (4) per-pixel depth, the 0..255
depth texture remapped through `maxDepthFront` / `maxDepthBack`. Steps 2 to 4 are
measured in `docs/features/02-depth-3d-pipeline.md` and not repeated here.

The canvas Z sits above bone `z`, so it shifts every layer, bone and depth slice by the
same amount, and canvas `scale` multiplies the depth spread of the content with its X and
Y. Shipped data never combines the two, since all 4 keys with `scale != 1` have Z 0, so we
pick the consistent rule. Canvas px become rig units in two places in our code,
`canvasSize / 256` and `depthScale`, and both need one factor once the size is configurable.

## The 512 canvas

Canvas size is in no field at any level. It is implied by the atlas cell (256x256, eight
textures per layer configuration, `docs/01` addendum) and by the render targets. The only
knob on the canvas's world size is `globalCanvasScale` / `overrideCanvasScale`, and it zooms
the 256 px bitmap: scaling up interpolates, it does not add detail.

A 512 canvas is a pipeline change, not a value change. The bake target and atlas cell go 256
to 512 and `Layer<id>_<config>_*` entries double; our `canvasSize` of 24.8 rig units per 256
px either keeps the world size and halves the units per pixel or keeps the units per pixel
and doubles the frame; and every quantity stored in canvas px needs rescaling to look the
same, the four canvas offsets and bone `depthOffset`. `maxDepthFront` / `maxDepthBack` stay
in rig units.

Fields to extend or reinterpret: add an explicit `canvasSize`; keep `globalCanvasScale` a
dimensionless multiplier, doubled on 256 export when we author at 512 with the same on-screen
size; store offsets in world units or canvas fractions internally and convert to px at
export only.

## What our editor needs

1. `canvasSize` on the document, default 512, exported as 256 plus a scale factor.
2. Document canvas scale and XYZ offset with the order and signs above.
3. Per-timeline override with one owner per animation and a visible warning when another timeline holds it.
4. Per-keyframe override on rig and sprite keys only, identity by default, tweened.
5. Undo for the whole settings object, one entry per commit.
6. Round-trip inert values: 45 shipped timelines hold override values with the flag off.
7. Loader defaults of `1/0/0/0`, since 0.40 files have none of the nine fields.
8. Apply the canvas transform to hitboxes and grab locators too, or the art moves and the attacks do not.

## Open questions

- px per rig unit: 0.0969 (24.8 / 256) or 0.1 (depthScale, and 20 px = 2 units). A bind render with a known pan settles it.
- Canvas px or world units for the offsets? A factor of ten, and it decides whether a 512 export rescales them.
- Does Y lift the character or pan the camera it is drawn in? Both fit the data.
- Replace or add, when the document level is not identity?
- When two timelines conflict, which wins? The shipped files never flag two.
- Does `overrideCanvasScale` scale the offsets? Katsuro's 340 at scale 0.5 is the only case.
- Are `canvasOffsetX` / `canvasOffsetY` (no `global` prefix, no Z, in the string table) a second struct?

## Evidence

| claim | source | field | number |
| --- | --- | --- | --- |
| three levels exist | exe strings | `globalCanvas*`, `overrideCanvas*`, `overrideGlobalCanvasSettings` | 9 names |
| document level never authored | 16 characters, 106 projectiles, 8 templates, 1 special | `globalCanvas*` | 130 documents, all `[1,0,0,0]` |
| feature is versioned | `Characters_template/Granite - template` | `versionNumber` | 0.40, 0 of 488 rig keys, 0 of 212 timelines |
| rig and sprite keys only | 16 `character.txt` | keyframe `_values` | 25,182 carry, 71,356 do not |
| overrides are rare | same | `overrideCanvas*` | 1,407 of 96,538 |
| flag is rare and exclusive | same | `overrideGlobalCanvasSettings` | 69 of 4,673, max 1 per animation |
| placement usually static | same | distinct values per flagged timeline | 43 constant, 26 animated, max 11 |
| px quantum | 16 `character.txt` | non-zero offsets | 1,314 of 1,545 multiples of 20 |
| scale is rare | Katsuro `B` f77/79/81, Spry `Side B` f75 | `overrideCanvasScale` | 4 keys |
| our constants | `packages/core/src/scene.ts`, `tools/render-frame.ts` | `canvasSize`, `depthScale`, `canvasCenterX/Y` | 24.8, 0.1, 0.63/1.44 |
| undo is one settings entry | exe strings | `FRevertGlobalCanvasSettings_UndoEntry` | 2 names |
| second owner rejected | exe strings | `otherTimelineAlreadyOverridesGlobalCanvasSettings` | 1 message |
