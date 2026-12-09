import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/sprites.ts';
let t = readFileSync(p, 'utf8');

// 1. Volume builder + shader material.
if (!t.includes('function buildVolume')) {
  t = t.replace(
    'function disposeMesh(mesh: THREE.Mesh): void {',
    `const SLICES = 48;

/** Depth-sliced volume: K copies of the cell along Z, each keeping only the pixels whose
 *  depth reaches that slice. This is the technique that keeps pixel art crisp from any
 *  camera angle (a displaced sheet goes edge-on; a stack of masked slices stays solid). */
function buildVolume(
  sprite: SpriteLike,
  atlas: THREE.Texture,
  pivot: { x: number; y: number },
  boxes: { plain: CellBox; up: CellBox },
  maxDepthUnits: number,
): { geometry: THREE.BufferGeometry; material: THREE.ShaderMaterial } {
  const positions: number[] = [];
  const uvs: number[] = [];
  const duvs: number[] = [];
  const slices: number[] = [];
  const indices: number[] = [];
  const halfW = sprite.width / 2;
  const halfH = sprite.height / 2;
  const source = atlas.source.data as { width: number; height: number };
  const aw = source.width;
  const ah = source.height;

  const corners = [
    { x: -halfW - pivot.x, y: halfH - pivot.y, u: 0, v: 0 },
    { x: halfW - pivot.x, y: halfH - pivot.y, u: 256, v: 0 },
    { x: -halfW - pivot.x, y: -halfH - pivot.y, u: 0, v: 256 },
    { x: halfW - pivot.x, y: -halfH - pivot.y, u: 256, v: 256 },
  ];

  for (let s = 0; s < SLICES; s++) {
    const tSlice = (s + 0.5) / SLICES;
    const z = tSlice * maxDepthUnits;
    const base = positions.length / 3;
    for (const c of corners) {
      positions.push(c.x, c.y, z);
      uvs.push((sprite.texture.x + c.u) / aw, (sprite.texture.y + c.v) / ah);
      // remap the depth sample from the plain framing into the scaledUp framing
      const du = boxes.up.x0 + ((c.u - boxes.plain.x0) / boxes.plain.w) * boxes.up.w;
      const dv = boxes.up.y0 + ((c.v - boxes.plain.y0) / boxes.plain.h) * boxes.up.h;
      duvs.push(du / aw, dv / ah);
      slices.push(tSlice);
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('depthUv', new THREE.Float32BufferAttribute(duvs, 2));
  geometry.setAttribute('aSlice', new THREE.Float32BufferAttribute(slices, 1));
  geometry.setIndex(indices);

  const material = new THREE.ShaderMaterial({
    uniforms: { uAtlas: { value: atlas } },
    vertexShader: \`
      attribute vec2 depthUv;
      attribute float aSlice;
      varying vec2 vUv;
      varying vec2 vDepthUv;
      varying float vSlice;
      void main() {
        vUv = uv;
        vDepthUv = depthUv;
        vSlice = aSlice;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    \`,
    fragmentShader: \`
      uniform sampler2D uAtlas;
      varying vec2 vUv;
      varying vec2 vDepthUv;
      varying float vSlice;
      void main() {
        float d = texture2D(uAtlas, vDepthUv).r;
        if (d < vSlice) discard;
        vec4 c = texture2D(uAtlas, vUv);
        if (c.a < 0.5) discard;
        gl_FragColor = c;
      }
    \`,
    side: THREE.DoubleSide,
    transparent: false,
    depthTest: true,
    depthWrite: true,
  });

  return { geometry, material };
}

function disposeMesh(mesh: THREE.Mesh): void {`,
  );
}

// 2. Use the volume instead of the displaced surface when depth is present.
t = t.replace(
  `      if (wantedExtrude && (front || back)) {
        const frontGeom = buildSurface(
          sprite,
          atlas,
          pivotLocalPos,
          front ?? back!,
          sprite.maxDepthFront || 10,
          1,
          options.relief,
          boxes,
        );
        entry.mesh.geometry = frontGeom;
        entry.mesh.material = makeLitMaterial(atlas);
        entry.extruded = true;
        void back;
      } else {`,
  `      if (wantedExtrude && boxes) {
        const maxDepthUnits = (sprite.maxDepthFront || 10) * UNITS_PER_PX * options.relief;
        const volume = buildVolume(sprite, atlas, pivotLocalPos, boxes, maxDepthUnits);
        entry.mesh.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        entry.mesh.geometry = volume.geometry;
        entry.mesh.material = volume.material;
        entry.extruded = true;
      } else {`,
);

writeFileSync(p, t);
console.log('volume:', t.includes('buildVolume') && t.includes('uAtlas'));
