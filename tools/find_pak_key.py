import re

EXE = r"D:\Games\SteamLibrary\steamapps\common\Smack Studio\SmackStudio\Binaries\Win64\SmackStudio-Win64-Shipping.exe"
data = open(EXE, "rb").read()
print("exe size", len(data))

for name, needle in {
    "Oodle": b"Oodle",
    "odle": b"odle",
    "NOodle": b"NOodle",
    "AES": b"AES",
    "EncryptionKey": b"EncryptionKey",
    "PakEncryption": b"PakEncryption",
    "DecryptData": b"DecryptData",
    "FAESKey": b"FAESKey",
}.items():
    idxs = [m.start() for m in re.finditer(re.escape(needle), data)]
    print(f"{name}: {len(idxs)} hits {[hex(i) for i in idxs[:5]]}")

# candidate literal keys: 64 hex chars, or base64 of 32 bytes, inside ASCII runs
text = data.decode("latin1", "ignore")
hexkeys = sorted(set(re.findall(r"(?<![0-9A-Fa-f])[0-9A-Fa-f]{64}(?![0-9A-Fa-f])", text)))
print("64-hex candidates:", len(hexkeys), hexkeys[:5])
b64 = sorted(set(re.findall(r"(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{43}=(?![A-Za-z0-9+/=])", text)))
print("44-char base64 candidates:", len(b64), b64[:5])
