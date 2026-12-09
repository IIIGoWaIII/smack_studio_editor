"""Dump ASCII identifiers around each sprite/rig material asset path in the pak, so the
material's parameter names (height, normal, displacement, slices) become visible."""
import re
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
NEEDLES = [
    b"M_CharacterSprite",
    b"M_AnimationRigSpriteLayerCanvas",
    b"BaseMeshMaterial",
    b"PlaneMeshMaterialInstance",
]

CHUNK = 64 * 1024 * 1024

with open(PATH, "rb") as f:
    base = 0
    tail = b""
    done = set()
    while True:
        buf = f.read(CHUNK)
        if not buf:
            break
        data = tail + buf
        for n in NEEDLES:
            if n in done:
                continue
            i = data.find(n)
            if i < 0:
                continue
            done.add(n)
            lo = max(0, i - 6000)
            hi = min(len(data), i + 6000)
            chunk = data[lo:hi]
            runs = []
            for m in re.finditer(rb"[\x20-\x7e]{4,}", chunk):
                s = m.group().decode("latin1")
                if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{3,}", s):
                    runs.append(s)
            print(f"\n=== {n.decode(errors='replace')} (pak offset {base - len(tail) + i:#x}) ===")
            print(" ".join(dict.fromkeys(runs))[:4000])
        tail = data[-40:]
        base += len(buf)
        if len(done) == len(NEEDLES):
            break
