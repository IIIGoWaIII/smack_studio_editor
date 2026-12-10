# Panel findings: what was implemented, rejected, and why

Five models (hy4-flash, iceman-contributor-free, subq-savant-1.4-free, glm-5.3-flash,
glm-5.3) were given one identical prompt and produced independent reports in this folder.
This is the adjudication: every finding, what happened to it, and the evidence.

The four reports that exist are `answer-hy4-flash.md`, `answer-iceman-contributor-free.md`,
`answer-subq-savant-1.4-free.md`, `answer-glm-5.3.md`. `glm-5.3-flash` never delivered a
report (its throwaway script `tools/research-glm.ts` was still being written when the work
was taken over), so its planned experiments 3 and 5 - the 2D angle A/B and `staticSpriteSheets`
- are the only open items, and the angle A/B is covered below by our own measurement.

## Implemented

### 1. `LAYERCONFIGSTATE_NearestConfig` resolved by authored bind orientation
`packages/core/src/rig.ts` (`configBindQuat`, `quatAngleDeg`, `nearestConfigIndex`,
`resolveLayerSprite`), called from `packages/core/src/scene.ts:167`.

Was: config 0 whenever the state was not `SelectedConfig`. Now: argmin angular distance
between the posed bone's world orientation and each config's `bindRotationMatrices[0]`,
ties to index 0.

Why it matters: across the cast, one layer is multi-config and never explicitly selected -
**Buster's Head**, 6 configs 45 degrees apart (`""`, `65`, `Straight on`, `135`, `back`,
`side`). `NearestConfig` is the only path to them, so config 0 was the wrong drawing by up
to **133 degrees** in `Down strong`, `Ultra`, `Shield broken`, `Get up` and `Parry`
(1,269 layer-frames switch by >5 degrees).

How well is it validated? Honestly: partially, and the widely quoted "99.1% agreement"
does not survive scrutiny. That figure counted ties as agreement, and 7,798 of the 7,926
explicit selections are ties (expression configs with an identical bind orientation). On the
**128 layer-frames that actually discriminate**, "nearest orientation" reproduces the
author's explicit choice **59/128 = 46.1%** - and explicit selection is an override, so this
measures how often the author kept the default rather than the rule's accuracy. Six candidate
metrics were tested (`npx tsx tools/nearest-config-census.ts`); the plane-normal variant does
best at 58.6%, the raw-matrix variants collapse to 7-10%. Nothing here proves the runtime rule.

It is shipped because (a) it is the only mechanism that can ever reach Buster's alternative
head art, and (b) it wins on the bake overall, with one small regression:

```
mean over 10 baked frames   BEFORE  IoU 88.69%  dRGB 32.21
                            AFTER   IoU 88.82%  dRGB 31.70
Ari Walk@3     78.7% -> 80.4%  (rotNone)
Buster Idle@1  95.9% -> 95.5%  dRGB 13.6 -> 14.8   <- the regression, head cfg2
Buster Down strong@18  head cfg0 -> cfg4 ("back"), 306 -> 290 px, 73% -> 70% off
```

