// Consolidated research probe (throwaway). Renders our composite for chosen frames
// under switchable semantics and scores it against the game's own baked atlas cells.
// No source files are modified; all variants live in this tool.
//
//   npx tsx tools/research-answer-glm.ts
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import {
  DEG,
  computeSkeleton,
  conjQuat,
  inPlaneDegrees,
  mulQuat,
  normalizeQuat,
  parseTextureIndexBinary,
  resolveLayerSprite,
  rotate,
  textureName,
  toTopLeftOrigin,
  transformToPose,
  type Animation,
  type CharacterProject,
  type Quat,
  type TextureEntry,
  type TextureIndex,
} from '../packages/core/src/index';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const CELL = 256;
const UNITS = 26;
const PINNED_ROOT = { x: 0, y: 0 }; // set per character in run() when pinRootXY is on

interface Variant {
  skipEmpty?: boolean; // empty-content keyframes are not pose keys
  rotNone?: boolean; // honour LAYERCONFIGROTATION_None
  nearestCfg?: Record<string, number>; // layerId -> forced config index for Nearest state
  contentPick?: 'first' | 'last';
  planarDelta?: 'quat' | 'projDiff'; // project the 3D delta vs difference of projected angles
  pinRootXY?: boolean; // keep the root bone's local x/y at bind (test: authored root motion is stage motion)
}

const PNGS = new Map<string, PNG>();
function atlas(dir: string, p: number): PNG {
  const file = path.join(dir, `atlas${p}.png`);
  let png = PNGS.get(file);
  if (!png) {
    png = PNG.sync.read(fs.readFileSync(file));
    PNGS.set(file, png);
  }
  return png;
}

async function loadIndex(dir: string): Promise<TextureIndex> {
  const raw = await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(path.join(dir, 'texturesDataBinary.txt'))));
  const heights = [0, 1].map(() => 4096);
  return toTopLeftOrigin(raw, heights);
}

