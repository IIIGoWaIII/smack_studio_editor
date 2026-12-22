// Export panel: choose the canvas size, bake every animation, and write a loadable
// character folder. Inline styles only (no stylesheet or CSS dependency).
//
// The panel is renderer agnostic like the bake module: it renders through the injected
// `drawFrame` when the host supplies one, otherwise through the software renderer over
// the supplied pages. Passing the live `three.Texture[]` from the loader works because an
// atlas input may be an `ImageBitmap` holder (`texture.source.data`); the pages are only
// read once, lazily, on the first action.

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import {
  buildIndex,
  parseWithLexemes,
  type Animation,
  type CharacterProject,
  type ContentMeasure,
  type TextureIndex,
} from '@smack/core';
import {
  extractCells,
  packByTag,
  rescaleProject,
  type CellSize,
  type PackCell,
} from './atlasPack';
import { bakeAnimation, bakeFrame, type BakedSprite, type FrameRenderer } from './bake';
import {
  exportCharacterFolder,
  writeFolderWithFilePicker,
  type CharacterFolder,
  type FolderValidationReport,
} from './characterFolder';
import {
  createImage,
  imageBitmapToPixels,
  scalePixels,
  toPixels,
  type AtlasSource,
  type PixelInput,
} from './pixels';

/** An atlas page: raw pixels, an `ImageData`, or any object holding an `ImageBitmap`. */
export type AtlasInput =
  | PixelInput
  | { readonly source: { readonly data: unknown } };

export interface ExportPanelResult {
  files: CharacterFolder;
  report: FolderValidationReport;
  cellSize: CellSize;
  animations: number;
  frames: number;
}

export interface ExportPanelProps {
  edited?: boolean;
  source?: { base?: string; projectText?: string };
  project: CharacterProject;
  index: TextureIndex;
  /** Page pixels in `atlasIndex` order; `three.Texture` instances are accepted. */
  atlases: readonly AtlasInput[];
  /** True when the source folder shipped `texturesData.txt`, so the export writes one too. */
  hadJsonIndex?: boolean;
  /** Renderer override; defaults to the software rasteriser in `bake.ts`. */
  drawFrame?: FrameRenderer;
  /** Alpha-bbox provider for pivot anchoring; defaults to measuring the supplied pages. */
  measure?: ContentMeasure;
  onExported?: (result: ExportPanelResult) => void;
}

const PANEL: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 12,
  border: '1px solid #3a3f4b',
  borderRadius: 6,
  background: '#16181d',
  color: '#d7dae0',
  font: '12px/1.4 system-ui, sans-serif',
  minWidth: 260,
};

const ROW: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8 };

const BUTTON: CSSProperties = {
  padding: '5px 10px',
  borderRadius: 4,
  border: '1px solid #4a5160',
  background: '#23262d',
  color: '#e6e8ec',
  font: 'inherit',
  cursor: 'pointer',
};

const PRIMARY: CSSProperties = {
  ...BUTTON,
  background: '#2f6f4f',
  borderColor: '#3f8f67',
};

const NOTE: CSSProperties = { color: '#8b93a1', fontSize: 11 };

function atlasPixels(input: AtlasInput): AtlasSource {
  if ('source' in input) {
    const data = input.source.data;
    if (typeof ImageBitmap !== 'undefined' && data instanceof ImageBitmap) {
      return imageBitmapToPixels(data);
    }
    return toPixels(data as PixelInput);
  }
  return toPixels(input);
}

function detectCellSize(index: TextureIndex): CellSize {
  for (const entry of index.entries) {
    if (entry.name.startsWith('Baked_') || entry.name.startsWith('staticSprite_')) continue;
    if (entry.w === entry.h && (entry.w === 256 || entry.w === 512)) return entry.w;
  }
  return 256;
}

function nextTick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** Apply freshly baked frames to the document's `bakedSpriteKeyframesDict_*` arrays. */
function applyBakedKeyframes(project: CharacterProject, baked: Map<number, BakedSprite[]>): void {
  for (let i = 0; i < project.animations.length; i++) {
    const anim = project.animations[i];
    const sprites = baked.get(i);
    if (!anim || !sprites) continue;
    anim.bakedSpriteKeyframesDict_keys = sprites.map(s => s.frame);
    anim.bakedSpriteKeyframesDict_values = sprites.map(s => ({ uniqueId: s.name, x: s.x, y: s.y }));
  }
}

/**
 * Canvas size selector, bake-all and export-folder actions with a progress line.
 *
 * Baking runs one animation per macrotask so the UI can repaint between animations;
 * nothing is written until the user presses the download button.
 */
