import { readFileSync, writeFileSync } from 'node:fs';

const p = 'tools/render-frame.ts';
let t = readFileSync(p, 'utf8');

if (!t.includes('function upgradeSprite')) {
  t = t.replace(
    /const cell = new Uint8ClampedArray\(CELL \* CELL \* 4\);/,
    `type DrawSprite = (typeof draw.sprites)[number];

/** Replace a plain-cell sprite with the _scaledUp_ cell drawn on its own quad: same art,
 *  higher resolution. Quad size scales by plainBBox/upBBox, pivot comes from the up-cell
 *  bbox, and the quad is positioned so that pivot still lands on the bone. */
function upgradeSprite(sprite: DrawSprite): DrawSprite {
  const upEntry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', sprite.side));
  if (!upEntry) return sprite;
  const plainBox = measure(sprite.atlasIndex, sprite.texture);
  const upBox = measure(upEntry.atlasIndex, upEntry);
  if (!plainBox || !upBox) return sprite;
  const pw = plainBox.x1 - plainBox.x0 + 1;
  const ph = plainBox.y1 - plainBox.y0 + 1;
  const uw = upBox.x1 - upBox.x0 + 1;
  const uh = upBox.y1 - upBox.y0 + 1;
  const fx = pw / uw;
  const fy = ph / uh;
  const quadW = sprite.width * fx;
  const quadH = sprite.height * fy;
  // corresponding pivot in the up cell
  const upPivotX = upBox.x0 + ((sprite.pivotX - plainBox.x0) / pw) * uw;
  const upPivotY = upBox.y0 + ((sprite.pivotY - plainBox.y0) / ph) * uh;
  const unitsPerUpPxX = quadW / 256;
  const unitsPerUpPxY = quadH / 256;
  const pivotLocal = {
    x: (upPivotX - 128) * unitsPerUpPxX,
    y: (128 - upPivotY) * unitsPerUpPxY,
  };
  const plainPivotLocal = {
    x: ((sprite.pivotX - 128) / 256) * sprite.width,
    y: ((128 - sprite.pivotY) / 256) * sprite.height,
  };
  const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
  const rot = (v: { x: number; y: number }) => ({
    x: v.x * Math.cos(angle) - v.y * Math.sin(angle),
    y: v.x * Math.sin(angle) + v.y * Math.cos(angle),
  });
  const boneWorld = { x: sprite.centerX + rot(plainPivotLocal).x, y: sprite.centerY + rot(plainPivotLocal).y };
  const upRot = rot(pivotLocal);
  return {
    ...sprite,
    texture: upEntry,
    atlasIndex: upEntry.atlasIndex,
    width: quadW,
    height: quadH,
    pivotX: upPivotX,
    pivotY: upPivotY,
    centerX: boneWorld.x - upRot.x,
    centerY: boneWorld.y - upRot.y,
  };
}

const cell = new Uint8ClampedArray(CELL * CELL * 4);`,
  );

  t = t.replace('for (const sprite of draw.sprites) {', 'for (const sprite of draw.sprites.map(upgradeSprite)) {');
}

writeFileSync(p, t);
console.log('upgrade:', t.includes('function upgradeSprite'));
