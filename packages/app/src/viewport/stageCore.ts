import * as THREE from 'three';
import { compareLayerDrawOrder } from '@smack/core';
import type { FrameDraw, TextureEntry } from '@smack/core';

/** The game's three editor cameras (features/01, features/02): a flat front view, an
 *  orthographic tilt where depth reads as parallax, and a free perspective orbit. */
export type StageMode = '2d' | '2.5d' | '3d';

export interface StageProps {
  draw: FrameDraw | null;
  atlases: THREE.Texture[];
  mode: StageMode;
  showBones?: boolean;
  showGrid?: boolean;
  showDepthDebug?: boolean;
  selectedBone?: number | null;
  onSelectBone?: (boneIndex: number | null) => void;
}

export interface SpriteEntry {
  mesh: THREE.Mesh;
  atlasIndex: number;
  textureKey: string;
  width: number;
  height: number;
  debug: boolean;
  /** Displaced dual shell instead of a flat quad (2.5d / 3d). */
  displaced: boolean;
  /** Position in the document's paint order (0 = furthest back), used where depth ties. */
  drawIndex: number;
  /** In-plane rotation from the pose, radians. Kept separately so the tilted views can billboard
   *  the quad (face it at the camera by yaw) without losing the pose's roll. */
  spin: number;
  /** Full pose orientation, used by the billboard to keep tilt and spin when the camera orbits. */
  poseQuat: THREE.Quaternion;
  /** Rig units along the view axis (bone z only), for parallax in the tilted views. */
  spatialDepth: number;
  /** Authored `depthOffset`, draw-order bias only. */
  depthBias: number;
  /** Far shell of the slab, drawn before the front one. */
  back?: THREE.Mesh;

}

export interface StageState {
  renderer: THREE.WebGLRenderer;
  /** 256x256 offscreen target the rig is rendered into (features/02). */
  pixelTarget: THREE.WebGLRenderTarget;
  screenScene: THREE.Scene;
  screenCam: THREE.OrthographicCamera;
  screenQuad: THREE.Mesh;
  /** Art-resolution target for the tilted views: the whole viewport at one texel per art pixel, so
   *  the upscale keeps the pixel-art look without cropping anything. */
  quantTarget: THREE.WebGLRenderTarget;
  quantScene: THREE.Scene;
  quantQuad: THREE.Mesh;  /** Supersampled target and blit quad for the room: the grid's antialiasing comes from
   *  downsampling it, so line weight matches the game's soft bands while the rig stays crisp. */
  roomTarget: THREE.WebGLRenderTarget;
  roomScene: THREE.Scene;
  roomQuad: THREE.Mesh;
  scene: THREE.Scene;
  spriteRoot: THREE.Group;
  boneRoot: THREE.Group;
  /** The room's planes (floor, back wall, side walls). They share one world-space grid lattice. */
  grids: THREE.Mesh[];
  axes: THREE.Group;
  ortho: THREE.OrthographicCamera;
  /** Face-on square-frustum camera for the 2D rig target. */
  rigCam: THREE.OrthographicCamera;
  persp: THREE.PerspectiveCamera;
  sprites: Map<string, SpriteEntry>;
  /** Pale tapered blades for the bone overlay, rebuilt in the camera plane every frame. */
  boneBlades: THREE.Mesh;
  /** Head/tail of every bone in viewport world space, filled by rebuildBones. */
  boneSegments: { head: THREE.Vector3; tail: THREE.Vector3; color: THREE.Color }[];
  bonePick: THREE.Mesh[];
  boneDirection: THREE.Group;
  raycaster: THREE.Raycaster;
  pointer: THREE.Vector2;
  size: { w: number; h: number };
  /** Drawing-buffer size in device pixels. Every camera and the 2D snap work in these units, so
   *  one art pixel maps to a whole number of real pixels on any display scale. */
  buffer: { w: number; h: number };
  /** Supersampling actually used by the room pass, capped so HiDPI viewports stay affordable. */
  roomSS: number;
  mode: StageMode;
  orbit: { yaw: number; pitch: number; distance: number; target: THREE.Vector3 };
  /** 2D pixel canvas: integer screen px per art px, and the snapped centred mapping. */
  canvas2d: { scale: number; sidePx: number; dxPx: number; dyPx: number };
  /** Screen pixels per rig unit at the orbit target plane. The single zoom value the three
   *  modes share, so switching cameras never changes the apparent size of the character. */
  pxPerUnit: number;
  /** Display-only multiplier on the depth axis. Authored depthOffset/bone z separate layers by up
   *  to 4 rig units, which reads as detached parts on a 9-unit character; the tilted views scale the
   *  spread so the character stays in one piece while still showing parallax. */
  depthScale: number;
  /** Per-frame normalisation so every character's whole stack spans the same small depth budget. */
  depthAutoScale: number;
  /** Hue rotation applied to the room's grid colours, in degrees. */
  gridHue: number;
  /** Depth-debug view is active (set by rebuildSprites): skip the art outline pass and map depth. */
  depthDebug: boolean;
  dragging: null | { kind: 'pan' | 'orbit'; x: number; y: number; button: number };
  pointerDown: { x: number; y: number } | null;
  render: () => void;
  dispose: () => void;
}

const BONE_COLOR = 0x7fd0ff;
/** Vertical centre of the character, used to frame the 2D room and the rig alike. */
const ROOM_CENTER_Z = 4.95;
/** Room camera aim offset. Fitted to the shipped editor: the floor/wall seam sits a little above
 *  the middle of the frame and the floor takes slightly less than half of it (features/01). */
const ROOM_UP = -2.5;
/** The rig camera looks this much above the room centre: the game centres the character at 54.5%. */
const RIG_UP = -0.35;
/** 2D is a fixed front view (Blender's numpad 1): the canvas is always centred on the character
 *  and the room is always seen from the shipped editor's authored angle. */
const ROOM2D_YAW = 0;
const ROOM2D_PITCH = (-8 * Math.PI) / 180;
const ROOM2D_DIST = 19.01;
const BG = 0x11161d;
/** The art canvas: 256 px across 26 rig units (features/14). */
const CANVAS_PX = 256;
const CANVAS_UNITS = 26;
/** Depth view window, in rig units relative to the orbit target (the character centre plane):
 *  surfaces 1.1 units in front of the target or closer clip white, and surfaces 0.4 units behind
 *  the target or farther clip black. Fitted to the shipped front depth capture - the head and hair
 *  clip to their flat white, the torso keeps a dark gradient, and the legs stay readable instead of
 *  vanishing into solid black. */
const DEPTH_DEBUG_NEAR = 1.1;
const DEPTH_DEBUG_FAR = -0.4;

/**
 * Rig space vs viewport world.
 *
 * `packages/core` works in the game's authored axes: X right, Y up, Z towards the viewer - bone `z`
 * and `depthOffset` move a layer along that view axis. The viewport draws in Blender's convention,
 * Z up and Y depth, so the ground plane is the XY plane, the orbit is around Z and the axis gizmo
 * reads the way a 3D editor's does. One rotation about X maps one to the other:
 * `(x, y, z) -> (x, -z, y)`, i.e. a layer's depth becomes negative Y (the camera sits at -Y).
 */
export const RIG_TO_WORLD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
/** Viewport up axis. Rig "up" (core +Y) maps onto it. */
export const WORLD_UP = new THREE.Vector3(0, 0, 1);

/** Place a rig-space point (x right, y up, z towards the viewer) in the Z-up viewport world. */
export function rigToWorld(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(x, -z, y);
}
/** Character silhouette height in art px, used to pick the default integer zoom. */
const CHAR_ART_H = 88;
export const MIN_CANVAS_SCALE = 1;
export const MAX_CANVAS_SCALE = 24;
/** The 3D orbit is a long lens on purpose: a 45 deg fov puts a 26-unit layer cell inside the
 *  frustum, so each cell is perspective-sheared against itself and the layers stop lining up
 *  with the 2D composite. The default is 20 deg, measured against the shipped capture at one pixel
 *  per art pixel and identical framing (`tools/diff-shipped.mjs` with `SMACK_FOV`), where it is the
 *  best mean overlap of 30 / 24 / 20 / 14 / 10 and lands yaw-0 line work within 0.1%. */
const FOV_3D = 20;
/** The 3D lens, in degrees. `?fov=N` overrides it for measurement. The shipped editor's lens is not
 *  documented anywhere in the install, and the lens is the one framing value that changes how a card
 *  seen at an angle is compressed across its own width without moving the silhouette's outline, so it
 *  has to stay measurable rather than assumed. */
export function fov3d(): number {
  const m = typeof location !== 'undefined' ? /[?&]fov=([\d.]+)/.exec(location.search) : null;
  const v = m ? Number(m[1]) : FOV_3D;
  return Number.isFinite(v) && v > 5 && v < 150 ? v : FOV_3D;
}
/** Default three-quarter angles for 2.5d, and the face-on default for 3d. The shipped editor's 3D
 *  camera opens square onto the character (its default 3D shots are indistinguishable from 2D apart
 *  from the room), so 3D starts at yaw 0 with the room's authored -8 degree tilt. */
const YAW_DEG = 0;
const PITCH_DEG = -8;
const YAW_25D_DEG = 20;
const PITCH_25D_DEG = -15;
/** 2.5d and 3d pitch limits. A layer stack seen from too steep an angle collapses to its top edges:
 *  past ~35 degrees the character stops reading as a character. 3D yaw goes to just under a right
 *  angle because the shipped editor's 3D camera does: its reference shots go round to nearly
 *  side-on, where the fixed cards are foreshortened almost to nothing. */
