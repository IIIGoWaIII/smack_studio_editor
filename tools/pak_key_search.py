"""Recover the pak AES key by testing every 32-byte window of the executable against a
known plaintext: a UE4 pak index starts with an FString mount point, so AES-ECB decrypting
the first 16 ciphertext bytes with the right key yields a small length followed by readable
ASCII containing '/'.

This is a pure offline search; the key, if embedded, is a static array.
"""
import struct
import sys

EXE = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Binaries\Win64\SmackStudio-Win64-Shipping.exe"
PAK = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
IDX_OFF = 8801653576

from Crypto.Cipher import AES

exe = open(EXE, "rb").read()
pak = open(PAK, "rb")
pak.seek(IDX_OFF)
block = pak.read(16)
pak.close()

pe = struct.unpack_from("<I", exe, 0x3C)[0]
image_base = struct.unpack_from("<Q", exe, pe + 0x18 + 24)[0]
nsec = struct.unpack_from("<H", exe, pe + 6)[0]
optsize = struct.unpack_from("<H", exe, pe + 20)[0]
sec_tab = pe + 24 + optsize

sections = []
for i in range(nsec):
    o = sec_tab + i * 40
    name = exe[o:o + 8].rstrip(b"\0").decode("latin1")
    vsize, va, rawsize, rawptr = struct.unpack_from("<IIII", exe, o + 8)
    sections.append((name, va, rawsize, rawptr))
print("sections:", [(s[0], hex(s[3]), s[2]) for s in sections])


def plausible(pt):
    if len(pt) < 16:
        return False
    n = struct.unpack_from("<i", pt, 0)[0]
    if not (2 <= n <= 300):
        return False
    body = pt[4:min(16, 4 + n)]
    if len(body) < 2 or b"/" not in body:
        return False
    printable = sum(1 for c in body if 32 <= c < 127)
    return printable >= len(body) - 1


tested = 0
order = [".rdata", ".data", ".rodata", "_RDATA", ".text"]
for name, va, rawsize, rawptr in sorted(sections, key=lambda s: order.index(s[0]) if s[0] in order else 99):
    if name not in order:
        continue
    blob = exe[rawptr:rawptr + rawsize]
    strides = (4, 1) if name != ".text" else (4,)
    for stride in strides:
        print(f"scanning {name} stride {stride} ({len(blob)} bytes)", flush=True)
        for i in range(0, len(blob) - 32, stride):
            key = blob[i:i + 32]
            tested += 1
            try:
                pt = AES.new(key, AES.MODE_ECB).decrypt(block)
            except Exception:
                continue
            if plausible(pt):
                print(f"HIT section={name} file_off={rawptr + i:#x} va={image_base + va + i:#x} key={key.hex()} pt={pt.hex()} {pt!r}")
                sys.exit(0)
print(f"no key found; tested {tested} windows")
