# Tech stack decision

## The workload, weighed

From `docs/01-smack-studio-editor-analysis.md` the work splits roughly like this. The percentages are
my estimate, not measurements.

| Area | Share | What it really is |
| --- | --- | --- |
| Editor UI | 40% | Dopesheet with per-bone rows, draggable keys, multi-select, snapping, curve editor, property panels, rig gizmos, hitbox drawing, sprite painting, undo |
| Rig math | 20% | Bone hierarchy, quaternion + euler (rotation/tilt/spin), per-bone z/depth, layer configs with pivot fractions, canvas transforms |
| Game format bridge | 15% | JSON schema, the nine parallel-array keyframe dicts, 48 action types, unknown-field preservation, float precision, per-bone to per-frame merge |
| Rendering | 15% | Sprite atlas sampling, outline, effect/glow layers, 2D/2.5D/3D cameras, depth sorting |
| Baking and export | 10% | Curves to frames, rig to sprites, atlas packing, writing a valid character folder |

The UI dominates. The renderer is modest: a few hundred textured quads with one custom shader per
effect mode. There is no physics and no large scene. So the deciding question is not "which engine
renders best", it is "which stack lets me build a dense animation tool UI fastest and keep it
maintainable for years".

## Candidate comparison

| | TypeScript + React + Three.js | Godot 4 (.NET) | Rust + egui/wgpu | Three.js in browser only |
| --- | --- | --- | --- | --- |
| Dense tool UI (dopesheet, curves, property grids) | Best available. Canvas for tracks, DOM for rows, mature input/IME/scroll handling | Workable but hand-rolled in Control nodes; weak text/virtualisation | Slowest to build, immediate mode fights dense inspectors | Same as column 1 |
| Rendering the 2.5D rig | Three.js handles it directly: per-bone quaternions, depth, custom sprite shader, render targets for baking | Strongest raw renderer, render targets and shaders built in | Fine, more boilerplate | Same as column 1 |
| 90 MB JSON import/export | Native, measured 140 ms parse for the largest shipped character | Fine, but you write the translator twice around Godot's own Animation model | Fast, serde is excellent | Native |
| Image and atlas work | `createImageBitmap`, canvas, sharp in CLI, maxrects packers | Built in | Good crates | Same as column 1 |
| Desktop file access to the game folder | Tauri 2 plugins, native dialogs, small binary | Built in | Built in | Needs File System Access API, Chromium only |
| Iteration speed while building the UI | Vite HMR, seconds | Editor restarts, slower | Slowest | Seconds |
| Reuse for a web preview or a shared browser version | Free, same code | None | None | Free |
| Compliant with "prefer established libraries" | React, Three.js, zod, zustand are all long-lived and heavily used | Godot is established but addons for this kind of timeline are not | egui is young for pro tools | Same as column 1 |

## Decision

TypeScript for the whole product, with a pure TS core package and Tauri as the desktop shell.

```
packages/core      schema (zod), import, export, rig math, interpolation, sampling, baking
packages/app       React + Vite + Three.js + zustand, the editor
packages/cli       Node entry point for batch work (re-bake, validate, diff two projects)
```

Concrete libraries: `react` + `vite` + `zustand` for state, `three` for the rig viewport, a canvas2d
dopesheet and curve editor (DOM rows for headers and virtualization, canvas for the tracks), `zod` for
the schema, `vitest` for tests, `tauri` 2 for a native window with filesystem and dialog access,
`sharp` and a maxrects packer in the CLI for atlas work.

Why this and not the alternatives:

- The 40% that decides the project is UI, and this is the strongest UI stack of the four by a wide
  margin. A dope sheet with 12 bone rows times 9 timeline types times 60 animations, inline rename,
  marquee select, drag with snapping, and a right-click menu is a few days of work here and a few
  weeks in egui.
- Godot's biggest real advantage is its per-track `Animation` resource with curves, which is exactly
  improvements 1 to 3. But we cannot use it as our document model, because the game's format is
  per-frame snapshots and we must translate either way. Once that translation exists, Godot's
  advantage shrinks to rendering, and rendering is only 15% of the job while its UI cost is higher.
  Godot is also a poor fit for text-heavy tooling: renaming a track, editing numbers in a grid, and
  fast list virtualisation are all easier in the DOM.
- Rust shines as a library, not as a UI toolkit. If the baker ever becomes a bottleneck (it will not,
  it is a few thousand quads), add a Rust module behind Tauri. Starting there buys nothing and costs
  months.
- Browser-only Three.js is a fine spike and a bad product: no filesystem, no native window, and the
  user's data lives inside a game install directory.

One thing worth saying plainly: three separate communities have built exactly this kind of tool as a
web app (Rive's editor, Spine's web player ecosystem, Figma-lineage tooling). The pattern is proven.

## Risks and how they get retired early

1. Importing existing characters may fail on details we cannot see statically: which atlas sub-image
   is the albedo, how layer configs select front versus back, how depth is composited. Retire in week
   one: load Ari, render frame 0, compare against the in-game screenshot. If it does not match, the
   unknown is narrow and visible rather than buried.
2. The 256 sprite cap may be enforced by the runtime. Retire by testing a hand-edited 512-cell
   character in the game. If the cap is real, our editor still exports 512 and downsamples, and we
   say so in the UI instead of promising something the game will not load.
3. Round-trip fidelity. The game writes sloppy floats (`1.8000000715255737`), uninitialised `spin`
   values around `7.006e+29`, and a dangling `Texture2D'/Engine/Transient...'` reference. Retire with
   golden tests: import and re-export all 16 shipped characters, deep-compare the JSON, and assert
   that only the fields we intend to change differ.
4. Per-bone keys to per-frame snapshots. Exporting one bone key as a full rig key inflates the game
   file. Retire by collapsing consecutive identical frames and measuring the shipped file for size.
5. The action interpreter. Do not promise it early. Phase one shows action scripts read-only, and
   runtime simulation comes after the animation pipeline is proven against the real game.

## Phases

M0, prove the loop: read `character.txt`, render Ari's rig with sprites at a chosen frame in Three.js,
scrub frames. No editing yet.

M1, own document model: per-bone tracks, movable keys, undo, import and export with golden tests over
all shipped characters.

M2, curves: bezier and easing presets per track segment, live preview, bake to integer frames at the
project frame rate on export.

M3, write back: emit a full character folder, launch the game, confirm it loads and plays. This is the
only real definition of done for compatibility.

M4, content tools: sprite painting and import, atlas repacking at 512, hitbox editing, action editor.

M5, optional gameplay preview: the action interpreter, once its semantics are recovered.

## What exists today

`packages/core` parses `character.txt` and both atlas index formats, samples rig keyframes with
linear tween, and builds a per-frame draw list. `packages/app` is a Vite + React + Three.js viewer
with character, animation and frame controls plus calibration sliders. `tools/render-frame.ts`
renders the same draw list headlessly to a PNG. Typecheck and production build pass.

The viewer is at M0 with one known defect: the sprite canvases are drawn at a calibrated placement
because the bind pose in the file does not match the pose the artwork was drawn in. See the addendum
in `01-smack-studio-editor-analysis.md`.