function measure(dir: string) {
  return (atlasIndex: number, rect: TextureEntry) => {
    const png = atlas(dir, atlasIndex);
    let x0 = rect.w, y0 = rect.h, x1 = -1, y1 = -1;
    for (let y = 0; y < rect.h; y++)
      for (let x = 0; x < rect.w; x++)
        if (png.data[((rect.y + y) * png.width + (rect.x + x)) * 4 + 3]! >= 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return x1 < x0 ? null : { x0, y0, x1, y1 };
  };
}

// ---- sampling (variant of rig.ts sampleRig) ----
interface Pose {
  bones: ReturnType<typeof transformToPose>[];
  layers: Map<string, { enabled: boolean; selectedConfigId: number; configState: string; rotationMode: string }>;
}

function samplePose(anim: Animation, frame: number, v: Variant): Pose | null {
  const keys = anim.animationRigKeyframesDict_keys;
  const values = anim.animationRigKeyframesDict_values;
  if (!keys.length) return null;
  const pick = (val: (typeof values)[number]) => {
    const list = val.contentList ?? [];
    return v.contentPick === 'last' ? list[list.length - 1] : list[0];
  };
  const order = keys
    .map((f, i) => ({ f, i }))
    .filter((o) => {
      const val = values[o.i]!;
      if (!v.skipEmpty) return true;
      return (val.contentList?.length ?? 0) > 0;
    })
    .sort((a, b) => a.f - b.f);
  if (!order.length) return null;
  let prev = order[0]!;
  let next = order[order.length - 1]!;
  let exact = false;
  for (const cur of order) {
    if (cur.f === frame) { prev = cur; next = cur; exact = true; break; }
    if (cur.f < frame) prev = cur;
    if (cur.f > frame) { next = cur; break; }
  }
  const prevContent = pick(values[prev.i]!);
  if (!prevContent) return null;
  const pinXY = (bones: ReturnType<typeof transformToPose>[]) => {
    if (!v.pinRootXY) return bones;
    return bones.map((b) => (b.boneIndex === 0 ? { ...b, offset: { ...b.offset, x: PINNED_ROOT.x, y: PINNED_ROOT.y } } : b));
  };
  const nextContent = pick(values[next.i]!);
  const nextValue = values[next.i]!;
  const toView = (c: typeof prevContent) =>
    new Map((c.layerFrameDatas ?? []).map((fd) => [fd.layerUniqueId, {
      enabled: fd.enabled,
      selectedConfigId: fd.activeConfigUniqueId,
      configState: fd.layerConfigState,
      rotationMode: fd.layerRotationMode,
    }]));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  if (exact || !nextContent || next.f <= prev.f || nextValue.tweenDisabled) {
    return { bones: pinXY(prevContent.boneTransformList.map(transformToPose)), layers: toView(prevContent) };
  }
  const t = (frame - prev.f) / (next.f - prev.f);
  const byBone = new Map(nextContent.boneTransformList.map((bt) => [bt.boneIndex, bt]));
  // lerp quaternion with nlerp (close enough for spot frames; exact frames used for tests)
  const bones = prevContent.boneTransformList.map((bt) => {
    const other = byBone.get(bt.boneIndex);
    if (!other) return transformToPose(bt);
    const a = transformToPose(bt);
    const b = transformToPose(other);
    let cos = a.quat.x * b.quat.x + a.quat.y * b.quat.y + a.quat.z * b.quat.z + a.quat.w * b.quat.w;
    let bq = b.quat;
    if (cos < 0) { cos = -cos; bq = { x: -bq.x, y: -bq.y, z: -bq.z, w: -bq.w }; }
    const q: Quat = cos > 0.9995
      ? normalizeQuat({ x: a.quat.x + (bq.x - a.quat.x) * t, y: a.quat.y + (bq.y - a.quat.y) * t, z: a.quat.z + (bq.z - a.quat.z) * t, w: a.quat.w + (bq.w - a.quat.w) * t })
      : (() => {
        const th = Math.acos(Math.min(1, cos));
        const s = Math.sin(th);
        const wa = Math.sin((1 - t) * th) / s;
        const wb = Math.sin(t * th) / s;
        return normalizeQuat({ x: a.quat.x * wa + bq.x * wb, y: a.quat.y * wa + bq.y * wb, z: a.quat.z * wa + bq.z * wb, w: a.quat.w * wa + bq.w * wb });
      })();
    return {
      boneIndex: bt.boneIndex,
      offset: { x: lerp(a.offset.x, b.offset.x, t), y: lerp(a.offset.y, b.offset.y, t), z: lerp(a.offset.z, b.offset.z, t) },
      quat: q,
      scale: { x: lerp(a.scale.x, b.scale.x, t), y: lerp(a.scale.y, b.scale.y, t), z: lerp(a.scale.z, b.scale.z, t) },
      depthOffset: lerp(a.depthOffset, b.depthOffset, t),
    };
  });
  return { bones: pinXY(bones), layers: toView(t < 0.5 ? prevContent : nextContent) };
}

interface MySprite {
  layerId: string; layerName: string; texture: TextureEntry; atlasIndex: number;
  centerX: number; centerY: number; order: number; quat: Quat;
  width: number; height: number; pivotX: number; pivotY: number; rotationMode: string; cfgIdx: number;
}

function quatFromDegreesZ(deg: number): Quat {
  const rad = (deg * DEG) / 2;
  return { x: 0, y: 0, z: Math.sin(rad), w: Math.cos(rad) };
}

function buildSprites(
  project: CharacterProject, index: TextureIndex, anim: Animation, frame: number, v: Variant,
  measureFn: (a: number, r: TextureEntry) => { x0: number; y0: number; x1: number; y1: number } | null,
): MySprite[] | null {
  const rig = project.animationRigs[0]!;
  const pose = samplePose(anim, frame, v);
  if (!pose) return null;
  const unitsPerPx = UNITS / CELL;
  const bindSkeleton = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip: false });
  const posedSkeleton = computeSkeleton(rig, pose.bones, { parentTip: false });
  const out: MySprite[] = [];
  const pivotCache = new Map<string, { x: number; y: number }>();
  for (let layerOrder = 0; layerOrder < rig.animationRigLayers.length; layerOrder++) {
    const layer = rig.animationRigLayers[layerOrder]!;
    const view = pose.layers.get(layer.uniqueId);
    if (view && !view.enabled) continue;
    let resolved = resolveLayerSprite(layer, view);
    if (!resolved) continue;
    // Nearest-state config override for experiments
    if (view && !view.configState.includes('Selected') && v.nearestCfg && layer.uniqueId in v.nearestCfg) {
      const list = layer.configurationList;
      const want = v.nearestCfg[layer.uniqueId]!;
      if (want >= 0 && want < list.length) resolved = { layerId: layer.uniqueId, layerName: layer.name, boneIndex: list[want]!.boneIndices[0]!, config: list[want]!, configIndex: want };
    }
    const { config, configIndex, boneIndex } = resolved;
    const bone = posedSkeleton.get(boneIndex);
    const bindBone = bindSkeleton.get(boneIndex);
    if (!bone || !bindBone) continue;
    const texture = index.byName.get(textureName(layer.uniqueId, configIndex, 'albedo', 0));
    if (!texture) continue;
    const pivotKey = `${layer.uniqueId}:${configIndex}`;
    let pivot = pivotCache.get(pivotKey);
    if (!pivot) {
      const bbox = measureFn(texture.atlasIndex, texture) ?? { x0: 0, y0: 0, x1: texture.w - 1, y1: texture.h - 1 };
      const w = Math.max(1, bbox.x1 - bbox.x0 + 1);
      const h = Math.max(1, bbox.y1 - bbox.y0 + 1);
      const fx = config.boneCenterOfRotationFractionXs?.[0];
      const fy = config.boneCenterOfRotationFractionYs?.[0];
      const ffx = typeof fx === 'number' && Number.isFinite(fx) && fx >= -1 && fx <= 2 ? fx : 0.5;
      const ffy = typeof fy === 'number' && Number.isFinite(fy) && fy >= -1 && fy <= 2 ? fy : 0.5;
      pivot = { x: bbox.x0 + ffx * w, y: bbox.y0 + (1 - ffy) * h };
      pivotCache.set(pivotKey, pivot);
    }
    const pivotCell = { x: (pivot.x - 128) * unitsPerPx, y: (128 - pivot.y) * unitsPerPx };
    const rotationMode = view?.rotationMode ?? 'LAYERCONFIGROTATION_Full';
    let planarDeg = inPlaneDegrees(normalizeQuat(mulQuat(bone.worldQuat, conjQuat(bindBone.worldQuat))));
    if (v.planarDelta === 'projDiff') {
      // difference of the projected absolute angles, not the projection of the 3D delta
      let d = inPlaneDegrees(bone.worldQuat) - inPlaneDegrees(bindBone.worldQuat);
      d = ((d % 360) + 540) % 360 - 180; // wrap to [-180, 180)
      planarDeg = d;
    }
    const planarQ = v.rotNone && rotationMode === 'LAYERCONFIGROTATION_None'
      ? { x: 0, y: 0, z: 0, w: 1 }
      : quatFromDegreesZ(planarDeg);
    const sx = bone.scale.x, sy = bone.scale.y;
    const centerOffset = { x: (0 - pivotCell.x) * sx, y: (0 - pivotCell.y) * sy, z: 0 };
    const rotated = rotate(planarQ, centerOffset);
    out.push({
      layerId: layer.uniqueId, layerName: layer.name, texture, atlasIndex: texture.atlasIndex,
      centerX: bone.world.x + rotated.x, centerY: bone.world.y + rotated.y,
      order: layerOrder, quat: planarQ, width: UNITS * sx, height: UNITS * sy,
      pivotX: pivot.x, pivotY: pivot.y, rotationMode, cfgIdx: configIndex,
    });
  }
  out.sort((a, b) => b.order - a.order);
  return out;
}

