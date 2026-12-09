import re

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
IDX_OFF = 8801653576
IDX_SIZE = 777904

f = open(PATH, "rb")
f.seek(IDX_OFF)
idx = f.read(IDX_SIZE)
f.close()

print("size", len(idx))
print("head", idx[:32].hex())

# plaintext index would start with an FString mount point and then contain many
# readable asset paths.
for needle in [b"../../../", b"/Game/", b".uasset", b"BaseTextureAtlasMaterial", b"SmackStudio"]:
    hits = [m.start() for m in re.finditer(re.escape(needle), idx)]
    print(f"{needle!r}: {len(hits)} hits", hits[:5])

# entropy of the index: encrypted/compressed data is near-random
from collections import Counter
c = Counter(idx[:65536])
import math
H = -sum((v / 65536) * math.log2(v / 65536) for v in c.values())
print(f"byte entropy (first 64 KiB): {H:.3f} bits/byte (8.0 = random)")

# try zlib at the start and at a few offsets
import zlib
for off in (0, 4, 8, 16, 44):
    try:
        out = zlib.decompress(idx[off:off + 200000])
        print(f"zlib at {off}: OK, {len(out)} bytes")
    except Exception as e:
        print(f"zlib at {off}: {type(e).__name__}")
