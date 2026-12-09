import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/stageCore.ts';
let t = readFileSync(p, 'utf8');

// --- state fields ---
if (!t.includes('pixelTarget')) {
  t = t.replace(
    '  renderer: THREE.WebGLRenderer;',
    '  renderer: THREE.WebGLRenderer;\n  /** 256x256 offscreen target the rig is rendered into (features/02). */\n  pixelTarget: THREE.WebGLRenderTarget;\n  screenScene: THREE.Scene;\n  screenCam: THREE.OrthographicCamera;\n  screenQuad: THREE.Mesh;',
  );
}

// --- renderer: no MSAA, no DPR, alpha ---
t = t.replace(
  'const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });\n  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));',
  'const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });\n  renderer.setPixelRatio(1);',
);

// --- offscreen pipeline, inserted before the state literal ---
if (!t.includes('new THREE.WebGLRenderTarget')) {
  t = t.replace(
    '  const state: StageState = {',
    `  // The shipped editor renders the 3D rig into a 256x256 target, then upscales it with
  // nearest sampling and adds a 1 px screen-space outline. That is what keeps rotated pixel
  // art crisp (RT_AnimationRigDetailsView, outlineEnabled/OutlineThickness/GetDynamicOutlineMaterial).
  const PIXEL_SIZE = 256;
  const pixelTarget = new THREE.WebGLRenderTarget(PIXEL_SIZE, PIXEL_SIZE, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  const screenScene = new THREE.Scene();
  const screenCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const screenMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: pixelTarget.texture },
      texel: { value: new THREE.Vector2(1 / PIXEL_SIZE, 1 / PIXEL_SIZE) },
      outlineColor: { value: new THREE.Color(0x0b0f14) },
    },
    vertexShader: \`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    \`,
    fragmentShader: \`
      uniform sampler2D tDiffuse;
      uniform vec2 texel;
      uniform vec3 outlineColor;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        if (c.a < 0.5) {
          float n = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).a
                  + texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).a
                  + texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).a
                  + texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).a;
          gl_FragColor = n > 0.0 ? vec4(outlineColor, 1.0) : vec4(0.0);
          return;
        }
        gl_FragColor = c;
      }
    \`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const screenQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), screenMat);
  screenQuad.frustumCulled = false;
  screenScene.add(screenQuad);

  const state: StageState = {`,
  );
}

// --- state literal fields ---
t = t.replace('    renderer,\n    scene,', '    renderer,\n    pixelTarget,\n    screenScene,\n    screenCam,\n    screenQuad,\n    scene,');

// --- render function: character to RT, then scene, then upscaled quad ---
t = t.replace(
  `    render: () => {
      syncCamera(state);
      renderer.render(scene, activeCamera(state));
    },`,
  `    render: () => {
      syncCamera(state);
      const cam = activeCamera(state);
      const hidden = [
        [grid, grid.visible],
        [ground, ground.visible],
        [axes, axes.visible],
        [boneRoot, boneRoot.visible],
      ] as Array<[THREE.Object3D, boolean]>;
      for (const [obj] of hidden) obj.visible = false;
      renderer.setRenderTarget(pixelTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, true);
      renderer.render(scene, cam);
      for (const [obj, was] of hidden) obj.visible = was;
      renderer.setRenderTarget(null);
      renderer.setClearColor(BG, 1);
      renderer.clear(true, true, true);
      renderer.render(scene, cam);
      renderer.render(screenScene, screenCam);
    },`,
);

// --- dispose the target and screen objects ---
t = t.replace(
  '      grid.dispose();\n      renderer.dispose();',
  '      grid.dispose();\n      pixelTarget.dispose();\n      screenQuad.geometry.dispose();\n      (screenQuad.material as THREE.Material).dispose();\n      renderer.dispose();',
);

// --- resize the upscaled quad to keep the 256 target square ---
t = t.replace(
  '  state.renderer.setSize(w, h, false);',
  `  state.renderer.setSize(w, h, false);
  const aspect = w / Math.max(1, h);
  if (aspect >= 1) state.screenQuad.scale.set(1 / aspect, 1, 1);
  else state.screenQuad.scale.set(1, aspect, 1);`,
);

writeFileSync(p, t);
console.log('pixel pipeline:', t.includes('pixelTarget') && t.includes('screenQuad'));
