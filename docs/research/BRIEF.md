# Shared brief: why our character drawing is not 1:1 with Smack Studio

Read this first. Everything here is measured from the shipped game data or from our repo, and it is
the common ground for every panellist. Do not re-derive it; spend your time on what is *missing*.

## The goal

`D:\Webapps\smack_studio_editor` is a reimplementation of the Smack Studio character editor. The
renderer currently produces a character that is recognisably the same art but **not pixel-identical**
to the shipped editor, and the 2.5D/3D views visibly tear the art up (horizontal banding inside a
layer, limbs/head offset, silhouette not reading as one solid volume). We need to find the remaining
**parsing / data-model / math gaps**, ranked by how much of that mismatch each one explains.

## Ground truth available on this machine

- Shipped characters: `D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters`
  (17 characters: Antagon, Ari, Buster, Cora, Dagen, Eben & Flo, Fintail, Galvan, Granite, Kaien,
  Katsuro, Lotus, Lucille, Nimbi, Spry, Tate).
- Each folder: `character.txt` (~11 MB JSON for Ari), `atlas0.png`, `atlas1.png`,
  `texturesDataBinary.txt` (binary texture index), `Spritesheets/*.png` (packed source sheets),
  `preview.png`, `stockIcon.png`.
- The game's own baked frames exist as textures in the atlases named `Baked_Animation_<anim>_<frame>`.
  These are the best available pixel ground truth: they are the game rendering the character itself.
- Our repo: `packages/core` (parse + draw list + export), `packages/app/src/viewport`
  (`stageCore.ts` ~66 kB Three.js scene, `sprites.ts` 23 kB layer→quad/relief builder),
  `packages/app/src/io` (atlas index, bake, character folder writer).
- Prior evidence lives in `docs/08-viewport-look.md`, `docs/features/02-depth-3d-pipeline.md`,
  `docs/features/04-sprite-atlas.md`, `docs/features/11-character-document.md`,
  `docs/features/12-import-export-baking.md`. Read the parts relevant to your lens.

## What the pipeline already does (verified, do not redo)

- Rig is authored screen-space: X right, Y up, Z towards viewer. Bones are a `parentIndex` tree;
  `bone.depth` is a front/back value, **not** a hierarchy level.
- Layers are `animationRigLayers[]`, authored front-to-back, so paint order is the list reversed.
  `z` and `depthOffset` do not take part in 2D order at all.
- A layer's quad is its cell drawn at the bone's bind position; pivot is the **bone bind position**,
  26 rig units per 256 px, no parent-tip offset (pivot contract test pins 0.46 px mean error).
- Pivot fractions (`frontSideBoneCenterOfRotationFractionX/Y`) are accepted as authored, including
  values outside [0,1] (Tate tail 1.045, Lucille thigh 1.636, Dagen hand -0.111). Only sentinels
  (117/127/182) are treated as centred.
- Depth maps are 256×256 grayscale RGBA cells in `atlas0/atlas1`, brightness 0..255 → per-pixel
  displacement `value/255 * maxDepthFront|Back` in canvas units, ×26/256 to rig units. They are
  authored on the `_scaledUp_` framing and must be UV-remapped through the plain↔scaledUp bboxes.
- `depthOffset` is converted at 0.01 rig units/unit; `bone.z` is rig units directly.
- The 2D composite is a flat painter-order stack; the 2.5D/3D views build a front and a back
  displaced shell per layer (`RELIEF_GRID = 128`, `RELIEF_MAX_UNITS = 1.0`) and currently use
  `depthTest: false` / `depthWrite: false` with painter order, i.e. **no real depth buffer**.
- Export round-trips `character.txt` byte-identically, so the parser is not losing text structure.

## Known gaps already documented (from `docs/08-viewport-look.md`)

1. Per-frame config selection was ignored; `configurationList[0]` always drawn. `layerFrameDatas`
   selects configs per frame via `LAYERCONFIGSTATE_SelectedConfig` / `_NearestConfig` (98.2% of
   layer frames). A fix landed in `a33f240` but `NearestConfig` semantics are still unresolved.
2. `globalCanvasScale` / `globalCanvasOffsetX/Y/Z` and per-keyframe overrides are not applied
   (only Spry's `Side B` uses non-identity values).
3. Back-side pivots (`backSideBoneCenterOfRotationFraction*`) are ignored — different in 35/376
   configs, affects side 1 only.
4. Out-of-plane pose rotation is deliberately flattened to its projected 2D angle. Costs ~10 px of
   wing placement on Lotus.
5. `maxDepth` units and the sign of the depth axis are still not proven against the game.
6. 2.5D/3D relief defaults to 0 in the UI; the shipped `maxDepth` reaches 2.3 rig units on an
   8.9-unit character, and the shipped captures show no obvious puff, so the physical scale is
   unconfirmed.

## Hard facts worth knowing before you argue

- Ari's `hip` bind: 2.209 / 32.121 / 0, rotation 78.458, tilt 95.156, spin -0. Head `depthOffset`
  is -96.30, which at 0.01 units puts the head 0.96 rig units from its neighbour; at the 55° yaw
  limit that is ~4.3 art px of slide — the "head detaches in 3D" complaint.
- The cast is authored with different conventions: Granite spans bone z -3.80..+4.06 with
  `depthOffset` identically 0; Lotus hips -2.13; Spry "Blaster" config 0 is "Invisible".
- `boneWeight_` cells are a 0/255 blue-channel mask (one bone per layer in 287/287 configs).
- `scaleZ`/`applyScaleToChildren` are present in the schema but effectively unused by the cast
  (9,015/471,866 ≠ 1; 0 true).
- The depth maps' front channel ramps from the silhouette edge inward (slope 5.28..10.94/px,
  r 0.55..0.96), the back channel is mostly flat — i.e. the shipped relief is an edge-rounding
  puff, not an arbitrary height field.
- Shipped depth-visualisation captures (grey/white renders with bone gizmos) show a **smooth,
  continuous, single-volume puff per layer**, not banded slices.

## What I want from you

Do not patch code. Produce an evidence-backed analysis. For every claim give the file:line, the
tool, or the number that supports it. Read the actual shipped JSON for at least two characters
(Ari plus one structurally different, e.g. Granite or Lotus) before concluding.

Output format, hard limit ~60 lines:

```
## Verdict (one paragraph: the single biggest reason the drawing is not 1:1)
## What we already parse correctly (short, only where it constrains your lens)
## Gaps, ranked by pixels-explained
1. <gap> — evidence: <file:line / number> — fix: <concrete change> — verify: <reproducible check>
2. ...
## Things you ruled out (with the evidence that ruled them out)
## Open question you could not settle without the game running
```

Write the same text into `docs/research/<your-lens>.md`. Be specific about field names. Prefer
numbers over adjectives. If a documented claim above looks wrong, say so and show why.
