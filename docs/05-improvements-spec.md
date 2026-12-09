# The editor we need: acceptance criteria

The shipped editor's feature set is documented in `features/`. This file states what our
editor must do that the shipped one does not, with criteria that can be checked. The
evidence for each constraint lives in the linked feature document.

## Requirement 1: movable keyframes

**Gap.** A key is a frame number in a parallel array and the shipped editor has no move
operation at all (zero hits for `MoveKey*`, `InsertKeyframe*`, `MoveSelected*`,
`features/06-timeline-keyframes.md`).

Acceptance:

- Drag one key or a marquee of keys to a new frame; the playhead does not move.
- Moving onto an occupied frame offers overwrite, ripple (shift the rest of the row) or
  cancel, and the choice is remembered for the session.
- Snapping to whole frames is always on; optional snapping to the keyframe grid and to
  neighbour keys is a toggle.
- Undo and redo restore the exact prior frames and values in one step.
- Export re-emits the three arrays sorted, with `timelineId` remapped only if the row
  identity changed, and `frame` kept inside `0..numFrames-1`.

## Requirement 2: per-bone keyframes

**Gap.** One rig keyframe is a full-rig snapshot: 471,866 transforms over 14,157 keys,
6 to 30 bones per key (`features/06-timeline-keyframes.md`). Reusing one arm pose means
copying the whole key.

Acceptance:

- The dopesheet shows one row per bone per channel, plus layer-config and canvas rows.
- Setting a key on one bone writes only that bone's track; other bones keep their sampled
  values and produce no new keys.
- Copying a pose from one bone and pasting onto another remaps `parentBoneIndex` and
  leaves unrelated bones untouched.
- Export merges tracks to per-frame snapshots, writes every bone in ascending
  `boneIndex`, and collapses a frame when every bone, layer and canvas value equals the
  previous frame within the documented epsilon (`1e-5` scalar, `1e-6` per quat component).
- Round-trip of an unedited character stays byte-identical (`features/11`).

## Requirement 3: speed and position curves

**Gap.** Only `tweenDisabled`, `tweenEnabled` and `tweenStepSize` are serialized, all
linear or stepped; a smoothing setter exists but no smoothing value is stored
(`features/06-timeline-keyframes.md`).

Acceptance:

- Per-segment easing on every scalar channel, with presets (linear, ease in/out, ease
  in-out, hold, step) and a bezier editor with draggable handles and numeric entry.
- Rotation channels use slerp with the same easing, never euler interpolation.
- The viewport previews the curve at the project frame rate without baking.
- Export quantises to integer frames at the project rate (20/40/60, default 40). The
  baked result must match the preview at every integer frame within 1e-4 in rig units.
- A stepped segment emits `tweenStepSize` so the game steps the same way.
- The curve is stored in our document only; nothing new is promised in `character.txt`.

## Requirement 4: canvas above 256

**Gap.** Layer canvases and atlas cells are 256 px. The only literal 256 limit in the
binary counts sprites per animation, so 512 is a pipeline convention, not a proven engine
cap (`features/04-sprite-atlas.md`, `features/14-canvas-settings.md`).

Acceptance:

- A project-level canvas size of 256, 512 or 1024; the default for new work is 512.
- Why this matters beyond resolution: the shipped `_scaledUp_` surface is the same art
  re-rendered at 2x–32x and then **clipped to a 256 window**, top-left anchored in 55 of 59
  configurations (`features/04-sprite-atlas.md`). Painting zoomed in therefore loses
  off-window pixels. At 512 that clipping shrinks by 4x in area; the long-term fix is to
  decouple the paint surface from the atlas cell.
- Everything stored in canvas pixels scales with it: atlas cell, layer textures
  (albedo, scaledUp, depth, boneWeight), `depthOffset`, `maxDepthFront/Back`, canvas
  offsets.
- The viewport renders at the project size with correct depth sorting.
- Export downsamples to 256 for a stock game install by default, with a "512 experimental"
  mode that writes true 512 cells, plus a written warning that it is unverified in-game.
- Switching size does not resample already-painted pixels destructively; a 512 project can
  export 256 at any time.

## Requirement 5: depth parity and then better

**Gap.** The shipped tool paints per-side depth with a falloff brush and outline retention,
but depth edits are outside undo, and there is no visualisation of the depth field
(`features/02-depth-3d-pipeline.md`).

Acceptance:

- Per-layer depth painting on front and back sides, brush size, opacity, falloff, and
  outline retention with a slope control; distance-to-edge is shown as a guide.
- Depth edits are undoable per gesture, unlike the shipped tool.
- Copy front to back and back to front; reset to a generated puff; import/export the map.
- The 3D viewport shows the authored depth as parallax, and a debug view colourises the depth
  field.
- Per-bone `z` and `depthOffset` handles with numeric entry, and `maxDepthFront/Back` per
  configuration, all keyable on their own tracks.
- Albedo, depth and bone weight are authored on **one** grid. The shipped files put depth and
  bone weight on the `_scaledUp_` framing while the geometry is on the plain framing
  (support IoU 0.948–0.979 vs 0.000–0.055, `features/02-depth-3d-pipeline.md`); our model
  must not reproduce that split, and the exporter must write whatever framing the game
  expects only after a render comparison.
- The depth sort is stable and total, and matches the game on the baked comparison set.

## Requirement 6: in-game compatibility

**Gap.** None of the above matters if the game will not load the result.

Acceptance:

- Export writes `character.txt` with the original lexeme formatting, all atlas pages used
  by the index, a regenerated binary index with the 48-byte chunk header and bottom-origin
  `y`, `preview.png`, `stockIcon.png`, `CustomSounds/` and `Projectiles/`.
- The exported folder loads in the shipped game and plays at least Idle, Walk, one attack
  and one projectile.
- Importing that exported folder again produces byte-identical output (fixpoint).

## Non-goals

- Executing action scripts in our viewport. Display, edit and serialize only, until the
  interpreter's evaluation order is recovered (`features/09-action-scripting.md`).
- Reproducing the shipped editor's UI layout or its undo stack; ours is a single ordered
  history (`features/13-undo-clipboard.md`).
