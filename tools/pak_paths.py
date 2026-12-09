"""Enumerate asset paths under /Game/ from the pak body and filter for material names.
Package data is plaintext even though the pak index is encrypted, so this gives the full
material vocabulary of the shipped build."""
import re
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
CHUNK = 64 * 1024 * 1024
PAT = re.compile(rb"/Game/[A-Za-z0-9_/\.\-]{6,180}")
FILTER = [f.lower() for f in sys.argv[1:]] or ["materials/"]

seen = {}
with open(PATH, "rb") as f:
    base = 0
    tail = b""
    while True:
        buf = f.read(CHUNK)
        if not buf:
            break
        data = tail + buf
        for m in PAT.finditer(data):
            s = m.group().decode("latin1")
            low = s.lower()
            if not any(k in low for k in FILTER):
                continue
            if s not in seen:
                seen[s] = base - len(tail) + m.start()
        tail = data[-200:]
        base += len(buf)

print(f"{len(seen)} distinct filtered paths")
for name, off in sorted(seen.items()):
    print(f"{off:#x}  {name}")
