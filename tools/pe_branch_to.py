"""Find branches that target an address range in a PE image. Used to walk backwards from a
located message-site to the comparison that guards it."""
import struct
import sys

EXE = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Binaries\Win64\SmackStudio-Win64-Shipping.exe"

lo = int(sys.argv[1], 16)
hi = int(sys.argv[2], 16)

data = open(EXE, "rb").read()
pe = struct.unpack_from("<I", data, 0x3C)[0]
image_base = struct.unpack_from("<Q", data, pe + 0x18 + 24)[0]
nsec = struct.unpack_from("<H", data, pe + 6)[0]
optsize = struct.unpack_from("<H", data, pe + 20)[0]
sec_tab = pe + 24 + optsize

text = None
for i in range(nsec):
    o = sec_tab + i * 40
    name = data[o:o + 8].rstrip(b"\0").decode("latin1")
    vsize, va, rawsize, rawptr = struct.unpack_from("<IIII", data, o + 8)
    if name == ".text":
        text = (va, rawsize, rawptr)

va, rawsize, rawptr = text
blob = data[rawptr:rawptr + rawsize]
base_va = image_base + va
hits = []

def add(src_va, kind, target):
    if lo <= target <= hi:
        hits.append((src_va, kind, target))

for i in range(len(blob) - 6):
    b = blob[i]
    # near jmp / call
    if b in (0xE9, 0xE8):
        rel = struct.unpack_from("<i", blob, i + 1)[0]
        add(base_va + i, "jmp" if b == 0xE9 else "call", base_va + i + 5 + rel)
    # near jcc 0F 80..8F
    elif b == 0x0F and 0x80 <= blob[i + 1] <= 0x8F:
        rel = struct.unpack_from("<i", blob, i + 2)[0]
        add(base_va + i, "jcc", base_va + i + 6 + rel)
    # short jmp/jcc
    elif b in (0xEB,) or (0x70 <= b <= 0x7F):
        rel = struct.unpack_from("<b", blob, i + 1)[0]
        add(base_va + i, "short", base_va + i + 2 + rel)

print(f"{len(hits)} branches into {lo:#x}..{hi:#x}")
for src, kind, tgt in hits[:40]:
    print(f"{src:#x} {kind} -> {tgt:#x}")
