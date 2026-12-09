"""Probe a UE4 .pak footer: locate the FPakInfo magic, parse version, index offset/size,
whether the index is encrypted, and the compression method table."""
import struct
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
MAGIC = 0x5A6F12E1

with open(PATH, "rb") as f:
    f.seek(0, 2)
    size = f.tell()
    f.seek(max(0, size - 4096))
    tail = f.read()
base = size - len(tail)
pos = tail.rfind(struct.pack("<I", MAGIC))
print(f"file_size={size} magic_at={base + pos} (offset_from_end={size - (base + pos)})")
if pos < 0:
    sys.exit("no pak magic in the last 4 KiB")

b = tail[pos:]
version = struct.unpack_from("<i", b, 4)[0]
print(f"version={version}")
off = 8
idx_off, idx_size = struct.unpack_from("<qq", b, off)
off += 16
idx_hash = b[off:off + 20]
off += 20
encrypted_index = b[off] if version >= 4 else 0
off += 1 if version >= 4 else 0
guid = b[off:off + 16].hex() if version >= 7 else ""
off += 16 if version >= 7 else 0
print(f"index_offset={idx_off} index_size={idx_size} encrypted_index={bool(encrypted_index)} key_guid={guid}")
names = ["None", "Zlib", "Gzip", "Custom", "LZ4"]
if version >= 8:
    methods = []
    for i in range(5):
        raw = b[off + i * 32: off + (i + 1) * 32].split(b"\0")[0].decode("latin1")
        methods.append(raw)
    print(f"compression_methods={methods}")
    off += 160
print(f"parsed_fpakinfo_bytes={off}")

# Sanity: read the first 64 bytes of the index and describe them.
with open(PATH, "rb") as f:
    f.seek(idx_off)
    head = f.read(64)
print("index_head_hex=", head.hex())
print("index_head_ascii=", "".join(chr(c) if 32 <= c < 127 else "." for c in head))
