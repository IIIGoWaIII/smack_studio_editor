# Implementation plan: from evidence to app

Scope: turn `docs/features/*` and `docs/04-rebuild-plan.md` into the editor. The existing app
is a read-only viewer with calibration sliders; almost everything is new.

## File ownership (no agent touches another's files)

| Phase | Owner | Files | Deliverable |
| --- | --- | --- | --- |
| 1 | foundation agent | `packages/core/src/scene.ts`, `depth.ts`, `document.ts`, `export.ts`, `rig.ts` (additive), `index.ts`, `packages/core/test/**` | correct draw list, depth model, per-bone document model, word-for-word export, tests |
| 2a | editor agent | `packages/app/src/editor/**` | zustand store, undo/redo, clipboard, `<Dopesheet/>`, `<Timeline/>` |
| 2b | viewport agent | `packages/app/src/viewport/**` | `<Stage/>`: 2D front view and 3D orbit cameras, depth-sorted quads, bone gizmos, hitbox overlays |
| 2c | curves agent | `packages/app/src/curves/**` | `<CurveEditor/>` bound to editor store tracks |
| 2d | paint agent | `packages/app/src/paint/**` | `<DepthPaint/>` and `<SpritePaint/>` (brush, fill, erase, eyedropper, selection) |
| 2e | io agent | `packages/app/src/io/**`, `packages/cli/**` | import/export UI, 512 repack, index writer, bake |
| 3 | orchestrator | `packages/app/src/App.tsx`, `main.tsx`, `styles.css`, `package.json`, `vite.config.ts` | wiring, layout, build |

Rules for every agent: TypeScript strict, no new runtime dependencies beyond what is already in
`package.json` (react, three, zustand when added by the orchestrator), no edits outside owned
files, run `npm run typecheck` before reporting, keep components self-contained and export them
from an `index.ts` barrel in the owned folder.

## Frozen interfaces

### Draw list (phase 1 output, consumed by viewport)

```ts
export interface SpriteDraw {
  layerId: string; layerName: string;
  texture: TextureEntry; atlasIndex: number;
  centerX: number; centerY: number; depth: number;   // world units
  width: number; height: number;                     // world units of the whole cell
  quat: Quat;                                        // in-plane rotation
  pivotX: number; pivotY: number;                    // cell pixels, origin top-left
  side: 0 | 1; configIndex: number;
}
export interface FrameDraw {
  frame: number; bones: WorldBone[]; bindBones: WorldBone[];
  sprites: SpriteDraw[]; skipped: string[];
}
```

`buildFrameDraw(project, index, anim, frame, opts)` where opts keeps `side`, `kind`,
`canvasSize` (default 26), `restPose`, and a `measure(atlasIndex, rect)` callback used to read
the albedo bbox for the pivot. No `parentTip`, no `canvasCenter`: the canvas is centred on the
character origin and `canvasSize` is 26 rig units per 256 px.

### Editor store (phase 2a output, consumed by 2b/2c/2d/2e)

```ts
export interface EditorState {
  project: CharacterProject; index: TextureIndex;
  animIndex: number; frame: number;
  selectedKeys: KeyRef[]; playhead: boolean;
  setFrame(f: number): void;
  setAnimation(i: number): void;
  moveKeys(refs: KeyRef[], delta: number): void;   // frames
  deleteKeys(refs: KeyRef[]): void;
  duplicateKeys(refs: KeyRef[], offset: number): void;
  setEasing(ref: KeyRef, easing: Easing): void;
  setValue(ref: KeyRef, channel: Channel, value: number): void;
  undo(): void; redo(): void; canUndo: boolean; canRedo: boolean;
  dirty: boolean;
}
export interface KeyRef { timelineId: number; boneIndex?: number; frame: number; }
```

`packages/app/src/editor/store.ts` exports `useEditor`. Every other UI folder imports only
this and `@smack/core`.

## Phase order

1. Foundation (blocking).
2. 2a–2e in parallel once the foundation is green.
3. Orchestrator wires panes into `App.tsx`, runs typecheck, tests, load test, and a visual check.

## Status after implementation

Done: foundation (phase 1), viewport (2b), io (2e), and the editor store/dopesheet/inspector
(2a), curves (2c) and paint (2d) were completed by the orchestrator after the subagent quota
ran out. `npm run typecheck`, `npm test` (15) and `npm run test:load` (16/16) pass, and
`npm run build` succeeds. `npm run dev` serves the editor at http://localhost:5273.

Remaining gaps are listed in the README Status section: painted pixels are session buffers
that the export panel does not yet push into the atlas, and the 512 canvas has not been
confirmed in-game.
