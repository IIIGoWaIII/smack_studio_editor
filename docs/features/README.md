# Feature documents

One document per feature area of the shipped Smack Studio character editor, produced
by the reverse-engineering pass described in `../03-editor-feature-inventory.md`.
Every document answers the same three questions: what the shipped editor has, what the
data model stores, and what our rebuilt editor must implement.

| Doc | Area | The part that matters most |
| --- | --- | --- |
| [01](01-editor-shell-camera.md) | Editor shell and camera | 2D / 2.5D / 3D camera modes, panes, grid, settings |
| [02](02-depth-3d-pipeline.md) | Depth and the 2.5D/3D pipeline | per-pixel depth maps, `z` vs `depthOffset`, depth painting, sorting |
| [03](03-rig-authoring.md) | Rig authoring | bones, bind/preview poses, layer pivots and bind matrices |
| [04](04-sprite-atlas.md) | Sprite layers and atlas | index formats, naming, 256 cell cap, 512 path |
| [05](05-sprite-painting.md) | Sprite painting | brush, erase, fill, eyedropper, selection transforms |
| [06](06-timeline-keyframes.md) | Timeline and keyframes | parallel arrays, tween, no move, no per-bone keys |
| [07](07-animation-playback.md) | Animation set and playback | 60 animations, 8 groups, frame rate, preview |
| [08](08-hitboxes.md) | Hitboxes and hurtboxes | hurt / attack / trigger / grab, knockback params |
| [09](09-action-scripting.md) | Action scripting | 61 action types, typed params, variables, event hooks |
| [10](10-projectiles.md) | Projectiles | projectile folder, properties, state, action hooks |
| [11](11-character-document.md) | Character document | top-level schema, physics, variables, sanitiser |
| [12](12-import-export-baking.md) | Import, export, baking | bake to sprites, sheet export, loadable folder |
| [13](13-undo-clipboard.md) | Undo and clipboard | 21 typed undo stacks, clipboard payload, coverage |
| [14](14-canvas-settings.md) | Canvas settings | global, per-timeline and per-keyframe canvas overrides |

`ui-labels.txt` holds the editor's menu and button labels extracted from the binary's
reflection table (`node tools/extract-ui-labels.mjs`). It is the closest thing to a
screenshot of the shipped UI and is cited throughout.

## The four requested improvements, mapped

1. **Movable keyframes** — `06-timeline-keyframes.md` proves the format keys a keyframe
   by frame number in a parallel array and that the shipped editor has no move operation.
2. **Per-bone keyframes** — `06-timeline-keyframes.md` and `03-rig-authoring.md` show a
   keyframe is a full-rig snapshot, and specify the per-bone model and export merge.
3. **Speed and position curves** — `06-timeline-keyframes.md` proves only linear/step
   tween plus a non-serialized smoothing control exist, and defines the curve model plus
   the bake-to-frames export.
4. **Canvas above 256** — `04-sprite-atlas.md` and `14-canvas-settings.md` establish
   where 256 comes from and the 512 authoring path.
