"""Carve UE4 package headers out of the pak body and dump their name tables.

The pak index is AES-encrypted, but package data is plaintext, so a package header can
be found by its 0x9E2A83C1 tag and parsed directly. This is enough to read the asset's
name table, which carries material parameter and expression names.
"""
import struct
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
TAG = 0x9E2A83C1


def read_fstring(data, off):
    n = struct.unpack_from("<i", data, off)[0]
    off += 4
    if n == 0:
        return "", off
    if n < 0:
        n = -n
        s = data[off:off + n * 2].decode("utf-16-le", "replace").rstrip("\0")
        return s, off + n * 2
    s = data[off:off + n].decode("latin1", "replace").rstrip("\0")
    return s, off + n


def parse_summary(data, off):
    """Return a dict with name table info, or None if this is not a package start."""
    if struct.unpack_from("<I", data, off)[0] != TAG:
        return None
    legacy = struct.unpack_from("<i", data, off + 4)[0]
    if legacy > 0:
        return None
    p = off + 8
    # legacy file version <= -7: uint32 legacyUE3, int32 ue4, int32 licensee, custom versions
    try:
        legacy_ue3 = struct.unpack_from("<i", data, p)[0]
        p += 4
        ue4 = struct.unpack_from("<i", data, p)[0]
        p += 4
        lic = struct.unpack_from("<i", data, p)[0]
        p += 4
        if not (0 <= legacy_ue3 < 1000 and 0 < ue4 < 1000 and 0 <= lic < 1000):
            return None
        count = struct.unpack_from("<i", data, p)[0]
        p += 4
        if not (0 <= count < 5000):
            return None
        p += count * 20  # FGuid(16) + int32 version
        total_header = struct.unpack_from("<i", data, p)[0]
        p += 4
        folder, p = read_fstring(data, p)
        flags = struct.unpack_from("<I", data, p)[0]
        p += 4
        name_count = struct.unpack_from("<i", data, p)[0]
        name_offset = struct.unpack_from("<i", data, p)[0]
        p += 8
        if not (0 < name_count < 200000):
            return None
        return {
            "header_off": off,
            "legacy": legacy,
            "ue4": ue4,
            "licensee": lic,
            "total_header": total_header,
            "folder": folder,
            "name_count": name_count,
            "name_offset": name_offset,
            "flags": flags,
        }
    except Exception:
        return None


def read_names(data, base, info, limit=200000):
    off = base + info["name_offset"]
    names = []
    for _ in range(min(info["name_count"], limit)):
        s, off = read_fstring(data, off)
        _hash = struct.unpack_from("<I", data, off)[0]
        off += 4
        names.append(s)
    return names


if __name__ == "__main__":
    start = int(sys.argv[1], 16) if len(sys.argv) > 1 else 0xDF000000
    length = int(sys.argv[2], 16) if len(sys.argv) > 2 else 0x300000
    with open(PATH, "rb") as f:
        f.seek(start)
        data = f.read(length)
    found = 0
    pos = 0
    while True:
        i = data.find(struct.pack("<I", TAG), pos)
        if i < 0:
            break
        info = parse_summary(data, i)
        pos = i + 4
        if not info:
            continue
        found += 1
        base = start + i
        try:
            names = read_names(data, i, info)
        except Exception as e:
            print(f"{base:#x}: summary ok but names unreadable ({e})")
            continue
        interesting = [n for n in names if any(k in n.lower() for k in ("depth", "material", "param", "canvas"))]
        print(f"{base:#x} ue4={info['ue4']} names={len(names)} folder={info['folder']!r}")
        if interesting:
            print("   interesting names:", interesting[:25])
