# Import, export and baking

Static pass over the installed game, 2026-12-08. Evidence: the reflection name table (`C:\Users\rafal\AppData\Local\Temp\opencode\smack-strings.txt`), the 16 shipped characters under `Data/Characters`, `Data/Characters_template` (9 folders), `Data/Characters_special/Granbag`, `Data/Stages`, `Data/Temp/CharacterEditor`. No runtime instrumentation. Anything not proven by shipped data or a string carries the label **(inference)**.

## Bake

A bake produces two artefacts at once, pixels and pose: one atlas record per frame and one keyframe per frame.

Strings (bare names, one occurrence each): `BakeAnimationRigIntoSprites`, `bakeSprites`, `bakeButtonEnabled`, `UpdateSaveAndBakeButtonsEnabled`, `bBakedDataSuccesfully`, `BakedDataPath`, the UI label `Bake animation rig`, the refusal message `To get the color from an animation rig, first bake the frames`, and `EAnimationBakingMode` = `ANIMATIONBAKINGMODE_DontSave` | `_SaveToBakedSprites` | `_SaveToNewSpriteLayer`.

The record type is `FAnimationFrameBakedSprite`. Ari's 2,776 values expose exactly three fields - `uniqueId`, `x`, `y` - and nothing else. It is serialised as `bakedSpriteKeyframesDict_keys` + `bakedSpriteKeyframesDict_values` and **has no `_timelineIds` array**: all 960 animation records (16 x 60) omit it while all eight other categories carry it. That asymmetry means a baked frame belongs to the animation, not to a timeline, so one frame holds at most one baked sprite.

Volume: 50,184 baked keyframes across the cast, 2,288 (Spry) to 4,598 (Katsuro); Ari 2,776. Coverage of `sum(numFrames)` is 79.4% (Cora, Kaien) to 97.0% (Nimbi), so baking is partial by design - `Antagon/Idle` bakes 136 of its 217 frames, 90 on even frames and 46 on odd ones, and the key list opens on 0, 2, 4, 6 ...

Frame identity is `Baked_Animation_<anim>_<frame>`, where `<anim>` is the **index into `animations[]`**, not the animation's `uniqueId`. Proof over all 63,192 index records: every baked name parses to (a, f) with f present in `animations[a].bakedSpriteKeyframesDict_keys`, and per character `docBaked == idxBaked`, `docMissing == 0`, `idxExtra == 0` (16/16; Ari 2,776 = 2,776, Katsuro 4,598 = 4,598). The array-index reading is distinguished from uniqueId because Ari's uniqueIds run `Animation_0..Animation_49` then `Animation_52..Animation_61` - 10 of 60 animations have `uniqueId != "Animation_" + index` - yet no `Baked_Animation_52_*` exists for the animation at index 50.

`SaveToBakedSprites` therefore writes: (1) atlas pixels, repacked as trimmed rects - Ari 2,776 rects, average 5,021 px2, max side 131 px, 13,938,788 px2 = 83.1% of one 4096x4096 page; (2) one index record per frame with the same uniqueId and tag `Battle`; (3) the `{uniqueId, x, y}` keyframe at that frame; (4) nothing else - baked frames are additive to `character.txt`.

Page assignment is a packing outcome, not a rule: Ari keeps every baked frame on page 1, Antagon needs 112.1% of a page and uses pages 1 and 3, Katsuro needs 193.5% and uses pages 0 and 3, Lotus uses 1 and 2, Eben & Flo 2 and 3, Lucille 0 and 3. The tag, not the page number, marks the atlas role: all 50,184 baked records are `Battle`; all 2,996 layer textures and 10,012 `staticSprite_*` records are `Editor`.

`x`/`y` are integers that drift with the pose (Ari Idle x -45..-22, y -3..1; over all 2,776 the most common x is -31 and the most common y is 0). **(inference)** they are the draw offset of the trimmed frame relative to the centre of the 256x256 frame canvas, i.e. the game draws the rect at `128 + x, 128 + y`; a bake is reproducible without knowing this, a renderer is not.

`DontSave` = preview only. `SaveToNewSpriteLayer` = emit the frames as a sprite layer instead of into the baked dict; the sprite path in the index is `staticSprite_*` **(inference)**, which is also what `AddSpriteToCurrentFrame` produces.