export const MAX_TILT = 35 * (Math.PI / 180);
export const MAX_YAW_25D = 30 * (Math.PI / 180);
export const MAX_YAW_3D = 88 * (Math.PI / 180);
/** Back wall distance from the rig plane (module scope: the wall grid is anchored to it). */
const WALL_Z = -7;
/** Rig units per grid cell. Grows with a smaller default zoom: the room camera derives its fov
 *  from pxPerUnit, so the cell has to be sized for the framing the editor opens at. Fitted so the
 *  wall pitch measures ~78 px at the default 2D scale, like the shipped editor. */
const ROOM_CELL = 2.1;
/** Room render supersampling: the downsample supplies the antialiasing for the grid.
 *  ?ss=N overrides it for the sweep; the shader's band is scaled so the on-screen stroke
 *  stays constant and only the edge quality changes. */
const ROOM_SS_DEFAULT = 2;
/** Largest render target edge the room pass will use, so a 2x-HiDPI viewport does not ask for an
 *  8K supersampled buffer. */
const ROOM_SS_MAX_EDGE = 4096;
function roomSS(): number {
  const m = typeof location !== 'undefined' ? /[?&]ss=([1-8])/.exec(location.search) : null;
  return m ? Number(m[1]) : ROOM_SS_DEFAULT;
}
/** On-screen grid stroke in px, core plus halo. The shipped editor profiles as a hard 4 px core
 *  with a ~10 px decay; GRID_CORE is the fraction of the band that stays at full intensity. */
const GRID_BAND_PX = 8.5;
const GRID_CORE = 0.25;
/** Grid origin in cells. Fitted against the game's line phase; ?gx / ?gy override it. */
const GRID_ORIGIN = { x: 0, y: 0 };
function gridOrigin(): { x: number; y: number } {
  const q = typeof location !== 'undefined' ? location.search : '';
  const gx = /[?&]gx=(-?[\d.]+)/.exec(q);
  const gy = /[?&]gy=(-?[\d.]+)/.exec(q);
  return { x: gx ? Number(gx[1]) : GRID_ORIGIN.x, y: gy ? Number(gy[1]) : GRID_ORIGIN.y };
}

/**
 * Grid drawn from screen-space derivatives instead of geometry or a texture.
 *
 * The lines are a lattice in world rig units: each plane passes the two world axes it spans, so
 * the back wall, the side walls and the floor all continue the same grid across their seams. A
 * texture would mip away to dashes, a `GridHelper` is capped at one pixel, and world-space quads
 * thin out as the floor recedes; a derivative-based line keeps the game's 2-3 px stroke instead.
 */
