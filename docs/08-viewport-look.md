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

- **The art is unlit.** The shipped rig-detail view keeps the drawn pixels exactly as painted at every
  angle (an unlit material plus the dynamic outline); a normal-mapped puff was tried here and made the
  character read as a different drawing, so the tilted views pass the albedo straight through and the
  light only reaches the room.
- **Fixed planes.** The cards stay in the world, so they foreshorten with the orbit: measured on the
  shipped editor's own 3D captures, the character's width/height goes 0.638 -> 0.480 -> 0.278 at
  roughly 0/40/64 degrees, i.e. cos of the orbit, and this view tracks it (0.704 -> 0.457 at 45).
  `?bb=yaw|full` switches to billboarding; it lines the art up perfectly but every card then turns
  independently, which looks like the layers came off the skeleton.
- Both shells render `FrontSide`; the far one is double sided. They share the same winding and the
  same grid (the far shell's displacement is negative), so `BackSide` culled it away entirely and
  every layer behaved as a zero-thickness sheet.
- **A layer shows the surface that faces the camera.** The card takes its bone's real orientation, so a
  pose that spins the character (Ari's `Jump 2` turns a full 360 degrees about the vertical) tips the
  front surface away past 90 degrees. Choosing the shell by the card's own facing - not by the camera's
  yaw - is what keeps the character visible through the turn instead of vanishing at edge-on.
- **The cards carry the character's placement rotation.** Each layer's plane is the root bone's
  bind -> pose delta composed with that layer's own *in-plane* roll
  (`SpriteDraw.quat3d` / `centerX3d`). That is what makes a hip rotation move the art with the
  skeleton; without it the art stays face-on while the bones turn, which reads as the meshes being
  unbound. Per-joint out-of-plane rotation is still projected away: Ari's left leg sits 93 degrees out
  of plane against its bind, and applying that turns the leg art edge-on. The flat 2D composite keeps
  the projected read for the same reason.
- **A real depth buffer.** The shells depth-test and depth-write, like the shipped rig-detail mesh, so
  a layer that puffs forward really covers what is behind it instead of being composited by hand.
- **Relief is off by default and bounded to 1 rig unit per side** before its multiplier. The shipped
  maxDepth reaches 2.3 rig units on an 8.9-unit character, and a front/back pair then separates by
  more than 4 units: measured on five characters that ghosts a second silhouette and shifts parts by
  up to 12 art pixels. The slider is the multiplier itself, `0..2`, and the shipped captures show no
  visible puff, so the default is 0.
- **The depth spread defaults to 0.4, not 1.** Layers sit at different depths, and a layer whose depth
  differs from its neighbour's slides sideways (yaw) and vertically (pitch) by that difference: Ari's
  head carries `depthOffset` -96.30, i.e. 0.96 rig units, and at the 55-degree yaw limit that is
  4.3 art px off the neck at the full spread - the "head detaches in 3D" report. The slider reaches 1
  for anyone who wants the authored spread back.
- Orbit is clamped to 35 degrees of pitch and 88 of yaw. The shipped 3D camera goes round to nearly
  side-on (its reference captures reach ~64 degrees and keep going), so the yaw stop is where the
  cards are effectively edge-on rather than at 55.
- **The 3D view frames the character like the shipped one**: the orbit distance is solved from the 2D
  zoom and then pulled in by 0.8, so the character fills 58% of the viewport height, which is what the
  shipped capture measures. Inheriting the 2D zoom left it at 53%.
- The bone overlay is drawn as the shipped gizmo does: a pale tapered blade with a dark rim and a disc
  at the joint, rebuilt in the camera plane every frame. Blade width is fitted, not guessed: the
  shipped gizmo covers 249 art px on Ari Idle 0, and ours covers 223.

## World axes

`packages/core` keeps the game's authored axes: X right, Y up, Z towards the viewer (bone `z` and
`depthOffset` move a layer along that view axis). The viewport draws in Blender's convention instead:
**X right, Y depth into the screen, Z up**. One rotation about X converts: `(x, y, z) -> (x, -z, y)`
(`RIG_TO_WORLD` / `rigToWorld` in `viewport/stageCore.ts`), so a layer's depth becomes negative Y and
the orbit camera sits at -Y with up +Z. Everything the user sees follows from that: the axis gizmo
has blue up and green into the screen, the room's floor is the XY plane, and the orbit rotates about
Z. The document does not change - export still writes the game's own x/y/z - and neither does the
transform tool, which edits the authored axes.

## The depth axis

`depthOffset` used to be converted at 0.01 rig units per unit (`depth.ts`). Measured across five
characters, the canvas-pixel reading (26/256) would put a stack 6.5 to 33.8 rig units deep, so it was
excluded. It is not a distance at all: the shipped tooltip says it only changes draw order, and the
conversion was removed with the model change in `docs/research/IMPLEMENTED.md` #9.
The **sign**, while it was still a distance, was inverted: counted over every installed character, animation and layer
pair (`npx tsx tools/depth-sign-order.ts`, 18,618 pairs, ties excluded), the current key
`z + depthOffset*0.01` contradicts the authored front-to-back layer stack 60.0% of the time, while
the negated key contradicts it only 40.0%. Per channel, `depthOffset` alone is the clearest signal
(63.3% inversions as used, 36.7% negated) and `z` alone is weak either way (56.8% / 43.2%), so the
authored stack says the depth axis points away from the viewer, not towards it. Nothing in 2D notices
- order there is the layer list - but the tilted views do: layers slide the wrong way, and the head
(Ari Idle 0 `depthOffset` -96.30) is pushed behind the torso even though it is the frontmost layer.
Superseded by `docs/research/IMPLEMENTED.md` #9: the renderer now applies the negated sign through
`compareLayerDrawOrder`, and `depthOffset` does not move a layer at all. The shipped in-app tooltip
says it only changes draw order, which is why the magnitude was never fittable.

What actually separates layers on screen, ranked by measurement:

1. Authored bone z. Granite spans -3.80 to +4.06 rig units with `depthOffset` identically zero, so no
   constant can flatten it. The corpus reaches ±19 in the docs.
2. Relief. At the old slider maximum this added up to 3 units on the same axis; it is clamped to
   1 unit per side before the multiplier (default 2, so 2 units at the default setting).
3. Not `depthOffset`: it orders draws, it does not displace cards (tooltip, IMPLEMENTED #9). Under the
   old model it was the second-largest term, spread 1.6 to 4.3 units, which is exactly why the head
   came off the neck.
4. Not the depth axis: Spry (1.59 units) and Tate (2.41) are too shallow for the symptoms they showed,
   which were the composite crop.

Closing the constant needs either the shipped exe's `ConvertPositionToDepthOffsetForAnimationTriggered`
implementation or one screenshot of the game's 3D view at a known zoom.

## Known gaps

- **`LAYERCONFIGSTATE_NearestConfig` is resolved by authored bind orientation, and only one layer
  needs it.** The rule (plus a 1-degree tie margin for expression configs) changes the drawing where a
  layer has genuinely distinct orientations and is never explicitly selected: Buster's Head, 6 configs
  45° apart, which `NearestConfig` is the only path to. Caveat: the rule is not proven - on the 128
  discriminating explicit-selection frames it agrees 46.1%, and explicit selection is an override, so
  that is weak evidence either way. The bake across 10 frames improves slightly (mean IoU 88.69 ->
  88.82%). See `docs/research/IMPLEMENTED.md` and `tools/nearest-config-census.ts`.
- **`globalCanvasScale` / `globalCanvasOffsetX/Y/Z` and per-keyframe `overrideCanvas*` are parsed but
  deliberately not applied.** The game's own bake proves they are not a drawing transform: at Spry
  `Side B` frame 75 the authored override is scale 0.4 / offsetY 240, yet the bake is 42x92 and our
  unscaled composite matches it at IoU 90.8%.
- **Back-side pivots** (`backSideBoneCenterOfRotationFraction*`) now select for `side === 1`; they
  differ in 35/376 configs on 31 layers.
- **Duplicate rig keyframes** (24 cast-wide, 22 materially different) resolve to the first entry, which
  is the closer of the pair against the bake; pinned by `packages/core/test/selection.test.ts`. Which
  entry the game draws on Katsuro `Walk` 99-117 still needs one capture.
- **Out-of-plane pose rotation is deliberately flattened.** The extraction has two defensible
  readings in `layerPlanarDegrees`; the projected-axis variant drops Ari Idle@0 mask IoU from 86.7%
  to 70.3%, so the in-plane quaternion component stays the default. Foreshortening the quad by a
  Jacobian is untested against the bake. Applying the full quaternion and rotating the pivot offset
  with it made Ari's leg disappear: an 86-degree out-of-plane delta puts the quad edge-on in a flat
  2D composite. The shipped 2D canvas is a flat composite, so the projected angle is the right read;
  tilt and spin belong to the tilted views. This costs a few pixels of wing placement on Lotus (the
  bake puts the left wing ~10 px inboard).

## Refitting

If a cleaner native capture of the shipped editor turns up, refit in this order: framing
(`defaultCanvasScale`), grid pitch (`ROOM_CELL`), room palette and vignette, then the sprite grade
(`grade` / `gradeLift` in the composite shader). Do not refit the grade from a resampled screenshot: the
reference currently available has 1 px ramps, so colour-matrix rows fitted from it are an approximation.
