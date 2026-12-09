# Sprite layers and the texture atlas

Reverse-engineering pass over the shipped sprite-layer/atlas subsystem, 2026-12-08. Evidence is
shipped data plus the repro tools in `tools/` (this pass adds `atlas-scan`, `atlas-pages`,
`index-vs-pixels`, `layer-census`, `page-fill`); no runtime instrumentation. Each number comes from
a command in **Evidence**.

## What the shipped editor has

- **Two to four atlas pages per character:** 63 `atlas*.png` across 26 folders — 57 at 4096x4096,
  4 at 2048x2048, 1 at 1024x1024, 1 at 512x512. Page size is a per-page property.
- **One index per character, in one or both forms:** 25 folders ship `texturesDataBinary.txt`,
  5 also `texturesData.txt`; Blank ships only JSON (0 entries), Ari only the binary.
- **83,395 entries** over 25 binary indexes: for the 16 playable characters 50,184
  `Baked_Animation_*`, 10,012 `staticSprite_*`, 2,996 layer-canvas entries; with the nine templates
  67,707 / 11,466 / 1,060 albedo + 1,054 each of `scaledUp`/`depth`/`boneWeight`.
- **4,222 entries are 256x256** — exactly the layer canvases; nothing is wider or taller than 256
  (`maxW=maxH=256`). The rest are trimmed packed sprites (8,697 distinct sizes) plus 2,052 fully
  transparent `1x1` placeholders.
- **Compositing:** `BaseTextureAtlasMaterial(_effectLayers)`, `TextureAtlasList`,
  `StaticSpriteSheetRenderTarget1..4`, `AnimationRigLayerFront/BackTexture`, `ScaledUp/Depth/BoneWeight`
  key/value pairs.

## Index formats

### JSON form

```
{ "textureEntryList": [ { "name": "...", "texture": "Texture2D'/Engine/Transient.Texture2D_2146899177'",
    "atlasIndex": 0, "textureX": 0, "textureY": 3840, "textureWidth": 256, "textureHeight": 256,
    "tag": "Editor" } ], "numAtlases": 2, "atlasTags": ["Editor","Battle"] }
```

`tag` is `Editor` or `Battle` **per entry, not per page** (Antagon `a0:Editor a1:Battle a2:Editor
a3:Battle`). `texture` is a transient UObject path (2,052/2,052 in Antagon) — session residue,
never durable. `numAtlases` is unreliable: Antagon says 2 with 4 pages on disk.

### Binary form

Outside the payload: magic `C1 83 2A 9E`, then 12 bytes of zero/`02` (`00 00 00 00 00 00 02 00 00
00 00 00` in Ari and Cora). The payload is a run of zlib streams inflating to at most 131,072 bytes
each: 22 files are one 128 KB block plus a tail; Katsuro and Lotus have two full blocks plus a tail.
Records are `u32 totalPayloadSize`, `i32 count`, then per record `i32 nameLen (incl. NUL) + bytes`,
`i32 atlasIndex, x, y, w, h`, `i32 tagLen (incl. NUL) + bytes` — little endian, no padding.

Worked decode — Ari record 0 (`npx tsx tools/atlas-pages.ts Ari-character_ref`):

```
  0  a5 fc 02 00 48 0d 00 00 0b 00 00 00 4c 61 79 65   ....H.......Laye
 16  72 36 5f 30 5f 30 00 00 00 00 00 00 0f 00 00 00   r6_0_0..........
 32  05 00 00 00 01 00 00 00 01 00 00 07 00 00 00 45   ...............E
 48  64 69 74 6f 72 00 0b 00 00 00 4c 61 79 65 72 36   ditor.....Layer6
```

`0..3` = 195,749 payload size; `4..7` = 3,400 records; `8..11` = 11 (name+NUL); `12..21`
`Layer6_0_0`, `22` NUL; `23..26` atlasIndex 0; `27..30` x 3840; `31..34` y 1280; `35..38` w 256;
`39..42` h 256; `43..46` tagLen 7; `47..52` `Editor`, 53 NUL; next record at 54. All 83,395 names
are ANSI (0 UTF-16, 0 empty, 0 duplicates). The last stream may carry up to 4 bytes of tail padding
(Cora declared 203,760, decoded 203,764), so trust the declared size. No `numAtlases`/`atlasTags`
field exists — derive `max(atlasIndex)+1` and the distinct tags.

### Do the two forms agree? No — the JSON is stale

