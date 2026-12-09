# Rebuild plan, derived from the reverse-engineering pass

This is the synthesis of `03-editor-feature-inventory.md` and the fourteen documents in
`features/`. It states what is now known, what is still inferred, the concrete defects in
the current code, and the order to build in.

## 1. What is established, and how strongly

| Claim | Strength | Evidence |
| --- | --- | --- |
| The character document is a byte-stable 33-key JSON at `versionNumber "0.42"` | observed, 16/16 | `features/11-character-document.md` |
| Numbers are written as `%.17g` with round-half-even; all 8,554,907 tokens match | observed, 0 mismatches | same |
| Shipped files contain real defects: 369 dangling transient textures, 315,625 float32 denormals, 645 absurd Euler values, 10,012 empty sprite `uniqueId`s, 7 `-nan` in the 0.36 template | observed | same |
| A keyframe is a full-rig snapshot; keys are frames in parallel arrays; there is no move operation | observed | `features/06-timeline-keyframes.md` |
| Only linear or stepped tween is serialized (`tweenDisabled`, `tweenEnabled`, `tweenStepSize`); a smoothing setter exists but no smoothing field is stored | observed + inference | same |
| The layer canvas is 256 px = 26 rig units, 9.84 px per unit; a layer's pivot fraction equals its bone's bind position to 0.46 px mean | observed, fitted over 12 layers, `tools/pivot-contract-fit.ts` | `03-editor-feature-inventory.md` §2.7 |
| Bind chain has **no parent-tip offset**; `computeSkeleton(parentTip:true)` is wrong | observed, 0.46 px vs 4.24 px mean | same |
| Depth is two independent per-bone channels (`z` in rig units, `depthOffset` in canvas units) plus a per-pixel map per side | observed | `features/02-depth-3d-pipeline.md` |
| Per-pixel depth ≈ `(value/255) * maxDepth_side`, front positive, back negative, in canvas units | inference, four independent consistency checks | same |
| Depth painting exists, is per side, with outline retention and distance-to-edge falloff, and is **not undoable** | observed | same |
| hitboxes are in rig units; grab locators are in a per-character fitted pixel space (22.6–41.6 px/unit across the cast) | observed | `features/08-hitboxes.md` |
| 61 action types, 56 `EPP_*` hooks, typed literal-or-variable params, variables with reset flags | observed | `features/09-action-scripting.md` |
| Undo is 21 independent typed stacks, not one history; keyframes, drags, painting, hitboxes and bake are not undoable | observed | `features/13-undo-clipboard.md` |
| Baked frames are `Baked_Animation_<animations[] index>_<frame>`, one atlas record + one `{uniqueId,x,y}` keyframe per frame, 50,184 across the cast | observed, bijective | `features/12-import-export-baking.md` |
| Projectiles are per-character mini-documents with their own animations and hitboxes, no bone rigs, 106 folders | observed | `features/10-projectiles.md` |

Everything else in those documents is labelled inference at the point it is made.

## 2. Three concrete defects in the current code

`packages/core/src/scene.ts` and `packages/app/src/App.tsx` do three things the evidence
now contradicts. They explain the "parts come apart" symptom the earlier analysis
blamed on the bind pose.

