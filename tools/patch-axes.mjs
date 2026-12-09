import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/stageCore.ts';
let t = readFileSync(p, 'utf8');

if (!t.includes('axesVisible')) {
  // 1. state field
  t = t.replace('  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;', '  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;\n  axes: THREE.Group;');

  // 2. build the gizmo after the ground is added
  t = t.replace(
    '  scene.add(ground);',
    `  scene.add(ground);

  // Blender-style axis gizmo at the character origin: X red, Y green, Z blue.
  const axes = new THREE.Group();
  const addAxis = (dir: THREE.Vector3, color: number): void => {
    const lineGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), dir.clone().multiplyScalar(2.6)]);
    const line = new THREE.Line(lineGeom, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
    line.renderOrder = 10004;
    axes.add(line);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.3, 10),
      new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }),
    );
    cone.position.copy(dir.clone().multiplyScalar(2.7));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    cone.renderOrder = 10004;
    axes.add(cone);
  };
  addAxis(new THREE.Vector3(1, 0, 0), 0xff4d4d);
  addAxis(new THREE.Vector3(0, 1, 0), 0x4dff88);
  addAxis(new THREE.Vector3(0, 0, 1), 0x5b8dff);
  scene.add(axes);`,
  );

  // 3. include it in the state literal
  t = t.replace('    ground,\n    ortho,', '    ground,\n    axes,\n    ortho,');

  // 4. dispose it
  t = t.replace('      ground.geometry.dispose();', '      axes.traverse((o) => {\n        const mesh = o as THREE.Mesh;\n        if (mesh.geometry) mesh.geometry.dispose();\n        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;\n        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());\n        else mat?.dispose();\n      });\n      ground.geometry.dispose();');
}

writeFileSync(p, t);
console.log('axes added:', t.includes('const axes = new THREE.Group()'));