- **Antagon: 0 of the 1,949 names present in both forms share a rect**, with 2,052 JSON records
  against 3,503 binary ones (Lotus 1,488 vs 4,783). Kaien 3/2,056, Lotus 0/1,393, Spry 5/1,835,
  Granite template 0/104; the lone y-flip "match" is a 1x1 transparent placeholder.
- Scoring each rect by the content its name implies: Kaien binary 3,284/3,335 (albedo 45/46,
  scaledUp 46/46, depth 46/46, boneWeight 46/46) vs JSON 2,006/2,261 with **albedo 0/30, depth
  0/30, boneWeight 0/30** (981/2,261 if JSON y is read as top-origin, so JSON is bottom-origin
  too). Spry 2,756/2,840 vs 1,667/1,841: the JSON's layer rects moved, its sprite rects did not.

## Naming and variant families

**One rule:** `<layerUniqueId>_<configIndex>_<side>`, with an optional infix
`<layerUniqueId>_<config>_scaledUp|depth|boneWeight_<side>`. The prefix is the layer's own
`uniqueId` from `character.txt`: `Layer6` for Ari, `AnimRig_AnimRig_0_Animation_0` for
Buster/Cora/Granite/Tate. Buster's 15 prefixes match its 15 `animationRigLayers[].uniqueId` values
verbatim, and Spry/Tate mix both styles in one character (Spry 6 `Layer` + 18 `AnimRig` configs),
so the `Layer` prefix must never be assumed — copy the layer id, never re-derive it.

| shape | 16 chars | 26 folders | role |
| --- | --- | --- | --- |
| `Baked_Animation_<anim>_<frame>` | 50,184 | 67,707 | rig baked to a frame, tag `Battle`, pages 1+ |
| `staticSprite_Animation_<anim>_<frame>` | 10,012 | 11,466 | frame placed from the sheet surface, tag `Editor` |
| `<id>_<cfg>_<side>` | 512 | 1,060 | 1x albedo canvas |
| `<id>_<cfg>_scaledUp_<side>` | 508 | 1,054 | zoomed re-render of the same canvas |
| `<id>_<cfg>_depth_<side>` | 508 | 1,054 | per-pixel depth field |
| `<id>_<cfg>_boneWeight_<side>` | 508 | 1,054 | per-pixel bone weight |

`atlas-family-counts.ts` keys its classifier on `^Layer\d+`, so its 512/508 figures are the
`Layer`-style subset and the 960 `AnimRig_*` cells land in `other` (corrected split 752/748/748/748).

- **Eight cells per configuration:** albedo, scaledUp, depth, boneWeight x side 0/1. Exact where
  counted (Ari 22 configs = 176 cells, Eben & Flo 38 = 304, Lotus 26 = 208); Antagon is 6 short of
  30x8, Katsuro 6 short of 33x8 (some sides never authored).
- **`<side>` is not a mirror.** Silhouette IoU side 0 vs 1: Ari 34/95 identical, 0/95 X-mirrored;
  Antagon 31/110 identical, 0 mirrored — back art is authored separately.
- **`_scaledUp_` is the higher-resolution variant, but a zoom window, not a second canvas.** Bbox
  ratio scaledUp/albedo over 59 configs: Ari (22) 4x:3, 8x:16, 16x:3; Antagon (29) 2x:1, 4x:11,
  8x:7, 16x:7, 32x:1; Granbag (8) 4x:4, 8x:4. Anchored top-left in 55/59, i.e. clipped to 256
  (`Layer4_0`: albedo 26x32 at (119,43) -> scaledUp 208x256 at (0,0)).
- **Content signatures** (Ari, 44 configs): albedo alpha coverage 0.009-0.02 — a 66 px-tall
  character sits tiny on a 256 canvas; scaledUp 0.11-0.67. Depth has **alpha 255 everywhere**,
  r=g=b, mean 12-87, sd 29-85: a full-canvas field, not a masked silhouette (the master
  inventory's "black outside the silhouette" is wrong). boneWeight is also alpha 255 everywhere
  with **r=g=0, weight in the blue channel** (B 59-233, 60-80% zero), so "grayscale" is wrong too.
  `1x1` entries are vacant frames that still occupy a record.

## Atlas geometry and the 256 cap

- **Grid:** 4096 = 16x16 cells of 256. All 4,222 layer cells are exactly on it (x%256==0 and
  y%256==0 for 4,222/4,222); packed sprites are not (19/79,173, 0.0%).
- **One packer, one page:** 0 rect overlaps between cells and sprites on every page checked (Ari,
  Antagon, Eben & Flo) and 0 among cells. Ari `atlas0` = 624 entries (176 cells = 68.8% of the
  grid + 448 packed sprites), 80.0% of pixels covered; `atlas1` = 2,776 baked frames, 83.1%.
- **Spill:** Eben & Flo has 304 cells; `atlas0` is exactly 256/256 (100% of grid and fill) and 48
  cells continue on `atlas1`; its `atlas2` is 96.7% full.
- **The y-origin is per page.** On every page `max(y+h)` equals that page's height exactly (4096,
  2048, 1024, 512), so `y_top = pagePNGHeight - y - h`. `tools/crop-textures.ts` hardcodes 4096
  and is wrong for Granbag `atlas1`, Antagon `atlas3`, Dagen/Lotus `atlas2`, Lotus `atlas3`,
  Granite `atlas2`.