function composite(dir: string, sprites: MySprite[]): Uint8ClampedArray {
  const cell = new Uint8ClampedArray(CELL * CELL * 4);
  for (const sprite of sprites) {
    const png = atlas(dir, sprite.atlasIndex);
    const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const pivotLocalX = ((sprite.pivotX - CELL / 2) / CELL) * UNITS;
    const pivotLocalY = ((CELL / 2 - sprite.pivotY) / CELL) * UNITS;
    const posX = sprite.centerX + (pivotLocalX * Math.cos(angle) - pivotLocalY * Math.sin(angle));
    const posY = sprite.centerY + (pivotLocalX * Math.sin(angle) + pivotLocalY * Math.cos(angle));
    for (let py = 0; py < CELL; py++) {
      for (let px = 0; px < CELL; px++) {
        const wx = ((px + 0.5 - CELL / 2) / CELL) * UNITS;
        const wy = ((CELL / 2 - py - 0.5) / CELL) * UNITS;
        const dx = wx - posX;
        const dy = wy - posY;
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        const cellX = lx + pivotLocalX;
        const cellY = ly + pivotLocalY;
        const u = Math.round((cellX / sprite.width + 0.5) * CELL);
        const vv = Math.round((0.5 - cellY / sprite.height) * CELL);
        if (u < 0 || vv < 0 || u >= CELL || vv >= CELL) continue;
        const sx = sprite.texture.x + u;
        const sy = sprite.texture.y + vv;
        if (sx < 0 || sy < 0 || sx >= png.width || sy >= png.height) continue;
        const s = (sy * png.width + sx) * 4;
        if (png.data[s + 3]! < 128) continue;
        const d = (py * CELL + px) * 4;
        cell[d] = png.data[s]!;
        cell[d + 1] = png.data[s + 1]!;
        cell[d + 2] = png.data[s + 2]!;
        cell[d + 3] = 255;
      }
    }
  }
  return cell;
}

