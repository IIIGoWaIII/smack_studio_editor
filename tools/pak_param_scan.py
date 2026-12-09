"""Stream the pak for material parameter / property name literals and print the ASCII
neighbourhood of each hit. Name tables are plaintext even with an encrypted index, so this
reconstructs the vocabulary a material or UObject exposes."""
import re
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
NEEDLES = [
    b"MaxDepthFront", b"MaxDepthBack", b"maxDepthFront", b"maxDepthBack",
    b"DepthScale", b"depthScale", b"DepthOffset", b"depthOffset",
    b"BoneWeight", b"boneWeight", b"FrontDepth", b"BackDepth",
    b"ScaledUpTexture", b"DepthTexture", b"BoneWeightTexture",
    b"SpriteDepth", b"DepthSharpness", b"HeightScale", b"NormalStrength",
    b"MaxDepth", b"LayerDepth",
]
CHUNK = 64 * 1024 * 1024
CTX = 320

counts = {n: 0 for n in NEEDLES}
samples = {n: [] for n in NEEDLES}

with open(PATH, "rb") as f:
    base = 0
    tail = b""
    while True:
        buf = f.read(CHUNK)
        if not buf:
            break
        data = tail + buf
        data_base = base - len(tail)
        for n in NEEDLES:
            start = 0
            while True:
                i = data.find(n, start)
                if i < 0:
                    break
                counts[n] += 1
                if len(samples[n]) < 3:
                    lo = max(0, i - CTX)
                    hi = min(len(data), i + CTX)
                    chunk = data[lo:hi]
                    txt = "".join(chr(c) if 32 <= c < 127 else "." for c in chunk)
                    samples[n].append((data_base + i, txt))
                start = i + 1
        tail = data[-CTX:]
        base += len(buf)

for n in NEEDLES:
    print(f"\n=== {n.decode()} : {counts[n]} hits ===")
    for off, txt in samples[n][:2]:
        print(f"  @ {off:#x}")
        print("   ", txt)
