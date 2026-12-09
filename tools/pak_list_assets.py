"""List every asset path under a directory prefix found in the pak body. Package data is
plaintext, so the material/blueprint vocabulary of the editor is recoverable without the
index."""
import re
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
PREFIX = sys.argv[1].encode() if len(sys.argv) > 1 else b"/Game/Levels/CharacterEditor/Assets/Materials/"
CHUNK = 64 * 1024 * 1024
seen = {}

with open(PATH, "rb") as f:
    base = 0
    tail = b""
    while True:
        buf = f.read(CHUNK)
        if not buf:
            break
        data = tail + buf
        start = 0
        while True:
            i = data.find(PREFIX, start)
            if i < 0:
                break
            start = i + 1
            tailbytes = data[i:i + 160]
            txt = "".join(chr(c) if 32 <= c < 127 else "\n" for c in tailbytes)
            name = txt.split("\n")[0]
            if name not in seen:
                seen[name] = base - len(tail) + i
        tail = data[-200:]
        base += len(buf)

print(f"{len(seen)} distinct paths under {PREFIX.decode()}")
for name, off in sorted(seen.items()):
    print(f"{off:#x}  {name}")
