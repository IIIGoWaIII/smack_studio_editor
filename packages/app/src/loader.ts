import * as THREE from 'three';
import {
  buildFrameDraw,
  parseTextureIndexBinary,
  parseTextureIndexJson,
  toTopLeftOrigin,
  type Animation,
  type CharacterProject,
  type ContentMeasure,
  type FrameDraw,
  type FrameDrawOptions,
  type PxBounds,
  type TextureIndex,
} from '@smack/core';

export interface LoadedCharacter {
  name: string;
  base?: string;
  projectText?: string;
  project: CharacterProject;
  index: TextureIndex;
  atlases: THREE.Texture[];
}

export interface CharacterSource {
  /** URL prefix that serves <base>/<name>/character.txt */
  base: string;
  characters: string[];
  describe: string;
}

interface Manifest {
  characters: string[];
}

/**
 * Two ways to reach characters: the dev server can read the game install directly
 * (/game), and a built app reads a static copy (/characters). Whichever answers with
 * JSON wins, so the same build works under vite dev, vite preview and Tauri.
 */
export async function resolveCharacterSource(): Promise<CharacterSource> {
  const attempts: string[] = [];

  // Prefer the dev server, which reads the game install, so every installed
  // character shows up while developing. A vite restart can briefly answer with the
  // SPA index, so one retry before falling back to the bundled copy.
  const devList = (await tryJson<string[]>('/api/characters')) ?? (await tryJson<string[]>('/api/characters'));
  if (Array.isArray(devList) && devList.length) {
    return { base: '/game', characters: devList, describe: 'game install' };
  }
  attempts.push('/api/characters (vite dev server only)');

  const staticManifest = await tryJson<Manifest>('/characters/characters.json');
  if (staticManifest?.characters?.length) {
    return {
      base: '/characters',
      characters: staticManifest.characters,
      describe: 'bundled copy',
    };
  }
  attempts.push('/characters/characters.json (run npm run setup:characters)');

  throw new Error(
    `No character library found. Tried: ${attempts.join(', ')}. ` +
      `If you are running a build, run "npm run setup:characters" first.`,
  );
}

async function tryJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchOrNull(url: string): Promise<Response | null> {
  const res = await fetch(url);
  return res.ok ? res : null;
}

async function fetchText(url: string, what: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} from ${url}`);
  return res.text();
}

export async function loadCharacter(source: CharacterSource, name: string): Promise<LoadedCharacter> {
  const base = `${source.base}/${encodeURIComponent(name)}`;

  const projectText = await fetchText(`${base}/character.txt`, `character.txt for ${name}`);
  let project: CharacterProject;
  try {
    project = JSON.parse(projectText) as CharacterProject;
  } catch {
    const head = projectText.slice(0, 60).replace(/\s+/g, ' ');
    throw new Error(
      `character.txt for ${name} is not JSON (${base}/character.txt). ` +
        `The server answered with: "${head}". This usually means the character library is not being served.`,
    );
  }

  const index = await loadTextureIndex(base);
  const atlases = await loadAtlases(base, index.numAtlases);
  const heights = atlases.map((t) => (t.source.data as ImageBitmap).height);
  return { name, base, projectText, project, index: toTopLeftOrigin(index, heights), atlases };
}

async function loadAtlases(base: string, count: number): Promise<THREE.Texture[]> {
  const atlases: THREE.Texture[] = [];
  try {
    for (let i = 0; i < Math.max(1, count); i++) {
      const res = await fetchOrNull(`${base}/atlas${i}.png`);
      if (!res) throw new Error(`Missing atlas${i}.png at ${base}`);
      const bitmap = await createImageBitmap(await res.blob());
      const texture = new THREE.Texture(bitmap);
      texture.flipY = false; // ImageBitmap uploads ignore UNPACK_FLIP_Y on some drivers; keep raw top-left and map UVs accordingly.
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.colorSpace = THREE.NoColorSpace;
      texture.needsUpdate = true;
      atlases.push(texture);
    }
    if (!atlases.length) throw new Error(`no atlas png found at ${base}`);
    return atlases;
  } catch (error) {
    for (const texture of atlases) {
      texture.dispose();
      (texture.source.data as ImageBitmap).close();
    }
    throw error;
  }
}

async function loadTextureIndex(base: string): Promise<TextureIndex> {
  // The game rewrites the binary index at runtime, so it is the current one. The
  // JSON form is older and sometimes describes atlas pages that no longer exist.
  const bin = await fetchOrNull(`${base}/texturesDataBinary.txt`);
  if (bin) {
    try {
      return await parseTextureIndexBinary(new Uint8Array(await bin.arrayBuffer()));
    } catch {
      // fall through to the JSON form
    }
  }
  const json = await fetchOrNull(`${base}/texturesData.txt`);
  if (json) return parseTextureIndexJson(await json.text());
  throw new Error(`no texture index at ${base} (texturesData.txt or texturesDataBinary.txt)`);
}

export function drawFrame(
  loaded: LoadedCharacter,
  anim: Animation,
  frame: number,
  opts: FrameDrawOptions,
): FrameDraw | null {
  return buildFrameDraw(loaded.project, loaded.index, anim, frame, opts);
}

/**
 * Measures the opaque pixels of each atlas rect. Layers are drawn inside a 256 px
 * canvas at wildly different scales, so the editor fits that canvas per character
 * using where the artwork actually is.
 */
export function makeContentMeasure(loaded: LoadedCharacter): ContentMeasure {
  const cache = new Map<string, PxBounds | null>();
  return (atlasIndex, rect) => {
    const key = `${atlasIndex}:${rect.x},${rect.y},${rect.w},${rect.h}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    let result: PxBounds | null = null;
    const bitmap = loaded.atlases[atlasIndex]?.source.data as ImageBitmap | undefined;
    if (bitmap) {
      const canvas = document.createElement('canvas');
      canvas.width = rect.w;
      canvas.height = rect.h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(bitmap, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
        const data = ctx.getImageData(0, 0, rect.w, rect.h).data;
        let x0 = rect.w;
        let y0 = rect.h;
        let x1 = -1;
        let y1 = -1;
        for (let y = 0; y < rect.h; y++) {
          for (let x = 0; x < rect.w; x++) {
            if (data[(y * rect.w + x) * 4 + 3]! < 8) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
        result = x1 < x0 ? null : { x0, y0, x1, y1 };
      }
    }
    cache.set(key, result);
    return result;
  };
}
