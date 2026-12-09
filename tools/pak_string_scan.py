"""Stream the 8.8 GB pak looking for plaintext asset names and package headers.
If package data is not encrypted, the name table of each .uasset is readable and the
material we need can be carved without the index."""
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
NEEDLES = [
    b"BaseTextureAtlasMaterial",
    b"M_AnimationRigSpriteLayerCanvas",
    b"AnimationRigLayerFrontDepthTexture",
    b"BaseSpriteLayerMaterial",
    b"/Game/Levels/CharacterEditor",
]
TAG = bytes.fromhex("c1832a9e")  # UE4 PACKAGE_FILE_TAG (0x9E2A83C1 LE)

CHUNK = 64 * 1024 * 1024
counts = {n: 0 for n in NEEDLES}
tag_count = 0
first_hits = {n: [] for n in NEEDLES}
tag_first = []
OVERLAP = 64

with open(PATH, "rb") as f:
    base = 0
    tail = b""
    while True:
        buf = f.read(CHUNK)
        if not buf:
            break
        window = tail + buf
        for n in NEEDLES:
            start = 0
            while True:
                i = window.find(n, start)
                if i < 0:
                    break
                counts[n] += 1
                if len(first_hits[n]) < 5:
                    first_hits[n].append(base - len(tail) + i)
                start = i + 1
        start = 0
        while True:
            i = window.find(TAG, start)
            if i < 0:
                break
            tag_count += 1
            if len(tag_first) < 5:
                tag_first.append(base - len(tail) + i)
            start = i + 1
        tail = window[-OVERLAP:]
        base += len(buf)

for n in NEEDLES:
    print(f"{n!r}: {counts[n]} hits, first at {[hex(x) for x in first_hits[n]]}")
print(f"package tag c1832a9e: {tag_count} hits, first at {[hex(x) for x in tag_first]}")