`BakedSourceTexture`, `BakedSourceUV`, `BakedSourceDimension` sit in the name table next to `SourceTexture`, `SourceUV`, `SourceDimension`, `SourceSprite` - the Paper2D `UPaperSprite` field family. **(inference)** a baked frame is materialised as a Paper2D sprite whose `BakedSource*` region is its packed rect; no `BakedSource*` name appears in `character.txt`, so those fields never reach disk.

Measured correction to `docs/01`: Ari's Idle carries 12 rig keys, each with one `contentList` entry whose `boneTransformList` is 12 long - 144 transforms, not the 4,814 the earlier pass recorded. Per-bone authoring on top of a 12-key, 12-bone rig therefore means a 144-value snapshot per key, which is exactly what makes improvements 2 and 3 worth building.

## Sprite sheet export

Strings: `ExportAllAnimationsToSpriteSheets`, `ExportCurrentAnimationToSpriteSheet`, `GetCurrentAnimationSpriteSheetPreview`, `ExportResolutionScale`, `bOverrideExportResolutionScale`, `ExportFileExtension`, `ExportTexture2D`, `ExportRenderTarget`, `ExportToDisk`, and the literal `/Data/Temp/CharacterEditor/SpriteExportPreview.png`.

The shipped preview exists: 204,321 bytes, 2048x2048, 8-bit RGBA, 3.48% opaque pixels. Measured layout: content repeats on a 256 px pitch in both axes (empty-column runs start at 0, 157, 413, 669, 925, 1181, 1437, 1693, 1950; empty-row runs at 0, 130, 387, 641, 898, 1155, 1409, 1665, 1924), all 64 tiles of an 8x8 grid are occupied, and each tile holds one frame drawn in the same region (first tile bbox 96,43-156,129, later tiles within a few px). So the preview is a 256 px cell grid, eight frames per row, one frame per cell.

Pipeline **(inference from the names plus the measured grid)**: render each frame of the current animation into a render target at 256 x `ExportResolutionScale` (`bOverrideExportResolutionScale` allows a one-off override), copy to a `Texture2D`, `ExportTexture2D`/`ExportToDisk` it as PNG (`ExportFileExtension` chooses the extension), lay frames out eight per row, and mirror the same sheet into `SpriteExportPreview.png` via `GetCurrentAnimationSpriteSheetPreview` before the user confirms. `ExportAllAnimationsToSpriteSheets` repeats it for all 60 animations and is the only path that emits one sheet per animation.

Timestamps pin the behaviour: character files and atlases 11:00:16, `preview.png` 11:05:48, `texturesDataBinary.txt` 11:05:53, `stockIcon.png` 11:06:01, `SpriteExportPreview.png` 11:07:24 - the preview is written on demand, last, not at load. No literal export directory ships: only `/Spritesheets/` and `/Spritesheets/*` exist, and those are the *source* sheets (11 of 16 characters ship a `Spritesheets/` folder with 1..15 files, e.g. `Ari/Ari.png` 26,667 B and `Ari/Ari Tornado.png` 16,468 B). The output folder is a user choice through the `/Script/EasyFileDialog` plugin (`OpenFileDialog`, `GetSaveFileNameW`).

## Import modes

`EAnimationImportMode` = `ANIMATIONIMPORT_RegularKeyframes` | `ANIMATIONIMPORT_UseKeyframeGuide`. `keyframeGuideTimelineId` exists as a field name but appears in **0 of 16** `character.txt` files, so the guide selection is session state, not document data.

Sheet handling: `AddSpriteSheet`, `RemoveSpriteSheet`, `ReloadSpriteSheets`, `LoadedSpriteSheets`, `spriteSheets`, the `SpriteSheetData` struct with `spriteSheetTexture`, `SpritesheetScale`, `SpriteSheetListPaneWidget`, and the cutters `SpritesheetPaneDragToSelect`, `SpritesheetPaneAutoRemoveBackground`, `SpritesheetPaneCenterAtOrigin`, `SpritesheetPaneReverseDirection`, `SpritesheetPaneClearCurrentContent`, `SpritesheetPaneKeepPaneOpen`. Sheets live as character files and are re-globbed from `/Spritesheets/*` on load, which is why a character ships its own source art beside the atlas.

