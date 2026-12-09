import { readFileSync, writeFileSync } from 'node:fs';

// 1. scene.ts: in-plane quad rotation (assembled layers). The full 3D quaternion is kept
// only for depth placement; rotating the 26-unit cell by tilt/spin tears the character.
let p = 'packages/core/src/scene.ts';
let t = readFileSync(p, 'utf8');
t = t.replace(
  `    // Full 3D delta: tilt and spin are part of the authored quaternion and must survive.
    // Collapsing to an in-plane angle is what made the character unable to turn.
    const delta = normalizeQuat(mulQuat(bone.worldQuat, conjQuat(bindBone.worldQuat)));`,
  `    // The quad is a flat billboard: rotate it in-plane only. Applying the full authored
    // quaternion swings each layer's 26-unit cell about its bone and tears the character
    // apart when a bone carries tilt/spin. Turning the character is a camera operation.
    const delta = normalizeQuat(mulQuat(bone.worldQuat, conjQuat(bindBone.worldQuat)));
    const planarQ = quatFromDegreesZ(inPlaneDegrees(delta));`,
);
t = t.replace('const rotated = rotateVec(delta, centerOffset);', 'const rotated = rotateVec(planarQ, centerOffset);');
t = t.replace('      quat: delta,', '      quat: planarQ,');
writeFileSync(p, t);

// 2. sprites.ts: always the flat path
p = 'packages/app/src/viewport/Stage.tsx';
t = readFileSync(p, 'utf8');
t = t.replace('extrude: true,', 'extrude: false,');
writeFileSync(p, t);

// 3. stageCore: sRGB encode the offscreen target, or the composite comes out dark
p = 'packages/app/src/viewport/stageCore.ts';
t = readFileSync(p, 'utf8');
t = t.replace(
  `        gl_FragColor = c;
      }
    \`,`,
  `        gl_FragColor = vec4(pow(c.rgb, vec3(1.0 / 2.2)), 1.0);
      }
    \`,`,
);
writeFileSync(p, t);
console.log('flat + srgb:', t.includes('1.0 / 2.2'));
