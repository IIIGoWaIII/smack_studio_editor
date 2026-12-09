"""Disassemble the function containing a VA: walk back to the int3 padding that follows the
previous function, then sweep forward and report comparisons against small powers of two."""
import struct
import sys
import capstone

EXE = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Binaries\Win64\SmackStudio-Win64-Shipping.exe"
data = open(EXE, "rb").read()
pe = struct.unpack_from("<I", data, 0x3C)[0]
image_base = struct.unpack_from("<Q", data, pe + 0x18 + 24)[0]
nsec = struct.unpack_from("<H", data, pe + 6)[0]
optsize = struct.unpack_from("<H", data, pe + 20)[0]
sec_tab = pe + 24 + optsize

secs = []
for i in range(nsec):
    o = sec_tab + i * 40
    name = data[o:o + 8].rstrip(b"\0").decode("latin1")
    vsize, va, rawsize, rawptr = struct.unpack_from("<IIII", data, o + 8)
    secs.append((name, image_base + va, rawsize, rawptr))


def va_to_off(va):
    for name, base, rawsize, rawptr in secs:
        if base <= va < base + rawsize:
            return rawptr + (va - base)
    return None


def off_to_va(off):
    for name, base, rawsize, rawptr in secs:
        if rawptr <= off < rawptr + rawsize:
            return base + (off - rawptr)
    return None


target = int(sys.argv[1], 16)
off = va_to_off(target)
# walk back to padding
start = off
while start > off - 20000 and data[start:start + 16] != b"\xcc" * 16:
    start -= 1
start += 16
start_va = off_to_va(start)
print(f"function start ~ {start_va:#x} (file {start:#x})")

code = data[start:start + 6000]
md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)
count = 0
for insn in md.disasm(code, start_va):
    count += 1
    line = f"{insn.address:#x}  {insn.mnemonic} {insn.op_str}"
    if insn.mnemonic.startswith("cmp") or insn.mnemonic in ("test", "mov") and "0x10" in insn.op_str:
        print(line)
    if count > 1400:
        break
