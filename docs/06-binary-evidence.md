# Binary evidence pass

The shipped executable is `SmackStudio/Binaries/Win64/SmackStudio-Win64-Shipping.exe`,
92,910,592 bytes, SHA-256 `b394ddc6278b64c8af0e546df4d4586a5e493f54327cff25ee2cac764b3751ea07`.
This document records what the binary itself yields, on top of the name-table facts used
everywhere else in `docs/features/`.

## What ran

| Step | Tool | Result |
| --- | --- | --- |
| Full Ghidra analysis | `rea analyze ... --provider ghidra` with `REA_GHIDRA_STARTUP_TIMEOUT_MS=2000000` | completed; 182,080 procedures, 95,441 defined strings, 11 segments, image base `0x140000000` |
| PE parse + string xref scan | `node tools/pe-string-xrefs.mjs <exe> <string>...` | finds RIP-relative `lea`/`mov` references to a string's virtual address |
| Targeted disassembly | `python tools/disasm.py 0x<va> [bytesBefore]` | Capstone x86-64, annotates RIP-relative data with the bytes and their float/int interpretation |

The MCP Ghidra provider's default 330 s startup deadline is not enough for a 93 MB UE4
shipping build. Running the CLI out of process with the install directory
(`GHIDRA_INSTALL_DIR=D:\software\rea\ghidra_12.1.4_PUBLIC`) and `JAVA_HOME` set to a JDK
21 works; it took roughly 25 minutes of wall time.

The Ghidra import mode is `ephemeral-source-immutable`: the temporary project is deleted
when the session closes, so each follow-up query would re-import. That is why the
follow-up work uses the PE/xref/disassembly tool pair instead, which needs no database.

## Limits that shape what the binary can answer

The image ships without a usable symbol table, and the Ghidra program references a PDB
(`SmackStudio-Win64-Shipping.pdb`, GUID `cb2c9283-324d-4513-b86e-cebad8781647`) that is not
shipped. So:

- Names from the reflection table are **FName strings registered at runtime**; the code
  that owns them does not reference them, so they cannot be found by string xref.
- User-facing menu labels **are** referenced directly, so those can be located.
- Anything implemented in a UE4 **material** is not in the executable at all. Materials live
  in `.uasset` files inside `Content/Paks/SmackStudio-WindowsNoEditor.pak` (8.8 GB). That
  pak was subsequently extracted by content (see below), and the result contradicts the
  original guess: there is **no** depth-compositing material. The character materials are
  flat unlit sprite materials. The depth mapping is therefore C++/editor-side, not material
  side, and remains inference.

## Located code

Virtual addresses, image base `0x140000000`.

| String | Reference VA | Context |
| --- | --- | --- |
| `"Limit of 256 sprites per animation has been reached!"` | `0x141644515`, `0x14164461c` | editor content-add path; builds the FString inline (`r9d = 0x35`, the message length) and shows it |
| `"Apply zero depth offsets"` | `0x141693c50`, `0x1416942f6` | two menu handlers |
| `"Update depth texture"` | `0x141768856` | depth texture pane handler |
| `"Restore default depth"` | `0x14175e5d5` | depth texture pane handler |
| `"Set depth"` | `0x1417651ee` | depth texture pane handler |
| `"Copy all image back to front"` | `0x14174b568` | depth texture pane handler |

## Derived runtime layout (one solid measurement)

`Apply zero depth offsets` (`0x1416943c6..0x1416943e9`) contains a backwards walk over an
array of **80-byte (0x50) elements**, writing a zero dword to **offset 0x40** of each, and
bounds the loop by `[rdi+0xc0]`:

```
0x01416943ce  cmp      edx, dword ptr [rdi + 0xc0]    ; bound: array length
0x01416943d4  jge      0x1416943df
0x01416943d6  mov      rax, qword ptr [rbx + 0x30]    ; array base
0x01416943da  mov      dword ptr [rax + r8 + 0x40], r14d   ; r14d = 0
0x01416943df  dec      edx
0x01416943e1  sub      r8, 0x50                       ; 80-byte stride
0x01416943e5  sub      rcx, 1
0x01416943e9  jns      0x1416943ce
```

Reading: the in-memory per-bone transform is an 80-byte record, and the field this bulk
helper zeroes sits at +0x40. Given the helper's name, that field is `depthOffset`
(**inference**: it could be `z`; both are 4-byte floats and the serializer order is
`x,y,z,rotation,tilt,spin,rotationQuat,scaleX,scaleY,scaleZ,applyScaleToChildren,
depthOffset,parentBoneIndex`, which does not fit a 4-byte-aligned 80-byte record without
padding, so the offset cannot be derived from the JSON alone).

That is the only concrete layout fact this pass extracts. Everything else at function level
is either UI plumbing or anonymous arithmetic without symbols to anchor it.

## Why this is enough, and what is still missing

The rebuild does not need the exe's function bodies for the four requested improvements:
the format, the pivot contract, the atlas geometry and the depth channels are all measured
from shipped data. What the exe would add is:

1. The exact 256-sprite limit comparison (findable, not yet traced: the branch that reaches
   `0x1416444bd` is in a caller).
2. `ConvertPositionToDepthOffset`'s formula, which would settle the `z` ↔ `depthOffset`
   relationship.
3. The material-side depth blend, which is not in the executable at all.

Items 1 and 2 are reachable with the same tool pair. Item 3 is not in the executable and, as
the pak pass below shows, is not in a readable material either: it is in the C++ that fills
`DynamicSprite{Height,Normal,BoneWeight}Textures` and `AnimationRigMeshData`.

## Pak extraction

The pak was inspected without its index, because the index is unreadable and the package
data is not.| Fact | Evidence | Tool |
| --- | --- | --- |
| Footer is 204 bytes, version 11, index at 8,801,653,576, size 777,904 | magic `E1126F5A` 204 bytes before EOF, fields parse cleanly | `tools/pak_footer_dump.py` |
| This build's `FPakInfo` has no GUID/encryption fields; compression table starts at offset 44 ("Oodle", "Zlib") | `Oodle` at 44, `Zlib` at 76, zeros after | same |
| The index is encrypted, not compressed | entropy 7.997 bits/byte, no plaintext path, no zlib at any offset | `tools/pak_index_scan.py` |
| The AES key is not a static 32-byte array in the exe | 42,939,096 windows across `.rdata/.data/.rodata/_RDATA/.text` tested against known plaintext, no hit | `tools/pak_key_search.py` |
| Package data is plaintext | 22,239 `0x9E2A83C1` package tags; 37 readable editor asset paths | `tools/pak_string_scan.py`, `tools/pak_paths.py` |
| `BaseTextureAtlasMaterial` is not a cooked asset | 0 hits in 8.8 GB | `tools/pak_string_scan.py` |
| No editor depth material exists | editor material set is `M_AnimationRigSpriteLayerCanvas`, `M_ActionPlane`, `M_BoneCanvas`, `M_BoneCircleCanvas`, `M_PixelGrid`, `M_SingleColor`, `M_SmackStudioGridBase` | `tools/pak_list_assets.py` |
| Character materials are flat unlit sprite materials with no depth/height/normal/weight texture parameters | `M_CharacterSprite`, `M_CharacterSprite_MultiAtlas` name tables (names confirmed at runtime) | `tools/pak_nametable_dump.py`, `tools/frida_scan_pattern.py` |

The consequence is recorded in `features/02-depth-3d-pipeline.md` §"What the pak actually
contains": per-pixel depth does not enter the battle render path at all, and the remaining
unknown is the C++ height/normal derivation, not a shader.

To go further the key has to come from a running process (Frida on the pak-encryption
routine, or a memory scan using the same known-plaintext test). That is runtime work and
needs the game launched; it is the one step that could not be completed statically.

## Runtime observation (Frida)

Frida is available on this host. The MCP attach path times out on the 4.4 GB game at
`load_frida_script`, but the Frida Python bindings work: `tools/frida_scan.py`,
`tools/frida_scan_pattern.py` and `tools/frida_dump.py` attach, scan and dump memory.

Procedure used: launch through Steam (`steam://rungameid/1739300`), find
`SmackStudio-Win64-Shipping.exe`, then scan readable ranges for UTF-16 patterns and dump
regions of interest. Results:

- A UTF-16 scan for `M_Character` across 8.7 GB of readable memory returned 6 hits and
  produced the engine FName pool, which contains the **real** asset names:
  `M_CharacterSprite`, `M_CharacterSprite_MultiAtlas`, `M_EffectSprite`,
  `M_AnimationRigSpriteLayerCanvas`. The pak-time reads had truncated these.
- The same pool exposes the material parameter blocks (`RenderTarget`,
  `NumCharacterTilesSquare`, `CharacterTileX/Y`, `ColorTransformRow1..3`), the atlas
  suffixes (`_scaledUp_`, `_depth_`, `_boneWeight_`), `_BackSide`, `depthOffset`, the
  `"Limit of 256 sprites..."` string, and the editor mesh path (`BaseMeshMaterial`,
  `MeshMaterialInstances`, `CameraMesh`, `HeightTextures`, `NormalTextures`,
  `BoneWeightTextures`).
- None of the character material parameters is a depth, height, normal or bone-weight
  texture, which confirms at runtime what the pak name tables suggested.

The full evidence and interpretation are in
`features/02-depth-3d-pipeline.md` §"Runtime memory observation".

## The 256-sprite guard

`"Limit of 256 sprites per animation has been reached!"` is built at `0x141644515` inside the
content-add function at `0x141643320`, called from the "Add projectile" handler at
`0x1416a8217`. Its block is guarded by `contentIndex == -1` plus a dword at
`[singleton+0x3b6e8]`. A full sweep for that displacement (`tools/pe_disp_refs.py 0x3b6e8`)
finds 50 references and **zero writes**, and the containing function (1,394 instructions)
contains **no `cmp ..., 0x100`**. So the limit is not enforced by a literal 256 comparison on
this path; the number is a UI label. Detail in `features/04-sprite-atlas.md`.