Loading primitives: `ImportFileAsTexture2D` and `ImportBufferAsTexture2D` are bare editor names (1 occurrence each). They are not `ImportModifierAsset` / `ImportDataAssetFast`: those appear 5 times each and always qualified as `UVoxelAssetTools::...`, voxel-plugin code unrelated to character import.

The destination shape is fixed by the sprite keyframe. A `spriteKeyframesDict_values[i]` value is a frame container, not a sprite: `{contentList:[{uniqueId, timelineId, packedWidth, packedHeight, packedTopLeftXOffset, packedTopLeftYOffset, atlasX, atlasY, cellIndex, effectGlowMultiplier, effectOpacity, effectScale, effectOffsetX/Y/Z}], overrideCanvasScale, overrideCanvasOffsetX/Y/Z, tweenDisabled}`. Measured: 10,012 content items across the cast, and `uniqueId` is `""` in 10,012 of 10,012 - sprite identity lives in the index name, not the value.

- **RegularKeyframes**: for each selected sheet rect emit a content item on the next free frame starting at frame 0, one rect per frame, writing both a `spriteKeyframesDict` entry and a `staticSprite_*` index record whose pixels are the rect. The plain "drop a hand-drawn sheet on the animation" path **(inference)**.
- **UseKeyframeGuide**: `keyframeGuideTimelineId` names an existing timeline of the animation; its keyframe frames become the insertion points, so an N-frame sheet lands on that timeline's N existing keys instead of frames 0..N-1 **(inference)**. That is the only reason the mode exists: the guide already encodes the timing (holds, jumps, one drawing per beat) that uniform one-per-frame import would destroy.

Both modes add sprite content only; rig keyframes are untouched, and because the dict key is the frame, importing over an occupied (timelineId, frame) pair overwrites.

`staticSprite` naming is not index-based: `staticSprite_Animation_<A>_<B>`, where A is the numeric part of the animation's uniqueId (records reference `Animation_61`, the last animation's uniqueId, whose array index is 59) and B is a per-character sprite counter, not a frame (`staticSprite_Animation_11_20` exists while `Animation_11` has 16 frames). The index holds 10,012 such records for 10,012 content items; only 6,484 (64.8%) match the `staticSprite_<uniqueId>_<frame>` hypothesis, so names must be carried as data and never recomputed.

## The character folder contract

Counted over the 16 shipped characters, plus `Characters_template` and `Characters_special`.

| file | present | size range | required? |
| --- | --- | --- | --- |
| `character.txt` | 16/16 | 7,659,116 (Fintail) - 90,738,981 (Buster); Ari 11,190,131 | **required** |
| `atlas0.png` | 16/16 | 1,022,644 - 4,353,486 B, all 4096x4096 | **required** |
| `atlas1.png` | 16/16 | 1,055,240 - 6,872,255 B, all 4096x4096 | **required in practice**: no shipped playable character has one page |
| `atlas2.png`, `atlas3.png` | 8/16, 5/16 | 8,915 - 4,657,515 B; 4096, 2048, 1024 and 512 squares all occur | optional; page count is a packing result |
| `texturesDataBinary.txt` | 16/16 | 21,891 (Spry) - 42,096 (Katsuro) | **required** (see below) |
| `texturesData.txt` | 4/16 (Antagon, Kaien, Lotus, Spry) | 371,867 - 558,969 B | optional, stale whenever present |
| `preview.png` | 16/16; absent in Granbag | 1,842 - 3,800 B | optional; regenerated at load |
| `stockIcon.png` | 16/16; absent in `Blank - template` | 362 - 2,834 B | optional; regenerated at load |
| `CustomSounds/` | 14/16 (missing Fintail, Tate) | 18 - 366 `.ogg` files | optional |
| `Projectiles/` | 15/16 (missing Spry) | 2 - 15 subfolders | optional |
| `Spritesheets/` | 11/16 | 1 - 15 source PNGs | optional; source art only |
| `Projectiles/<name>/` | inside `Projectiles/` | `Enemy kill`: `projectile.txt` 20,655 B, `atlas0.png` 21,060 B, `atlas1.png` 97 B, binary index 397 B | optional, a self-contained character-like folder |