function opaque(x: number, y: number, buf: Uint8ClampedArray): boolean {
  return buf[(y * CELL + x) * 4 + 3]! > 0;
}
function rgb(x: number, y: number, buf: Uint8ClampedArray): [number, number, number] {
  const i = (y * CELL + x) * 4;
  return [buf[i]!, buf[i + 1]!, buf[i + 2]!];
}

function bakeCell(dir: string, index: TextureIndex, animIdx: number, frame: number): { buf: Uint8ClampedArray; entry: TextureEntry } | null {
  const e = index.byName.get(`Baked_Animation_${animIdx}_${frame}`);
  if (!e) return null;
  const png = atlas(dir, e.atlasIndex);
  const buf = new Uint8ClampedArray(CELL * CELL * 4);
  for (let y = 0; y < Math.min(e.h, CELL); y++)
    for (let x = 0; x < Math.min(e.w, CELL); x++) {
      const s = ((e.y + y) * png.width + (e.x + x)) * 4;
      const d = (y * CELL + x) * 4;
      buf[d] = png.data[s]!;
      buf[d + 1] = png.data[s + 1]!;
      buf[d + 2] = png.data[s + 2]!;
      buf[d + 3] = png.data[s + 3]!;
    }
  return { buf, entry: e };
}

interface CompareResult {
  dx: number; dy: number; iou: number; exact: number; mae: number;
  oursOnly: number; bakeOnly: number; perLayer: Array<{ name: string; cfg: number; px: number }>;
}

function maskBbox(buf: Uint8ClampedArray): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = CELL, y0 = CELL, x1 = -1, y1 = -1;
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++)
      if (opaque(x, y, buf)) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}

