import * as THREE from 'three';
import type { FrameDraw, TextureEntry, TextureIndex } from '@smack/core';
import { compareLayerDrawOrder, textureName } from '@smack/core';
import { RIG_TO_WORLD, rigToWorld, textureKey } from './stageCore';
import type { StageState } from './stageCore';

// Limit the tessellation of very large cells while following the depth-map grid.
const RELIEF_GRID = 192;
/** Albedo framing for the 3D shells. The `_scaledUp_` cell is the same art at the resolution the depth
 *  maps are authored on; against the shipped 3D capture it scores better on the mask IoU than the plain
 *  cell (84.4% vs 82.1%), and paired with the inside outline it also lands the black line-work weight
 *  within 6% (9270 vs 8774), where the plain cell is 14-18% over. `?albedo=plain` switches back. */
const ALBEDO_UP = typeof location === 'undefined' || !/[?&]albedo=plain/.test(location.search);

/** Peak luminance of the depth-debug view before the art grade. The shipped depth captures clip the
 *  character to rgb(216,224,224) while their bone gizmos reach rgb(240,248,248); with the viewport's
 *  existing grade, 0.887 lands on the same clipped tint instead of glowing pure white. */
const DEPTH_DEBUG_MAX = 0.887;

// Shells and bone handles share the same +Z-toward-viewer rig coordinates.
const DEPTH_SIGN = 1;

/** Multiplier on the whole depth axis (`?depthscale=N`), for fitting the magnitude once the sign is
 *  pinned. The shipped `depthOffset` factor of 0.01 rig units is scale-consistent but its magnitude
 *  is not proven (any value in ~0.002..0.02 orders the layers identically). */
const DEPTH_SCALE = (() => {
  const m = typeof location !== 'undefined' ? /[?&]depthscale=([\d.]+)/.exec(location.search) : null;
  const n = Number(m?.[1]);
  return Number.isFinite(n) && n > 0 ? n : 1;
})();

/** Measurement multiplier on the whole stack's depth separation: `?depthspread=N`. The shipped capture
 *  is the only oracle for how far apart the layers sit, and at an oblique yaw the separation decides
 *  how much background shows between cards, so it has to be sweepable rather than guessed. Swept at
 *  0.5 / 1 / 2 at the fitted 20 degree lens, mask IoU 0/40/64:
 *    0.5  86.2 / 77.2 / 66.1
 *    1.0  86.2 / 81.3 / 70.0   <- default
 *    2.0  84.4 / 81.6 / 61.8
 *  1.0 wins on the mean and is the only setting that holds the oblique yaw, so the normalised spread
 *  stays as it was and this flag exists for measurement only. */
function depthSpreadBoost(): number {
  const m = typeof location !== 'undefined' ? /[?&]depthspread=([\d.]+)/.exec(location.search) : null;
  const v = m ? Number(m[1]) : 1;
  return Number.isFinite(v) && v >= 0 && v <= 8 ? v : 1;
}

type SpriteLike = FrameDraw['sprites'][number];

interface CellBox {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

let cachedPages = "";
const depthCache = new Map<string, ImageData | null>();
const boxCache = new Map<string, CellBox | null>();
const pixelCache = new Map<string, ImageData | null>();

/** Decoded pixels of one atlas cell, cached. Used for the alpha bbox. */
function cellPixels(atlases: THREE.Texture[], entry: TextureEntry): ImageData | null {
  const key = `${entry.atlasIndex}:${entry.x},${entry.y},${entry.w},${entry.h}`;
  if (pixelCache.has(key)) return pixelCache.get(key) ?? null;
  const bitmap = atlases[entry.atlasIndex]?.source.data as ImageBitmap | undefined;
  if (!bitmap) {
    pixelCache.set(key, null);
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = entry.w;
  canvas.height = entry.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    pixelCache.set(key, null);
    return null;
  }
  ctx.drawImage(bitmap, entry.x, entry.y, entry.w, entry.h, 0, 0, entry.w, entry.h);
  const data = ctx.getImageData(0, 0, entry.w, entry.h);
  pixelCache.set(key, data);
  return data;
}

function getAtlasTexture(atlases: THREE.Texture[], atlasIndex: number): THREE.Texture | null {
  return atlases[atlasIndex] ?? null;
}

function atlasSize(atlas: THREE.Texture): { w: number; h: number } {
  const source = atlas.source.data as { width: number; height: number };
  return { w: source.width, h: source.height };
}

function depthPixels(atlases: THREE.Texture[], entry: TextureEntry): ImageData | null {
  const key = `${entry.atlasIndex}:${entry.x},${entry.y},${entry.w},${entry.h}`;
  if (depthCache.has(key)) return depthCache.get(key) ?? null;
  const bitmap = atlases[entry.atlasIndex]?.source.data as ImageBitmap | undefined;
  if (!bitmap) {
    depthCache.set(key, null);
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = entry.w;
  canvas.height = entry.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    depthCache.set(key, null);
    return null;
  }
  ctx.drawImage(bitmap, entry.x, entry.y, entry.w, entry.h, 0, 0, entry.w, entry.h);
  const data = ctx.getImageData(0, 0, entry.w, entry.h);
  depthCache.set(key, data);
  return data;
}

function setRectUv(geometry: THREE.BufferGeometry, rect: TextureEntry, atlas: THREE.Texture): void {
  const { w, h } = atlasSize(atlas);
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return;
  // Half-texel inset, symmetric about the rect. Edge-to-edge UVs let an edge fragment of a rotated
  // quad sample the texel just outside the cell, which in a packed atlas is the neighbouring
  // entry's art: that is what drew single stray pixels (the "floaters") far from a layer's body.
  // The inset keeps every fragment inside the rect and costs a 1/256 compression, centred, so no
  // layer shifts relative to its pivot.
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, (rect.x + 0.5 + u * (rect.w - 1)) / w, (rect.y + 0.5 + (1 - v) * (rect.h - 1)) / h);
  }
  uv.needsUpdate = true;
}

