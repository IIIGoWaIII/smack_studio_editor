import struct

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
TAG = struct.pack("<I", 0x9E2A83C1)

with open(PATH, "rb") as f:
    f.seek(0xDF000000)
    data = f.read(0x300000)

# all tag positions in the window
pos = []
i = data.find(TAG)
while i >= 0:
    pos.append(i)
    i = data.find(TAG, i + 4)
print("tags in window:", len(pos), [hex(0xDF000000 + p) for p in pos[:10]])

target = 0xDF1188EF - 0xDF000000
before = [p for p in pos if p < target]
print("nearest tag before target:", hex(0xDF000000 + before[-1]) if before else None)
if before:
    o = before[-1]
    chunk = data[o:o + 96]
    print("bytes at tag:", chunk.hex(" "))
    print("ascii:", "".join(chr(c) if 32 <= c < 127 else "." for c in chunk))
    legacy = struct.unpack_from("<i", data, o + 4)[0]
    print("legacy:", legacy)
    vals = struct.unpack_from("<iii", data, o + 8)
    print("next 3 int32:", vals)
    # print a window of ints after the tag for manual reading
    ints = struct.unpack_from("<24i", data, o + 4)
    print("ints:", ints)