function gridMaterial(
  base: number,
  line: number,
  axisU: THREE.Vector3,
  axisV: THREE.Vector3,
  offset: { x: number; y: number },
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      baseColor: { value: new THREE.Color(base) },
      lineColor: { value: new THREE.Color(line) },
      axisU: { value: axisU },
      axisV: { value: axisV },
      offset: { value: new THREE.Vector2(offset.x, offset.y) },
      cell: { value: ROOM_CELL },
      widthPx: { value: (GRID_BAND_PX * roomSS()) / 2 },
      coreFrac: { value: GRID_CORE },
      // The room is lit from above and dies to near-black at the frame edges. A multiplicative
      // vignette is what the shipped editor uses; an additive warm term alone can only brighten.
      uVigFloor: { value: 0.2 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uCentre: { value: new THREE.Vector2(0.5, 0.5) },
      uRadius: { value: 0.5 },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform vec3 baseColor;
      uniform vec3 lineColor;
      uniform vec3 axisU;
      uniform vec3 axisV;
      uniform vec2 offset;
      uniform float cell;
      uniform float widthPx;
      uniform float coreFrac;
      uniform float uVigFloor;
      uniform vec2 uRes;
      uniform vec2 uCentre;
      uniform float uRadius;
      varying vec3 vWorld;

      // 1 on a cell edge, holding full intensity for corePx then ramping out to widthPx.
      // A cell that is too small to resolve on screen fades out instead of merging into a solid
      // wash: that is what keeps a grid seen at a grazing angle (the wall and the far floor in
      // 3d) readable, where a cell can shrink to a couple of pixels.
      float gridLine(vec2 g) {
        vec2 d = max(fwidth(g), vec2(0.000001));
        vec2 px = abs(fract(g - 0.5) - 0.5) / d; // pixels from the nearest cell edge
        vec2 cellPx = 1.0 / d;                  // pixels per cell
        // Profile fitted to the shipped grid: a hard core with a long, soft decay, not a
        // symmetric falloff. The halo is most of the band, which is what gives the lines bloom.
        float corePx = widthPx * coreFrac;
        float ramp = max(widthPx - corePx, 0.0001);
        vec2 line = 1.0 - clamp((px - corePx) / ramp, 0.0, 1.0);
        vec2 fade = smoothstep(vec2(2.0), vec2(6.0), cellPx);
        return max(line.x * fade.x, line.y * fade.y);
      }

      void main() {
        // Project the fragment onto the world lattice: the same cell grid on every plane, so the
        // corners and the floor/wall seam line up instead of restarting at each mesh.
        vec2 g = vec2(dot(vWorld, axisU), dot(vWorld, axisV)) / cell + offset;
        float minor = gridLine(g * 2.0);   // half-cell lines: dim, as in the shipped grid
        float major = gridLine(g);
        vec3 c = mix(baseColor, lineColor, minor * 0.22);
        c = mix(c, lineColor, major);
        vec2 suv = gl_FragCoord.xy / max(uRes, vec2(1.0));
        float rr = length((suv - uCentre) * vec2(uRes.x / max(uRes.y, 1.0), 1.0));
        // Light from above: the wall reads brighter towards the top of the frame.
        c *= mix(1.0, 1.14, smoothstep(0.35, 1.0, suv.y));
        // Multiplicative vignette to near-black at the edges (the shipped room falls to ~15%).
        c *= mix(1.0, uVigFloor, smoothstep(0.5, 1.15, rr));
        // A cool rim around the rig, on top of the vignette: the shipped room brightens towards
        // the character with a cyan cast, not a warm one.
        float wgt = 1.0 - smoothstep(0.0, uRadius, rr);
        c += vec3(6.0, 14.0, 16.0) / 255.0 * wgt;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
}

export function createStage(host: HTMLDivElement): StageState {
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  // Render at the device pixel ratio. Forcing 1 makes the browser upsample the finished canvas on
  // any HiDPI display, which destroys pixel art: one art pixel stops being one uniform block.
  // The 2D view then snaps its integer zoom in *device* pixels (see syncCanvas2d).
  renderer.setPixelRatio(Math.min(3, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  // Two passes into the same frame (room + upscaled rig composite). Three's automatic clear
  // before every render() was wiping the first one, so the grid room and bone overlays
  // never reached the canvas.
  renderer.autoClear = false;
  renderer.setClearColor(BG, 1);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.outline = 'none';
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, -12, 6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xbfd8ff, 0.5);
  fill.position.set(-6, 8, 2);
  scene.add(fill);
  const spriteRoot = new THREE.Group();
  const boneRoot = new THREE.Group();
  scene.add(spriteRoot);
  scene.add(boneRoot);

  const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, -5000, 5000);
  ortho.position.set(0, -100, 0);
  ortho.up.copy(WORLD_UP);
  ortho.lookAt(0, 0, 0);
  const persp = new THREE.PerspectiveCamera(fov3d(), 1, 0.1, 5000);
  persp.position.set(30, -60, 30);
  persp.up.copy(WORLD_UP);

  // Straight-on, square-frustum camera for the rig target in 2D. The room is drawn with the
  // orbiting camera, but the layer billboards must stay face-on or they foreshorten.
  const rigCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -5000, 5000);

  // The shipped editor's viewport is a corner of a grid room: a dark teal floor and back wall
  // carrying bright near-white grid lines, with a cool glow behind the character and emissive
  // strips along the top and left of the frame. Colours are sampled from the in-game Character
  // Editor and matched in chromaticity (G-B small, G-R large) rather than brightness, which the
  // vignette supplies.
  const ROOM_WALL = 0x5f8577; // (95,133,119) sampled on the far wall
  const ROOM_FLOOR = 0x629486; // (98,148,134) sampled on the floor
  const ROOM_LINE = 0xfaffeb; // (250,255,235)
  const BAR_CORE = 0xfaffff; // emissive strip core
  const BAR_HALO = 0x28c6cf; // emissive strip bloom
  // The rig stands with its feet this far above the room origin; the floor is raised to meet them
  // so the character stands on the grid instead of floating above it.
  const FOOT_Z = 0.5;
  // A room, not an endless plane: back, left and right walls around the floor. A 3D orbit then
  // always has a wall behind the character wherever it swings, and 2D still frames the back wall
  // straight on. Its width sets the orbit radius: the camera must stay inside the walls.
  const ROOM_W = 50;
  const ROOM_D = 50;
  const ROOM_H = 45;
  /** Depth of the back wall behind the character. Depth is +Y (into the screen), so the camera sits
   *  in front at negative Y and the room opens towards it. */
  const BACK_DEPTH = 7;
  /** Vertical centre of the back wall. */
  const WALL_Z = ROOM_H / 2 - 4; // low enough that the wall's bottom edge is under the floor

  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const AXIS_Y = new THREE.Vector3(0, 1, 0);
  const AXIS_Z = new THREE.Vector3(0, 0, 1);

  /**
   * A grid plane placed by its centre, facing `normal`, with `up` along the plane's own up.
   * `PlaneGeometry` faces its local +Z with local +Y as its up, which is what `lookAt` orients, so
   * the same helper lays the floor, the back wall and both side walls onto the one world lattice.
   */
  const gridPlane = (
    w: number,
    h: number,
    position: THREE.Vector3,
    normal: THREE.Vector3,
    up: THREE.Vector3,
    axisU: THREE.Vector3,
    axisV: THREE.Vector3,
    base: number,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      gridMaterial(base, ROOM_LINE, axisU, axisV, gridOrigin()),
    );
    mesh.position.copy(position);
    mesh.up.copy(up);
    mesh.lookAt(position.clone().add(normal));
    return mesh;
  };

  // Floor: the XY plane at the height the character stands on, running from the back wall towards
  // the camera.
  const ground = gridPlane(
    ROOM_W,
    ROOM_D,
    new THREE.Vector3(0, BACK_DEPTH - ROOM_D / 2, FOOT_Z),
    AXIS_Z,
    AXIS_Y,
    AXIS_X,
    AXIS_Y,
    ROOM_FLOOR,
  );
  ground.userData.baseColor = ROOM_FLOOR;
  ground.userData.lineColor = ROOM_LINE;
  ground.renderOrder = -12;
  scene.add(ground);

  const wall = gridPlane(
    ROOM_W,
    ROOM_H,
    new THREE.Vector3(0, BACK_DEPTH, WALL_Z),
    new THREE.Vector3(0, -1, 0),
    WORLD_UP,
    AXIS_X,
    AXIS_Z,
    ROOM_WALL,
  );
  wall.userData.baseColor = ROOM_WALL;
  wall.userData.lineColor = ROOM_LINE;
  wall.renderOrder = -31;
  scene.add(wall);

  // The side walls run a little past the back wall so the corner has no hairline gap to see
  // through at a grazing angle.
  const SIDE_D = ROOM_D + 0.1;
  const sideZ = BACK_DEPTH + 0.05 - SIDE_D / 2;
  const wallLeft = gridPlane(
    SIDE_D,
    ROOM_H,
    new THREE.Vector3(-ROOM_W / 2, sideZ, WALL_Z),
    AXIS_X,
    WORLD_UP,
    AXIS_Y,
    AXIS_Z,
    ROOM_WALL,
  );
  wallLeft.userData.baseColor = ROOM_WALL;
  wallLeft.userData.lineColor = ROOM_LINE;
  wallLeft.renderOrder = -31;
  scene.add(wallLeft);

  const wallRight = gridPlane(
    SIDE_D,
    ROOM_H,
    new THREE.Vector3(ROOM_W / 2, sideZ, WALL_Z),
    new THREE.Vector3(-1, 0, 0),
    WORLD_UP,
    AXIS_Y,
    AXIS_Z,
    ROOM_WALL,
  );
  wallRight.userData.baseColor = ROOM_WALL;
  wallRight.userData.lineColor = ROOM_LINE;
  wallRight.renderOrder = -31;
  scene.add(wallRight);

  // Every plane of the room shares one world lattice, so the shader updates below (stroke width,
  // glow centre) and the render loop's visibility toggles only need this one list.
  const grids = [ground, wall, wallLeft, wallRight];

  // Glow behind the character. Cool, not warm: the shipped room's brightening around the rig is
  // a cyan wash, and its only warm pixels are the character itself.
  const glowTex = ((): THREE.Texture => {
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;
    const grad = ctx.createRadialGradient(size / 2, size * 0.58, 0, size / 2, size * 0.58, size / 2);
    grad.addColorStop(0, 'rgba(170,226,226,0.12)');
    grad.addColorStop(0.5, 'rgba(150,205,205,0.07)');
    grad.addColorStop(1, 'rgba(95,140,135,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  })();
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, depthTest: false }),
  );
  glow.position.set(0, BACK_DEPTH - 0.5, ROOM_CENTER_Z);
  glow.up.copy(WORLD_UP);
  glow.lookAt(0, 0, ROOM_CENTER_Z);
  glow.renderOrder = -20;
  scene.add(glow);

  // Emissive strips: one along the top of the back wall, one down the left of the frame. In the
  // shipped editor these are the brightest pixels in the room (near-white core, cyan bloom) and
  // they are most of why the room reads as lit instead of as a wireframe box.
  const barMaterial = (): THREE.ShaderMaterial =>
    new THREE.ShaderMaterial({
      uniforms: {
        coreColor: { value: new THREE.Color(BAR_CORE) },
        haloColor: { value: new THREE.Color(BAR_HALO) },
        coreSize: { value: 0.05 },
        haloSize: { value: 0.34 },
        strength: { value: 0.85 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 coreColor;
        uniform vec3 haloColor;
        uniform float coreSize;
        uniform float haloSize;
        uniform float strength;
        varying vec2 vUv;
        void main() {
          // vUv.y runs across the strip, vUv.x along it.
          float d = abs(vUv.y - 0.5) * 2.0;
          float core = 1.0 - smoothstep(0.0, coreSize, d);
          float halo = 1.0 - smoothstep(coreSize, haloSize, d);
          float ends = smoothstep(0.0, 0.10, vUv.x) * (1.0 - smoothstep(0.90, 1.0, vUv.x));
          vec3 c = mix(haloColor, coreColor, core);
          gl_FragColor = vec4(c, halo * ends * strength);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });

  const barTop = new THREE.Mesh(new THREE.PlaneGeometry(46, 2.4), barMaterial());
  barTop.position.set(0, BACK_DEPTH - 0.06, 10.0);
  barTop.up.copy(WORLD_UP);
  barTop.lookAt(0, 0, 10.0);
  barTop.renderOrder = -22;
  scene.add(barTop);

  // The left strip is vertical: its long side is the plane's local +Y, so it is built 2.4 x 14
  // instead of 14 x 2.4 and needs no extra roll.
  const barLeft = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 14), barMaterial());
  barLeft.position.set(-22.5, BACK_DEPTH - 0.06, 3.0);
  barLeft.up.copy(WORLD_UP);
  barLeft.lookAt(-22.5, 0, 3.0);
  barLeft.renderOrder = -22;
  scene.add(barLeft);

  const lightBars = [barTop, barLeft];

  // Contact shadow under the rig. The screenshots show a soft dark pool at the skates, offset
  // to the right because the key light comes from the left. Multiply blending darkens the floor
  // instead of compositing over it, so the grid stays visible through the shadow.
  const shadowTex = ((): THREE.Texture => {
    const size = 128;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgb(74,82,72)');
    grad.addColorStop(0.45, 'rgb(150,158,146)');
    grad.addColorStop(1, 'rgb(255,255,255)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  })();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(7.4, 3.4),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      blending: THREE.MultiplyBlending,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }),
  );
  // The shadow lies on the floor, so it is the XY plane: local +X is width across the character,
  // local +Y is depth. It sits just behind the feet, under the key light.
  shadow.position.set(1.05, 0.6, FOOT_Z + 0.03);
  shadow.up.copy(AXIS_Y);
  shadow.lookAt(1.05, 0.6, FOOT_Z + 0.03 + 1);
  shadow.renderOrder = -9;
  scene.add(shadow);

  // Blender-style axis gizmo at the character origin: X red, Y green, Z blue. The viewport world is
  // Z up, so blue points up and green runs into the screen (depth).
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
  scene.add(axes);

  const boneDirection = new THREE.Group();
  boneRoot.add(boneDirection);
  // One mesh holds every bone blade: light fill over a dark rim, drawn in the camera plane by
  // updateBoneBlades so it always faces the viewer like the shipped gizmo.
  const boneBlades = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
    }),
  );
  boneBlades.frustumCulled = false;
  boneBlades.renderOrder = 10001;
  boneRoot.add(boneBlades);

  // The shipped editor renders the rig into a 256x256 target, then upscales it with nearest
  // sampling and adds a 1-px outline. That is what keeps rotated pixel art crisp
  // (RT_AnimationRigDetailsView, outlineEnabled/OutlineThickness/GetDynamicOutlineMaterial).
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
      // The outline is one *art* pixel wide, measured on the target, not one screen pixel. At any
      // zoom above 1 a screen-pixel tap falls inside the same target texel, which is why the ring
      // used to vanish: the four neighbour samples returned the centre texel.
      screenTexel: { value: new THREE.Vector2(1 / PIXEL_SIZE, 1 / PIXEL_SIZE) },
      outlineColor: { value: new THREE.Color(0x0b0f14) },
      outlineOn: { value: 1 },
      // Sprite grade. The shipped character material (M_CharacterSprite_MultiAtlas) carries
      // ColorTransformRow1..3, which dims and cools the art towards the room while leaving the
      // black line work untouched. Ours was passthrough, so the sprite read as clip art pasted
      // over the backdrop. Rows are a scale+lift fit against the reference; refit from a native
      // capture if a cleaner one turns up.
      grade: { value: new THREE.Vector3(0.94, 0.98, 1.0) },
      gradeLift: { value: new THREE.Vector3(3 / 255, 5 / 255, 2 / 255) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 screenTexel;
      uniform vec3 outlineColor;
      uniform float outlineOn;
      uniform vec3 grade;
      uniform vec3 gradeLift;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        if (c.a < 0.5) {
          if (outlineOn < 0.5) discard;
          vec4 a1 = texture2D(tDiffuse, vUv + vec2(screenTexel.x, 0.0));
          vec4 a2 = texture2D(tDiffuse, vUv - vec2(screenTexel.x, 0.0));
          vec4 a3 = texture2D(tDiffuse, vUv + vec2(0.0, screenTexel.y));
          vec4 a4 = texture2D(tDiffuse, vUv - vec2(0.0, screenTexel.y));
          float n = a1.a + a2.a + a3.a + a4.a;
          if (n <= 0.0) discard;
          // Dynamic outline (GetDynamicOutlineMaterial): the ring takes the neighbouring
          // sprite colour darkened, not one flat colour.
          vec3 sum = a1.rgb * a1.a + a2.rgb * a2.a + a3.rgb * a3.a + a4.rgb * a4.a;
          gl_FragColor = vec4(mix(outlineColor, sum / n * 0.34, 0.85), 1.0);
          return;
        }
        gl_FragColor = vec4(c.rgb * grade + gradeLift, c.a);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const screenQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), screenMat);
  screenQuad.frustumCulled = false;
  screenScene.add(screenQuad);

  // Art-resolution pass for the tilted views. Rendering the scene at one texel per art pixel and then
  // upscaling with nearest sampling is what keeps the pixel-art look in 3D; drawing straight to a
  // device-resolution canvas turns every art pixel into a resampled smear. The target covers the whole
  // viewport, so nothing is cropped the way the old fixed 26-unit square was.
  const quantTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  const quantScene = new THREE.Scene();
  const OUTLINE_ON = /[?&]outline=outside/.test(typeof location !== 'undefined' ? location.search : '')
    ? 1
    : /[?&]outline=none/.test(typeof location !== 'undefined' ? location.search : '')
      ? 0
      : 2;
  const quantMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: quantTarget.texture },
      texel: { value: new THREE.Vector2(1, 1) },
      outlineColor: { value: new THREE.Color(0x0b0f14) },
      // Scored against the shipped 3D capture at one pixel per art pixel, four combinations:
      // plain/no-ring IoU 82.1% dark 10312, plain/inside 82.3% 9964, scaledUp/no-ring 84.4% 5759,
      // scaledUp/inside 83.1% 9270 - against the capture's 8774. The inside ring over the scaledUp art
      // is the only combination that satisfies both (line work within 6%), so that is the default.
      // Scored with the gizmo excluded out to 2 art px, overlay on both sides (shipped line-work 8774):
      //   no ring   IoU 87.1%  line work 6344 (-28%)
      //   half ring IoU 87.3%  line work 6795 (-23%)   <- default
      //   full ring IoU 86.4%  line work 9978 (+14%)
      // The reference's weight sits between the half and full ring; a 1-px ring is the smallest step
      // the art resolution allows, so half density is the finest control available.
