# Viewport look: what was fitted, and how to check it

The 2D viewport is matched to the shipped Character Editor by measurement, not by eye. Every number
below was sampled from in-game screenshots and is reproducible with `tools/capture-app.mjs`. Change
one of these constants and the corresponding acceptance number moves.

## Acceptance numbers

| Quantity | Shipped editor | Our viewport | Where |
| --- | --- | --- | --- |
| Art pixel block | 4.94 px | 5 px (integer device px) | `defaultCanvasScale` |
| Character height | ~0.55 of the viewport | 0.55 | `defaultCanvasScale` |
| Canvas side margin | 8.3% per side | ~11% | `defaultCanvasScale` |
| Wall grid pitch | 78 px | 77 px | `ROOM_CELL` = 2.1 |
| Floor/wall seam | 55% from the top | 55% | `ROOM_UP` = -2.5 |
| Grid stroke | 4 px core, ~10 px decay | 8.5 px band, core 25% | `GRID_BAND_PX`, `GRID_CORE` |
| Wall mid luminance | 125 | 128 | `ROOM_WALL` 0x5f8577 |
| Wall line luminance | 253 | 254 | `ROOM_LINE` 0xfaffeb |
| Corner falloff | to ~15-20% of centre | to 20% | `uVigFloor`, `smoothstep(0.5, 1.15, rr)` |
| Silhouette outline | ~1 art px | 1 target texel | `screenTexel = 1/256` |

Measured on the before/after screenshots with `node tools/verify-look.mjs`:

| | before (`docs/img/viewport-before.png`) | after (`docs/img/viewport-after.png`) |
| --- | --- | --- |
| art block | 1 px x8913 (no flat block at all) | 5 px x1717 |
| wall grid pitch | 62 px | 77 px |
| wall luminance p10/p50/p90 | 118/124/220 (flat, no vignette) | 32/128/205 |

## Device pixels, not CSS pixels

The renderer uses `setPixelRatio(devicePixelRatio)`, and every camera in `stageCore` works in drawing
buffer units (`state.buffer`). The 2D zoom is an integer number of **device** pixels per art pixel, and
`placeComposite` snaps the composite to whole device pixels. Forcing `setPixelRatio(1)` and snapping in
CSS units is what made a 125% display turn every art pixel into a resampled smear: the compositor
upscaled the finished canvas.

Check with `node tools/verify-art-blocks.mjs http://localhost:5273/ 1.25`. It reads the WebGL canvas
back with `toDataURL`, so it bypasses the compositor and shows what the renderer actually drew. A
correct pipeline reports run lengths that are exact multiples of the zoom with 0% off-grid:

```
@1     canvas 1270x536, scale 4 -> 4px x780, 8px x200, 12px x100 ... 0.0% off-grid
@1.25  canvas 1587x670, scale 5 -> 5px x975, 10px x250, 15px x125 ... 0.0% off-grid
@1.5   canvas 1905x804, scale 5 -> 5px x1045, 10px x275, 15px x135 ... 0.0% off-grid
```

Do not judge crispness from a headless screenshot at a fractional DPR. Chrome rasterises the page at 1x
and resamples the capture, which puts a blended pixel back into every block: a screenshot of a correct
renderer still shows `4px + 1px` runs. `tools/verify-look.mjs` measures screenshots and is only
trustworthy at DPR 1.

## The room

The shipped room is a dark teal box with near-white grid lines, a multiplicative vignette that dies to
~20% in the corners, a light-from-above gradient, a cool rim around the rig, and two emissive strips
(top of the back wall, left edge). Ours has the same structure with fitted colours:

- wall `0x5f8577`, floor `0x629486`, lines `0xfaffeb`
- vignette floor 0.2 from `rr` 0.5 to 1.15, plus a `+6/+14/+16` cool rim at the centre
- emissive strips: core `0xfaffff`, halo `0x28c6cf`, additive, on the wall plane

The 2.5D and 3D views render the rig into the same 256x256 target through a square camera matching the
orbit, then composite it at the size the orbit camera gives a 26-unit box. Rendering the displaced
shells straight to screen is what used to shred every diagonal when orbiting.

## The layer model

Three rules decide where a layer lands and which layer is on top. All three are fitted against the
game's own baked frames (`Baked_Animation_<anim>_<frame>` in the character folders), not guessed:

1. **Paint order is the authored layer list, reversed.** `animationRigLayers` is authored
   front-to-back, so index 0 paints last. `z` and `depthOffset` do not take part in 2D order at all;
   they only build the depth slab for 2.5D and 3D. Depth sorting was wrong twice over: the wrong key,
   plus a depth-tested material that re-imposed it on the GPU. Scored against the bake on
   discriminating pixels, the authored order wins 65% on Tate against 12% for the old sort, and it is
   the only candidate the per-pair verdicts support (13 dominant overlaps for it, none against).
2. **The skeleton is evaluated topologically, by `parentIndex`.** `bone.depth` is a front/back value,
   not a hierarchy level. Sorting by it visited children before parents on the six template rigs
   (Spry, Buster, Cora, Dagen, Granite, Kaien), and an unresolved parent silently fell back to the
   origin, scattering layers 30 to 40 px from where the game puts them. Spry's pivot error went from
   39.93 px to 0.74 px and its bind composite from 57x82 to 50x92 against a 47x92 bake.