export function ExportPanel(props: ExportPanelProps): ReactElement {
  const { project, index, atlases, hadJsonIndex, drawFrame, measure, onExported } = props;
  const [cellSize, setCellSize] = useState<CellSize>(() => detectCellSize(index));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Ready.');
  const [bakedCount, setBakedCount] = useState(0);
  const [result, setResult] = useState<ExportPanelResult | null>(null);
  const bakedRef = useRef<Map<number, BakedSprite[]>>(new Map());
  const bakedSizeRef = useRef<CellSize>(cellSize);
  const pagesRef = useRef<AtlasSource[] | null>(null);

  const pages = (): AtlasSource[] => {
    if (!pagesRef.current) pagesRef.current = atlases.map(atlasPixels);
    return pagesRef.current;
  };

  const resetBake = (): void => {
    bakedRef.current = new Map();
    setBakedCount(0);
    setResult(null);
  };

  const generation = useRef(0);
  useEffect(() => {
    pagesRef.current = null;
    resetBake();
    setStatus('Ready.');
    return () => { generation.current++; };
  }, [project, atlases, index]);

  const changeCellSize = (size: CellSize): void => {
    if (size === cellSize) return;
    setCellSize(size);
    resetBake();
    setStatus(`Canvas size set to ${size}. Re-bake to emit ${size} px cells.`);
  };

  const bakeAll = async () => {
    if (busy) return;
    setBusy(true);
    setResult(null);
    bakedRef.current = new Map();
    bakedSizeRef.current = cellSize;
    const version = generation.current;
    const pending = new Map<number, BakedSprite[]>();
    setBakedCount(0);
    let frames = 0;
    const warnings: string[] = [];
    try {
      const pagePixels = pages();
      for (let i = 0; i < project.animations.length; i++) {
        const anim = project.animations[i];
        if (!anim) continue;
        setStatus(`Baking ${i + 1}/${project.animations.length}: ${anim.name}…`);
        await nextTick();
        if (generation.current !== version) return;
        const baked = bakeAnimation(project, index, pagePixels, anim, {
          cellSize,
          kind: 'albedo',
          animIndex: i,
          drawFrame,
          measure,
        });
        if (!baked.sprites.length && anim.bakedSpriteKeyframesDict_keys?.length) {
          throw new Error('Empty replacement for ' + anim.name + '. Original bake retained.');
        }
        pending.set(i, baked.sprites);
        frames += baked.sprites.length;
        warnings.push(...baked.warnings);
      }
      bakedRef.current = pending;
      setBakedCount(frames);
      const suffix = warnings.length > 0 ? ` (${warnings.length} warning(s))` : '';
      setStatus(`Baked ${frames} frame(s) across ${project.animations.length} animation(s)${suffix}.`);
      return true;
    } catch (error) {
      setStatus(`Bake failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const exportFolder = async (): Promise<void> => {
    if (busy) return;
    const startGeneration = generation.current;
    if (needsBake && !(await bakeAll())) return;
    if (generation.current !== startGeneration) return;
    setBusy(true);
    setResult(null);
    const version = generation.current;
    setStatus('Assembling character folder…');
    await nextTick();
    try {
      const pagePixels = pages();
      const sourceCell = detectCellSize(index);
      const replacingBaked = bakedRef.current.size > 0 && bakedSizeRef.current === cellSize;
      const extracted = extractCells(
        { index, atlases: pagePixels },
        sourceCell,
        cellSize,
        replacingBaked
          ? { skip: (entry) => entry.name.startsWith('Baked_') }
          : {},
      );
      const bakedCells: PackCell[] = [];
      for (const sprites of bakedRef.current.values()) {
        for (const sprite of sprites) {
          bakedCells.push({
            key: sprite.name,
            width: sprite.bitmap.width,
            height: sprite.bitmap.height,
            bitmap: sprite.bitmap,
            tag: 'Battle',
          });
        }
      }
      const packed = packByTag([...extracted.cells, ...bakedCells], {
        pageSize: 4096,
        cellSize,
        tag: 'Editor',
      });
      const atlasTags = [...new Set(packed.entries.map((entry) => entry.tag))];
      const nextIndex = buildIndex(packed.entries, packed.pages.length, atlasTags, false);

      const outProject =
        sourceCell === cellSize
          ? structuredClone(project)
          : rescaleProject(project, sourceCell, cellSize).project;
      if (replacingBaked) applyBakedKeyframes(outProject, bakedRef.current);

      const previewSprite = pickPreview(outProject, nextIndex, packed.pages, cellSize, drawFrame, measure);
      const preview = previewSprite?.bitmap;
      const stockIcon = preview ? scalePixels(preview, 128, 128, 'box') : undefined;

      const base = props.source?.base;
      const manifest = base ? await fetch(base + '/assets.json') : undefined;
      const names: string[] = manifest?.ok && manifest.headers.get('content-type')?.includes('json')
        ? await manifest.json() : [];
      if (base && !names.length) throw new Error('Missing asset list. Refresh the character library with npm run setup:characters.');
      const { files, report } = exportCharacterFolder({
        doc: props.source?.projectText ? parseWithLexemes<CharacterProject>(props.source.projectText) : undefined,
        project: outProject,
        index: nextIndex,
        atlases: packed.pages,
        hadJsonIndex: hadJsonIndex ?? names.includes('texturesData.txt'),
        preview: preview ?? createImage(256, 256),
        stockIcon: stockIcon ?? createImage(128, 128),
      });
      for (const name of names) {
        const parts = name.split('/');
        if (!['CustomSounds', 'Projectiles', 'Spritesheets'].includes(parts[0]!)) continue;
        if (parts.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) throw new Error('Invalid asset name');
        const response = await fetch(base + '/' + parts.map(encodeURIComponent).join('/'));
        if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error('Missing asset ' + name);
        files.set(name, new Uint8Array(await response.arrayBuffer()));
      }
      for (const warning of extracted.warnings) report.warnings.push(warning);

      let frames = 0;
      for (const sprites of bakedRef.current.values()) frames += sprites.length;
      const exported: ExportPanelResult = {
        files,
        report,
        cellSize,
        animations: project.animations.length,
        frames,
      };
      if (generation.current !== version) return;
      setResult(exported);
      onExported?.(exported);
      setStatus(
        `Ready: ${files.size} file(s), ${packed.pages.length} atlas page(s), ` +
          `${report.warnings.length} warning(s).`,
      );
    } catch (error) {
      setStatus(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const needsBake = props.edited && !bakedCount && project.animations.some(a => a.bakedSpriteKeyframesDict_keys?.length);
  const download = async (): Promise<void> => {
    if (!result) return;
    setBusy(true);
    try {
      const mode = await writeFolderWithFilePicker(result.files, project.name || 'Character');
      setStatus(mode === 'picker' ? 'Folder written.' : 'ZIP downloaded.');
    } catch (error) {
      setStatus(`Write failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={PANEL}>
      <strong style={{ fontSize: 13 }}>Export character folder</strong>

      <div style={ROW}>
        <label htmlFor="export-canvas-size">Canvas</label>
        <select
          id="export-canvas-size"
          value={cellSize}
          disabled={busy}
          onChange={(event) => changeCellSize(event.target.value === '512' ? 512 : 256)}
          style={{ ...BUTTON, padding: '3px 6px' }}
        >
          <option value="256">256 (shipped)</option>
          <option value="512">512 (experimental)</option>
        </select>
        <span style={NOTE}>baked {bakedCount} frame(s)</span>
      </div>

      <div style={ROW}>
        <button type="button" style={BUTTON} disabled={busy} onClick={() => void bakeAll()}>
          Bake every animation
        </button>
        <button type="button" style={PRIMARY} disabled={busy} onClick={() => void exportFolder()}>
          Export character folder
        </button>
      </div>

      <button type="button" style={BUTTON} disabled={busy || !result} onClick={() => void download()}>
        Download folder
      </button>

      {needsBake && <div style={NOTE}>Export will bake the edited character to refresh its battle sprites.</div>}
      <div style={NOTE}>{status}</div>

      {result && result.report.warnings.length > 0 ? (
        <ul style={{ margin: 0, paddingLeft: 16, color: '#d9b36a' }}>
          {result.report.warnings.slice(0, 8).map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}

      {cellSize === 512 ? (
        <div style={{ color: '#d9b36a', fontSize: 11 }}>
          512 px is experimental: the unmodified game caps layer canvases at 256.
        </div>
      ) : null}
    </div>
  );
}

function pickPreview(
  project: CharacterProject,
  index: TextureIndex,
  pages: readonly AtlasSource[],
  cellSize: CellSize,
  drawFrame: FrameRenderer | undefined,
  measure: ContentMeasure | undefined,
): BakedSprite | null {
  const anim: Animation | undefined = project.animations[0];
  if (!anim) return null;
  try {
    return bakeFrame(project, index, pages, anim, 0, { cellSize, kind: 'albedo', drawFrame, measure });
  } catch {
    return null;
  }
}