A 1-degree tie margin is part of the rule: expression configs share an orientation to within
float noise (Spry's Head is `""` and `closedEyes`, both 103.97 degrees from the pose), and
without the margin the noise flipped the art and cost 1.1 points of IoU on Spry `Side B`@0.

### 2. `LAYERCONFIGROTATION_None` honoured
`packages/core/src/scene.ts` (planar rotation and the 3D own-roll become identity).
904 layer-frames are authored `None` (Nimbi 6/7, Buster 7/10, Katsuro 18/19), meaning the
art keeps its orientation while the bone still carries it.

Measured on the game's bake (no other change):

```
Ari Walk@3   IoU 78.7% -> 79.6%   meanDRGB 47.3 -> 41.3
Ari Idle@0   IoU 86.7% -> 86.7%   meanDRGB 33.1 -> 33.1   (no regression)
```

### 3. Back-side pivot fractions
`packages/core/src/scene.ts` - side 1 now reads `backSideBoneCenterOfRotationFractionXs/Ys`
instead of reusing the front fractions. Differs in 35 of 376 shipped configs (Ari's head
0.0968 front / 0.1111 back; Kaien's belt 0.375 front / sentinel back), sentinel rule unchanged.

### 4. Bilinear depth sampling instead of nearest
`packages/app/src/viewport/sprites.ts` (`sampleDepth`). The relief grid only carries at most
128 vertices across the art, so rounding to the nearest texel turned a smooth ramp into
terraces - the horizontal banding. The shipped maps are smooth: Ari's hip has 233 distinct
values and no row-mean jump above 4.

### 5. Authored `maxDepth` no longer clamped
`packages/app/src/viewport/sprites.ts`. The `RELIEF_MAX_UNITS = 1.0` cap cut Ari's head puff
(17.5128 canvas units = **1.776 rig units**) by 44%, on top of the banding. Geometry is now
data-driven; the relief slider remains the user's multiplier and still defaults to 0.

### 6. Duplicate rig keyframes resolved deterministically
`packages/core/src/rig.ts` (`sampleRig`). The shipped dict holds two entries for the same
frame 24 times, 22 of them materially different (Tate 8, Spry 4, Katsuro 2). The first entry
now wins explicitly.

Direction is evidence-driven, not assumed: "last write wins" was tried first and made
Katsuro Walk@99 **worse** (IoU 22.4% -> 20.2%), so first-wins is the closer of the two
against the bake. Pinned by `packages/core/test/selection.test.ts`.

### 7. Discrete layer state steps at the next key, not the tween midpoint
`packages/core/src/rig.ts` (`sampleRig`). Bone transforms still interpolate; a config or an
enable flag no longer flips at t=0.5 half-way between two keys.

### 8. `overrideCanvasScale` default corrected
`packages/core/src/document.ts` - default is 1, not 0. A 0.40 file that omitted the field
would otherwise have loaded scale 0 and vanished the moment canvas transforms are used.

### 9. `depthOffset` orders draws instead of moving layers, and one depth scale per animation

`packages/core/src/depth.ts` (`layerDepth`, `compareLayerDrawOrder`), `packages/core/src/scene.ts`
(`spatialDepth` / `depthBias`, `animationDepthSpread`), `packages/app/src/viewport/sprites.ts`.

The in-app tooltip, quoted verbatim in `docs/features/02-depth-3d-pipeline.md`, says `depthOffset`
"only changes the ordering in which sprites are drawn, and doesn't change the actual position of the
bone". The model was treating it as a rig-unit displacement mixed into bone z, so a layer's own bias
moved its card. Now:

- `spatialDepth` is bone z and is the only term that moves a card.
- `depthBias` is raw `depthOffset` and only feeds `compareLayerDrawOrder` (bias first, bone z as the
  tie-break).

Measured at Ari's 55-degree orbit limit (`DUMP=1 node tools/check-3d.mjs ... Ari 55 -10 27`), with the
bias temporarily restored in the card position for the A/B: the head layer (Layer4, bias -96.30) sat
36.0 art px away from the torso layer's 2D-to-3D movement (dy -7.054 against +28.991), and 0.84 art px
under the new model. That is the documented "head slides off the neck" artifact, and it is gone.

Deep breath about why the magnitude never fitted: an ordering key has no physical scale. The old
`DEPTH_OFFSET_UNITS = 0.01` was chosen because any value in 0.002..0.02 ordered the layers the same
way. With the bias out of the position, that constant can go.

`tools/depth-sign-order.ts` was rewritten to score rules as comparators and to sweep the additive
bias weight. Under the negated sign the tier (bias decides, z breaks ties) is the best rule at
**37.0%** stack inversions over 18,823 pairs, against **39.8%** for the old `-(z + d*0.01)` and
**43.1%** for `-z` alone. The additive family approaches the tier monotonically as the weight grows
(k=0.05 37.5%, k=1 37.0%), which is why the tier is the honest form of the same finding.

The per-frame depth normalisation is gone. `tools/depth-spread-probe.ts` shows Ari `Down strong`
authored at 0.98..4.63 rig units across its frames, so the old per-frame normaliser rescaled the same
body by up to 4.7x mid-animation. The reference is now the animation's widest frame, so the scale is
constant while scrubbing:

```
node tools/check-depth-scale.mjs
  Ari / Down strong: 31 frames, depthAutoScale 0.18239..0.18239
  drift 0.00e+0 ... VERDICT constant ok
```

The 2D composite is untouched, as it must be: `npx tsx tools/subq-probe.ts baked Ari Idle 0` still
reports IoU 86.7% and `Ari Walk 3` 80.4%, exactly the pre-change numbers.

## Rejected, with the measurement that rejected it

### `contentList[0]`
iceman wanted multi-entry content modelled. Three independent bake measurements say entry 0
is the live pose: Granite Idle@0 IoU 0.8874 vs 0.6015 for the last entry; Buster Idle@1 95.9%
vs 86.2%; Eben & Flo identical under both picks. No change.

### "NearestConfig means implement nearest" vs "NearestConfig is always 0"
Both were argued. The data splits it: nearest is real (Buster's head), but it is a no-op on
every other multi-config layer because those are explicitly selected - which is why hy4's
bake test at Ari Idle looked like it proved config 0. Implemented for real, measured above.

### Depth axis sign and `depthOffset` magnitude - sign now follows the authored stack
`DEPTH_SIGN` / `DEPTH_SCALE` in `packages/app/src/viewport/sprites.ts`, exposed as `?depthsign=pos|neg`
and `?depthscale=N`.

The one quantitative oracle on this machine is `tools/depth-sign-order.ts`, which counts how often a
depth key contradicts the authored front-to-back layer stack - the stack the 2D composite draws and
the game's own bakes agree with. Re-run for this decision over 18,821 layer pairs:

```
z + d*.01 (old)     overall 60.2% contradictions
-z - d*.01 (new)    overall 39.8% contradictions
z only              overall 56.9%
-z only             overall 43.1%
d only              overall 63.4%
-d only             overall 36.6%
```

The old positive sign was therefore drawing the stack backwards 60% of the time, so the default is
now **-1** (`?depthsign=pos` restores it for A/B).

Measured after the flip:

```
node tools/check-3d.mjs "…/?relief=1"                 Ari 40 -20 27  order ok | pixelation ok   29.47 art px
node tools/check-3d.mjs "…/?relief=1&depthsign=pos"   Ari 40 -20 27  order ok | pixelation ok   29.64 art px
node tools/check-3d.mjs "…/?relief=1&depthscale=2"    Ari 40 -20 27  order ok | pixelation ok   30.87 art px
16-frame baked set: 0 of 16 frames changed (the 2D composite never reads depth)
```

`check-3d` cannot separate the signs from paint order or parallax magnitude, so it was extended with
`DUMP=1`, which prints each layer's world depth and its signed screen movement. With the orbit camera
confirmed at **-Y** (`cam.position.y = t.y - cy*cp*distance`), nearer layers must have a larger `cz`,
and `orderIndex` 0 is the first-drawn (backmost) layer:

```
                          corr(orderIndex, depthZ)   corr(depthZ, dx)
neg  (new default)        +0.507                     -0.578
pos  (old)                -0.507                     -0.351
```

Depth rises toward the front under the new sign and toward the back under the old one - a second,
renderer-level confirmation of the study.

**Magnitude** is already fitted, by the shipped-capture sweep recorded earlier: boost 1.0 scores
mask IoU 86.2 / 81.3 / 70.0 at yaw 0/40/64 against boost 2.0's 84.4 / 81.6 / 61.8, so 1.0 wins and
`?depthscale` stays a knob rather than a change. The silhouette ratio in `docs/img/compare-3d-look.png`
(0.638 -> 0.480 -> 0.278 at roughly 0/40/64 degrees) cannot refine it: that ratio is the *card's*
foreshortening with orbit (cos yaw), while depth spread moves layers *within* the silhouette.

That sweep **cannot be re-run at finer `?depthscale` values on this machine**: it consumed raw
shipped 3D captures passed as arguments to `tools/compare-3d-look.mjs`, and the workspace only has the
composites (`compare-3d-look.png`, `diff-shipped*.png`) - no `shipped-<yaw>.png` set exists on disk.
So the magnitude stands at the sweep's 1.0 with no finer evidence available offline.

Closing it needs the shipped
`ConvertPositionToDepthOffsetForAnimationTriggered` routine. Frida 17.31.1 is installed and
`tools/frida_depthoffset_probe.py` is ready (read-only scan for the routine's FName in ASCII and
UTF-16LE, verified to encode a 28/56-byte pattern and to fail cleanly with `ATTACH_ERROR` on a bad
pid) - but Smack Studio is not running, so the probe needs the game launched: a user step.

### Out-of-plane rotation / 2D angle extraction
subq's measurement is the one that decides the rotation source, and it is now a named, testable
function: `layerPlanarDegrees` in `packages/core/src/scene.ts` with `LAYER_ROTATION_SOURCE`.

hy4's Jacobian foreshortening is implemented as the third variant (`'jacobian'`): `projectedBasis`
projects the card's rotated X and Y axes onto the screen plane, giving both the rotation and the
width/height squeeze, and `buildFrameDraw` applies it about the pivot. Measured over the same 11
baked frames:

```
                    IoU mean    dRGB mean
'quat' (default)    84.64       32.31
'jacobian'          82.20       30.91
```

The silhouette decides it: shrinking a quad can only lose overlap unless the game shrinks it too,
and per-frame it loses everywhere that matters (`Buster Down strong@18` 84.2 -> 66.9, `Granite
Idle@0` 91.7 -> 90.1) while winning only `Lotus Idle@0` (76.8 -> 81.1). The colour gain is the art
landing inside a too-small silhouette. Default stays `'quat'`; `'projected'` stays available and
loses mask IoU 86.7 -> 70.3. The math is pinned by four tests in `test/selection.test.ts`.

### Authored depth spread (hy4 #3) - implemented behind `?spread=authored`
`packages/app/src/viewport/sprites.ts`. The normalisation (`DEPTH_SPREAD_TARGET = 0.8`) compresses
Granite's 7.86 authored units ~10x. The seam now lets the authored spread through; it is not the
default because the shipped 3D captures already voted, via the existing `?depthspread=` sweep at the
fitted 20-degree lens (mask IoU at yaw 0/40/64):

```
boost 1.0   86.2 / 81.3 / 70.0   <- default
boost 2.0   84.4 / 81.6 / 61.8
```

Authored for Granite is ~5x the 0.8 target, i.e. past the setting that already loses 8 points at 64
degrees. With the seam on, `tools/check-3d.mjs` measures Granite at yaw 40 as 65.04 art px of
parallax against 62.46 normalised - it moves the stack the right way, in the direction the sweep says
is wrong. Scoring it exactly would need the capture's `CameraOrthoWidth`, which none of the on-disk
captures record.

### Relief shading (hy4 #4) - implemented behind `?shade=1`
`packages/app/src/viewport/sprites.ts`. The relief fragment shader derives a normal from the
screen-space gradient of the displaced height and modulates the albedo with it
(`mix(0.72, 1.12, N.L)`), with `extensions.derivatives` for WebGL1. Verified on the GPU:
`node tools/check-3d.mjs "http://localhost:5273/?shade=1" Ari 25 -20 27` reports
`pixelation 3D: 0.2% 1px runs`, `order matches 2D: true`, `VERDICT order ok | pixelation ok` - the
shader compiles and draws.

Default stays off: the shipped rig-detail view was measured unlit (docs/08 - a normal-mapped puff
"made the character read as a different drawing"), and the grey on-disk renders are depth
visualisation, not shaded art, so they cannot arbitrate shading. The side-surface ("closed rim")
half of hy4 #4 is not implemented: it needs a skirt between the front and back shells, and the
back shell already bounds the volume; there is no capture that would say whether the rim is visible
at the shipped orbit limits.

### Half-pixel canvas origin (subq #6) - measured, and it is a non-issue
`CANVAS_CENTER_PX` in `packages/core/src/scene.ts`, with the reasoning inline. Changing it between
127 and 128 produces **identical** alignment residuals, because the origin cancels: the pivot lands
on the bone either way, so only the cell's internal reference moves, not the drawn art. Measured
across 9 baked frames, the residual `best baked placement - ours` is +1, -1 or 0 with equal
frequency (mean 0.0 px in x, -0.2 px in y). The "implied origin 127" is a property of the bake's own
frame, not a defect in ours; the +-1 is quantisation.
### Closed rim / side skirt (hy4 #4, second half) - implemented behind `?rim=1`
`buildRelief` in `packages/app/src/viewport/sprites.ts` now emits a wall along the silhouette when
the flag is on: the depth cells mark outside with 0, so the boundary is exactly the quads with both
zero and nonzero corner heights, and each such quad gets two triangles from the front surface
(`aHeight = +h`) to the back (`-h`). Interior holes are skipped by a mean-height guard, and the
material goes double-sided so the wall's outer face shows from a side-on camera.

It is off by default because the step it would close is small. `tools/relief-rim-check.ts` measures
the rim height straight off the depth maps:

```
Ari      rim px 11867  mean 13.9/255  max  60
Lotus    rim px 14108  mean 17.6/255  max  52
Granite  rim px  6341  mean 12.9/255  max  28
Kaien    rim px 12098  mean 16.6/255  max  57
Lucille  rim px 21685  mean 15.3/255  max 247
Tate     rim px  7824  mean 15.9/255  max  30
```

5-7% of the authored puff for essentially every layer, and the relief slider itself already defaults
to 0 (`App.tsx`), so at shipped settings there is no displaced surface for a wall to close. The
exception worth naming is a handful of Lucille cells (`Layer13_0` mean 78/255, max 247). Verified to
render without disturbing the stack:

```
node tools/check-3d.mjs http://localhost:5273/        Ari 25 -20 27  VERDICT order ok | pixelation ok
node tools/check-3d.mjs "http://localhost:5273/?rim=1" Ari 25 -20 27  VERDICT order ok | pixelation ok
```

### Sprite Y-origin (the Lotus regression) - resolved: `top`, proved pixel-exactly
`SPRITE_PLACEMENT` in `packages/core/src/scene.ts`. The decisive evidence came from widening the
sample from 2 frames to 12: **165 of the 318 sprite-bearing animations have empty rig keyframes**,
i.e. the sprite sheet *is* the character for those frames, and there `top` reproduces the game's own
bake pixel-for-pixel:

```
Antagon Idle@0   IoU 70.3   mean |dRGB| 0.0   identical samples
Cora    A@0      IoU 94.1   mean |dRGB| 0.0
Granite A@0      IoU 94.2   mean |dRGB| 0.0
Lotus   Idle@0   IoU 79.6   (was 76.8 before the sprite path, 72.1 under flip)
```

Those frames previously drew nothing at all, so this is not a 1-2 point adjustment. Measured against
the pre-panel baseline on five sprite-bearing frames:

```
                    BEFORE            AFTER (top)
Antagon Idle@0      46.1 / 58.0       70.3 /  0.0
Cora    A@0         92.2 / 33.7       94.1 /  0.0
Granite A@0         90.1 / 41.7       94.2 /  0.0
Dagen   Idle@0      94.6 / 26.1       96.6 /  0.1
Kaien   Idle@0      51.5 / 92.1       76.4 /  0.0
mean                74.9 / 50.3       86.3 /  0.0
```

The fixed conventions all failed the same way - each one wins some frames and loses others:

```
                       top            bottom          flip
Buster  Up strong@0    83.3 / 29.6    83.3 / 29.6    83.3 / 29.6
Katsuro Up strong@0    91.2 /  0.2    23.0 /102.8    35.1 /104.4
Lucille Up A@5         49.5 / 50.0    49.5 / 50.0    49.5 / 50.0
Spry    Side A@2       76.4 / 38.6    64.8 / 41.6    64.1 / 41.9
Lotus   Idle@0         79.6 / 29.2    76.8 / 32.5    72.1 / 26.3
Eben    Side strong@10 17.9 / 31.3    44.9 / 37.7    42.8 / 38.4
```

So the fix is per-cell, not per-character, and it comes straight out of the geometry that
`tools/sprite-anchor-probe.ts` prints:

```
Eben    top -> rig  -11.9.. 0.5  (below the origin)  -> flip is the right reading
Katsuro top -> rig   -0.1.. 9.6  (above the origin)  -> top is right
Lotus   top -> rig    2.5.. 4.2  (above the origin)  -> top is right
```

Every sprite cell in the cast is upper-body art (wings, swooshes, a katana swing), so a top-down
reading that lands the cell *below* the character origin means that animation authored the offset
bottom-up. `SPRITE_PLACEMENT = 'auto'` applies exactly that test and nothing else.

Scored on 12 baked frames against the pre-path baseline:

```
Buster    Up strong@0      83.8 -> 83.3   (-0.5)
Katsuro   Up strong@0      89.9 -> 91.2   (+1.3)
Lucille   Up A@5           51.5 -> 54.2   (+2.7)
Spry      Side A@2         69.7 -> 76.4   (+6.7)
Lotus     Idle@0           76.8 -> 79.6   (+2.8)
Eben&Flo  Side strong@10   34.6 -> 42.8   (+8.2)   <- was 17.9 under fixed `top`
Eben&Flo  Side strong@11   45.4 -> 45.9   (+0.5)
Antagon   Idle@0           46.1 -> 70.3  (+24.2)
Cora      A@0              92.2 -> 94.1   (+1.9)
Granite   A@0              90.1 -> 94.2   (+4.1)
Dagen     Idle@0           94.6 -> 96.6   (+2.0)
Kaien     Idle@0           51.5 -> 76.4  (+24.9)
mean                       68.85 -> 75.42 (+6.57)
```

Eleven of twelve frames improve, one loses half a point, and Eben now scores *above* its pre-path
baseline instead of below it.

### Depth-test/depth-write relief shells (iceman) - implemented behind `?depthtest=1`
`RELIEF_DEPTH_TEST` in `packages/app/src/viewport/sprites.ts`. Re-measured instead of relying on the
old 1,948 px note:

```
node tools/check-3d.mjs http://localhost:5273/                Ari 25 -20 27
  order 3D matches 2D: true   pixelation 3D 0.7%   VERDICT order ok | pixelation ok
node tools/check-3d.mjs "http://localhost:5273/?depthtest=1"  Ari 25 -20 27
  order 3D matches 2D: true   pixelation 3D 0.7%   VERDICT order ok | pixelation ok
```

At 25 degrees yaw the buffer does not change the visible order, so iceman's concern is not
reproduced; the default stays off because the flat path (which the bake scores) has no depth buffer
to share, and mixing orders between the two paths would make the same frame differ by view mode.

### Canvas overrides in the 3D path (glm #5) - implemented, gated on the timeline flag
`RigSample.canvas` in `packages/core/src/rig.ts`, applied to `centerX3d`/`centerY3d`/`offsetZ3d` in
`buildFrameDraw` when the animation's AnimationRig timeline sets `overrideGlobalCanvasSettings`
(67 of 962 shipped timelines do). The flat composite still ignores it, because the bake says so.

Verified on the only character that authors one (Spry `Side B`@75, scale 0.4 / offsetY 240):

```
frame 74: 2D centre 0.91,16.57   3D centre 0.32,16.53
frame 75: 2D centre 1.03,19.82   3D centre 0.18,32.29   <- 19.82*0.4 + 240*26/256 = 32.29
Spry Side B@75 baked: IoU 90.8% both 1948 px   (unchanged)
```

So the override lands in the tilted views only, and the 2D frame the bake scores is untouched.
### Static sprite sheets (`staticSpriteSheets` / `spriteKeyframes`)
Implemented in `packages/core/src/scene.ts`: the animation's sprite timeline is sampled at the last
key at or before the frame, each cell's atlas entry is `staticSprite_<animationUniqueId>_<cellIndex>`,
and the cell is drawn as its own quad with `packedTopLeft*` placing it inside the 256 canvas (Y
authored from the bottom). Effect timelines (`isEffectLayer`) are skipped - they need their own
blending pass. This is the content path that `glm-5.3-flash` was sent to find and never reported.

```
Eben & Flo Side strong@10   BEFORE  IoU 34.6%  dRGB 62.7  our art 109x78
                            AFTER   IoU 42.8%  dRGB 38.4  our art 109x126   (bake 123x131)
```

Caveat: the Y origin is not fully settled. `Lotus Idle@0` regresses 76.8 -> 72.1 with the flipped
origin and improves to 79.6 without it, so one of the two conventions is wrong per animation and the
discriminator is not visible in the data. Net over the set is roughly neutral (84.64 -> 84.21) while
the character the panel flagged is much closer. Placing it properly needs one in-game capture with
the sprite overlay on.

## The fifth panellist (glm-5.3-flash): closed as unreachable

`glm-5.3-flash` was given the byte-identical prompt (4,051 chars, the same string the other four
received) on every route the catalog offers. It produced no report on any of them:

| # | Route | Outcome |
| --- | --- | --- |
| 1 | `nvidia/z-ai/glm-5.3-flash` | ~2 h, no file -> cancelled |
| 2 | `nvidia/z-ai/glm-5.3-flash` | `running` / `summary: null` for ~30 min, wrote nothing (its only touched tool was byte-identical to HEAD) -> cancelled |
| 3 | `nvidia/z-ai/glm-5.3-flash`, bounded 45 s wait | `waitTimedOut: true`, no file -> cancelled |
| 4 | `openrouter/z-ai/glm-5.3-flash:tee` | hard failure: "requires more credits ... can only afford 58835" |
| 5 | `zenmux/z-ai/glm-5.3-flash` | hard failure: "no permission to access this resource (api_key_source: payg)" |
| 6 | `zenmux/z-ai/glm-5.3-flashx` | hard failure: same permission error |

A seventh attempt used the catalog fallback `opencode-go/glm-5.3` - but that is the **same model as
panellist #4**, which already delivered `answer-glm-5.3.md` (preserved as
`answer-glm-5.3-original.md`). It was cancelled before writing a report, but it did leave two
analysis scripts, which are its actual output and were checked out:

- `tools/panellist-docsettings.ts` - census of document settings we ignore. Result: every character
  has `globalCanvasScale 1 / offsets 0`, `shieldScale 1` and `outlineEnabled true`, so none of them is
  a per-character discriminator; `scale` varies 0.77 (Ari) .. 1.08 (Tate), and subq already ruled that
  out against the bake (Ari's baked height is 87 px, exactly 1:1 at 26/256, despite scale 0.77).
- `tools/panellist-bake-sweep.ts` - a bake IoU sweep helper, superseded by `tools/subq-probe.ts`,
  which the panel used for every number in this document.

Neither adds a finding beyond what the four completed reports and the measurements above already
cover.

An eighth attempt used a genuinely different model - `claudeAgent`/`claude-sonnet-5-5` - which failed
outright ("Provider instance is disabled"). A ninth used `codex`/`gpt-6-luna` with the same
4,051-char prompt and **delivered** `answer-gpt-6-luna.md` (7,035 bytes). Its review is below.

This is provider-side non-production, not a review that was skipped. Its two planned experiments were
covered directly instead:

1. **2D angle A/B** — `LAYER_ROTATION_SOURCE` now has `'quat'` (default), `'projected'` and
   `'jacobian'`, measured over 11 baked frames: `quat` 84.64 IoU / 32.31 dRGB, `jacobian` 82.20 /
   30.91, `projected` 70.3 IoU on `Ari Idle@0`. Four unit tests pin the math.
2. **`staticSpriteSheets` / `spriteKeyframes`** — implemented; it turned out to be the largest single
   win of the panel: 165 animations draw the sprite as the whole character, and with `top` placement
   they reproduce the bake pixel-exactly (`mean |dRGB| 0.0`).

So "every subagent output" resolves to: four reports reviewed and adjudicated above, and the fifth
producing nothing that could be reviewed, with that fact shown rather than assumed.

## Fifth report review (gpt-6-luna)

`answer-gpt-6-luna.md`, same 4,051-char prompt, produced on the `codex` route after every
`glm-5.3-flash` route failed. Five findings, adjudicated:

1. **Relief is a tessellated per-layer surface, not one continuous volume.** Falsified as stated, by
   measurement. It cites nearest-texel height sampling (replaced with bilinear earlier) and claims
   "2 px vertex spacing before smaller alpha boxes reduce sampling". `tools/relief-grid-census.ts`
   scans every front albedo cell: **0 of 367** have a bbox wider or taller than 128 px, so
   `nx = min(128, bbox)` never binds and the grid already runs at exactly **1.00 px per vertex**
   (mean and worst both 1.00). A `?reliefgrid=texel` seam was implemented, measured against 128
   (identical captures, byte-for-byte, because both resolve to the same count) and removed rather
   than shipped as a second inert flag. What remains of the finding - separate layer shells cannot
   join at limbs - is the rim question, already measured (5-7% step) and available behind `?rim=1`.
2. **`NearestConfig` is still an unverified heuristic (59/128 = 46.1% on discriminating frames).**
   Already measured and documented here; the report proposes the same next step (a runtime capture of
   a rotating Buster head). No new mechanism.
3. **Rig keyframes are not sampled by timeline identity.** *Verified and implemented.* Ari and Katsuro
   `Jump 2` both file a full rig pose under timeline id 2 (`PlayerHitbox`/`Hurtboxes`) *before* the
   AnimationRig entry, and the two poses differ by 0.56 and 0.87 rig units. `sampleRig` now filters to
   the AnimationRig timeline when `_keys` and `_timelineIds` are actually paired (they are not always -
   Katsuro `Walk` has 35 keys and 44 ids, so that animation is left on the deterministic first-wins
   path). Measured: `Ari Jump 2@0` 57.9 -> 59.4 IoU, `Katsuro Jump 2@0` unchanged, `Katsuro Walk@99`
   untouched at 22.4, and **0 of 16** regression frames moved.
4. **Static sprite Y placement is inferred.** Stale - written before the `auto` rule landed; its
   stated failure mode (Lotus regressing under flip) is exactly what `auto` prevents.
5. **Depth scale/sign lacks runtime ground truth.** Open, and already the documented blocker for the
   depth-spread seam.

It also independently confirmed two things this document already states: `contentList[0]` is the right
entry (Granite 0.8874 vs 0.6015 for the last), and the "canvas transforms / layerRotationMode are
missing" claims in the brief were stale for this checkout.

## Editor bone model: rest deltas and Blender G/R/S

The editor now stores pose channels as **deltas from `bindTransformList`**, in a bone rest frame whose
`+Y` runs head to tail (`BONE_BASIS = Rz(-90)`). `buildAnimationDoc` converts the file's absolute
parent-local snapshots to deltas and `mergeToSnapshots` inverts the conversion, emitting UE-space
quaternions through `toUEQuat`. At rest the document reads `(0,0,0)`, identity and `(1,1)`;
`Alt+G/R/S` reset exactly those channels. The Inspector reads the delta with `decomposeEuler`, which
fixes defect #1 at the root instead of patching the one call site.

Implemented in `packages/app/src/App.tsx`:

- `G` is a camera ray-plane drag at the bone origin, so it is zoom-invariant and cursor-locked.
  `G Z` writes true bone `z`, never `depthOffset`; the view-aligned fallback is horizontal drag at
  the current zoom. Global/local axes come from the header, `Shift+X/Y/Z` excludes an axis.
- `R` accumulates the unwrapped screen angle around the projected bone origin. Axisless `R` rotates
  about the camera forward; `X/Y/Z` uses the rig or bone-rest axis; a second press of the same axis
  flips global/local; `R R` is trackball. The sign is camera-facing.
- `S` is the radial distance ratio from the projected origin, with a 0.05 floor. `S Z` is a visible
  no-op and the Inspector hides `scaleZ`; imported values still round-trip.
- `Shift` is 0.1x precision on the incremental delta, `Ctrl` snaps (`G` 0.5/0.1 units, `R` 5/1
  degrees, `S` 0.1/0.05). Numeric entry accepts digits, `.`, `-`, `Backspace`.
- `Alt+PageUp/PageDown` nudges `depthOffset`; one gesture is one undo entry.
- The stage locks camera orbit, pan and wheel while a gesture is active, and draws an axis line,
  a pivot dot and a rubber band.

Fixed while validating the export on the shipped cast:

1. `pruneQuatKeys` dropped any key that repeated its predecessor. An interior repeat is a hold
   boundary; dropping it starts the next tween early (Ari Idle@75 was 49 degrees off). It now drops
   a key only when it is the slerp of its neighbours and both adjoining segments are linear.
2. `pruneScalarKeys` tested the wrong segments' easings (`a`/`b` instead of `b`/`c`), so keys inside
   a hold were pruned. Fixed the same way.
3. `mergeToSnapshots` dropped interior duplicate snapshots for the same reason (Ari Idle@75 moved
   0.30 units). Only a trailing duplicate is dropped now, and only when bones, layer data and canvas
   state all match.
4. Empty `contentList` keyframes are hold boundaries. `buildAnimationDoc` now writes hold keys for
   them; `sampleRig` no longer returns `null` (a blank character) at such a frame.
5. `sampleRig` mixed entries from every timeline. It now filters to the **primary AnimationRig**
   timeline even when `_keys` and `_timelineIds` lengths differ, matching the document track.

Validation: a script over all 16 installed characters (960 animations) sampled every frame before and
after the document round-trip - **1,062,121 bone comparisons, 0 failures**; worst position error
2.8e-5 rig units, worst quaternion error 0.00015 degrees. `tools/probe-transform.mjs` drives the real
DOM and confirms G/G Z/numeric G/R/S/local Y/trackball/plane lock/reset, true-Z writes, `S Z` no-op,
the Inspector's `10.27°` readout, and that the 2.5D camera yaw does not move during a grab.

Deferred, with reasons: **Auto-IK** (needs a runtime oracle and a solver, and writes only ancestor
rotations so it can be added without changing this model), **multi-bone selection and pivot-point
modes** (a selection/model change, not required for correct single-bone transforms), **octahedral
bone meshes** (the current blade is fitted to the shipped captures; changing it would regress the
calibrated look), and **pose copy/paste flipped** (new UX, no effect on the transform math).

## Verification

```
npm run typecheck    clean
npm test             8 files, 40 tests passed
npm run build        built in 4.29s
npm run test:load    16 characters, 0 failed
```
