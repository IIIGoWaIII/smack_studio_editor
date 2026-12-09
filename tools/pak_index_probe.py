"""Verify the pak footer fields and test whether the index looks AES-encrypted."""
import struct
import sys

PATH = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Content\Paks\SmackStudio-WindowsNoEditor.pak"
MAGIC = 0x5A6F12E1

with open(PATH, "rb") as f:
    f.seek(0, 2)
    size = f.tell()
    f.seek(size - 4096)
    tail = f.read()
pos = tail.rfind(struct.pack("<I", MAGIC))
info = tail[pos:]

version = struct.unpack_from("<i", info, 4)[0]
idx_off, idx_size = struct.unpack_from("<qq", info, 8)
hash20 = info[24:44]
enc = info[44]
guid = info[45:61]
print(f"version={version} index_offset={idx_off} index_size={idx_size}")
print(f"index_hash={hash20.hex()}")
print(f"bEncryptedIndex={enc}  (byte at 44)")
print(f"encryption_key_guid={guid.hex()} ascii={guid.decode('latin1')!r}")
print(f"next 32 bytes after guid: {info[61:93].hex()}")

with open(PATH, "rb") as f:
    f.seek(idx_off)
    head = f.read(32)
print(f"index first 32 bytes: {head.hex()}")

# Does the index hash field match anything? Also show whether the first 4 bytes
# could be a plaintext FString length (sane small int) or look random.
v = struct.unpack_from("<i", head, 0)[0]
print(f"first int32={v} (a plaintext FString would be a small positive length)")

try:
    from Crypto.Cipher import AES  # pycryptodome
    print("pycryptodome: available")
except Exception as e:
    print("pycryptodome: missing", e)
try:
    from cryptography.hazmat.primitives.ciphers import Cipher  # cryptography
    print("cryptography: available")
except Exception as e:
    print("cryptography: missing", e)
