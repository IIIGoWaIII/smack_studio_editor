"""Stream the pak for valid UE4 package headers and print name tables that mention a
target word. Index-independent: package bytes are plaintext even though the pak index is
encrypted."""
import struct
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
TAG = 0x9E2A83C1
CHUNK = 32 * 1024 * 1024


def read_fstring(data, off):
    n = struct.unpack_from("<i", data, off)[0]
    off += 4
    if n == 0:
        return "", off
    if n < 0:
        n = -n
        return data[off:off + n * 2].decode("utf-16-le", "replace").rstrip("\0"), off + n * 2
    return data[off:off + n].decode("latin1", "replace").rstrip("\0"), off + n


def parse_summary(data, off, end):
    if off + 64 > end or struct.unpack_from("<I", data, off)[0] != TAG:
        return None
    legacy = struct.unpack_from("<i", data, off + 4)[0]
    if not (-12 <= legacy <= -1):
        return None
    p = off + 8
    try:
        legacy_ue3, ue4, lic = struct.unpack_from("<iii", data, p)
        p += 12
        if not (0 <= legacy_ue3 < 100000 and 0 < ue4 < 2000 and 0 <= lic < 100000):
            return None
        count = struct.unpack_from("<i", data, p)[0]
        p += 4
        if not (0 <= count < 5000):
            return None
        p += count * 20
        if p + 4 > end:
            return None
        total_header = struct.unpack_from("<i", data, p)[0]
        p += 4
        if not (0 < total_header < 200_000_000):
            return None
        folder, p = read_fstring(data, p)
        if len(folder) > 400:
            return None
        flags = struct.unpack_from("<I", data, p)[0]
        p += 4
        name_count, name_offset = struct.unpack_from("<ii", data, p)
        if not (0 < name_count < 300000 and 0 < name_offset < total_header + 64):
            return None
        return {
            "ue4": ue4,
            "licensee": lic,
            "total_header": total_header,
            "folder": folder,
            "flags": flags,
            "name_count": name_count,
            "name_offset": name_offset,
        }
    except Exception:
        return None


def main():
    words = [w.lower().encode() for w in sys.argv[1:]] or [b"depth"]
    with open(PATH, "rb") as f:
        base = 0
        tail = b""
        valid = 0
        hits = 0
        while True:
            buf = f.read(CHUNK)
            if not buf:
                break
            data = tail + buf
            data_base = base - len(tail)
            pos = 0
            while True:
                i = data.find(struct.pack("<I", TAG), pos)
                if i < 0:
                    break
                pos = i + 4
                info = parse_summary(data, i, len(data))
                if not info:
                    continue
                valid += 1
                # read names in place
                try:
                    off = i + info["name_offset"]
                    names = []
                    for _ in range(info["name_count"]):
                        s, off = read_fstring(data, off)
                        off += 4
                        names.append(s)
                except Exception:
                    continue
                joined = "\n".join(names).lower()
                matched = [w.decode() for w in words if w in joined]
                if matched:
                    hits += 1
                    if hits <= 25:
                        interesting = [
                            n for n in names
                            if any(w.decode() in n.lower() for w in words)
                        ]
                        print(f"{data_base + i:#x} ue4={info['ue4']} folder={info['folder']!r} names={len(names)} matched={matched}")
                        print("   ", interesting[:30])
            tail = data[-64:]
            base += len(buf)
        print(f"valid_packages={valid} name_table_matches={hits}")


main()