Edge cases that widen the contract: `Characters_special/Granbag` loads with two atlases, `character.txt`, `stockIcon.png` and a binary index only - no `preview.png`, no `CustomSounds/`, none of the other folders. `Characters_template/Blank - template` has `atlas0.png` (293,347 B), `character.txt` (2,845,639 B), `preview.png` and a 67-byte `texturesData.txt` holding an empty index (`textureEntryList: []`, `numAtlases: 0`, `atlasTags: []`) while `atlas0.png` exists. `Characters_template/Cora - template` has one atlas and a 1,130-byte binary index with 176 `Editor` records and zero `Battle` records, proving a folder with one page and zero baked frames is valid. Stages repeat the pattern (`01_Battlegrounds`: `StageData.txt` 119,194 B, `Objects.txt` 3,883 B, `Backdrop2D.png` 2,812,663 B, `Preview.png`, `Thumbnail.png`), so this is a project-wide convention, not a character special case.

Document facts a loader must accept: root `uniqueId` and root `name` are `""` in 16/16 (identity is the folder name); `versionNumber` is `"0.42"` in 16/16; 33 root keys in identical order in 16/16; the file is tab-indented JSON, CRLF, no trailing newline, no BOM. `Dagen` omits all three `stageObjectTransformKeyframesDict_*` arrays in all 60 animations - the only schema deviation in the cast.

### The two index files

`texturesData.txt` (JSON) has three keys: `textureEntryList[{name, texture, atlasIndex, textureX, textureY, textureWidth, textureHeight, tag}]`, `numAtlases`, `atlasTags` (`["Editor","Battle"]`). Its `texture` field is a runtime object path - `Texture2D'/Engine/Transient.Texture2D_13825'` in Kaien, the same class of dangling reference that appears 13-30 times per character inside `staticSpriteSheets`. A file whose entries point at transient objects cannot be authoritative.

`texturesDataBinary.txt` is a UE archive dump: repeating `[48-byte chunk header][zlib stream]`, the header being magic `C1 83 2A 9E` plus four zero bytes, then the 128 KiB block size 131,072 and the compressed size at offset 16 (verified: `48 + compressedSize` lands exactly on the next magic, or on EOF, in 16/16 files with 2-3 chunks). The inflated stream is `[totalBytes:int32][recordCount:int32]` then `recordCount` records of `FString name` (length includes the NUL), five int32 (`atlasIndex, x, y, w, h`), `FString tag`; `totalBytes + 4 == payloadLength` in 16/16. It has no `numAtlases` and no `atlasTags` header, so both must be derived (`max(atlasIndex)+1`, distinct tags). Its `y` is measured from the **bottom of that page**: testing up to 200 trimmed rects per page for "all four edges carry opaque pixels" gives 200/200 with bottom origin versus 55-92% with top origin, on Antagon pages 1/2/3 (heights 4096, 4096, 2048), Ari page 1 and Lotus pages 1/2 (4096, 2048). Page 0 holds full 256x256 tiles, so both origins land on artwork there and the test does not discriminate.

Which one the game trusts: all 16 ship a binary index and 12 ship only that. The 4 that ship both have demonstrably stale JSON - Antagon JSON has 2,052 records on pages 0-1 with **0** rects matching the binary's 3,503 records on pages 0-3, and 103 JSON names absent from the binary; Kaien 2,261 vs 3,335; Lotus 1,488 vs 4,783; Spry 1,841 vs 2,840. Antagon's `texturesData.txt` still carries the install timestamp 11:00:16 while its binary index was rewritten at 11:05:14, so the game rewrites only the binary form at runtime and still loads Antagon correctly. **(inference)** the binary index alone is sufficient and the JSON form is legacy output of an older writer.

Answer to the open question in `docs/01`: static evidence cannot prove the game *rejects* a folder without `texturesDataBinary.txt`, but it proves the binary form is the only one the current build maintains, that the JSON form stores unusable transient paths, and that a 2-page 3,400-record character (Ari) ships no JSON at all. Treat the binary as mandatory and the JSON as optional-and-allowed-to-be-wrong.

## Writing a loadable character

Order matters: pixels, then the index that addresses them, then the document that references the index by name, then derived previews.