3. **Pivot fractions are accepted as authored.** They are fractions of the drawn bbox and can sit
   slightly outside it (Tate's tail 1.045, Lucille's thigh 1.636, Dagen's hand -0.111). Only the
   sentinel values on empty "invisible" configs (117, 127, 182) are treated as centred. Clamping
   everything to [0,1] pulled Tate's tail 12 px inward and shrank its composite from 61x53 to 49x53
   against a 61x53 bake.

Two supporting rules: layer quads use a half-texel inset so a rotated edge cannot sample the
neighbouring atlas entry (that produced single stray pixels far from a layer's body), and the tilted
views billboard each quad to the camera by yaw, so orbiting to the 70-degree limit does not see the
whole character edge-on.

## The tilted views

The shipped 3D mode is a diorama of puffed cushions: every layer is a displaced plane with front and
back surfaces authored independently, layers are sorted as actors at their world z, and no billboard
mechanism exists in the shipped names. Volume comes from the relief inside each layer, not from
spreading the layers apart.

The tilted views render the scene in **one supersampled pass with the main camera** and downsample it.
The old path rendered the rig into a 256 target through a square camera and composited it as a fixed
26-unit square, which cropped every layer that perspective moved outside that box: a panned orbit
target, a wing, or a deep layer lost whole limbs. That single cropping bug accounted for the
"head detached behind the body", "hips far back", "wings disappear" and "most of Tate is missing"
reports across five characters. 2D still uses the 256 target, because there the composite has to stay
pixel-exact.

Rules that keep the stack readable:

- Fixed planes. No camera-facing billboard: per-layer billboarding rotates every quad about its own
  centre, which shears the stack apart at a yaw.
- Both shells render `FrontSide`. The back shell used to draw `BackSide` with the same winding, so it
  was always culled and every layer behaved as a zero-thickness sheet.
- **No depth test on the layers.** A layer whose relief pokes forward would win against a nearer
  layer drawn later, which is the "wrong parts in front in 3D" artifact. Painter order decides, and
  each shell is a single-valued height field, so it cannot self-intersect from the front.
- **Relief is bounded to 1 rig unit per side** (`RELIEF_MAX_UNITS`). The shipped maxDepth reaches
  2.3 rig units on an 8.9-unit character, and a front/back pair then separates by more than 4 units:
  measured on the five shipped characters that ghosts a second silhouette and shifts parts by up to
  12 art pixels. Measured safe caps per character: Ari 1.02, Lotus 0.51, Tate 0.83, Spry 0.56,
  Granite 1.08, so the slider tops out at 1 and the per-layer puff is clamped as well.
- Relief is scaled by `abs(dot(layer normal, view))`, and orbit is clamped to 35 degrees of pitch and
  45 of yaw: a stack ~1.4 units deep stops reading as a character past that.

## The depth axis

`depthOffset` is converted at 0.01 rig units per unit (`depth.ts`). Measured across five characters,
the canvas-pixel reading (26/256) would put a stack 6.5 to 33.8 rig units deep, so it is excluded, and
the sign is confirmed by ordering: `z + depthOffset*0.01` agrees with the authored paint order far
better than the negated sign (Ari 166 vs 416 inversions over 792 layer pairs, Lotus 1149 vs 1954, Tate
541 vs 873, Spry 1231 vs 1707). The magnitude itself stays open; orderings are scale-free, so anything
in roughly 0.002 to 0.02 is consistent, and the 2D bake cannot constrain it because depth only reaches
the tilted views.

What actually separates layers on screen, ranked by measurement:

1. Authored bone z. Granite spans -3.80 to +4.06 rig units with `depthOffset` identically zero, so no
   constant can flatten it. The corpus reaches ±19 in the docs.
2. `depthOffset * 0.01`. Character spreads 1.6 to 4.3 units; Lotus's hips are -2.13.
3. Relief. At the old slider maximum this added up to 3 units on the same axis; it is now clamped to
   1 unit per side.
4. Not the depth axis: Spry (1.59 units) and Tate (2.41) are too shallow for the symptoms they showed,
   which were the composite crop.

Closing the constant needs either the shipped exe's `ConvertPositionToDepthOffsetForAnimationTriggered`
implementation or one screenshot of the game's 3D view at a known zoom.

## Known gaps

- **Per-frame config selection is ignored.** `configurationList[0]` is always drawn, but
  `layerFrameDatas` selects configs per frame (`LAYERCONFIGSTATE_SelectedConfig`). Spry's "Blaster"
  config 0 is "Invisible", so the blaster never appears; Ari's Idle selects the "front on" leg art.
  `resolveLayerSprite` in `rig.ts` already exists and is unused.
- **`LAYERCONFIGSTATE_NearestConfig` is unresolved.** It is 98.2% of layer frames; "nearest" is
  probably angle-based for multi-config layers.
- **`globalCanvasScale` / `globalCanvasOffsetX/Y/Z` and the per-keyframe override are not applied**
  (only Spry's `Side B` uses non-identity values).
- **Back-side pivots are ignored** (`backSideBoneCenterOfRotationFraction*`, different in 35/376
  configs, only affects side 1).
- **Out-of-plane pose rotation is deliberately flattened.** Applying the full quaternion and rotating
  the pivot offset with it made Ari's leg disappear: an 86-degree out-of-plane delta puts the quad
  edge-on in a flat 2D composite. The shipped 2D canvas is a flat composite, so the projected angle
  is the right read; tilt and spin belong to the tilted views. This costs a few pixels of wing
  placement on Lotus (the bake puts the left wing ~10 px inboard).

## Refitting

If a cleaner native capture of the shipped editor turns up, refit in this order: framing
(`defaultCanvasScale`), grid pitch (`ROOM_CELL`), room palette and vignette, then the sprite grade
(`grade` / `gradeLift` in the composite shader). Do not refit the grade from a resampled screenshot: the
reference currently available has 1 px ramps, so colour-matrix rows fitted from it are an approximation.