function compare(dir: string, ours: Uint8ClampedArray, bake: Uint8ClampedArray, sprites: MySprite[]): CompareResult {
  // The bake is a tight crop of the game's 256-canvas composite. Seed the translation from
  // the two content bboxes (bake content sits at the top-left of its buffer), then refine
  // by maximizing mask INTERSECTION (XOR-agreement has flat plateaus and sticks).
  const ob = maskBbox(ours);
  const bb = maskBbox(bake);
  const seedX = ob ? ob.x0 - (bb?.x0 ?? 0) : 0;
  const seedY = ob ? ob.y0 - (bb?.y0 ?? 0) : 0;
  const ourList: Array<[number, number]> = [];
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++) if (opaque(x, y, ours)) ourList.push([x, y]);
  const bakeSet = new Set<number>();
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++) if (opaque(x, y, bake)) bakeSet.add(y * 512 + x);
  let best = { dx: seedX, dy: seedY, score: -1 };
  for (let dy = seedY - 16; dy <= seedY + 16; dy += 1) {
    for (let dx = seedX - 16; dx <= seedX + 16; dx += 1) {
      let n = 0;
      for (const [x, y] of ourList) if (bakeSet.has((y - dy) * 512 + (x - dx))) n++;
      if (n > best.score) best = { dx, dy, score: n };
    }
  }
  const { dx, dy } = best;
  let inter = 0, union = 0, exact = 0, both = 0, sum = 0, oursOnly = 0, bakeOnly = 0;
  for (let y = 0; y < CELL; y++) {
    const by = y - dy;
    for (let x = 0; x < CELL; x++) {
      const bx = x - dx;
      const o = bx >= 0 && bx < CELL && by >= 0 && by < CELL && opaque(bx, by, bake);
      const u = opaque(x, y, ours);
      if (u) union++;
      if (o) union++;
      if (u && o) { inter++; both++; const [r1, g1, b1] = rgb(x, y, ours); const [r2, g2, b2] = rgb(bx, by, bake); sum += (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2)) / 3; if (r1 === r2 && g1 === g2 && b1 === b2) exact++; }
      else if (u) oursOnly++;
      else if (o) bakeOnly++;
    }
  }
  // per-layer: topmost sprite ownership in our composite, disagreement inside
  const perLayer = new Map<string, number>();
  for (const sprite of sprites) { // sprites are back-to-front; paint owner map
    const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const pivotLocalX = ((sprite.pivotX - CELL / 2) / CELL) * UNITS;
    const pivotLocalY = ((CELL / 2 - sprite.pivotY) / CELL) * UNITS;
    const posX = sprite.centerX + (pivotLocalX * Math.cos(angle) - pivotLocalY * Math.sin(angle));
    const posY = sprite.centerY + (pivotLocalX * Math.sin(angle) + pivotLocalY * Math.cos(angle));
    for (let py = 0; py < CELL; py++) {
      for (let px = 0; px < CELL; px++) {
        const wx = ((px + 0.5 - CELL / 2) / CELL) * UNITS;
        const wy = ((CELL / 2 - py - 0.5) / CELL) * UNITS;
        const ddx = wx - posX, ddy = wy - posY;
        const lx = ddx * cos - ddy * sin, ly = ddx * sin + ddy * cos;
        const cellX = lx + pivotLocalX, cellY = ly + pivotLocalY;
        const u = Math.round((cellX / sprite.width + 0.5) * CELL);
        const vv = Math.round((0.5 - cellY / sprite.height) * CELL);
        if (u < 0 || vv < 0 || u >= CELL || vv >= CELL) continue;
        const s = ((sprite.texture.y + vv) * atlas(dir, sprite.atlasIndex).width + (sprite.texture.x + u)) * 4;
        if (atlas(dir, sprite.atlasIndex).data[s + 3]! < 128) continue;
        // this sprite owns (px,py)
        const bx = px - dx, by = py - dy;
        const inBake = bx >= 0 && bx < CELL && by >= 0 && by < CELL && opaque(bx, by, bake);
        let bad = !inBake;
        if (!bad) {
          const [r1, g1, b1] = rgb(px, py, ours); // topmost color at this px? approximate with sprite's own color
          void r1; void g1; void b1;
          const [r2, g2, b2] = rgb(bx, by, bake);
          const s2 = ((sprite.texture.y + vv) * atlas(dir, sprite.atlasIndex).width + (sprite.texture.x + u)) * 4;
          bad = Math.abs(atlas(dir, sprite.atlasIndex).data[s2]! - r2) > 40
            || Math.abs(atlas(dir, sprite.atlasIndex).data[s2 + 1]! - g2) > 40
            || Math.abs(atlas(dir, sprite.atlasIndex).data[s2 + 2]! - b2) > 40;
        }
        if (bad) perLayer.set(sprite.layerName, (perLayer.get(sprite.layerName) ?? 0) + 1);
      }
    }
  }
  return {
    dx, dy, iou: inter / Math.max(1, inter + oursOnly + bakeOnly), exact: both ? exact / both : 0, mae: both ? sum / both : 999,
    oursOnly, bakeOnly,
    perLayer: [...perLayer].map(([name, px]) => ({ name, cfg: sprites.find((s) => s.layerName === name)!.cfgIdx, px })).sort((a, b) => b.px - a.px).slice(0, 8),
  };
}

function saveCell(buf: Uint8ClampedArray, out: string, zoom = 2) {
  const png = new PNG({ width: CELL * zoom, height: CELL * zoom });
  for (let y = 0; y < CELL * zoom; y++)
    for (let x = 0; x < CELL * zoom; x++) {
      const s = (Math.floor(y / zoom) * CELL + Math.floor(x / zoom)) * 4;
      const d = (y * CELL * zoom + x) * 4;
      png.data[d] = buf[s]!; png.data[d + 1] = buf[s + 1]!; png.data[d + 2] = buf[s + 2]!; png.data[d + 3] = buf[s + 3]!;
    }
  fs.writeFileSync(out, PNG.sync.write(png));
}

