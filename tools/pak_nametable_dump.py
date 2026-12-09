"""Dump the plaintext name table around a pak offset as an ordered list of identifier
runs. Cooked material assets keep expression and parameter names in this table."""
import re
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
off = int(sys.argv[1], 16)
span = int(sys.argv[2]) if len(sys.argv) > 2 else 16384
minlen = int(sys.argv[3]) if len(sys.argv) > 3 else 4

with open(PATH, "rb") as f:
    f.seek(max(0, off - span))
    data = f.read(span * 2)

runs = []
for m in re.finditer(rb"[\x20-\x7e]{%d,}" % minlen, data):
    s = m.group().decode("latin1")
    runs.append((max(0, off - span) + m.start(), s))

print(f"{len(runs)} runs in {len(data)} bytes around {off:#x}")
for addr, s in runs:
    print(f"{addr:#x}  {s}")
