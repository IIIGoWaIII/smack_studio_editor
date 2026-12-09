import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/sprites.ts';
let t = readFileSync(p, 'utf8');

// 1. Do not build the second shell: front+back displaced planes intersect and z-fight, which
// is what produced the shattered black patches. The shipped material is a two-sided
// displaced plane (`bEnableAdaptiveTessellation`, `WorldPositionOffset`, `TwoSided`).
t = t.replace(
  `        entry.mesh.geometry = frontGeom;
        entry.mesh.material = makeLitMaterial(atlas);
        // Closed slab: a second surface behind the first, displaced to the back depth.
        const backMesh = new THREE.Mesh(
          buildSurface(
            sprite,
            atlas,
            pivotLocalPos,
            back ?? front!,
            sprite.maxDepthBack || 10,
            -1,
            options.relief,
            boxes,
          ),
          makeLitMaterial(atlas),
        );
        backMesh.renderOrder = Math.round(sprite.depth * 1000) - 1;
        backMesh.userData.layerId = sprite.layerId;
        state.spriteRoot.add(backMesh);
        entry.back = backMesh;
        entry.extruded = true;`,
  `        entry.mesh.geometry = frontGeom;
        entry.mesh.material = makeLitMaterial(atlas);
        entry.extruded = true;
        void back;`,
);

// 2. Pixel-art alpha cut, not a 2% fringe (the fringe stretched into the silhouette).
t = t.replace('alphaTest: 0.02,', 'alphaTest: 0.5,');
t = t.replace('mat.alphaTest = 0.02;', 'mat.alphaTest = 0.5;');

// 3. Denser tessellation, closer to the shipped adaptive tessellation.
t = t.replace('const GRID = 128;', 'const GRID = 192;');

writeFileSync(p, t);
console.log('single two-sided plane:', !t.includes('const backMesh') && t.includes('GRID = 192'));
