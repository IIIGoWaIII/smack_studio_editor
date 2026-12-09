import struct

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"

f = open(PATH, "rb")
f.seek(0, 2)
n = f.tell()
f.seek(n - 512)
t = f.read()
f.close()
i = t.rfind(struct.pack("<I", 0x5A6F12E1))
info = t[i:]
print("info_len", len(info))
for off in range(0, 221, 16):
    chunk = info[off:off + 16]
    txt = "".join(chr(c) if 32 <= c < 127 else "." for c in chunk)
    print("%3d  %s  %s" % (off, chunk.hex(" "), txt))
print("Zlib at", info.find(b"Zlib"), " guid-tag at", info.find(b"odle"))