﻿﻿﻿﻿        // Line work (shipped 8774 / 7813 / 5428), overlay excluded to 2 art px, overlay on both sides.
        // Mask widths 55/39/23 x 85 on both sides in every cell below.
        // Fixed density, fixed ring width:
        //   full 10077 / 7426 / 4830   (+15% /  -5% / -11%)   IoU 86.2 / 82.1 / 70.8
        // Ring width scaled by 1/cos(yaw)^0.6:
        //   full 10077 / 8141 / 5603   (+15% /  +4% /  +3%)   IoU 86.2 / 80.8 / 65.0
        // Density 5/6 -> full by 40 deg, on top of that width curve - the default:
        //   adaptive 8927 / 8141 / 5603 ( +2% /  +4% /  +3%)  IoU 86.7 / 80.8 / 65.0
        // The count now tracks within 5% everywhere, and the width curve is what fixes the oblique angles:
        // a card seen at an angle is compressed on one axis, so its line work covers proportionally more of
        // the silhouette. What the ring cannot do is recover the yaw-64 mask IoU (65.0 against 70.8 for the
        // thinner ring): the extra dark pixels the count wants are pixels the reference has bright, so at
        // oblique angles its darkness is interior line work, not silhouette edge, and a screen-space ring
        // can only reach the edge. `?outline=`, `?ringcurve=` and `?ringdensity=` keep every variant scoreable.
      outlineOn: { value: OUTLINE_ON },
      // Ring density: 5/6 of the ring pixels at the front, rising to all of them by 40 degrees of orbit,
      // where the compressed art needs the full ring. `?outline=none|outside` pin the mode and
      // `?ringdensity=N` pins the density, so every variant stays scoreable.
      uRingDensity: { value: 0.8333 },
      // Grade fitted to the shipped 3D capture at one pixel per art pixel: on flat art pixels the
      // shipped render sits within a few units of ours, and the measured signed delta (dR +0.6, dG
      // +5.9, dB -2.7, tone ~200) is cancelled here by scaling those channels.
      grade: { value: new THREE.Vector3(0.937, 0.951, 1.014) },
      gradeLift: { value: new THREE.Vector3(3 / 255, 5 / 255, 2 / 255) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 texel;
      uniform vec3 outlineColor;
      uniform float outlineOn;
      uniform float uRingDensity;
      uniform vec3 grade;
      uniform vec3 gradeLift;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        if (c.a < 0.5) {
          // 1 = ring outside the silhouette; 2 = ring drawn inside, on the art's own edge pixels.
          if (outlineOn < 0.5 || outlineOn > 1.5) discard;
          vec4 a1 = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0));
          vec4 a2 = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0));
          vec4 a3 = texture2D(tDiffuse, vUv + vec2(0.0, texel.y));
          vec4 a4 = texture2D(tDiffuse, vUv - vec2(0.0, texel.y));
          float n = a1.a + a2.a + a3.a + a4.a;
          if (n <= 0.0) discard;
          vec3 sum = a1.rgb * a1.a + a2.rgb * a2.a + a3.rgb * a3.a + a4.rgb * a4.a;
          gl_FragColor = vec4(mix(outlineColor, sum / n * 0.34, 0.85), 1.0);
          return;
        }
        if (outlineOn > 1.5) {
          // Inside ring: an art pixel with a transparent 4-neighbour becomes the outline, so the ring
          // eats the silhouette's edge instead of adding to it. Mode 3 draws it on half the ring pixels
          // (a checkerboard): the reference's line-work weight sits between "no ring" and "full ring",
          // and at art resolution one pixel is the smallest step, so density is the only finer control.
          vec4 b1 = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0));
          vec4 b2 = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0));
          vec4 b3 = texture2D(tDiffuse, vUv + vec2(0.0, texel.y));
          vec4 b4 = texture2D(tDiffuse, vUv - vec2(0.0, texel.y));
          bool edge = b1.a < 0.5 || b2.a < 0.5 || b3.a < 0.5 || b4.a < 0.5;
          float diagonal = floor(vUv.x * 256.0) + 2.0 * floor(vUv.y * 256.0);
          // Density is a continuous dither over six levels: 5/6 of the ring pixels at the front, all of
          // them by 40 degrees of orbit, where the compressed art needs the full ring.
          bool keep = mod(diagonal, 6.0) < uRingDensity * 6.0 - 0.0001;
          if (edge && keep) {
            gl_FragColor = vec4(outlineColor, 1.0);
            return;
          }
        }
        gl_FragColor = vec4(c.rgb * grade + gradeLift, 1.0);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const quantQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quantMat);
  quantQuad.frustumCulled = false;
  quantScene.add(quantQuad);

  // Room pass target. Rendering the room at 2x and letting the GPU filter it down is what gives
  // the grid its antialiased weight (the game's lines are 5 px soft bands, not 1 px hairlines).
  const roomTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  const roomScene = new THREE.Scene();
  const roomQuad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { tRoom: { value: roomTarget.texture } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tRoom;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(tRoom, vUv);
        }
      `,
      depthTest: false,
      depthWrite: false,
    }),
  );
  roomQuad.frustumCulled = false;
  roomScene.add(roomQuad);

  const state: StageState = {
    renderer,
    pixelTarget,
    screenScene,
    screenCam,
    screenQuad,
    quantTarget,
    quantScene,
    quantQuad,
    roomTarget,
    roomScene,
    roomQuad,
    scene,
    spriteRoot,
    boneRoot,
    grids,
    axes,
    ortho,
    rigCam,
    persp,
    sprites: new Map(),
    boneBlades,
    boneSegments: [],
    bonePick: [],
    boneDirection,
    raycaster: new THREE.Raycaster(),
    pointer: new THREE.Vector2(),
    size: { w: 1, h: 1 },
    buffer: { w: 1, h: 1 },
    roomSS: ROOM_SS_DEFAULT,
    mode: '2d',
    orbit: { yaw: 0, pitch: (-8 * Math.PI) / 180, distance: 90, target: new THREE.Vector3(0, 0, ROOM_CENTER_Z + RIG_UP) },
    canvas2d: { scale: 0, sidePx: CANVAS_PX, dxPx: 0, dyPx: 0 },
    pxPerUnit: 0,
    depthScale: 1,
    depthAutoScale: 1,
    gridHue: 92,
    depthDebug: false,
    dragging: null,
    pointerDown: null,
    render: () => {
      syncCamera(state);
      const activeCam = activeCamera(state);
      updateBoneBlades(state, activeCam);
      const params = typeof location !== 'undefined' ? location.search : '';
      // Depth view is a view-space depth map: white near the camera, black far, clamped around the
      // orbit target (the character's centre plane). Every debug shell shares the same window.
      if (state.depthDebug) {
        activeCam.updateMatrixWorld();
        const targetView = state.orbit.target.clone().applyMatrix4(activeCam.matrixWorldInverse);
        const targetDepth = -targetView.z;
        for (const e of state.sprites.values()) {
          for (const mesh of [e.mesh, e.back]) {
            if (!mesh) continue;
            const u = (mesh.material as THREE.ShaderMaterial).uniforms;
            if (u?.uDepthDebug && u.uDepthDebug.value > 0.5) {
              u.uDepthNear!.value = targetDepth - DEPTH_DEBUG_NEAR;
              u.uDepthFar!.value = targetDepth - DEPTH_DEBUG_FAR;
            }
          }
        }
      }
      // The depth view is a diagnostic render of the posed geometry, not the pixel-art composite:
      // the dark outline ring would otherwise trace every layer boundary and break the depth image.
      (quantQuad.material as THREE.ShaderMaterial).uniforms.outlineOn!.value = state.depthDebug ? 0 : OUTLINE_ON;
      (screenQuad.material as THREE.ShaderMaterial).uniforms.outlineOn!.value = state.depthDebug ? 0 : 1;
      // Calibration view (?bare=1): the composited rig alone on the flat clear colour, so its
      // silhouette can be measured exactly instead of guessed from a colour mask over the room.
      const bare = params.includes('bare');
      const room = [...grids, ...lightBars, shadow, glow] as THREE.Object3D[];
      const overlays = [axes, boneRoot] as THREE.Object3D[];
      // Captured before any pass mutates visibility, so the overlays are restored to the caller's
      // choice rather than to their own previous output.
      const bonesWere = boneRoot.visible;
      const spritesWereVisible = spriteRoot.visible;

      if (state.mode !== '2d') {
        // The tilted views are a real camera over a scene, so they take a supersampled-free pass with
        // the main camera. Compositing a fixed 26-unit square here (the old path) cropped any layer
        // that perspective moved outside the box, which is what scattered the characters in 3D.
        //
        // The rig goes into an art-resolution target sized to the whole viewport, then is upscaled
        // with nearest sampling: that is what keeps every art pixel a crisp block, the same way the
        // 2D composite does, without cropping.
        // Art-pass supersampling. Tried at 2x2 to recover the dark line work that oblique yaw eats, and
        // measured not to help (7469 vs 7414 at yaw 0, 5055 vs 5459 at yaw 40), so the pass stays at one
        // target texel per art pixel; `?artsupersample=N` keeps the experiment available.
        const ss = Math.max(1, Math.min(4, Number(/[?&]artsupersample=(\d+)/.exec(params)?.[1] ?? 1)));
        const artPx = (state.pxPerUnit * CANVAS_UNITS) / CANVAS_PX;
        const scale = Math.max(1, Math.min(8, Math.floor(artPx / ss)));
        const qw = Math.max(1, Math.ceil(state.buffer.w / scale));
        const qh = Math.max(1, Math.ceil(state.buffer.h / scale));
        if (quantTarget.width !== qw || quantTarget.height !== qh) quantTarget.setSize(qw, qh);
        // The outline ring is one ART pixel, not one target texel: with a target coarser than the art
        // a single-texel tap shrinks the ring below a pixel at high zoom and stretches it along the
        // compressed axis at an oblique yaw.
        // The outline ring widens with the orbit. Measured, a fixed 1-px ring is 5-11% under the shipped
        // capture's dark-pixel count at 40 and 64 degrees, because a card seen at an angle is compressed
        // on one axis and its line work covers proportionally more of the silhouette; a full 1-px ring
        // cannot express "more than a pixel". Scaling the ring radius by 1/cos(yaw) (softened, and capped
        // so the character does not gain a thick border at the limit) tracks it instead.
        // `?ringcurve=N` sets the exponent, `?ringcurve=0` keeps it fixed.
        const cosYaw = Math.max(0.2, Math.cos(state.orbit.yaw));
        const ringCurve = Math.max(0, Number(/[?&]ringcurve=([\d.]+)/.exec(params)?.[1] ?? 0.6));
        const ringScale = Math.max(1, Math.min(2.6, Math.pow(1 / cosYaw, ringCurve)));
        const ringTexels = Math.max(1, (artPx / scale) * ringScale);
        (quantQuad.material as THREE.ShaderMaterial).uniforms.texel!.value.set(ringTexels / qw, ringTexels / qh);
        // Density rises with the orbit: 5/6 at the front, full by 40 degrees. Pinned by ?ringdensity=.
        const yawDeg = Math.abs(state.orbit.yaw) * (180 / Math.PI);
        const pinned = Number(/[?&]ringdensity=([\d.]+)/.exec(params)?.[1] ?? NaN);
        const density = Number.isFinite(pinned)
          ? Math.max(0, Math.min(1, pinned))
          : 5 / 6 + (1 - 5 / 6) * Math.min(1, yawDeg / 40);
        (quantQuad.material as THREE.ShaderMaterial).uniforms.uRingDensity!.value = density;

        // Room first, at device resolution, so the backdrop keeps its soft grid.
        for (const obj of room) obj.visible = !bare;
        spriteRoot.visible = false;
        boneRoot.visible = false;
        axes.visible = false;
        renderer.setRenderTarget(roomTarget);
        renderer.setClearColor(BG, 1);
        renderer.clear(true, true, true);
        renderer.render(scene, activeCamera(state));
        renderer.setRenderTarget(null);
        renderer.setClearColor(BG, 1);
        renderer.clear(true, true, true);
        renderer.render(roomScene, screenCam);

        // Rig into the art-resolution target, painted in the authored stack order.
        for (const obj of room) obj.visible = false;
        spriteRoot.visible = true;
        billboardSprites(state, activeCamera(state));
        orderSpriteLayers(state, activeCamera(state));
        renderer.setRenderTarget(quantTarget);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, true);
        renderer.render(scene, activeCamera(state));
        renderer.setRenderTarget(null);
        renderer.render(quantScene, screenCam);
        spriteRoot.visible = false;

        // Overlays last, at device resolution: bones and axes are vector gizmos, not art.
        for (const obj of overlays) obj.visible = !bare;
        boneRoot.visible = !bare && bonesWere;
        axes.visible = !bare && bonesWere;
        renderer.render(scene, activeCamera(state));
        // Restore the caller's bone choice before returning. Without this, the next orbit render
        // runs updateBoneBlades while boneRoot is still true, so the blades reappear after the
        // bones checkbox was switched off.
        boneRoot.visible = !bare && bonesWere;
        axes.visible = !bare && bonesWere;
        spriteRoot.visible = spritesWereVisible;
        return;
      }

      // 2D stays a pixel-exact composite: the rig renders into a 256 target with a face-on camera,
      // is upscaled by an integer number of device pixels, and gets a 1-art-pixel outline.
      const rigTargetCam: THREE.Camera = syncRigCamera(state);
      const roomCam: THREE.Camera = state.persp;

      // Pass 1: the rig alone into the 256 target.
      for (const obj of [...room, ...overlays]) obj.visible = false;
      spriteRoot.visible = true;
      renderer.setRenderTarget(pixelTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, true);
      renderer.render(scene, rigTargetCam);
      spriteRoot.visible = false;

      // Pass 2: the room into the supersampled target (never with the overlays, which are drawn
      // once, in pass 4, with the rig camera).
      for (const obj of room) obj.visible = !bare;
      renderer.setRenderTarget(roomTarget);
      renderer.setClearColor(BG, 1);
      renderer.clear(true, true, true);
      renderer.render(scene, roomCam);
      renderer.setRenderTarget(null);

      // Pass 3: downsample the room onto the canvas; the filtering is the antialiasing.
      renderer.setClearColor(BG, 1);
      renderer.clear(true, true, true);
      renderer.render(roomScene, screenCam);

      // Pass 4: the art composite over the room.
      renderer.render(screenScene, screenCam);

      // Pass 5: bone and axis overlays last, on top of the art. The composite is opaque where the
      // rig target has alpha, so drawing them first hid every marker that fell on the character.
      for (const obj of room) obj.visible = false;
      for (const obj of overlays) obj.visible = !bare;
      boneRoot.visible = !bare && bonesWere;
      axes.visible = !bare && bonesWere;
      renderer.render(scene, state.ortho);

      for (const obj of room) obj.visible = !bare;
      boneRoot.visible = !bare && bonesWere;
      axes.visible = !bare && bonesWere;
      spriteRoot.visible = spritesWereVisible;
    },
    dispose: () => {
      for (const e of state.sprites.values()) disposeSprite(e);
      state.sprites.clear();
      boneBlades.geometry.dispose();
      (boneBlades.material as THREE.Material).dispose();
      for (const m of state.bonePick) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      axes.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
      for (const mesh of grids) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      for (const bar of lightBars) {
        bar.geometry.dispose();
        (bar.material as THREE.Material).dispose();
      }
      shadow.geometry.dispose();
      shadow.material.map?.dispose();
      shadow.material.dispose();
      glow.geometry.dispose();
      glow.material.map?.dispose();
      glow.material.dispose();
      pixelTarget.dispose();
      roomTarget.dispose();
      quantTarget.dispose();
      quantQuad.geometry.dispose();
      (quantQuad.material as THREE.Material).dispose();
      roomQuad.geometry.dispose();
      (roomQuad.material as THREE.Material).dispose();
      screenQuad.geometry.dispose();
      (screenQuad.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
    },
  };

  return state;
}

function disposeSprite(entry: SpriteEntry): void {
  entry.mesh.geometry.dispose();
  const material = entry.mesh.material;
  if (Array.isArray(material)) material.forEach((m) => m.dispose());
  else material.dispose();
}

export function activeCamera(state: StageState): THREE.Camera {
  return state.mode === '3d' ? state.persp : state.ortho;
}

export interface StageVec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * The small imperative surface the transform controller needs from the viewport: where a rig-space
 * point lands on screen, what a pointer ray hits on a plane, and the camera basis. Keeping it in
 * stageCore means App never reaches into Three.js internals or the orbit state.
 */
export interface StageApi {
  /** Rig-space point -> CSS client coordinates (the renderer's rect is already included). */
  projectToClient(p: StageVec3): { x: number; y: number };
  /** Client coordinates -> point on the plane through `point` with normal `normal`, in rig space. */
  pointerOnPlane(clientX: number, clientY: number, point: StageVec3, normal: StageVec3): StageVec3 | null;
  /** Camera axes in rig space: forward points into the screen, right/up follow the screen. */
  cameraBasis(): { forward: StageVec3; right: StageVec3; up: StageVec3 };
  /** World units covered by one CSS pixel at the depth of `p` (rig units are the same scale). */
  worldPerPixelAt(p: StageVec3): number;
  viewportSize(): { w: number; h: number };
}

function worldToRigVector(x: number, y: number, z: number): StageVec3 {
  return { x, y: z, z: -y };
}

export function createStageApi(state: StageState): StageApi {
  const rectOf = () => state.renderer.domElement.getBoundingClientRect();

  return {
    projectToClient(p) {
      const rect = rectOf();
      const v = new THREE.Vector3(p.x, p.y, p.z).project(activeCamera(state));
      return {
        x: rect.left + ((v.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - v.y) / 2) * rect.height,
      };
    },

    pointerOnPlane(clientX, clientY, point, normal) {
      const rect = rectOf();
      if (rect.width <= 0 || rect.height <= 0) return null;
      state.pointer.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -(((clientY - rect.top) / rect.height) * 2 - 1),
      );
      state.raycaster.setFromCamera(state.pointer, activeCamera(state));
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        new THREE.Vector3(normal.x, normal.y, normal.z).normalize(),
        new THREE.Vector3(point.x, point.y, point.z),
      );
      const hit = state.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
      return hit ? worldToRigVector(hit.x, hit.y, hit.z) : null;
    },

    cameraBasis() {
      const cam = activeCamera(state);
      const forward = cam.getWorldDirection(new THREE.Vector3());
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      return {
        forward: worldToRigVector(forward.x, forward.y, forward.z),
        right: worldToRigVector(right.x, right.y, right.z),
        up: worldToRigVector(up.x, up.y, up.z),
      };
    },

    worldPerPixelAt(p) {
      const rect = rectOf();
      const cam = activeCamera(state);
      if (rect.height <= 0) return 0;
      if (cam instanceof THREE.PerspectiveCamera) {
        const world = new THREE.Vector3(p.x, p.y, p.z);
        const forward = cam.getWorldDirection(new THREE.Vector3());
        const dist = Math.abs(world.sub(cam.position).dot(forward));
        return (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / rect.height;
      }
      if (cam instanceof THREE.OrthographicCamera) {
        return (cam.top - cam.bottom) / cam.zoom / rect.height;
      }
      return 0;
    },

    viewportSize() {
      const rect = rectOf();
      return { w: rect.width, h: rect.height };
    },
  };
}

/**
 * Paints the layers back to front for the current camera side.
 *
 * The layer stack is only about two rig units deep, so which side of it the camera sits on
 * decides the order; within a layer, the far shell is drawn before the near one. Doing this
 * on the CPU keeps the relief out of the hardware depth buffer, which is what stops a head
 * puff from punching through the hair in front of it (the reasons are in sprites.ts).
 */
/**
 * Turns every layer to face the orbit camera by yaw, keeping its pose roll.
 *
 * The layers are flat quads in the XY plane. Without this, orbiting to the 70-degree limit sees them
 * almost edge-on, so the character collapses to a sliver and whole layers vanish: that is the "it
 * disappears in 3D" report. Yaw-only billboarding keeps the cutout upright (pitch still foreshortens
 * it, which reads as the floor tilting away) and leaves the depth offsets doing the parallax, which
 * is what the 2.5D and 3D views are for.
 *
 * Lives here rather than in sprites.ts so the render loop does not import the module that imports it.
 */
/** Billboard mode for the tilted views. `none` (the default) leaves the cards fixed in the world, so
 *  they foreshorten honestly and read as 3D; `yaw` turns them to face the orbit camera horizontally,
 *  `full` faces them on both axes.
 *
 *  Use `?bb=yaw` for a flat 2.5D look. It keeps the drawn proportions and the seams line up perfectly,
 *  but every card then swivels on its own and the character stops reading as geometry. */
function billboardMode(): 'full' | 'yaw' | 'none' {
  const m = typeof location !== 'undefined' ? /[?&]bb=(full|yaw|none)/.exec(location.search) : null;
  return (m?.[1] as 'full' | 'yaw' | 'none' | undefined) ?? 'none';
}

function billboardSprites(state: StageState, cam: THREE.Camera): void {
  const mode = billboardMode();
  const yaw = new THREE.Quaternion().setFromAxisAngle(WORLD_UP, state.orbit.yaw);
  for (const entry of state.sprites.values()) {
    for (const mesh of [entry.mesh, entry.back]) {
      if (!mesh) continue;
      const base = mode === 'full' ? cam.quaternion : mode === 'yaw' ? yaw : null;
      mesh.quaternion.copy(entry.poseQuat);
      if (base) mesh.quaternion.premultiply(base);
    }
  }
}

/** The shipped editor draws each bone as a pale tapered blade with a dark rim, always facing the
 *  camera, with a bright disc at the joint. Thin lines read as debug scaffolding next to that, so the
 *  blades are rebuilt in the camera's image plane whenever the view or the pose changes. */
function updateBoneBlades(state: StageState, cam: THREE.Camera): void {
  const blade = state.boneBlades;
  const view = cam.getWorldDirection(new THREE.Vector3()).normalize();
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
  const upAxis = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
  const pos: number[] = [];
  const col: number[] = [];
  const RIM = new THREE.Color(0x0b0f14);

  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: THREE.Color): void => {
    for (const v of [a, b, c, a, c, d]) {
      pos.push(v.x, v.y, v.z);
      col.push(colour.r, colour.g, colour.b);
    }
  };

  const bladeQuad = (head: THREE.Vector3, tail: THREE.Vector3, halfHead: number, halfTail: number, colour: THREE.Color): void => {
    const dir = tail.clone().sub(head);
    if (dir.lengthSq() < 1e-8) return;
    dir.normalize();
    const side = new THREE.Vector3().crossVectors(dir, view);
    if (side.lengthSq() < 1e-8) side.copy(right);
    side.normalize();
    quad(
      head.clone().addScaledVector(side, -halfHead),
      head.clone().addScaledVector(side, halfHead),
      tail.clone().addScaledVector(side, halfTail),
      tail.clone().addScaledVector(side, -halfTail),
      colour,
    );
  };

  for (const seg of state.boneSegments) {
    // Dark rim first, then the pale blade inside it: the shipped gizmo is outlined like the art. The
    // blade is about a third of the bone's length across at the head, tapers to a point, and runs a
    // little past the bone's tip, which is how the shipped gizmo reads on long bones.
    const tip = seg.tail.clone().sub(seg.head).multiplyScalar(1.12).add(seg.head);
    // Widths fitted to the shipped gizmo at one pixel per art pixel: its blades cover 249 art px on
    // this pose, so the fill is sized to land on that rather than guessed.
    // Widths fitted to the shipped gizmo's coverage at one pixel per art pixel: 269 art px shipped on
    // this pose, 238 ours at the previous width, so +13% of fill closes it.
    bladeQuad(seg.head, tip, 0.33, 0.10, RIM);
    bladeQuad(seg.head, tip, 0.24, 0.03, seg.color);
    // Joint disc, a camera-facing square at the head.
    const r = 0.165;
    quad(
      seg.head.clone().addScaledVector(right, -r).addScaledVector(upAxis, -r),
      seg.head.clone().addScaledVector(right, r).addScaledVector(upAxis, -r),
      seg.head.clone().addScaledVector(right, r).addScaledVector(upAxis, r),
      seg.head.clone().addScaledVector(right, -r).addScaledVector(upAxis, r),
      seg.color,
    );
  }

  blade.geometry.dispose();
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  blade.geometry = geom;
  blade.visible = state.boneRoot.visible && state.boneSegments.length > 0;
}

/** Rotate the room's grid hue, like the shipped editor's grid hue-shift setting. The base colours are
 *  the fitted teal pair, so 0 leaves the calibrated look untouched. */
export function applyGridHue(state: StageState, degrees: number): void {
  state.gridHue = degrees;
  const shift = (degrees % 360) / 360;
  const base = new THREE.Color();
  const line = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };
  for (const mesh of state.grids) {
    const mat = mesh.material as THREE.ShaderMaterial;
    const baseHex = mesh.userData.baseColor as number | undefined;
    if (baseHex === undefined) continue;
    base.setHex(baseHex);
    base.getHSL(hsl);
    base.setHSL((hsl.h + shift + 1) % 1, hsl.s, hsl.l);
    line.setHex(mesh.userData.lineColor as number);
    line.getHSL(hsl);
    line.setHSL((hsl.h + shift + 1) % 1, hsl.s, hsl.l);
    (mat.uniforms.baseColor!.value as THREE.Color).copy(base);
    (mat.uniforms.lineColor!.value as THREE.Color).copy(line);
  }
}

/** Layer order for the tilted views: `depth` sorts by the layer draw-order key (depthOffset first,
 *  bone z as the tie-break), which is what the shipped editor's per-actor sorting uses; `stack` is
 *  the authored paint order and `depthneg` the depth key flipped. `?sort=stack` keeps the old
 *  authored-stack override for A/B measurement. */
function sortMode(): 'stack' | 'depth' | 'depthneg' {
  const m = typeof location !== 'undefined' ? /[?&]sort=(stack|depth|depthneg)/.exec(location.search) : null;
  return (m?.[1] as 'stack' | 'depth' | 'depthneg' | undefined) ?? 'depth';
}

function orderSpriteLayers(state: StageState, cam: THREE.Camera): void {
  if (state.sprites.size === 0) return;
  // A layer is a slab: a front surface and a back surface, each with its own painted art. Which one
  // the camera sees is decided by the card's own facing, not by the camera's yaw: a pose that spins the
  // card past edge-on (Ari's Jump 2 turns a full turn) points the front surface away from the viewer,
  // and with front faces only the card would simply disappear. The authored stack still decides the
  // order between layers; this only picks the surface within one layer.
  const camDir = cam.getWorldDirection(new THREE.Vector3());
  const normal = new THREE.Vector3();
  // Which order decides who covers whom. The shipped editor spawns one actor per layer and lets the
  // engine sort them by world depth, while the flat frames follow the authored layer stack; the two
  // disagree wherever two layers sit at nearly the same depth (the hip/torso seam). The mode is a
  // switch so the shipped 3D capture can say which one it uses: `?sort=stack|depth|depthneg`.
  const depthOf = (e: SpriteEntry): { spatial: number; bias: number } => ({ spatial: e.spatialDepth, bias: e.depthBias });
  const list = [...state.sprites.values()].sort((a, b) =>
    sortMode() === 'stack'
      ? a.drawIndex - b.drawIndex
      : sortMode() === 'depth'
        ? compareLayerDrawOrder(depthOf(a), depthOf(b))
        : compareLayerDrawOrder(depthOf(b), depthOf(a)),
  );
  for (let i = 0; i < list.length; i++) {
    const entry = list[i]!;
    entry.mesh.renderOrder = 100 + i * 2 + 1;
    if (entry.back) {
      normal.set(0, 0, 1).applyQuaternion(entry.mesh.quaternion);
      const frontFacing = normal.dot(camDir) < 0;
      const mat = entry.mesh.material as THREE.ShaderMaterial;
      const reliefActive = state.depthDebug || (mat.uniforms?.uRelief?.value ?? 0) > 1e-4;
      if (reliefActive) {
        // Draw both halves of a puffed layer at once so orbiting edge-on shows the full symmetric
        // volume instead of hiding the far half behind z = 0. Paint the farther shell first.
        entry.mesh.visible = true;
        entry.back.visible = true;
        entry.back.renderOrder = frontFacing ? 100 + i * 2 : 100 + i * 2 + 1;
        entry.mesh.renderOrder = frontFacing ? 100 + i * 2 + 1 : 100 + i * 2;
      } else {
        entry.back.renderOrder = 100 + i * 2;
        entry.mesh.visible = frontFacing;
        entry.back.visible = !frontFacing;
      }
      entry.back.position.copy(entry.mesh.position);
      entry.back.quaternion.copy(entry.mesh.quaternion);
    } else {
      // No depth map on this layer, so there is no far surface to swap in.
      entry.mesh.visible = true;
    }
  }
}

/** The standard 3D framing: a three-quarter view centred on the rig, at the distance the room is
 *  built for. 3D's equivalent of Blender's numpad 1, so the camera never opens on a stray angle. */
/** Furthest the 3D camera may back off without leaving the room: the back wall is at z = -7 and the
 *  side walls at x = +/-25, and the walls are single sided, so passing one makes the room vanish. */
export function maxOrbitDistance(yaw: number): number {
  const sy = Math.abs(Math.sin(yaw));
  const cy = Math.abs(Math.cos(yaw));
  const sideLimit = 22 / Math.max(0.2, sy);
  const backLimit = 40 / Math.max(0.2, cy);
  return Math.max(MIN_ORBIT_DISTANCE, Math.min(60, sideLimit, backLimit));
}

/** Closest the orbit may come. Below ~12 units the rig camera's fov exceeds 90 degrees and the
 *  per-layer scale across the depth stack swings by a quarter, which reads as the character
 *  stretching rather than as zooming. */
const MIN_ORBIT_DISTANCE = 12;

export function clampOrbitDistance(yaw: number, distance: number): number {
  return Math.max(MIN_ORBIT_DISTANCE, Math.min(maxOrbitDistance(yaw), distance));
}

export function resetOrbit(state: StageState): void {
  state.orbit.target.set(0, 0, ROOM_CENTER_Z + RIG_UP);
  state.orbit.yaw = (YAW_DEG * Math.PI) / 180;
  state.orbit.pitch = (PITCH_DEG * Math.PI) / 180;
  state.orbit.distance = 18;
}

function resetOrbit25d(state: StageState): void {
  state.orbit.target.set(0, 0, ROOM_CENTER_Z + RIG_UP);
  state.orbit.yaw = (YAW_25D_DEG * Math.PI) / 180;
  state.orbit.pitch = (PITCH_25D_DEG * Math.PI) / 180;
}

/**
 * Default 2D integer zoom, in device pixels per art pixel.
 *
 * Fits both axes the way the shipped editor frames the character: the character takes ~55% of the
 * viewport height and the 256 px canvas keeps ~8% margins on the sides. Filling 87% of the height
 * (the old rule) put the canvas 1.23x wider than the stage, so the art was cropped by construction
 * and read as a zoomed-in debug view.
 */
export function defaultCanvasScale(w: number, h: number): number {
  const param = /[?&]scale=(\d+)/.exec(typeof location !== 'undefined' ? location.search : '');
  if (param) return Number(param[1]);
  const byHeight = (0.6 * h) / CHAR_ART_H;
  const byWidth = (0.82 * w) / CANVAS_PX;
  return Math.max(MIN_CANVAS_SCALE, Math.round(Math.min(byHeight, byWidth)));
}

const clampTilt = (rad: number): number => Math.max(-MAX_TILT, Math.min(0, rad));
const clampYaw25d = (rad: number): number => Math.max(-MAX_YAW_25D, Math.min(MAX_YAW_25D, rad));
const clampYaw3d = (rad: number): number => Math.max(-MAX_YAW_3D, Math.min(MAX_YAW_3D, rad));

/**
 * Switches cameras without changing the apparent size of the character.
 *
 * Every mode is driven by one number, `pxPerUnit` at the orbit target: 2D derives it from its
 * integer canvas scale, 2.5D from its ortho frustum and 3D from its fov and orbit distance.
 * Converting on the way in and out is what makes 2D and 3D read as the same view (and stops
 * the character jumping from ~69 to ~45 px per unit the moment the camera tilts).
 */
export function setStageMode(state: StageState, next: StageMode): void {
  if (state.mode === next) return;
  syncCamera(state);
  const h = Math.max(1, state.buffer.h);
  const ppu = state.pxPerUnit > 0 ? state.pxPerUnit : (CANVAS_PX * defaultCanvasScale(state.buffer.w, h)) / CANVAS_UNITS;
  const prev = state.mode;
  state.mode = next;
  applyRoomSuperSample(state);

  if (next === '2d') {
    state.canvas2d.scale = Math.max(
      MIN_CANVAS_SCALE,
      Math.min(MAX_CANVAS_SCALE, Math.round((ppu * CANVAS_UNITS) / CANVAS_PX)),
    );
  } else if (next === '2.5d') {
    state.pxPerUnit = ppu;
    state.orbit.yaw = clampYaw25d(state.orbit.yaw);
    state.orbit.pitch = clampTilt(state.orbit.pitch);
    if (prev === '2d') resetOrbit25d(state);
  } else {
    state.pxPerUnit = ppu;
    state.orbit.yaw = clampYaw3d(state.orbit.yaw);
    state.orbit.pitch = clampTilt(state.orbit.pitch);
    if (prev === '2d') resetOrbit(state);
    // The distance is solved from the zoom the 2D view was showing, so the character keeps its
    // size when the camera tilts. The bound is generous (the long lens needs ~27 units at the
    // default 2D scale) but still respects the walls: clamping it to 20 silently magnified
    // everything by 37%, and an unclamped 60 walks the camera out through a side wall.
    //
    // The 0.8 factor frames the character the way the shipped editor's 3D camera does: measured on
    // its own capture, the character fills 58% of the viewport height, against 53% when the 3D view simply inherits
    // the 2D zoom. Framing matters beyond taste here, because the closer camera is
    // what gives the off-axis art the same perspective squash the shipped captures show.
    state.orbit.distance = clampOrbitDistance(
      state.orbit.yaw,
      (0.8 * h) / (2 * ppu * Math.tan((fov3d() * Math.PI) / 360)),
    );
  }
  syncCamera(state);
}

/** Face-on square-frustum camera for the rig target in 2D (see StageState.render).
 *
 * The frustum is the art canvas itself: 26 rig units across 256 texels, so one art pixel is
 * exactly one target texel at every zoom level. Zoom and pan act on the composite, never on
 * this camera — that is what keeps art pixels from being resampled. */
function syncRigCamera(state: StageState): THREE.Camera {
  const half = CANVAS_UNITS / 2;
  const cz = ROOM_CENTER_Z + RIG_UP;
  state.rigCam.left = -half;
  state.rigCam.right = half;
  state.rigCam.top = half;
  state.rigCam.bottom = -half;
  state.rigCam.near = -5000;
  state.rigCam.far = 5000;
  // The rig camera sits in front of the character, i.e. at negative Y, looking along +Y.
  state.rigCam.position.set(0, -500, cz);
  state.rigCam.up.copy(WORLD_UP);
  state.rigCam.lookAt(0, 0, cz);
  state.rigCam.updateProjectionMatrix();
  return state.rigCam;
}

/**
 * Places the square rig composite on screen, snapped to whole device pixels, and records the
 * resulting mapping so the room and the overlays can be registered to it.
 *
 * Everything here works in *device* pixels, not CSS pixels: the drawing buffer is device-sized,
 * so this is what keeps one art pixel equal to one uniform block of real screen pixels on a 125%
 * or 150% display. The CSS size of the canvas is irrelevant to the snap.
 */
function placeComposite(state: StageState, sidePxDev: number): void {
  const w = Math.max(1, state.buffer.w);
  const h = Math.max(1, state.buffer.h);
  const canvas = state.canvas2d;
  const sidePx = Math.max(1, Math.round(sidePxDev));
  const leftPx = Math.round((w - sidePx) / 2);
  const bottomPx = Math.round((h - sidePx) / 2);
  const cx = leftPx + sidePx / 2;
  const cy = bottomPx + sidePx / 2;

  state.screenQuad.scale.set(sidePx / w, sidePx / h, 1);
  state.screenQuad.position.set((2 * cx) / w - 1, (2 * cy) / h - 1, 0);

  canvas.sidePx = sidePx;
  canvas.dxPx = cx - w / 2;
  canvas.dyPx = cy - h / 2;
}

/** 2D: the art canvas at an integer number of device pixels per art pixel. */
function syncCanvas2d(state: StageState): void {
  const canvas = state.canvas2d;
  if (canvas.scale <= 0) canvas.scale = defaultCanvasScale(state.buffer.w, state.buffer.h);
  const scale = Math.max(MIN_CANVAS_SCALE, Math.min(MAX_CANVAS_SCALE, Math.round(canvas.scale)));
  canvas.scale = scale;
  placeComposite(state, CANVAS_PX * scale);
}

function placeOrbitCamera(
  cam: THREE.Camera,
  orbit: { yaw: number; pitch: number; target: THREE.Vector3 },
  distance: number,
): void {
  const cp = Math.cos(orbit.pitch);
  const sp = Math.sin(orbit.pitch);
  const cy = Math.cos(orbit.yaw);
  const sy = Math.sin(orbit.yaw);
  const t = orbit.target;
  // Z up, camera in front at -Y, orbit around the Z axis. A negative pitch lifts the camera and
  // tilts the view down at the floor.
  cam.position.set(t.x + sy * cp * distance, t.y - cy * cp * distance, t.z - sp * distance);
  cam.up.copy(WORLD_UP);
  cam.lookAt(t);
  cam.updateMatrixWorld();
}

export function syncCamera(state: StageState): void {
  const w = Math.max(1, state.buffer.w);
  const h = Math.max(1, state.buffer.h);
  // Every mode renders the room into a render target, so a pixel in the grid shader is a target
  // pixel: device pixel times the room supersample.
  const ss = state.roomSS;

  if (state.mode === '2d') {
    // 2D is a fixed front view, Blender's numpad 1: the canvas is always centred on the character and
    // the room sits at the shipped editor's authored angle. The orbit camera is deliberately not read
    // here, so the view cannot come back rotated or panned.
    syncCanvas2d(state);
    const pxPerUnit = state.canvas2d.sidePx / CANVAS_UNITS;
    state.pxPerUnit = pxPerUnit;
    const worldH = h / pxPerUnit;
    const worldW = w / pxPerUnit;
    const camX = -state.canvas2d.dxPx / pxPerUnit;
    const camZ = ROOM_CENTER_Z + RIG_UP - state.canvas2d.dyPx / pxPerUnit;

    // Orthographic view camera: pointer maths, bone picking and the overlays all use this.
    state.ortho.left = -worldW / 2;
    state.ortho.right = worldW / 2;
    state.ortho.top = worldH / 2;
    state.ortho.bottom = -worldH / 2;
    state.ortho.near = -5000;
    state.ortho.far = 5000;
    state.ortho.position.set(camX, -500, camZ);
    state.ortho.up.copy(WORLD_UP);
    state.ortho.lookAt(camX, 0, camZ);
    state.ortho.updateProjectionMatrix();

    // The room is a perspective view of a grid corner: its lines converge to a vanishing point, which
    // an orthographic projection cannot reproduce. ?cam=dist,pitch overrides the fit.
    const params = typeof location !== 'undefined' ? location.search : '';
    const camOverride = /cam=([\d.]+),(-?[\d.]+)/.exec(params);
    const dist = camOverride ? Number(camOverride[1]) : ROOM2D_DIST;
    const pitch = camOverride ? (Number(camOverride[2]) * Math.PI) / 180 : ROOM2D_PITCH;
    // fov derived from the canvas scale, so the room keeps the same pixels-per-unit.
    const fov = (2 * Math.atan(worldH / (2 * dist)) * 180) / Math.PI;
    state.persp.fov = fov;
    state.persp.aspect = w / h;
    state.persp.near = 0.1;
    state.persp.far = 500;
    state.persp.updateProjectionMatrix();
    const cp2 = Math.cos(pitch);
    const sp2 = Math.sin(pitch);
    const cy2 = Math.cos(ROOM2D_YAW);
    const sy2 = Math.sin(ROOM2D_YAW);
    const tx2 = camX;
    const tz2 = camZ + (ROOM_UP - RIG_UP);
    state.persp.position.set(tx2 + sy2 * cp2 * dist, -cy2 * cp2 * dist, tz2 - sp2 * dist);
    state.persp.up.copy(WORLD_UP);
    state.persp.lookAt(tx2, 0, tz2);
    state.persp.updateMatrixWorld();
  } else if (state.mode === '2.5d') {
    // 2.5D is the game's orthographic tilt: layers stay planes and the painted depth reads as
    // parallax. The frustum is sized in the shared pxPerUnit, so the character keeps the exact
    // screen size it had in 2D.
    const ppu =
      state.pxPerUnit > 0 ? state.pxPerUnit : (CANVAS_PX * defaultCanvasScale(state.buffer.w, h)) / CANVAS_UNITS;
    state.pxPerUnit = ppu;
    const worldH = h / ppu;
    const worldW = w / ppu;
    state.ortho.left = -worldW / 2;
    state.ortho.right = worldW / 2;
    state.ortho.top = worldH / 2;
    state.ortho.bottom = -worldH / 2;
    state.ortho.near = -5000;
    state.ortho.far = 5000;
    state.ortho.updateProjectionMatrix();
    placeOrbitCamera(state.ortho, state.orbit, 60);
  } else {
    // 3D: long lens, distance solved from the same pxPerUnit by setStageMode / the wheel.
    state.persp.fov = fov3d();
    state.persp.near = 0.1;
    state.persp.far = 5000;
    state.persp.aspect = w / h;
    state.persp.updateProjectionMatrix();
    const d = Math.max(1, state.orbit.distance);
    placeOrbitCamera(state.persp, state.orbit, d);
    state.pxPerUnit = h / (2 * d * Math.tan((fov3d() * Math.PI) / 360));
  }

  // The room brightens towards the rig, so the glow is anchored on whatever the camera is looking at:
  // in 2D that is the canvas centre, and in the tilted views it is the orbit target, so panning moves
  // the glow with the view instead of leaving it behind at the authored origin.
  const focus =
    state.mode === '2d'
      ? new THREE.Vector3(0, 0, ROOM_CENTER_Z + RIG_UP)
      : state.orbit.target.clone();
  const rigPoint = focus.project(state.mode === '2.5d' ? state.ortho : state.persp);
  for (const mesh of state.grids) {
    const mat = mesh.material as THREE.ShaderMaterial;
    mat.uniforms.uRes!.value.set(w * ss, h * ss);
    mat.uniforms.uCentre!.value.set(rigPoint.x * 0.5 + 0.5, rigPoint.y * 0.5 + 0.5);
    mat.uniforms.widthPx!.value = (GRID_BAND_PX * ss) / 2;
  }
}

/** Room supersampling depends on the mode: 2D renders only the room into that target and wants the
 *  downsample for smooth grid lines, while the tilted views render the whole scene into it and must
 *  stay at 1x or the downsample turns every art pixel into a soft gradient. */
export function applyRoomSuperSample(state: StageState): void {
  const edge = Math.max(state.buffer.w, state.buffer.h);
  const maxSS = Math.max(1, Math.floor(ROOM_SS_MAX_EDGE / Math.max(1, edge)));
  state.roomSS = state.mode === '2d' ? Math.max(1, Math.min(roomSS(), maxSS)) : 1;
  state.roomTarget.setSize(
    Math.max(1, Math.round(state.buffer.w * state.roomSS)),
    Math.max(1, Math.round(state.buffer.h * state.roomSS)),
  );
}

export function resizeStage(state: StageState, w: number, h: number): void {
  if (w <= 0 || h <= 0) return;
  state.size = { w, h };
  state.renderer.setSize(w, h, false);
  // The buffer is device sized; every camera and the 2D snap work in these units.
  const buf = state.renderer.getDrawingBufferSize(new THREE.Vector2());
  state.buffer = { w: Math.max(1, Math.round(buf.x)), h: Math.max(1, Math.round(buf.y)) };
  // Pin the CSS box to the exact device size. `width: 100%` rounds to a CSS pixel that may not be a
  // whole number of device pixels (1270 css x 1.25 = 1587.5), and the compositor then resamples the
  // canvas, which is enough to put a blended 1 px seam through every art pixel block.
  const dpr = state.renderer.getPixelRatio();
  state.renderer.domElement.style.width = `${state.buffer.w / dpr}px`;
  state.renderer.domElement.style.height = `${state.buffer.h / dpr}px`;
  // Room supersampling is capped by the largest edge the GPU should be asked for, so a HiDPI viewport
  // does not allocate an 8K buffer for a static backdrop.
  applyRoomSuperSample(state);
  syncCamera(state);
}

export function disposeStage(state: StageState): void {
  state.dispose();
}

export function textureKey(entry: TextureEntry, atlasIndex: number): string {
  return `${atlasIndex}:${entry.x}:${entry.y}:${entry.w}:${entry.h}`;
}