/** One flat 26x26-unit cell quad, in cell space (centred on the cell, no pivot baked in:
 *  the pivot already moved `SpriteDraw.centerX/centerY`). */
function buildFlat(sprite: SpriteLike, atlas: THREE.Texture): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(sprite.width, sprite.height);
  setRectUv(geom, sprite.texture, atlas);
  return geom;
}

/** Opaque bbox of an atlas cell in cell pixels, cached. The depth cell is authored on the
 *  _scaledUp_ framing (IoU 0.95 vs 0.05), so relief has to be remapped through these boxes. */
function alphaBox(atlases: THREE.Texture[], entry: TextureEntry): CellBox | null {
  const key = `${entry.atlasIndex}:${entry.x},${entry.y},${entry.w},${entry.h}`;
  if (boxCache.has(key)) return boxCache.get(key) ?? null;
  const pixels = cellPixels(atlases, entry);
  if (!pixels) {
    boxCache.set(key, null);
    return null;
  }
  const data = pixels.data;
  let x0 = entry.w;
  let y0 = entry.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < entry.h; y++) {
    for (let x = 0; x < entry.w; x++) {
      if (data[(y * entry.w + x) * 4 + 3]! < 8) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const box = x1 < x0 ? null : { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  boxCache.set(key, box);
  return box;
}

/** Depth-map value (0..1) for a point of the *plain* cell, sampled through the _scaledUp_
 *  framing the maps are authored on.
 *
 *  Bilinear, not nearest: the grid only carries 128 vertices across the art, so rounding to the
 *  nearest texel turns a smooth ramp into terraces and the shell reads as horizontal banded slices
 *  instead of one puff (all three reviewers flagged it independently, and the shipped maps are
 *  smooth — Ari's hip has 233 distinct values with no row-mean jump above 4). */
function sampleDepth(depth: ImageData, plain: CellBox, up: CellBox, px: number, py: number): number {
  const sx = up.x0 + ((px - plain.x0) / Math.max(1e-6, plain.w)) * up.w;
  const sy = up.y0 + ((py - plain.y0) / Math.max(1e-6, plain.h)) * up.h;
  const maxX = depth.width - 1;
  const maxY = depth.height - 1;
  const fx = Math.min(maxX, Math.max(0, sx - 0.5));
  const fy = Math.min(maxY, Math.max(0, sy - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(maxX, x0 + 1);
  const y1 = Math.min(maxY, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (x: number, y: number): number => (depth.data[(y * depth.width + x) * 4] ?? 0) / 255;
  const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * tx;
  const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * tx;
  return top + (bottom - top) * ty;
}

/** Sample whether an atlas cell texel is opaque (alpha >= 128), clamped to the cell. */
function isOpaqueAt(pixels: ImageData | null, px: number, py: number): boolean {
  if (!pixels) return false;
  const x = Math.min(pixels.width - 1, Math.max(0, Math.floor(px)));
  const y = Math.min(pixels.height - 1, Math.max(0, Math.floor(py)));
  return (pixels.data[(y * pixels.width + x) * 4 + 3] ?? 0) >= 128;
}

/**
 * One displaced shell of a layer: a grid over the art bbox whose vertices carry the depth map as a
 * normalized height, exactly the shipped path (`WorldPositionOffset` / `MaxDisplacement`,
 * features/02) rather than a stack of slices.
 *
 * Two things make it read as a solid model instead of a cutout:
 * - the fragment shader takes the height gradient per pixel from the painted depth cell and lights
 *   the resulting normal, which is what gives the puff its rounded shading;
 * - the shells depth-test and depth-write, so a layer that puffs forward really covers what is behind
 *   it instead of being composited by hand.
 *
 * The height lives in a vertex attribute and the displacement in `uRelief`, so the relief slider
 * updates a uniform instead of rebuilding geometry.
 */
function buildRelief(
  sprite: SpriteLike,
  atlas: THREE.Texture,
  rect: TextureEntry,
  plain: CellBox,
  up: CellBox,
  depth: ImageData,
  maxDepthUnits: number,
  relief: number,
  facing: 'front' | 'back',
  upAlbedo: TextureEntry | null,
  upAtlas: THREE.Texture | null,
  depthDebug = false,
  albedoPixels: ImageData | null = null,
): { geometry: THREE.BufferGeometry; material: THREE.ShaderMaterial } {
  const x0 = Math.max(0, Math.floor(plain.x0));
  const y0 = Math.max(0, Math.floor(plain.y0));
  const x1 = Math.min(rect.w, Math.ceil(plain.x0 + plain.w));
  const y1 = Math.min(rect.h, Math.ceil(plain.y0 + plain.h));
  // Match silhouette edges to the texels actually drawn, including narrow
  // gaps and hair strands that disappear on the lower-resolution plain grid.
  const useUp = ALBEDO_UP && !!upAlbedo;
  const nx = Math.max(1, Math.min(RELIEF_GRID, useUp ? up.w : x1 - x0));
  const ny = Math.max(1, Math.min(RELIEF_GRID, useUp ? up.h : y1 - y0));
  const sx = sprite.width / rect.w;
  const sy = sprite.height / rect.h;

  const positions: number[] = [];
  const uvs: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];
  const dx = (x1 - x0) / nx;
  const dy = (y1 - y0) / ny;

  // Albedo framing. The plain cell is what the 2D composite draws; the _scaledUp_ cell is the same art
  // authored at the higher resolution the depth maps use, so it can be sampled through the same
  // plain->scaledUp remap and lands on the same picture. `?albedo=scaledup` selects it for the 3D
  // shells so the two can be scored against the shipped capture.
  const albedoRect = useUp && upAlbedo ? upAlbedo : rect;
  const albedoAtlas = useUp && upAlbedo ? (upAtlas ?? atlas) : atlas;
  const albedoSize = atlasSize(albedoAtlas);

  for (let j = 0; j <= ny; j++) {
    const py = y0 + j * dy;
    for (let i = 0; i <= nx; i++) {
      const px = x0 + i * dx;
      positions.push((px - rect.w / 2) * sx, (rect.h / 2 - py) * sy, 0);
      if (useUp && upAlbedo) {
        // Same remap as the depth sample, into the scaledUp cell.
        const ux = up.x0 + ((px - plain.x0) / Math.max(1e-6, plain.w)) * up.w;
        const uy = up.y0 + ((py - plain.y0) / Math.max(1e-6, plain.h)) * up.h;
        uvs.push((albedoRect.x + ux) / albedoSize.w, (albedoRect.y + uy) / albedoSize.h);
      } else {
        uvs.push((albedoRect.x + px) / albedoSize.w, (albedoRect.y + py) / albedoSize.h);
      }
      heights.push(sampleDepth(depth, plain, up, px, py));
    }
  }
  const stride = nx + 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * stride + i;
      if (facing === 'back') {
        // Flip winding on the back shell so its outward normal points -Z, matching the front
        // shell's +Z normal and forming a closed puffed volume when both shells are drawn.
        indices.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
      } else {
        indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
      }
    }
  }

  // Closed rim along the opaque silhouette: each shell drops a skirt from its own height down to
  // z = 0 on every boundary edge of the rendered alpha mask. Both front and back skirts meet cleanly
  // at z = 0 even when front/back maxDepth or depth maps differ, closing the edge-on seam without
  // extra coupling between the two shells.
  if (albedoPixels) {
    const solid = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      const py = y0 + (j + 0.5) * dy;
      for (let i = 0; i < nx; i++) {
        const px = x0 + (i + 0.5) * dx;
        if (useUp && upAlbedo) {
          const ux = up.x0 + ((px - plain.x0) / Math.max(1e-6, plain.w)) * up.w;
          const uy = up.y0 + ((py - plain.y0) / Math.max(1e-6, plain.h)) * up.h;
          solid[j * nx + i] = isOpaqueAt(albedoPixels, ux, uy) ? 1 : 0;
        } else {
          solid[j * nx + i] = isOpaqueAt(albedoPixels, px, py) ? 1 : 0;
        }
      }
    }
    const emitSkirt = (k0: number, k1: number, u: number, v: number): void => {
      const h0 = heights[k0]!;
      const h1 = heights[k1]!;
      if (h0 <= 1e-4 && h1 <= 1e-4) return;
      const base = positions.length / 3;
      for (const [k, h] of [
        [k0, h0],
        [k1, h1],
        [k0, 0],
        [k1, 0],
      ] as const) {
        positions.push(positions[k * 3]!, positions[k * 3 + 1]!, 0);
        uvs.push(u, v);
        heights.push(h);
      }
      const pTop = base;
      const qTop = base + 1;
      const pBot = base + 2;
      const qBot = base + 3;
      if (facing === 'back') {
        indices.push(pTop, qTop, pBot, qTop, qBot, pBot);
      } else {
        indices.push(pTop, pBot, qTop, qTop, pBot, qBot);
      }
    };
    const isSolid = (i: number, j: number): boolean =>
      i >= 0 && i < nx && j >= 0 && j < ny && solid[j * nx + i] === 1;
    for (let j = 0; j < ny; j++) {
      const cy = y0 + (j + 0.5) * dy;
      for (let i = 0; i < nx; i++) {
        if (solid[j * nx + i] !== 1) continue;
        const cx = x0 + (i + 0.5) * dx;
        let u: number;
        let v: number;
        if (useUp && upAlbedo) {
          const ux = up.x0 + ((cx - plain.x0) / Math.max(1e-6, plain.w)) * up.w;
          const uy = up.y0 + ((cy - plain.y0) / Math.max(1e-6, plain.h)) * up.h;
          u = (albedoRect.x + ux) / albedoSize.w;
          v = (albedoRect.y + uy) / albedoSize.h;
        } else {
          u = (albedoRect.x + cx) / albedoSize.w;
          v = (albedoRect.y + cy) / albedoSize.h;
        }
        const tl = j * stride + i;
        const tr = tl + 1;
        const bl = tl + stride;
        const br = bl + 1;
        // Walk each boundary edge CCW in XY (+X right, +Y up) so skirt normals point outward.
        if (!isSolid(i, j + 1)) emitSkirt(bl, br, u, v); // bottom edge
        if (!isSolid(i + 1, j)) emitSkirt(br, tr, u, v); // right edge
        if (!isSolid(i, j - 1)) emitSkirt(tr, tl, u, v); // top edge
        if (!isSolid(i - 1, j)) emitSkirt(tl, bl, u, v); // left edge
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aHeight', new THREE.Float32BufferAttribute(heights, 1));
  geometry.setIndex(indices);

  const sign = facing === 'front' ? 1 : -1;
  // Atlas sampling for the art pass. Nearest is the pixel-art default; `?atlasfilter=linear` clones the
  // atlas with linear filtering for measurement, which is how the interior line placement at oblique
  // angles can be compared against the shipped capture's.
  const sampleAtlas =
    typeof location !== 'undefined' && /[?&]atlasfilter=linear/.test(location.search)
      ? (() => {
          const clone = albedoAtlas.clone();
          clone.minFilter = THREE.LinearFilter;
          clone.magFilter = THREE.LinearFilter;
          clone.needsUpdate = true;
          return clone;
        })()
      : albedoAtlas;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: sampleAtlas },
      // Signed: the front shell puffs toward the camera, the back shell away from it.
      uMaxDepth: { value: sign * maxDepthUnits },
      // The depth view is a visualisation of the authored relief, so it always shows the physical
      // displacement instead of inheriting the art view's relief multiplier (default 0).
      uRelief: { value: depthDebug ? 1 : relief },
      uDepthDebug: { value: depthDebug ? 1 : 0 },
      uDepthNear: { value: 0 },
      uDepthFar: { value: 1 },
      // One atlas texel, for the interior-line-weight tap. `?lineweight=` sets how far a pixel adjacent
      // to the art's own dark line work is pulled towards it (0 disables).
      uAtlasTexel: { value: new THREE.Vector2(1 / albedoSize.w, 1 / albedoSize.h) },
      uLineWeight: {
        value: Math.max(0, Math.min(1, Number(/[?&]lineweight=([\d.]+)/.exec(typeof location !== 'undefined' ? location.search : '')?.[1] ?? 0))),
      },
      // hy4's relief shading: derive a normal from the displaced height and light the albedo with it.
      // Off by default because the shipped rig-detail view was measured unlit (docs/08: a
      // normal-mapped puff "made the character read as a different drawing"); `?shade=1` turns it on.
      uShade: {
        value: /[?&]shade=1/.test(typeof location !== 'undefined' ? location.search : '') ? 1 : 0,
      },
    },
    vertexShader: `
      attribute float aHeight;
      uniform float uMaxDepth;
      uniform float uRelief;
      varying vec2 vUv;
      varying float vHeight;
      varying float vViewDepth;
      void main() {
        vUv = uv;
        vHeight = aHeight;
        vec3 p = position;
        // Displace along the card's own normal by the painted height. This is real geometry, so it
        // is not damped by the view angle: at an oblique view the surface shows its side, which is
        // the point of a displaced mesh.
        p.z += aHeight * uMaxDepth * uRelief;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        vViewDepth = -view.z;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      uniform vec2 uAtlasTexel;
      uniform float uLineWeight;
      uniform float uShade;
      uniform float uMaxDepth;
      uniform float uDepthDebug;
      uniform float uDepthNear;
      uniform float uDepthFar;
      varying float vHeight;
      varying float vViewDepth;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(uAtlas, vUv);
        // BLEND_Masked in the shipped build: alpha-tested and opaque, not blended. No lighting: the
        // shipped rig-detail view shows the drawn pixels unchanged at every angle (Unlit + the
        // dynamic outline), which is also what makes the 3D view read as the same art as 2D.
        if (c.a < 0.5) discard;
        if (uDepthDebug > 0.5) {
          float shade = clamp((uDepthFar - vViewDepth) / max(0.001, uDepthFar - uDepthNear), 0.0, 1.0);
          gl_FragColor = vec4(vec3(${DEPTH_DEBUG_MAX.toFixed(3)} * shade), 1.0);
          return;
        }
        // Interior line weight. Measured against the shipped capture, the dark-pixel count we miss at
        // oblique angles sits *inside* the silhouette, not at its edge: a screen-space ring can only
        // reach the edge, and adding it there raises the count while lowering the overlap. This thickens
        // the art's own dark line work one texel inward instead. Neighbours are alpha-tested so the
        // transparent gutter around each cell cannot masquerade as dark line work.
        if (uLineWeight > 0.001) {
          float m = dot(c.rgb, vec3(0.299, 0.587, 0.114));
          if (m > 0.22) {
            vec4 s1 = texture2D(uAtlas, vUv + vec2(uAtlasTexel.x, 0.0));
            vec4 s2 = texture2D(uAtlas, vUv - vec2(uAtlasTexel.x, 0.0));
            vec4 s3 = texture2D(uAtlas, vUv + vec2(0.0, uAtlasTexel.y));
            vec4 s4 = texture2D(uAtlas, vUv - vec2(0.0, uAtlasTexel.y));
            float d1 = s1.a < 0.5 ? 1.0 : dot(s1.rgb, vec3(0.299, 0.587, 0.114));
            float d2 = s2.a < 0.5 ? 1.0 : dot(s2.rgb, vec3(0.299, 0.587, 0.114));
            float d3 = s3.a < 0.5 ? 1.0 : dot(s3.rgb, vec3(0.299, 0.587, 0.114));
            float d4 = s4.a < 0.5 ? 1.0 : dot(s4.rgb, vec3(0.299, 0.587, 0.114));
            if (min(min(d1, d2), min(d3, d4)) < 0.22) {
              c.rgb = mix(c.rgb, vec3(0.06, 0.06, 0.07), uLineWeight);
            }
          }
        }
        if (uShade > 0.5) {
          // Screen-space slope of the displaced height gives a normal; a rising height with x tilts
          // the normal the other way, hence the negation. The 4.0 is a gain that reads on a 0..1
          // height over a 26-unit card, not a physical unit.
          vec2 g = vec2(dFdx(vHeight), dFdy(vHeight)) * 4.0;
          vec3 n = normalize(vec3(-g.x, -g.y, 1.0));
          vec3 lightDir = normalize(vec3(-0.4, 0.6, 0.7));
          float diff = clamp(dot(n, lightDir), 0.0, 1.0);
          c.rgb *= mix(0.72, 1.12, diff);
        }
        gl_FragColor = c;
      }
    `,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    // Front and back silhouettes can differ. Keep both sides of their skirts
    // visible and let the depth buffer choose the nearest opaque texel.
    side: THREE.DoubleSide,
  });

  return { geometry, material };
}

