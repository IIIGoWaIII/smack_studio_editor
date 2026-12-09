import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/stageCore.ts';
let t = readFileSync(p, 'utf8');
const marker = '    render: () => {\n      syncCamera(state);';
if (!t.includes('nort')) {
  t = t.replace(
    marker,
    `    render: () => {
      syncCamera(state);
      // debug: ?nort=1 renders the scene straight to the canvas, bypassing the 512 target
      if (typeof location !== 'undefined' && location.search.includes('nort')) {
        state.renderer.setRenderTarget(null);
        state.renderer.setClearColor(BG, 1);
        state.renderer.clear(true, true, true);
        state.renderer.render(scene, activeCamera(state));
        return;
      }`,
  );
  writeFileSync(p, t);
  console.log('nort flag added');
} else console.log('already');