1. **Freeze identity.** Keep `versionNumber` `"0.42"`, the folder name, every `uniqueId` string (`Animation_61` is valid at array index 59), `gltfNodeIndexToBoneIndexMap`, and all 33 root keys in shipped order.
2. **Rebuild the keyframe arrays.** Per animation and category emit three parallel arrays (`_keys`, `_timelineIds`, `_values`) from our model, one record per (timelineId, frame); `bakedSprite` gets only `_keys` + `_values`. Do not sort frames globally: grouped-by-timeline insertion order is the shipped shape, and 620 (animation, category) pairs are non-monotonic because several timelines interleave **(inference)**.
3. **Delta-collapse.** Drop an animation-rig key when every bone transform equals the previous key on the same timeline plus its interpolation; this is what stops per-bone tracks (improvement 2) and baked curves (improvement 3) from inflating the file.
4. **Serialise `character.txt`.** Tab indentation, `": "` separator, CRLF, no trailing newline, no BOM, shipped key order, floats as shortest round-trip doubles. Text will differ from shipped files for 36,370 of Ari's 65,240 decimal tokens (17-digit float32 noise such as `2.7999999523162842`), which is expected because the parsed doubles are identical.
5. **Repack the atlas.** Two logical atlases by tag: `Editor` (layer albedo, `_scaledUp_`, `_depth_`, `_boneWeight_` at exactly 256x256, plus trimmed `staticSprite_*`) and `Battle` (trimmed baked frames). Shelf-pack into 4096x4096 pages with smaller overflow pages (2048, 1024, 512 all occur), keep 1x1 placeholders for empty textures (Ari 1, Antagon 113), write `atlas0.png`, `atlas1.png`, ... and nothing the index does not address.
6. **Write the index.** Records sorted stably (tag, page, y, x), names copied verbatim including the trailing NUL, `y` recomputed as `pageHeight - topY - h`. Split the inflated payload into <=131,072-byte blocks, zlib each, prefix with the 48-byte header, store `totalBytes = payloadLength - 4`.
7. **Write the JSON index only if it is generated from the same in-memory records**, and never from a second code path.
8. **Derived assets.** Regenerate `preview.png` and `stockIcon.png` (the game itself writes them at 11:05:48 and 11:06:01), copy `CustomSounds/`, `Projectiles/`, `Spritesheets/` verbatim.

Validation checklist before a folder is declared loadable:

- `character.txt` parses; 33 root keys; `versionNumber` unchanged; no `null`/`NaN`/`Infinity`.
- Per animation: `keys.length == values.length`; `timelineIds.length == keys.length` (shipped data breaks this 27 times in `animationRig` - do not imitate); `(timelineId, frame)` unique; every frame inside `0..numFrames-1` (the cast has one violation, `Dagen/Grab holding` frame 20 of 20 - do not imitate).
- Baked bijection: `sum(bakedSpriteKeyframesDict_keys.length)` equals the number of `Baked_Animation_*` records, and every name parses to a real (array index, frame).
- Tag partition: every `Baked_Animation_*` is `Battle`, everything else `Editor`.
- Every rect lies inside its page, `page < atlas PNG count`, and decodes non-empty on all four edges.
- Every `staticSprite_*` name appears in the index exactly once.

## Round-trip golden tests

Test: load all 16 characters, export with **no edits**, compare three layers.

1. **Document** - deep-compare parsed JSON. Must match: key set, key order, every scalar, every array length, every keyframe triple, all 50,184 baked values, all 10,012 sprite content items.
2. **Index** - decode original and written binary to records; compare `{name, tag, w, h}` as a set and `{page, x, y}` after normalising `y` to top origin. Allow a page change only if repacking moved a rect, and then require the pixels to be unchanged.
3. **Pixels** - crop each record from the source and from the written page, compare RGBA byte-for-byte. This catches packer bugs the index cannot show.

Fields that need normalisation, measured so the test excuses exactly these:

| normalisation | measured |
| --- | --- |
| dangling transient textures (`/Engine/Transient.Texture2D_N` in `staticSpriteSheets` and the JSON `texture` field) | 13-30 per character, Ari 20 |
| float text form (17-digit float32 noise vs shortest round-trip double) | 36,370 of 65,240 decimal tokens in Ari |
| `animationRigKeyframesDict_timelineIds` length vs keys | 27 mismatches across 960 animation records |
| root `uniqueId` and `name` empty | 16/16 |
| sprite content item `uniqueId` empty | 10,012/10,012 |
| 1x1 placeholder textures | Ari 1, Antagon 113 |
| missing `stageObjectTransform*` arrays | Dagen, all 60 animations |
| index page numbering and rect order | changes with any repack |
| JSON index `numAtlases`/`atlasTags` and absence of `texture` | fields the binary form does not carry |

Must **not** be normalised: keyframe array order (620 pairs are non-monotonic by design), duplicate frame values across timelines (504 categories), composite-key uniqueness (2 duplicate `(timelineId, frame)` pairs exist in `animationRig` and must be reported, not silently deduped), animation uniqueIds (10 of 60 shifted per character), and the 10,012 `staticSprite_*` names.

Pass criterion: zero differences outside the table for 16/16 characters, plus "every original index record's pixels are reachable by name in the new index". A second pass (export, reload, export) must be a byte-identical fixpoint, which is what proves the writer is stable rather than correct once.

## What our editor needs

Dependency order, each layer usable on its own:

1. **Binary index reader + writer.** `packages/core/src/textureIndex.ts` reads today; the writer (chunk header, zlib blocks, NUL-terminated names, bottom-origin `y`, `totalBytes = payload - 4`) is the most load-bearing piece and must exist before any export UI.
2. **Atlas page model.** Pages with tag, size and y origin; rect allocator with trim; 1x1 placeholder convention; PNG encode/decode.
3. **Frame container model.** A keyframe is `(timelineId, frame)` holding a content list. Verified for `action`, `playerHitbox`, `attackHitbox` and `animationRig` (sprite values use the same `contentList` container, with extra canvas overrides on the rig one), so that shape is what makes improvement 1 (movable keys) a renumber rather than a rewrite.
4. **Bake pipeline.** Render the rig per frame at 256 (or 512 internally), trim, emit the `{uniqueId, x, y}` key plus a `Battle` record; honour all three `EAnimationBakingMode` behaviours.
5. **Import.** Sheet cutter UI (`SpritesheetPane*` equivalents), both `EAnimationImportMode` modes, name generation copied from the source file.
6. **Document writer.** 33-key order, tab/CRLF conventions, stable uniqueIds, nine array triples, delta collapse, optional arrays omitted when empty.
7. **Golden-test harness** (vitest) over the 16 characters as specified above.
8. **512 canvas experiment** last: layer textures are exactly 256x256 (176 per character in Ari = 44 albedo + 44 scaledUp + 44 depth + 44 boneWeight), and baked rects are already trimmed and up to 131 px, so only the layer canvas, the render targets and the exported cell grow. Ship 512 after a 512 test character loads in the unmodified game.

In-game compatibility, the "bake the creation into the game character" requirement, is reached at step 7: steps 1-6 produce a folder the game loads, and the golden test is how we know.

## Open questions

- Exact `staticSprite_*` counter semantics: 10,012 names, 1:1 with content items, but the `(uniqueId, frame)` hypothesis explains only 6,484 (64.8%). Resolve before writing import.
- Why Ari has 448 `staticSprite_*` records for 448 content items while the derivable names collide across its two `Sprite` timelines (`timelineId` 4 and 5 of `Animation_11`).
- Semantics of `{x, y}` on baked keyframes (draw offset vs bbox centre vs pivot); a render against a baked frame settles it.
- Does the game refuse a folder without `texturesDataBinary.txt`, and does it prefer `texturesData.txt` when both exist? Needs the runtime test the analysis doc proposes (copy a character, delete one index, launch); static evidence says the binary is authoritative.
- Output directory and file naming of `ExportCurrentAnimationToSpriteSheet` - no literal path ships beyond the Temp preview.
- Whether the 8-frames-per-row layout is constant or `ceil(sqrt(frames))`; the only shipped preview is a full 8x8 grid, so a 5-frame animation would disambiguate.
- `BakedDataPath`: a field name with no shipped literal and no occurrence in `character.txt`; unknown whether per-character or global.
- Whether `Battle`-tagged pages are the only pages loaded during a match. All baked art is `Battle` and all editable art `Editor`, which suggests it, but it is inference.

