# Headless io CLI

Runnable with the repo's existing `tsx` (no build step, no extra dependencies). Run every
command from the repo root so workspace resolution (`@smack/core`, `pngjs`) works.

Node 22+ / 24. `npm install` once at the root.

## Validate a character folder

```powershell
npx tsx packages/cli/validate.ts "D:\Games\SteamLibrary\steamapps\common\Smack Studio\Data\Characters\Ari"
```

Reads `character.txt`, the binary index (JSON fallback), and every `atlasN.png` the index
addresses; converts the index to top-origin; runs the same validation the export panel
uses. Exits `0` when loadable, `1` on errors.

## Round-trip the document and the binary index

```powershell
npx tsx packages/cli/roundtrip.ts "D:\Games\SteamLibrary\steamapps\common\Smack Studio\Data\Characters\Ari"
npx tsx packages/cli/roundtrip.ts "D:\Games\SteamLibrary\steamapps\common\Smack Studio\Data\Characters\Ari" --write packages/cli/out/ari-character.txt
```

Re-exports the parsed document with `exportCharacter` and re-encodes the index with
`encodeTextureIndexBinary` (both `node:zlib` deflate and the stored-block fallback),
then re-reads both. Reports the first text difference and the count; document text is
expected to differ because shipped floats carry 17-digit float32 noise. Fails (`1`) if a
parsed value or an index record changes. Prints a stub message and exits `2` if the core
exporter is unavailable.

## Bake one animation

```powershell
npx tsx packages/cli/bake.ts "D:\Games\SteamLibrary\steamapps\common\Smack Studio\Data\Characters\Ari" 11
npx tsx packages/cli/bake.ts "D:\Games\SteamLibrary\steamapps\common\Smack Studio\Data\Characters\Ari" 11 512 --out packages/cli/out/ari-bake-512
```

`<animIndex>` is the index into `animations[]` (Ari `11` = "Down A"). `[cellSize]` is
`256` (default) or `512`; `--cell 256|512` also works. Writes, under
`packages/cli/out/<folder>-bake-<index>/` by default:

- `atlasN.png` — packed `Battle` pages (shelf packed, 4096);
- `texturesDataBinary.txt` — the index those pages need;
- `bakedKeyframes.json` — `bakedSpriteKeyframesDict_keys/_values` plus skipped frames.

The software renderer in `packages/app/src/io/bake.ts` is used; it never imports three.

## Repack 256 <-> 512

```powershell
npx tsx packages/cli/repack.ts "D:\Games\SteamLibrary\steamapps\common\Smack Studio\Data\Characters\Ari" 256 512 --out packages/cli/out/ari-512
npx tsx packages/cli/repack.ts packages/cli/out/ari-512 512 256 --out packages/cli/out/ari-back-256
```

Rescales the layer cells (nearest when growing, box filter when shrinking), multiplies
`depthOffset` / `maxDepth*` / canvas and sprite offsets by the scale factor, repacks per
tag and writes a complete folder (`character.txt`, `atlasN.png`, binary index, JSON index
only when the source had one, preview/stock icon when present).

## Verify the binary index writer

```powershell
npx tsx packages/cli/verify-index.ts "D:\Webapps\smack_studio_editor\Ari-character_ref"
npx tsx packages/cli/verify-index.ts "D:\Games\SteamLibrary\steamapps\common\Smack Studio\Data\Characters\Ari"
```

Parses a real `texturesDataBinary.txt` with the core reader, re-encodes the same records,
re-reads the output and requires an exact record-set match (name, page, rect, tag) for both
the deflate and stored-block writers. This is the round-trip test for
`packages/app/src/io/atlasIndex.ts`.

## Notes

- Output goes under `packages/cli/out/` unless `--out` is given; nothing is written over
  an input folder.
- The 512 canvas is experimental: the shipped game caps layer canvases at 256, and
  `validate` warns (it does not fail) so a 512 folder can still be inspected.
- `packages/app/src/io/characterFolder.ts` writes `texturesData.txt` only when the source
  folder shipped one, because the binary form is the one the game trusts.
