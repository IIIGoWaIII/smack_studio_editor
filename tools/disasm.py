"""Disassemble a window of the shipping exe around a virtual address, annotating
RIP-relative data references with the bytes they point at. Used to read the code behind
string cross-references found by tools/pe-string-xrefs.mjs."""
import struct
import sys
import capstone
from capstone import x86

EXE = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Binaries\Win64\SmackStudio-Win64-Shipping.exe"

data = open(EXE, "rb").read()

pe = struct.unpack_from("<I", data, 0x3C)[0]
image_base = struct.unpack_from("<Q", data, pe + 0x18 + 24)[0]
nsec = struct.unpack_from("<H", data, pe + 6)[0]
optsize = struct.unpack_from("<H", data, pe + 20)[0]
sec_tab = pe + 24 + optsize

sections = []
for i in range(nsec):
    off = sec_tab + i * 40
    name = data[off:off + 8].rstrip(b"\0").decode("latin1")
    vsize, va, rawsize, rawptr = struct.unpack_from("<IIII", data, off + 8)
    sections.append((name, va, vsize, rawptr, rawsize))


def off_to_va(off):
    for name, va, vsize, rawptr, rawsize in sections:
        if rawptr <= off < rawptr + rawsize:
            return image_base + va + (off - rawptr)
    return None


def va_to_off(va):
    rva = va - image_base
    for name, va_s, vsize, rawptr, rawsize in sections:
        if va_s <= rva < va_s + max(vsize, rawsize):
            return rawptr + (rva - va_s)
    return None


def dump_at(va):
    off = va_to_off(va)
    if off is None or off + 8 > len(data):
        return ""
    raw = data[off:off + 8]
    f = struct.unpack_from("<f", raw, 0)[0]
    d = struct.unpack_from("<d", raw, 0)[0]
    i32 = struct.unpack_from("<i", raw, 0)[0]
    out = f"  ; data {raw.hex()}"
    if abs(f) > 1e-30 and abs(f) < 1e30:
        out += f" f32={f:.9g}"
    if abs(d) > 1e-30 and abs(d) < 1e300:
        out += f" f64={d:.12g}"
    out += f" i32={i32}"
    # printable ascii?
    txt = raw.split(b"\0")[0]
    if len(txt) >= 4 and all(32 <= c < 127 for c in txt):
        out += f' "{txt.decode("latin1")}"'
    return out


def run(va, before=120, count=90):
    start = va - before
    off = va_to_off(start)
    if off is None:
        print(f"{va:#x}: not mapped")
        return
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)
    md.detail = True
    print(f"--- window {start:#x} .. (start {va:#x}) ---")
    for insn in md.disasm(data[off:off + before + 400], start):
        if insn.address >= va + 400:
            break
        note = ""
        for op in insn.operands:
            if op.type == x86.X86_OP_MEM and op.mem.base == x86.X86_REG_RIP:
                target = insn.address + insn.size + op.mem.disp
                note += "  ->" + dump_at(target)
                break
        mark = " <== " if abs(insn.address - va) < 1 else ""
        print(f"{insn.address:#012x}  {insn.mnemonic:<8} {insn.op_str}{note}{mark}")
        count -= 1
        if count <= 0:
            break


if __name__ == "__main__":
    va = int(sys.argv[1], 16)
    before = int(sys.argv[2]) if len(sys.argv) > 2 else 120
    run(va, before)