- **Where 256 comes from:** the layer canvas, and nothing else. The cell unit is 256 because each
  canvas is allocated as one cell (8 per config), which is why cell origins are multiples of 256
  and why 4,222 cells exist for 530 configurations. No 512/1024/2048 constant sits next to any
  sprite/canvas name; `SpriteSheetSize`, `MaxTextureSize`, `CanvasSize` are absent from the string
  table, and the only 256 literal is `"Limit of 256 sprites per animation has been reached!"`.
  Its code site is `0x141644515` inside the content-add function at `0x141643320`, reached
  from the "Add projectile" handler at `0x1416a8217` (observed). The trace below shows the
  guard is not a count comparison at all, so this is an editor-side message string, not a
  pixel-size test.

### The 256-sprite guard is not a count comparison (observed)

Disassembly of the whole containing function (`0x141643320`, 1,394 instructions through
`0x141644700`) contains **no `cmp ..., 0x100`** — the only 256 values in it are stores
(`mov word ptr [rsp+0x58], 0x100` and siblings), not tests. The message block is guarded by:

```
0x1416444ac  mov  r8d, dword ptr [rbp + 0xa8]   ; content index
0x1416444b3  cmp  r8d, -1
0x1416444b7  jne  0x141644677                   ; only the "not found" case continues
0x1416444bd  call 0x1416b14e0                   ; singleton getter
0x1416444c2  cmp  dword ptr [rax + 0x3b6e8], 0
0x1416444ca  je   0x1416445c4                   ; skip message when the flag is zero
```

The flag at `[singleton+0x3b6e8]` is read in **50 places in `.text` and written in none** —
a full sweep for that displacement (`tools/pe_disp_refs.py 0x3b6e8`) returns 43 `mov` loads
and 7 `cmp`, zero stores. A `cmp reg, 0x100` / `0xff` / `0x101` sweep over all 17,322,226
decoded instructions (`tools/pe_limit_scan.py`) finds no site in this function either.

Conclusion: the message is guarded by an "index not found" sentinel plus a flag that this
build never sets at that offset, so the 256-sprite limit is **not enforced by a literal
256 comparison** on this path. The number in the string is a UI label. That reinforces the
512 verdict below: nothing in the shipped code caps the canvas at 256.
- **Size hooks are generic:** `bResizeSpriteDataToMatchTextures`, `GetRenderTargetSize`/
  `SetRenderTargetSize`, `ScaledUpTextures`, `GetCurrentScaledUpTexture`,
  `DynamicSpriteScaledUpTextures_array`, `ExportResolutionScale`/`bOverrideExportResolutionScale`,
  plus engine `EPaperSpriteAtlasPadding`/`PaperSpriteAtlasSlot`.
- **Reading (inference):** the pipeline is sized from the entry rect and render targets are created
  per layer (`AnimationRigLayerFront/BackTexture`), so 512 means allocating 512 cells (a 4096 page
  then holds 8x8 = 64) and feeding a 512 source to the material; nothing forbids it, nothing proves
  the runtime accepts it.
- **Requirement 4 verdict:** author and bake at 512+ (project setting), keeping 256 as the
  export/compat target. A 512 character ships only after three in-game checks: (a) a 512x512 entry
  loads unclamped, (b) the layer render target honours 512, (c) bake/UV use the entry size, not a
  constant. Make `_scaledUp_` a real 2x/4x canvas, not a clipped 256 window.

## Spritesheet import