1. **Parent-tip skeleton.** `App.tsx` passes `parentTip: true`; `computeSkeleton` then adds
   the parent's `length` to every child offset. The data already stores the full local
   offset (Ari's hip is 0.424 long, its torso sits at local x 0.711), so the tip offset is
   double counting. Fix: `parentTip: false`, always.
2. **Shared canvas centre and wrong canvas size.** `buildFrameDraw` rotates every layer
   about one global `canvasCenter (0.63, 1.44)` with `canvasSize 24.8`. The real model is
   per-layer: rotate about the layer's pivot, which is `bbox.min + (fx·w, (1-fy)·h)` in
   cell space, and the canvas is 26 units across.
3. **Bone order by `depth`.** `computeSkeleton` sorts bones by `depth`, but `depth` is a
   front/back drawing value, not a hierarchy level. It happens to be topological for Ari
   (all zeros); six shipped rigs (Buster, Cora, Dagen, Granite, Kaien, Spry) have 6–10
   child-before-parent inversions under that sort. Fix: topological order by `parentIndex`.
   While there: `boneIndex` is an opaque stable handle, not an array position — Ari skips 3
   and 10, and six rigs use signed 32-bit template ids, so never index arrays by bone id.

With those three fixed, the renderer reproduces the game's own baked frames instead of
being calibrated against them. That is the M0 exit criterion.

## 3. Module plan

```
packages/core
  document/      zod schema, tolerant reader, sanitiser, %.17g lexeme-preserving writer
  rig/           bind chain (no tip), pivot contract, per-bone pose model, sampling
  depth/         channel model (z, depthOffset, per-pixel), side selection, sort key
  anim/          per-track keys, easing, bake-to-frames, snapshot merge
  atlas/         both index formats, y-origin, naming, 512 repack, index writer
  draw/          per-frame draw list (quads, depth, pivot), used by app and tools
  actions/       action node model, typed params, variables (read/write first)
packages/app
  viewport/      2D front / 3D orbit cameras, depth-sorted quads, bone gizmos
  dopesheet/     per-bone rows, movable keys, marquee, snapping
  curves/        bezier + easing presets per segment
  inspector/     bone, layer, config, hitbox, projectile, canvas panels
  paintings/     per-layer paint surface at 512, depth painting, selection
  timeline/      timelines, rows, tween controls, clipboard
packages/cli
  bake, validate, round-trip-diff, atlas-repack
```

## 4. Milestones

**M0, correct render.** Remove the three defects, implement the pivot contract and the
depth sort key, render every animation at every frame headlessly, and diff the silhouette
against the shipped `Baked_Animation_*` entries for all 16 characters. Exit: mean IoU
above a chosen threshold on all frames, no per-character calibration.

**M1, own the document.** Typed schema, sanitiser, lexeme-preserving writer, and a
golden round-trip test: import and re-export all 16 characters with zero byte differences.
Exit: `npm test` green on the fixpoint.

**M2, per-bone keys, movable keys, curves.** New document model with per-track keys and
easing; export merges tracks to per-frame snapshots and collapses unchanged frames;
curves bake to integer frames at the project rate. Exit: imported-and-exported animation
visually identical to the original when no curve is added, and a curve edit survives a
bake.

**M3, write back to the game.** Emit a full character folder (document, atlases, binary
index with the 48-byte chunk header and bottom-origin `y`, preview, icon, sounds,
projectiles). Exit: the game loads and plays it. This is the only real compatibility test
and needs the user to launch the game.

**M4, depth authoring.** Per-pixel depth painting with outline retention and distance-to-edge
falloff, front/back copy, undoable (unlike the shipped tool), plus per-bone `z` and
`depthOffset` handles and `maxDepth` ranges. Exit: painted depth round-trips and sorts
correctly in the 3D view.

**M5, content tools.** Sprite painting at 512 with selection transforms, spritesheet
import, atlas repack, hitbox/grab editing, projectile editor, action script editor.

**M6, optional gameplay preview.** Only after the interpreter's evaluation order is
recovered; until then actions are display-and-edit only.

## 5. The four requested improvements, concretely

1. **Movable keyframes.** Store keys as `{trackId, frame, value, easing}`. Moving a key
   changes `frame`. Export groups by frame, sorts, writes the three parallel arrays, and
   remaps `timelineId` only if the timeline itself moved. Collapse rule: drop a frame whose
   merged snapshot equals the previous frame's and whose tween flags are default.
2. **Per-bone tracks.** One track per bone per channel (`x, y, z, rotation, tilt, spin,
   scaleX/Y/Z, depthOffset`), plus layer-config tracks. On export, sample each track at
   every union frame; frames where a bone has no key inherit the last sampled value, which
   reproduces the shipped snapshot semantics exactly.
3. **Curves.** Per-segment cubic bezier on scalar channels and slerp-with-easing on
   rotations, evaluated at the project frame rate (20/40/60, default 40). Export quantises
   to integers and records `tweenStepSize` where a segment is stepped. Nothing in the file
   format needs to change.
4. **Canvas above 256.** Author at 512: layer textures 512², atlas cells 512², index
   records 512², all px-stored quantities doubled (`depthOffset`, `maxDepth*`, canvas
   offsets). Export downsamples to 256² for in-game use unless a 512 test character loads
   in the game, which is an open experiment the user must run.

## 6. Test strategy

- **Golden round-trip** over all 16 characters plus the templates: byte-identical output,
  with a documented normalisation set for the known defects.
- **Pivot contract** as a unit test: for every layer config, `bboxPivot ≈ boneBind` within
  1 px.
- **Bake diff**: silhouette IoU of our render against `Baked_Animation_*` per frame.
- **Depth invariants**: front/back maps share support; `maxDepth = 0` yields zero depth;
  sort order is stable and total.
- **Export validity**: reload our own output through the tolerant reader and re-bake.

## 7. Still open

- The exact per-pixel depth sign/axis and how `depthOffset` folds in; needs a render
  comparison against baked frames with known depth edits.
- Whether the runtime enforces the 256 cell size; needs a 512 test character in the game.
- The action interpreter's evaluation order (`If2`/`ElseIf`/`Else`, `GoToAndPlay`, input
  detection windows).
- Whether the exported grab locator scale can be derived from the document or must be
  calibrated per character.
- `HITBOX_POSITION_CONVERSION`'s exact constant (measured 22.6–41.6 px/unit, per character).
