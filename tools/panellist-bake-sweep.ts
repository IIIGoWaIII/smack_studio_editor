// Sweep: bake IoU across all characters and a few animations each, using the trusted
// composite loop (research-answer-compare.ts). Ranks where the 2D mismatch lives.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { buildFrameDraw, inPlaneDegrees, parseTextureIndexBinary, toTopLeftOrigin, type CharacterProject, type TextureEntry } from '../packages/core/src/index';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const ANIMS = ['Idle', 'Walk', 'Side strong', 'Up B', 'Down strong'];
const CELL = 256, UNITS = 26, W = 384, OFF = 64;

interface Result { char: string; anim: string; frame: number; iou: number; col: number; oursOnly: number; bakedOnly: number; oursN: number; bakedN: number }

for (const c of readdirSync(ROOT).sort()) {
  const dir = join(ROOT, c);
  try { readFileSync(join(dir, 'character.txt')); } catch { continue; }
  const project = JSON.parse(readFileSync(join(dir, 'character.txt'), 'utf8')) as CharacterProject;
  const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(join(dir, 'texturesDataBinary.txt'))));
  const PNGS = new Map<number, PNG>();
  function atlas(p: number) { let x = PNGS.get(p); if (!x) { x = PNG.sync.read(readFileSync(join(dir, `atlas${p}.png`))); PNGS.set(p, x); } return x; }
  const pages = [...new Set(raw.entries.map((e) => e.atlasIndex))].sort((a, b) => a - b);
  const index = toTopLeftOrigin(raw, pages.map((p) => atlas(p).height));
  function measure(ai: number, r: TextureEntry) {
    const png = atlas(ai); let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { if (png.data[((r.y + y) * png.width + r.x + x) * 4 + 3]! < 8) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return x1 < x0 ? null : { x0, y0, x1, y1 };
  }
  const results: Result[] = [];
  for (const an of ANIMS) {
    const anim = project.animations.find((a) => a.name === an);
    if (!anim) continue;
    const bk: number[] = (anim as any).bakedSpriteKeyframesDict_keys ?? [];
    if (!bk.length) continue;
    const frames = [bk[0]!, bk[Math.floor(bk.length / 2)]!];
    for (const frame of frames) {
      try {
        const draw = buildFrameDraw(project, index, anim, frame, { canvasSize: UNITS, side: 0, kind: 'albedo', tween: false, parentTip: false, canvasCenterX: 0, canvasCenterY: 0, extraRotationDeg: 0, depthScale: 1, measure } as any);
        if (!draw) { results.push({ char: c, anim: an, frame, iou: -1, col: -1, oursOnly: 0, bakedOnly: 0, oursN: 0, bakedN: 0 }); continue; }
        const mask = new Uint8Array(W * W), colA = new Uint8Array(W * W * 3);
        const uRate = 26 / 256;
        for (const s of draw.sprites) {
          const png = atlas(s.atlasIndex);
          const cx = s.centerX / uRate + 128 + OFF, cy = 128 - s.centerY / uRate + OFF;
          const wPx = s.width / uRate, hPx = s.height / uRate;
          // The pose quat is a rig-space (y up) rotation; in px space (y down) it is its mirror,
          // so the inverse map to quad-local uses +theta. (subq-probe.ts convention)
          const theta = 2 * Math.atan2(s.quat.z, s.quat.w);
          const cos = Math.cos(theta), sin = Math.sin(theta);
          const reach = Math.ceil(Math.hypot(wPx, hPx) / 2) + 2;
          for (let py = Math.floor(cy - reach); py <= Math.ceil(cy + reach); py++) {
            if (py < 0 || py >= W) continue;
            for (let px = Math.floor(cx - reach); px <= Math.ceil(cx + reach); px++) {
              if (px < 0 || px >= W) continue;
              const dx = px + 0.5 - cx, dy = py + 0.5 - cy;
              const lx = cos * dx - sin * dy, ly = sin * dx + cos * dy;
              const uu = (lx / wPx + 0.5) * 256, vv = (ly / hPx + 0.5) * 256;
              if (uu < 0 || vv < 0 || uu >= 256 || vv >= 256) continue;
              const ix = Math.min(s.texture.w - 1, Math.floor(uu * (s.texture.w / 256)));
              const iy = Math.min(s.texture.h - 1, Math.floor(vv * (s.texture.h / 256)));
              const si = ((s.texture.y + iy) * png.width + s.texture.x + ix) * 4;
              if (png.data[si + 3]! < 128) continue;
              const d = (py * W + px) * 4;
              mask[py * W + px] = 1;
              colA[d] = png.data[si]!; colA[d + 1] = png.data[si + 1]!; colA[d + 2] = png.data[si + 2]!;
            }
          }
        }
        // baked cell
        const bi = bk.indexOf(frame);
        const bv = (anim as any).bakedSpriteKeyframesDict_values[bi];
        const be = index.byName.get(bv.uniqueId);
        if (!be) continue;
        const bp = atlas(be.atlasIndex);
        const bb = measure(be.atlasIndex, be) ?? { x0: 0, y0: 0, x1: be.w - 1, y1: be.h - 1 };
        const bw = bb.x1 - bb.x0 + 1, bh = bb.y1 - bb.y0 + 1;
        const bm = new Uint8Array(W * W), bcol = new Uint8Array(W * W * 3);
        let bakedN = 0;
        for (let yy = 0; yy < bh; yy++) for (let xx = 0; xx < bw; xx++) {
          const si = ((be.y + bb.y0 + yy) * bp.width + be.x + bb.x0 + xx) * 4;
          if (bp.data[si + 3]! < 128) continue;
          bm[(yy + OFF) * W + xx + OFF] = 1; bakedN++;
          bcol[((yy + OFF) * W + xx + OFF) * 3] = bp.data[si]!;
          bcol[((yy + OFF) * W + xx + OFF) * 3 + 1] = bp.data[si + 1]!;
          bcol[((yy + OFF) * W + xx + OFF) * 3 + 2] = bp.data[si + 2]!;
        }
        let oursN = 0, ocx = 0, ocy = 0, bcx = 0, bcy = 0;
        for (let i = 0; i < W * W; i++) if (mask[i]) { oursN++; ocx += i % W; ocy += (i / W) | 0; }
        for (let i = 0; i < W * W; i++) if (bm[i]) { bcx += i % W; bcy += (i / W) | 0; }
        ocx /= oursN || 1; ocy /= oursN || 1; bcx /= bakedN || 1; bcy /= bakedN || 1;
        const score = (dx: number, dy: number) => {
          let both = 0;
          for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
            if (!mask[y * W + x]) continue;
            const bx = x - dx, by = y - dy;
            if (bx < 0 || by < 0 || bx >= W || by >= W) continue;
            if (bm[by * W + bx]) both++;
          }
          return both;
        };
        let best = { dx: 0, dy: 0, both: 0 };
        const gx = Math.round(ocx - bcx), gy = Math.round(ocy - bcy);
        for (let dy = gy - 10; dy <= gy + 10; dy++) for (let dx = gx - 10; dx <= gx + 10; dx++) {
          const both = score(dx, dy);
          if (both > best.both) best = { dx, dy, both };
        }
        // colour on overlap at best shift
        let cn = 0, cerr = 0;
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
          if (!mask[y * W + x]) continue;
          const bx = x - best.dx, by = y - best.dy;
          if (bx < 0 || by < 0 || bx >= W || by >= W || !bm[by * W + bx]) continue;
          cerr += Math.abs(colA[(y * W + x) * 3]! - bcol[(y * W + x) * 3]!) +
            Math.abs(colA[(y * W + x) * 3 + 1]! - bcol[(y * W + x) * 3 + 1]!) +
            Math.abs(colA[(y * W + x) * 3 + 2]! - bcol[(y * W + x) * 3 + 2]!);
          cn++;
        }
        const iou = best.both / Math.max(1, oursN + bakedN - best.both);
        results.push({ char: c, anim: an, frame, iou, col: cn ? cerr / cn / 3 : 0, oursOnly: oursN - best.both, bakedOnly: bakedN - best.both, oursN, bakedN });
      } catch (e) {
        results.push({ char: c, anim: an, frame, iou: -2, col: -2, oursOnly: 0, bakedOnly: 0, oursN: 0, bakedN: 0 });
      }
    }
  }
  for (const r of results) {
    console.log(`${r.char.padEnd(12)} ${r.anim.padEnd(13)} f${String(r.frame).padStart(3)} IoU=${(r.iou * 100).toFixed(1)}% colErr=${r.col.toFixed(1)} oursOnly=${r.oursOnly} bakedOnly=${r.bakedOnly} ours=${r.oursN} baked=${r.bakedN}`);
  }
}
