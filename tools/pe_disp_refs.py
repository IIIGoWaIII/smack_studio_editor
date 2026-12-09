"""Find instructions that reference a struct displacement (e.g. [reg+0x3b6e8]) by scanning
for the disp32 bytes and decoding around each hit."""
import struct
import sys
import capstone

EXE = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Binaries\Win64\SmackStudio-Win64-Shipping.exe"
DISP = int(sys.argv[1], 16) if len(sys.argv) > 1 else 0x3B6E8
NEEDLE = struct.pack("<i", DISP)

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

md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)
hits = []
pos = 0
while True:
    i = blob.find(NEEDLE, pos)
    if i < 0:
        break
    pos = i + 1
    # try decoding from a few bytes before the displacement so the instruction aligns
    for back in range(2, 9):
        start = i - back
        if start < 0:
            continue
        insns = list(md.disasm(blob[start:start + 16], base_va + start, count=1))
        if not insns:
            continue
        insn = insns[0]
        if f"{DISP:#x}" in insn.op_str or f"0x{DISP:x}" in insn.op_str:
            hits.append((insn.address, insn.mnemonic, insn.op_str, insn.size))
            break

seen = set()
print(f"{len(hits)} instruction hits for disp {DISP:#x}")
for addr, mn, ops, size in hits:
    if addr in seen:
        continue
    seen.add(addr)
    print(f"{addr:#x}  {mn} {ops}")
