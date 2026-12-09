import { readFileSync, writeFileSync } from 'node:fs';

const path = 'packages/app/src/viewport/Stage.tsx';
let t = readFileSync(path, 'utf8');
t = t.replace("import type { FrameDraw } from '@smack/core';", "import type { FrameDraw, TextureIndex } from '@smack/core';");
t = t.replace('  atlases: Texture[];\n  mode: StageMode;', '  atlases: Texture[];\n  index?: TextureIndex;\n  mode: StageMode;');
t = t.replace(
  'rebuildSprites(state, props.draw, props.atlases, props.showDepthDebug ?? false);',
  "rebuildSprites(state, props.draw, props.atlases, props.showDepthDebug ?? false, {\n      extrude: props.mode === '3d',\n      index: props.index,\n      side: 0,\n    });",
);
t = t.replace(
  '}, [props.draw, props.atlases, props.showDepthDebug, props.showBones, props.selectedBone]);',
  '}, [props.draw, props.atlases, props.showDepthDebug, props.showBones, props.selectedBone, props.mode, props.index]);',
);
writeFileSync(path, t);
console.log('patched Stage.tsx');