Binary surface: `AddSpriteSheet`, `RemoveSpriteSheet`, `ReloadSpriteSheets`, `LoadedSpriteSheets`,
`spriteSheets`, `staticSpriteSheets`, `SpriteSheetData`, `spriteSheetTexture`, `SpritesheetScale`,
`ImportSpritesToCurrentAnimation`, `AddSpriteToCurrentFrame(AsSelection)`,
`FlipSelectedSpriteX/Y`, `GetSpriteRegionFromClick`, `GetTextureWithBackgroundRemoved`,
`USpriteSheetListPaneWidget`, `/Spritesheets/`, and the pane flags
`SpritesheetPaneDragToSelect|AutoRemoveBackground|CenterAtOrigin|ReverseDirection|ClearCurrentContent|KeepPaneOpen`.

Each character has `Spritesheets/*.png` (Ari: `Ari.png` 500x500, `Ari Tornado.png`) — the only
durable sheet identity. The document stores no sheet name: `animations[].staticSpriteSheets` (16
non-empty arrays in Ari, 24 in Lotus) holds transient paths like
`Texture2D'/Engine/Transient.Texture2D_57771'`, so loading must re-scan the folder (`ReloadSpriteSheets`).
Workflow (inference from names and shape): the artist paints a sheet, it is loaded and listed, a
drag yields a region (`SpritesheetPaneDragToSelect`), the region is trimmed and written into the
atlas as `staticSprite_Animation_<anim>_<frame>` (background removal via
`GetTextureWithBackgroundRemoved`), and the sprite keyframe records the sheet cell. Ari has 448
`staticSprite_*` entries and 448 non-empty sprite-keyframe `contentList` records — 1:1. Caveat:
none matched the shipped sheets pixel-for-pixel (`tools/sheet-locate.ts`: best RMS 70-120 over 4
probes), so the sheet->atlas transform is composited/rescaled or sourced elsewhere — unverified.

### Sprite keyframes vs the rig layer pipeline

Ari: 296 timelines of which 23 are `Sprite`; 467 sprite keyframe frames, 448 with content. Each
content is `{uniqueId, timelineId, packedWidth, packedHeight, packedTopLeftXOffset,
packedTopLeftYOffset, atlasX, atlasY, cellIndex, effectGlowMultiplier, effectOpacity, effectScale,
effectOffsetX/Y/Z}`, wrapped in `{contentList, overrideCanvasScale, overrideCanvasOffsetX/Y/Z,
tweenDisabled}`. Measured over 448 contents: `uniqueId` always "" (unused); `packedWidth` 14-143
(96 distinct), `packedHeight` 90 distinct, offsets 130/114 distinct; `atlasX`/`atlasY` are exactly
{0, 256, …, 1792} — **sheet cell grid coordinates, not atlas pixels**; `cellIndex` 0-106+ (107
distinct); effects vary per key (glow 0.3-15.5, opacity 0-1, scale 0.75-1.8, offsets -1300..1000);
`overrideCanvasScale` 1 and `tweenDisabled` false everywhere in Ari but both are per-frame fields.
A rig keyframe stores one entry per layer instead (`layerFrameDatas[]`, pixels from that layer's 8
cells); separate categories and timelines (`spriteKeyframesDict_*` 934 frames vs
`animationRigKeyframesDict_*` 1,290), hence both `AddEmptySpriteKeyframe` and
`AddEmptyAnimationRigKeyframe`.

## What our editor needs

1. **Read both forms, prefer the binary** — JSON is a fallback only; `max(atlasIndex)+1`, not `numAtlases`.
2. **Per-entry, per-page y-origin** — top-origin internally, convert with the page's real PNG height.
3. **Names are `<layerUniqueId>_…`** — copy the id, support both styles and mixes, keep 8 cells/config.
4. **One packer** — cells grid-aligned, sprites trimmed, no overlap, spill to a new page when full.
5. **Author and bake at 512+** with a per-project canvas size; 256 stays the export target until the
   in-game 512 test passes; `_scaledUp_` becomes a real 2x/4x canvas.
6. **Write both index forms** — exact JSON field names, no invented `texture` paths; binary magic,
   4+12 header bytes, `[u32 total][i32 count][records]`, 128 KB zlib blocks, ANSI FStrings with the
   NUL counted, records in allocation order.
7. **Preserve untouched entries** at record+pixel level (same name/rect/tag and identical pixels,
   same page); file-level byte identity is impossible once blocks recompress.
8. **Durable sheet references** — the sheet filename, not transient `Texture2D'/Engine/Transient…'`.

## Open questions

- Does the runtime clamp a 512x512 entry, and is the render target sized from the entry or a constant?
- Why is the JSON stale for layer canvases yet plausible for sprites (Kaien scaledUp 30/30, albedo
  0/30)? Guess: the JSON writer logs a fresh allocation, the binary writer the packed result.