async function run(charName: string, animName: string, frames: number[], v: Variant, tag: string) {
  const dir = `${ROOT}/${charName}`;
  const project = JSON.parse(fs.readFileSync(`${dir}/character.txt`, 'utf8')) as CharacterProject;
  if (v.pinRootXY) {
    const bindRoot = project.animationRigs[0]!.bindTransformList.find((t) => t.boneIndex === 0);
    PINNED_ROOT.x = bindRoot?.x ?? 0;
    PINNED_ROOT.y = bindRoot?.y ?? 0;
  }
  const index = await loadIndex(dir);
  const animIdx = project.animations.findIndex((a) => a.name === animName);
  const anim = project.animations[animIdx]!;
  const measureFn = measure(dir);
  for (const frame of frames) {
    const sprites = buildSprites(project, index, anim, frame, v, measureFn);
    if (!sprites) { console.log(`${charName} ${animName}@${frame} [${tag}]: NO DRAW (sampleRig null)`); continue; }
    const ours = composite(dir, sprites);
    const bake = bakeCell(dir, index, animIdx, frame);
    if (!bake) { console.log(`${charName} ${animName}@${frame} [${tag}]: no bake cell`); continue; }
    const r = compare(dir, ours, bake.buf, sprites);
    console.log(
      `${charName} ${animName}@${frame} [${tag}]: IoU=${r.iou.toFixed(3)} exactRGB=${(r.exact * 100).toFixed(1)}% MAE=${r.mae.toFixed(1)} `
      + `oursOnly=${r.oursOnly} bakeOnly=${r.bakeOnly} shift=(${r.dx},${r.dy})`
      + (r.perLayer.length ? ` worstLayers=${r.perLayer.map((l) => `${l.name}/cfg${l.cfg}:${l.px}`).join(' ')}` : ''),
    );
    if (process.env.SAVE) {
      saveCell(ours, `C:/Users/rafal/AppData/Local/Temp/opencode/${charName}-${animName}-${frame}-${tag}-ours.png`);
      saveCell(bake.buf, `C:/Users/rafal/AppData/Local/Temp/opencode/${charName}-${animName}-${frame}-${tag}-bake.png`);
    }
  }
}

// ---------------- experiments ----------------
export { run };
if (!process.argv[1] || process.argv[1].replace(/\\/g, '/').endsWith('tools/research-answer-glm.ts')) {
// 1. Planar delta semantics: projection of the 3D delta (current core code) vs
//    difference of projected absolute angles.
const frames = {
  ariWalk: [3, 7, 13],
  ariIdle: [0],
  katsuroWalk: [99, 100, 102, 105, 110],
  nimbiIdle: [70, 80, 90],
};
await run('Ari', 'Walk', frames.ariWalk, { planarDelta: 'quat' }, 'quat-delta');
await run('Ari', 'Walk', frames.ariWalk, { planarDelta: 'projDiff' }, 'projDiff');
await run('Ari', 'Idle', frames.ariIdle, { planarDelta: 'quat' }, 'quat-delta');
await run('Ari', 'Idle', frames.ariIdle, { planarDelta: 'projDiff' }, 'projDiff');
await run('Katsuro', 'Walk', frames.katsuroWalk, { planarDelta: 'quat' }, 'quat-delta');
await run('Katsuro', 'Walk', frames.katsuroWalk, { planarDelta: 'projDiff' }, 'projDiff');
await run('Katsuro', 'Walk', frames.katsuroWalk, { planarDelta: 'projDiff', skipEmpty: true }, 'projDiff+skipEmpty');
await run('Nimbi', 'Idle', frames.nimbiIdle, { planarDelta: 'quat' }, 'quat-delta');
await run('Nimbi', 'Idle', frames.nimbiIdle, { planarDelta: 'projDiff' }, 'projDiff');
await run('Eben & Flo', 'Side strong', [10], { planarDelta: 'quat' }, 'quat-delta');
await run('Eben & Flo', 'Side strong', [10], { planarDelta: 'projDiff' }, 'projDiff');
await run('Eben & Flo', 'Side strong', [10], { planarDelta: 'projDiff', rotNone: true }, 'projDiff+rotNone');

// 2. rotNone on Ari Walk head.
await run('Ari', 'Walk', frames.ariWalk, { planarDelta: 'projDiff', rotNone: true }, 'projDiff+rotNone');

// 3. Nearest head configs at Ari Idle@0 under projDiff.
for (const cfg of [0, 3]) {
  await run('Ari', 'Idle', frames.ariIdle, { planarDelta: 'projDiff', nearestCfg: { Layer4: cfg } }, `projDiff head=cfg${cfg}`);
}

// 4. Empty-content keyframes: skipEmpty under projDiff (Antagon even-frame bakes).
await run('Antagon', 'Idle', [104, 110, 120, 132], { planarDelta: 'projDiff', skipEmpty: true }, 'projDiff+skipEmpty');
await run('Antagon', 'Idle', [100, 134], { planarDelta: 'projDiff' }, 'projDiff-anchor');
}