## Evidence

| claim | source | string / path | number |
| --- | --- | --- | --- |
| bake is a named operation with three modes | exe strings | `BakeAnimationRigIntoSprites`, `EAnimationBakingMode{DontSave,SaveToBakedSprites,SaveToNewSpriteLayer}` | 1 occurrence each |
| baked keyframe is `{uniqueId,x,y}` | data | `Ari/character.txt` `bakedSpriteKeyframesDict_values` | 2,776 values, 3 keys each |
| baked category has no `timelineIds` | data | keys/values only | 960 of 960 animation records |
| one atlas record per baked frame | data | `Baked_Animation_*` vs `bakedSpriteKeyframesDict` | 50,184 = 50,184, 0 missing, 0 extra, 16/16 |
| name uses the animations[] index | data | `Baked_Animation_<a>_<f>` parsed | 63,192 records, 0 out of range |
| uniqueIds are not contiguous | data | Ari `animations[].uniqueId` | 0..49 then 52..61, 10 of 60 shifted |
| baked art is tagged Battle | data | index tags | 50,184 Battle vs 2,996+10,012 Editor |
| baked rects are trimmed and repacked | data | Ari page 1 rects | avg 5,021 px2, max side 131, 83.1% of a 4096 page |
| bake spills to more pages | data | Antagon, Katsuro | 112.1%, 193.5% of one page |
| export preview layout | file | `/Data/Temp/CharacterEditor/SpriteExportPreview.png` | 2048x2048, 8x8 grid, 64 tiles, 3.48% opaque |
| export settings exist | exe strings | `ExportResolutionScale`, `bOverrideExportResolutionScale`, `ExportFileExtension` | 2 + 1 + 1 |
| export primitives | exe strings | `ExportRenderTarget`, `ExportTexture2D`, `ExportToDisk` | 1 each |
| import has two modes | exe strings | `ANIMATIONIMPORT_RegularKeyframes`, `ANIMATIONIMPORT_UseKeyframeGuide` | 1 each |
| guide is session state | data | `keyframeGuideTimelineId` | 0 of 16 character.txt |
| sprite value is a frame container | data | `contentList[...]` | 10,012 items, empty uniqueId 10,012 |
| voxel names are not editor import | exe strings | `UVoxelAssetTools::ImportModifierAsset`, `...ImportDataAssetFast` | 5 each, always qualified |
| character.txt conventions | file | `Ari/character.txt` | tabs, CRLF, no trailing newline, 33 keys |
| root identity is the folder | data | root `uniqueId`, `name` | `""`, `""` in 16/16 |
| binary index chunking | file | `texturesDataBinary.txt` | 48-byte header + zlib, 2-3 chunks, exact in 16/16 |
| binary index payload header | file | first 8 inflated bytes | `totalBytes+4 == payload` in 16/16 |
| binary index y is bottom-origin | pixels | four-edge opacity test | 200/200 bottom vs 55-92% top |
| JSON index is stale | data | Antagon JSON vs binary | 2,052 vs 3,503 records, 0 rect matches |
| game rewrites only the binary form | mtimes | Antagon JSON 11:00:16, binary 11:05:14 | 4/4 characters that ship JSON |
| JSON index stores transient textures | file | `Kaien/texturesData.txt` | `Texture2D'/Engine/Transient.Texture2D_13825'` |
| one-atlas character is valid | file | `Characters_template/Cora - template` | 176 Editor, 0 Battle, 1 atlas |
| empty index is valid | file | `Characters_template/Blank - template/texturesData.txt` | 67 bytes, `numAtlases: 0` |
| minimal special character | folder | `Characters_special/Granbag` | 2 atlases + txt + icon + index, no preview |
| snapshot density per rig key | data | Ari Idle | 12 keys x 12 bones = 144 transforms |
| shared 256 canvases | data | layer textures | 176 per character in Ari, all 256x256 |
| text round-trip is not byte-stable | data | decimal token canonicalisation | 36,370 of 65,240 differ |
| timeline data is irregular | data | dict arrays | 620 non-monotonic, 504 with duplicate frames, 27 timelineIds mismatches |
