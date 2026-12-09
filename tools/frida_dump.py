"""Dump a memory range from a running process to a file via Frida.
Usage: python tools/frida_dump.py <pid> <addr hex> <size> <out>`"""
import json
import sys
import threading
import time

import frida

pid = int(sys.argv[1])
addr = int(sys.argv[2], 16)
size = int(sys.argv[3])
out = sys.argv[4]

JS = r"""
const addr = ptr(ADDR);
const total = SIZE;
const CHUNK = 1024 * 1024;
let off = 0;
send({ start: true, addr: addr.toString(), size: total });
while (off < total) {
  const n = Math.min(CHUNK, total - off);
  try {
    const buf = addr.add(off).readByteArray(n);
    send({ off: off, n: n }, buf);
  } catch (e) {
    send({ off: off, n: n, error: String(e) });
  }
  off += n;
}
send({ done: true });
"""


def on_message(message, data):
    if message.get("type") != "send":
        print(json.dumps(message)[:500], flush=True)
        return
    p = message["payload"] or {}
    if p.get("start"):
        print(f"start {p['addr']} size={p['size']}", flush=True)
    if p.get("error"):
        print(f"chunk {p['off']} error {p['error']}", flush=True)
    if p.get("done"):
        print("done", flush=True)
    if data is not None and "off" in p:
        with open(out, "r+b") as f:
            f.seek(p["off"])
            f.write(data)


with open(out, "wb") as f:
    f.truncate(size)

session = None
error = None


def attach():
    global session, error
    try:
        session = frida.attach(pid)
    except Exception as e:  # noqa: BLE001
        error = e


t = threading.Thread(target=attach, daemon=True)
t.start()
t.join(timeout=30)
if error:
    print(f"ATTACH_ERROR {error}")
    sys.exit(2)
if session is None:
    print("ATTACH_TIMEOUT")
    sys.exit(3)

script = session.create_script(JS.replace("ADDR", hex(addr)).replace("SIZE", str(size)))
script.on("message", on_message)
script.load()
time.sleep(min(30, 5 + size / 4_000_000))
try:
    session.detach()
except Exception:
    pass
print("DETACHED")


def read(r, n):
    with open(out, "r+b") as f:
        f.seek(r)
        return f.read(n)


print("dump complete")
