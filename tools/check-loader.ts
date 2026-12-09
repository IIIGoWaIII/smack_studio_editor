// End-to-end check of the app's data path against a running dev server: resolve the
// source, then for every character fetch character.txt, the atlas index and the atlas
// pages, and build a frame. This is what the browser does, minus the canvas.
import { buildFrameDraw, toTopLeftOrigin } from '../packages/core/src/index';
import { loadCharacter, resolveCharacterSource } from '../packages/app/src/loader';

const ORIGIN = process.argv[2] ?? 'http://localhost:5273';
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' && input.startsWith('/') ? ORIGIN + input : input;
  return realFetch(url as RequestInfo, init);
}) as typeof fetch;

// The loader builds THREE textures from bitmaps; in Node there is no createImageBitmap,
// so stub it with the decoded size the loader only needs for the atlas height.
const sizes = new Map<string, { width: number; height: number }>();
globalThis.createImageBitmap = (async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  sizes.set(`${width}x${height}`, { width, height });
  return { width, height, close() {} } as unknown as ImageBitmap;
}) as typeof createImageBitmap;

const source = await resolveCharacterSource();
console.log(`source: ${source.describe}, ${source.characters.length} characters`);

let failed = 0;
for (const name of source.characters) {
  try {
    const loaded = await loadCharacter(source, name);
    const anim = loaded.project.animations.find((a) => a.name === 'Idle') ?? loaded.project.animations[0];
    if (!anim) throw new Error('no animations');
    const draw = buildFrameDraw(loaded.project, loaded.index, anim, 0, {
      canvasSize: 24.8,
      canvasCenterX: 0.63,
      canvasCenterY: 1.44,
      parentTip: true,
      extraRotationDeg: 0,
      depthScale: 0.1,
      side: 0,
      kind: 'albedo',
      tween: true,
      restPose: true,
    });
    if (!draw || !draw.sprites.length) throw new Error('no sprites resolved');
    console.log(
      `ok  ${name.padEnd(22)} ${String(loaded.index.entries.length).padStart(5)} textures, ` +
        `${loaded.project.animations.length} animations, ${draw.sprites.length} sprites, ` +
        `${draw.skipped.length} skipped, ${loaded.atlases.length} atlas pages`,
    );
  } catch (err) {
    failed++;
    console.log(`ERR ${name.padEnd(22)} ${(err as Error).message}`);
  }
}

console.log(failed ? `${failed} failed` : 'all characters loaded');
process.exit(failed ? 1 : 0);