- What consumes `_scaledUp_`? "Zoomed patch clipped to 256" only makes sense as a close-up LOD
  (`GetCurrentScaledUpTexture`), but that is unverified. Is the 4-byte tail padding a writer bug?
- `atlasX/atlasY/cellIndex` look like sheet-cell coordinates, yet the 0..1792 grid does not match
  the 500x500 sheets and no packed sprite could be reproduced from a sheet.

## Evidence

| Claim | Source | Path / string | Number |
| --- | --- | --- | --- |
| 16-character family totals | `tools/atlas-family-counts.ts` | Data/Characters/* | baked 50,184; static 10,012; albedo 512; variants 508 x3; other 960 |
| 26-folder totals, 25 binary indexes | `tools/atlas-scan.ts`, `tools/name-patterns.ts` | Characters*, *_template, *_special | 83,395; 67,707 / 11,466 / 1,060 / 1,054 x3 |
| Naming rule = layer uniqueId, two styles | `tools/animrig-naming.ts`, `tools/atlas-family-counts.ts` | Buster, Spry, Tate | 15 ids match; 176 AnimRig entries = 22 cfg x 8; Spry 6 Layer + 18 AnimRig |
| 4,222 cells, 256x256, all on grid | `tools/atlas-scan.ts`, `tools/grid-align.ts` | all indexes | 4,222/4,222; maxW=maxH=256; sprites 19/79,173 |
| Ari 3,400 = 176 + 448 + 2,776 | `tools/list-texture-names.ts`, `tools/texture-size-histogram.ts` | Ari-character_ref/texturesDataBinary.txt | 176 / 448 / 2,776; `256x256 x176`, `60x88 x95`, `1x1 x44` |
| Binary layout + worked decode; all names ANSI | `tools/atlas-pages.ts`, `tools/fstring-stats.ts`, `tools/core-parser-check.ts` | Ari payload; 25 files | total 195,749; count 3,400; record 46 B; blocks 131,072+64,681; 0 UTF-16, 0 dup; parser 25/25 |
| JSON stale vs binary; transient `texture` paths | `tools/atlas-family-counts.ts`, `tools/index-vs-pixels.ts`, `tools/json-index-scan.ts` | Antagon, Kaien, Spry | 0/1,949; 3,284/3,335 vs 2,006/2,261; albedo 0/30; 2,052/2,052 transient |
| y from bottom, per page | `tools/index-vs-pixels.ts`, `tools/page-extent.ts` | binary, both conventions | 3,284/3,335 vs 2,089/3,335; `max(y+h)` == page height on 4096/2048/1024/512 |
| y-flip crop lands on art | `tools/crop-at.ts` | `Baked_Animation_11_0` (3193,978) | flipY clean sprite; as-is cuts through art (border alpha 0.12 vs 0.38) |
| Cells and sprites share pages, no overlap; page sizes | `tools/cell-sprite-overlap.ts`, `tools/page-fill.ts`, `tools/atlas-small-stats.ts` | Ari, Antagon, Eben & Flo; 63 PNGs | 0 overlaps; fill 80.0% / 83.1% / 100% / 96.7%; Eben 304 cells; 57x4096², 4x2048², 1x1024², 1x512² |
| scaledUp is a zoom patch; channel facts | `tools/scaledup-ratio.ts`, `tools/canvas-channels.ts` | Ari/Antagon/Granbag, 59 configs; Ari | 2x-32x, top-left anchor 55/59; albedo cov 0.009-0.02; depth alpha 255, r=g=b; bW r=g=0, B 59-233 |
| Sides not mirrored, 1x1 placeholders | `tools/side-check.ts`, `tools/atlas-small-stats.ts` | Ari, Antagon | 34/95 and 31/110 identical, 0 mirrored; 1,429 + 623 1x1, rgba 0,0,0,0 |
| Sprite keyframe fields | `tools/sprite-keyframe-stats.ts` | Ari character.txt | 467 frames / 448 contents; atlasX 0..1792 step 256; cellIndex 0..106 |
| Sheet surface + transient refs, no sheet copy found | `tools/find-sheets.ts`, `tools/sheet-locate.ts`, strings dump | `animations[].staticSpriteSheets`; Ari.png 500x500 | 16 non-empty (Ari), 24 (Lotus); 33 `SpriteSheet*` strings; RMS 70-120, 7-14% match |
| 512 is not a named constant | strings dump | `SpriteSheetSize`/`MaxTextureSize`/`CanvasSize` absent | 0 hits; only `Limit of 256 sprites per animation` |