function makeFlatDepthMaterial(atlas: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlas },
      uDepthDebug: { value: 1 },
      uDepthNear: { value: 0 },
      uDepthFar: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vViewDepth;
      void main() {
        vUv = uv;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vViewDepth = -view.z;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      uniform float uDepthNear;
      uniform float uDepthFar;
      varying float vViewDepth;
      varying vec2 vUv;
      void main() {
        if (texture2D(uAtlas, vUv).a < 0.5) discard;
        float shade = clamp((uDepthFar - vViewDepth) / max(0.001, uDepthFar - uDepthNear), 0.0, 1.0);
        gl_FragColor = vec4(vec3(${DEPTH_DEBUG_MAX.toFixed(3)} * shade), 1.0);
      }
    `,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
}

function makeFlatMaterial(atlas: THREE.Texture): THREE.MeshBasicMaterial {
  // BLEND_Masked in the shipped build (features/02): alpha-tested and opaque, not blended.
  // Blending the atlas edges is what scattered black over the line work, because the
  // transparent texels are black in RGB.
  //
  // No depth test or write: the layer order is decided in full by the painter order the caller
  // computes (the authored stack in 2D, per-camera depth in the tilted views). Leaving the depth
  // buffer on let bone z override the stack, which put Lotus's wings in front of her body even
  // though the rig lists them at the back.
  return new THREE.MeshBasicMaterial({
    map: atlas,
    transparent: false,
    alphaTest: 0.5,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
}

interface SideSpec {
  atlas: THREE.Texture;
  rect: TextureEntry;
  plain: CellBox;
  up: CellBox;
  depthRect: TextureEntry;
  depth: ImageData;
  maxUnits: number;
  /** The _scaledUp_ albedo, at the higher-resolution framing the depth maps are authored on. */
  upAlbedo: TextureEntry | null;
  upAtlas: THREE.Texture | null;
  /** Decoded pixels of the albedo rect used by the 3D shell, for building the closed silhouette rim. */
  albedoPixels: ImageData | null;
}

/** Everything one side of a layer needs to become a relief shell, or null when the layer has
 *  no depth map / no relief range on that side. */
function sideSpec(
  sprite: SpriteLike,
  atlases: THREE.Texture[],
  index: TextureIndex,
  side: 0 | 1,
): SideSpec | null {
  const albedo =
    side === 1
      ? index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'albedo', 1))
      : undefined;
  const rect = albedo ?? sprite.texture;
  const atlas = getAtlasTexture(atlases, rect.atlasIndex) ?? getAtlasTexture(atlases, sprite.atlasIndex);
  if (!atlas) return null;
  const plain = alphaBox(atlases, rect);
  const upEntry =
    index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', side)) ??
    index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', 0));
  const up = upEntry ? alphaBox(atlases, upEntry) : null;
  const depthEntry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'depth', side));
  if (!plain || !up || !depthEntry) return null;
  const depth = depthPixels(atlases, depthEntry);
  if (!depth) return null;
  // Data-driven, no arbitrary ceiling. The shipped `maxDepth` is canvas units (p50 6.70, p90 15.45,
  // max 22.95 across 376 configs) and Ari's head really is authored at 17.51 units = 1.78 rig units.
  // The old 1.0 cap cut that by 44% and was the second half of the banded/under-puffed relief; the
  // relief slider is the user's multiplier on top of the authored value.
  const authored = side === 0 ? sprite.maxDepthFront : sprite.maxDepthBack;
  // Some shipped limbs have a painted map but no amplitude. Estimate a radius
  // from the narrower silhouette dimension. An empty map still stays flat.
  const radius = authored > 0 ? authored : Math.min(plain.w, plain.h) * 0.5;
  const maxUnits = radius * 26 / rect.w;
  const upAtlas = upEntry ? (getAtlasTexture(atlases, upEntry.atlasIndex) ?? atlas) : null;
  const albedoForShell = ALBEDO_UP && upEntry ? upEntry : rect;
  const albedoPixels = cellPixels(atlases, albedoForShell);
  return { atlas, rect, plain, up, depthRect: depthEntry, depth, maxUnits, upAlbedo: upEntry ?? null, upAtlas, albedoPixels };
}

function disposeMesh(mesh: THREE.Mesh): void {
  mesh.geometry.dispose();
  const mat = mesh.material as THREE.Material | THREE.Material[];
  if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
  else mat.dispose();
}

const rectKey = (t: TextureEntry): string => `${textureKey(t, t.atlasIndex)}`;
const boxKey = (b: CellBox): string => `${b.x0},${b.y0},${b.w},${b.h}`;
const specKey = (s: SideSpec | null): string =>
  s ? `${rectKey(s.rect)}|${rectKey(s.depthRect)}|${boxKey(s.plain)}|${boxKey(s.up)}` : '-';

export function rebuildSprites(
  state: StageState,
  draw: FrameDraw | null,
  atlases: THREE.Texture[],
  showDepthDebug: boolean,
  options: { displace: boolean; index?: TextureIndex; relief: number },
): void {
  const revision = atlases.map(t => t.uuid + ':' + t.version).join(',');
  if (revision !== cachedPages) {
    depthCache.clear();
    pixelCache.clear();
    boxCache.clear();
    cachedPages = revision;
  }
  const wanted = new Set((draw?.sprites ?? []).map((s) => s.layerId));
  for (const [id, entry] of state.sprites) {
    if (wanted.has(id)) continue;
    state.spriteRoot.remove(entry.mesh);
    disposeMesh(entry.mesh);
    if (entry.back) {
      state.spriteRoot.remove(entry.back);
      disposeMesh(entry.back);
    }
    state.sprites.delete(id);
  }

  // Compressing the posed Z range also flattens a rotated skeleton.
  state.depthAutoScale = 1;

  state.depthDebug = showDepthDebug;
  const displacing = options.displace && !showDepthDebug && !!options.index;
  // The depth view also builds shells in 2D: it visualises each layer's posed 3D surface depth
  // (with the authored relief displacement), not the flat albedo card.
  const shellEligible = (options.displace || showDepthDebug) && !!options.index;

  for (let drawIndex = 0; drawIndex < (draw?.sprites.length ?? 0); drawIndex++) {
    const sprite = draw!.sprites[drawIndex]!;
    const atlas = getAtlasTexture(atlases, sprite.atlasIndex);
    if (!atlas) continue;
    const front = shellEligible ? sideSpec(sprite, atlases, options.index!, 0) : null;
    const back = options.displace && shellEligible ? sideSpec(sprite, atlases, options.index!, 1) : null;
    const key = [
      revision,
      displacing && front ? 'relief' : 'flat',
      `${sprite.width.toFixed(4)}x${sprite.height.toFixed(4)}`,
      specKey(front),
      specKey(back),
      showDepthDebug ? 'debug' : 'art',
    ].join(';');

    let entry = state.sprites.get(sprite.layerId);
    const needsGeom =
      !entry ||
      entry.textureKey !== key ||
      entry.atlasIndex !== sprite.atlasIndex ||
      entry.width !== sprite.width ||
      entry.height !== sprite.height ||
      entry.debug !== showDepthDebug;

    if (!entry) {
      const mesh = new THREE.Mesh(buildFlat(sprite, atlas), makeFlatMaterial(atlas));
      mesh.userData.layerId = sprite.layerId;
      state.spriteRoot.add(mesh);
      entry = {
        mesh,
        atlasIndex: sprite.atlasIndex,
        textureKey: '',
        width: 0,
        height: 0,
        debug: showDepthDebug,
        displaced: false,
        drawIndex,
        spin: 0,
        poseQuat: new THREE.Quaternion(),
        spatialDepth: sprite.spatialDepth,
        depthBias: sprite.depthBias,
      };
      state.sprites.set(sprite.layerId, entry);
    }

    if (needsGeom) {
      if (entry.back) {
        state.spriteRoot.remove(entry.back);
        disposeMesh(entry.back);
        entry.back = undefined;
      }
      entry.mesh.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();

      if (front) {
        const shell = buildRelief(
          sprite,
          front.atlas,
          front.rect,
          front.plain,
          front.up,
          front.depth,
          front.maxUnits,
          options.relief,
          'front',
          front.upAlbedo,
          front.upAtlas,
          showDepthDebug,
          front.albedoPixels,
        );
        entry.mesh.geometry = shell.geometry;
        entry.mesh.material = shell.material;
        entry.displaced = true;
        if (options.displace && back) {
          const backShell = buildRelief(
            sprite,
            back.atlas,
            back.rect,
            back.plain,
            back.up,
            back.depth,
            back.maxUnits,
            options.relief,
            'back',
            back.upAlbedo,
            back.upAtlas,
            showDepthDebug,
            back.albedoPixels,
          );
          const backMesh = new THREE.Mesh(backShell.geometry, backShell.material);
          backMesh.userData.layerId = sprite.layerId;
          state.spriteRoot.add(backMesh);
          entry.back = backMesh;
        }
      } else if (showDepthDebug) {
        entry.mesh.geometry = buildFlat(sprite, atlas);
        entry.mesh.material = makeFlatDepthMaterial(atlas);
        entry.displaced = false;
      } else {
        entry.mesh.geometry = buildFlat(sprite, atlas);
        entry.mesh.material = makeFlatMaterial(atlas);
        entry.displaced = false;
      }

      entry.width = sprite.width;
      entry.height = sprite.height;
      entry.textureKey = key;
      entry.atlasIndex = sprite.atlasIndex;
      entry.debug = showDepthDebug;
    }

    // Only the flat art path uses a MeshBasicMaterial; depth/relief shells carry a ShaderMaterial.
    const mat = entry.mesh.material as THREE.MeshBasicMaterial;
    if (mat instanceof THREE.MeshBasicMaterial) {
      if (mat.map !== atlas) mat.map = atlas;
      mat.transparent = false;
      mat.color.setRGB(1, 1, 1);
      mat.alphaTest = 0.5;
      mat.opacity = 1;
      mat.depthTest = options.displace;
      mat.depthWrite = options.displace;
      mat.needsUpdate = true;
    }

    // Cell-space geometry plus a mesh placed at the sprite centre: the pivot already lives in
    // centerX/centerY (scene.ts), so pivot or z edits move the mesh and never rebuild geometry.
    //
    // The 2D composite is the flat read of the drawing: the cell sits in the rig plane and turns by
    // the projected rotation only. The tilted views use the card's real orientation, so a bone that
    // turns the character turns the art's plane with it instead of leaving it face-on.
    const cardQ = options.displace ? sprite.quat3d : sprite.quat;
    const cx = options.displace ? sprite.centerX3d : sprite.centerX;
    const cy = options.displace ? sprite.centerY3d : sprite.centerY;
    const cz =
      DEPTH_SIGN * sprite.spatialDepth * DEPTH_SCALE * state.depthScale * state.depthAutoScale * depthSpreadBoost() +
      (options.displace ? sprite.offsetZ3d : 0);
    // Rig depth runs towards the viewer (core +Z) and the viewport world is Z up, so depth is
    // negative Y: `rigToWorld` is the one conversion between the two.
    entry.mesh.position.copy(rigToWorld(cx, cy, cz));
    // The card's own local axes are the rig's (X right, Y up, Z out of the card), so its world
    // orientation is the rig-to-world rotation followed by the card's own rotation. Billboarding
    // (stageCore) premultiplies its yaw on top of this.
    entry.poseQuat.copy(RIG_TO_WORLD).multiply(new THREE.Quaternion(cardQ.x, cardQ.y, cardQ.z, cardQ.w));
    entry.mesh.quaternion.copy(entry.poseQuat);
    // In the flat path the pose is a pure Z rotation, so the roll angle recovers from it directly.
    entry.spin = 2 * Math.atan2(sprite.quat.z, sprite.quat.w);
    // Paint order comes from the document's layer stack (draw.sprites is already back-to-front):
    // sequential render order, not a depth quantum, so layers at the same depth cannot swap and the
    // authored stack always wins. Room sits at -31..-9, the bone overlay at 10000+.
    entry.mesh.renderOrder = 1000 + drawIndex * 3 + 2;
    entry.mesh.visible = true;
    entry.spatialDepth = sprite.spatialDepth;
    entry.depthBias = sprite.depthBias;
    entry.drawIndex = drawIndex;

    if (entry.back) {
      entry.back.position.copy(entry.mesh.position);
      entry.back.quaternion.copy(entry.mesh.quaternion);
      entry.back.renderOrder = entry.mesh.renderOrder - 2;
      // Only the camera side decides whether the far surface is drawn at all (orderSpriteLayers).
      entry.back.visible = true;
    }
  }

  if (showDepthDebug) {
    // The flat debug view has no orderSpriteLayers pass, so apply the same depth key order there:
    // layers with a smaller depthOffset (Ari's head -96.3 vs hair -8.73) draw in front of the stack.
    // Stable sort keeps the authored stack as the tie-break for layers at equal depth.
    const ordered = [...state.sprites.values()].sort((a, b) =>
      compareLayerDrawOrder(
        { spatial: a.spatialDepth, bias: a.depthBias },
        { spatial: b.spatialDepth, bias: b.depthBias },
      ),
    );
    for (let i = 0; i < ordered.length; i++) {
      const entry = ordered[i]!;
      entry.mesh.renderOrder = 1000 + i * 3 + 2;
      if (entry.back) entry.back.renderOrder = entry.mesh.renderOrder - 2;
    }
  }
}

/** Live relief multiplier for every shell, so the slider does not rebuild geometry. */
export function applyRelief(state: StageState, relief: number): void {
  for (const entry of state.sprites.values()) {
    for (const mesh of [entry.mesh, entry.back]) {
      if (!mesh) continue;
      const mat = mesh.material as THREE.ShaderMaterial;
      // Depth-debug shells hold uRelief at 1 (the authored physical puff), not the art slider.
      if (mat.uniforms?.uRelief && !(mat.uniforms.uDepthDebug?.value > 0.5)) {
        mat.uniforms.uRelief.value = relief;
      }
    }
  }
}











