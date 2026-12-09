# Smack Studio editor, rewrite

An editor for the character format used by Smack Studio, built to fix four things in the
shipped in-game editor:

1. Keyframes can be moved.
2. Every bone gets its own keyframe track.
3. Speed and position curves exist.
4. The sprite canvas can go past 256x256.

The shipped game is UE4, the character data is JSON, and the atlas index ships alongside it.
Start with `docs/03-editor-feature-inventory.md`: it is the master map of every feature the
shipped editor has, and it links to one document per feature area in `docs/features/`.
`docs/04-rebuild-plan.md` turns that into milestones and code changes,
`docs/05-improvements-spec.md` states acceptance criteria for the four improvements,
`docs/06-binary-evidence.md` records the binary pass (Ghidra inventory, string xrefs and
targeted disassembly), and `docs/01-smack-studio-editor-analysis.md` +
`docs/02-tech-stack-decision.md` hold the earlier format survey and the stack reasoning.

## Layout

```
packages/core   format types, texture index parsing, rig sampling, frame draw list,
                depth model, per-bone document model, lexeme-preserving export
packages/app    React + Vite + Three.js editor
  src/viewport  2D front view / 3D orbit of the grid room
  src/editor    zustand store, per-bone dopesheet, inspector
  src/curves    curve view and easing presets
  src/paint     depth and albedo painting
  src/io        atlas writer/repack, bake, folder writer, export panel
packages/cli    headless validate / roundtrip / bake / repack / verify-index
tools           headless renderer and probes
docs            analysis, per-feature reverse-engineering, decisions
docs/features   one document per feature area of the shipped editor
Ari-character_ref   a copy of an installed character, used as a dev fixture
```

## Running

```powershell
npm install
npm run dev          # http://localhost:5273
npm run typecheck
npm run test:load    # every installed character must load
```

The dev server reads characters straight out of the installed game. Point it somewhere else with
`SMACK_CHARACTERS_DIR`:

```powershell
$env:SMACK_CHARACTERS_DIR = "D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters"
```

## Loading test

`npm run test:load` parses every installed character, builds a frame, and writes a contact sheet.
It exits non-zero if any character fails, so "every character loads" is a check, not a claim.

```powershell
npm run test:load -- "D:/.../Data/Characters" --pose rest out.png
```

`--pose rest` draws the bind pose, which is the pose the artwork was drawn in and what the game's
editor shows by default. `--pose idle` draws Idle frame 0.

## Headless render

Useful for checking rig maths without a browser:

```powershell
npx tsx tools/render-frame.ts "D:/.../Data/Characters/Ari" Idle 0 out.png
```

`tools/stack-probe.ts` draws every rig layer canvas on one rect, which is how the sprite binding
model was confirmed.

`tools/compare-3d-look.mjs` is the 3D look check: it captures the editor at given orbit angles, crops
both it and a shipped-editor capture to the character, writes a side-by-side sheet and prints each
silhouette's width/height. The shipped 3D view keeps layers as fixed cards, so its silhouette should
fall by cos(yaw) — that ratio is the acceptance number.

```powershell
node tools/compare-3d-look.mjs shipped-0.png 0 shipped-40.png 40 shipped-64.png 64 docs/img/compare-3d-look.png
```

## The editor

`npm run dev` opens the editor at http://localhost:5273. It has:

- **Viewport** (`packages/app/src/viewport`) - 2D front view and a free 3D orbit of the same
  grid room. 2D is a fixed framing (Blender's numpad 1): always centred on the character, no
  pan. Per-layer quads are placed by the measured pivot contract (a layer pivot is its bone bind
  position, 26 rig units per 256 px, no parent-tip offset), sorted by the depth key, with bone
  gizmos and a depth-debug colour mode.
- **Dopesheet** (`packages/app/src/editor`) - one row per bone, keys are (bone, frame), drag
  to move, double-click to insert, duplicate/delete, per-key easing, undo/redo. This is the
  per-bone track model from `docs/features/06-timeline-keyframes.md`.
- **Curves** (`packages/app/src/curves`) - all scalar channels of the selected bone with keys,
  plus linear/step/hold/ease presets that the exporter bakes to integer frames.
- **Paint** (`packages/app/src/paint`) - per-layer pixel painting. Target `depth` or `albedo`,
  front/back side, config, brush with size/opacity/falloff, erase, fill, eyedropper,
  reset and a session undo.
- **Export** (`packages/app/src/io`) - canvas size 256/512, bake every animation, character
  folder writer (character.txt, atlases, binary index, preview, icon) and validation. The CLI
  in `packages/cli` does the same headlessly: `validate`, `roundtrip`, `bake`, `repack`,
  `verify-index`.

`packages/core` holds the corrected renderer (`scene.ts`), the depth model (`depth.ts`), the
per-bone document model with move/insert/duplicate and collapse-on-merge (`document.ts`), and
a lexeme-preserving writer (`export.ts`) that round-trips the shipped files byte-for-byte.

## Tests

```powershell
npm test           # pivot contract, depth model, document move/collapse, byte-identical round-trip
npm run typecheck
npm run test:load  # all 16 installed characters must build and draw
```

## Status

The renderer is corrected: the bind pose matches the artwork, every layer pivots on its bone,
and the pivot contract is pinned by a test at 0.46 px mean error. The document model supports
per-bone keys and movable keys, curves bake on export, and an untouched character re-exports
byte-identically. The export path writes a full character folder with both atlas index forms.

Open: depth painting edits are session buffers - the atlas writer accepts them but the IO
panel does not yet push painted pixels into the saved atlas. The 512 canvas path is
implemented and validated locally but not yet confirmed in the game.
