"""Stream .text and find 'array full' guards: cmp against 0x100/0xff/0x101 followed shortly
by returning -1 or 0. Chunked so memory stays bounded; skipdata keeps the sweep alive across
padding and data islands."""
import struct
import capstone

EXE = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Binaries\Win64\SmackStudio-Win64-Shipping.exe"
IMMS = {0x100, 0xFF, 0x101}
WINDOW = 14
CHUNK = 1024 * 1024
OVERLAP = 256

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
md.skipdata = True

hits = []
total = 0
pos = 0
while pos < len(blob):
    chunk = blob[pos:pos + CHUNK + OVERLAP]
    start_va = base_va + pos
    insns = []
    for insn in md.disasm(chunk, start_va):
        if insn.address >= start_va + CHUNK:
            break
        total += 1
        insns.append((insn.address, insn.mnemonic, insn.op_str))
    for idx, (addr, mn, ops) in enumerate(insns):
        if mn != "cmp":
            continue
        if not any(f"0x{imm:x}" in ops for imm in IMMS):
            continue
        for j in range(idx + 1, min(idx + WINDOW, len(insns))):
            a2, m2, o2 = insns[j]
            if m2 == "mov" and ("0xffffffff" in o2 or o2.endswith(", 0")):
                hits.append((addr, mn, ops, a2, m2, o2))
                break
            if m2 in ("ret", "jmp"):
                break
    pos += CHUNK

print(f"decoded {total} instructions")
print(f"{len(hits)} cmp-256-then-minus-one sites")
for addr, mn, ops, a2, m2, o2 in hits[:40]:
    print(f"cmp {addr:#x}: {ops}   ->  {a2:#x}: {m2} {o2}")
