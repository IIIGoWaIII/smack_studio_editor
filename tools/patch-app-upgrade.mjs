import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/sprites.ts';
let t = readFileSync(p, 'utf8');

if (!t.includes('function upgradeSprite')) {
  t = t.replace(
    'export function rebuildSprites(',
    `/** Replace a plain-cell sprite with the _scaledUp_ cell on its own quad: same art, higher
 *  source resolution. Quad size scales by plainBBox/upBBox, the pivot comes from the up-cell
 *  bbox, and the quad is positioned so that pivot still lands on the bone. */
function upgradeSprite(
  sprite: SpriteLike,
  index: TextureIndex | undefined,
  atlases: THREE.Texture[],
): SpriteLike {
  if (!index) return sprite;
  const upEntry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', sprite.side));
  if (!upEntry) return sprite;
  const plainBox = alphaBox(atlases, sprite.texture);
  const upBox = alphaBox(atlases, upEntry);
  if (!plainBox || !upBox) return sprite;
  const fx = plainBox.w / upBox.w;
  const fy = plainBox.h / upBox.h;
  const quadW = sprite.width * fx;
  const quadH = sprite.height * fy;
  const upPivotX = upBox.x0 + ((sprite.pivotX - plainBox.x0) / plainBox.w) * upBox.w;
  const upPivotY = upBox.y0 + ((sprite.pivotY - plainBox.y0) / plainBox.h) * upBox.h;
  const pivotLocal = new THREE.Vector3(
    (upPivotX - 128) * (quadW / 256),
    (128 - upPivotY) * (quadH / 256),
    0,
  );
  const plainPivot = new THREE.Vector3(
    ((sprite.pivotX - 128) / 256) * sprite.width,
    ((128 - sprite.pivotY) / 256) * sprite.height,
    0,
  );
  const q = new THREE.Quaternion(sprite.quat.x, sprite.quat.y, sprite.quat.z, sprite.quat.w);
  const bone = plainPivot.clone().applyQuaternion(q).add(new THREE.Vector3(sprite.centerX, sprite.centerY, 0));
  const upRot = pivotLocal.clone().applyQuaternion(q);
  return {
    ...sprite,
    texture: upEntry,
    atlasIndex: upEntry.atlasIndex,
    width: quadW,
    height: quadH,
    pivotX: upPivotX,
    pivotY: upPivotY,
    centerX: bone.x - upRot.x,
    centerY: bone.y - upRot.y,
  };
}

export function rebuildSprites(`,
  );
}

// iterate the upgraded sprites
t = t.replace('  for (const sprite of draw?.sprites ?? []) {', '  const upgraded = (draw?.sprites ?? []).map((s) => upgradeSprite(s, options.index, atlases));\n  for (const sprite of upgraded) {');
t = t.replace('  const wanted = new Set((draw?.sprites ?? []).map((s) => s.layerId));', '  const wanted = new Set((draw?.sprites ?? []).map((s) => s.layerId));\n  void wanted;');

writeFileSync(p, t);
console.log('upgrade in app:', t.includes('function upgradeSprite'));

// 512 target so the up-cell art can actually resolve
const s = 'packages/app/src/viewport/stageCore.ts';
let u = readFileSync(s, 'utf8');
u = u.replace('const PIXEL_SIZE = 256;', 'const PIXEL_SIZE = 512;');
u = u.replace('texel: { value: new THREE.Vector2(1 / PIXEL_SIZE, 1 / PIXEL_SIZE) },', 'texel: { value: new THREE.Vector2(1 / PIXEL_SIZE, 1 / PIXEL_SIZE) },');
writeFileSync(s, u);
console.log('pixel size 512:', u.includes('PIXEL_SIZE = 512'));
