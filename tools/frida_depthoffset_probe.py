"""Find the shipped depth-conversion routine's name in a running Smack Studio and report where it is.

This is the last unmeasured number in the depth model: `depthOffset` is converted at 0.01 rig units
per unit in our reader, which orders the layers correctly but whose magnitude is unproven. The game
computes it in `ConvertPositionToDepthOffsetForAnimationTriggered`; finding that FName entry is the
first step to hooking it and reading the real coefficient.

Read-only: scans readable/writable ranges for the name in ASCII and UTF-16LE, prints hits with
context, never writes to the target.

usage: python tools/frida_depthoffset_probe.py <pid> [needle]

The pid is the SmackStudio-Win64-Shipping.exe process (tasklist | findstr Smack).
"""
import json
import sys
import threading
import time

import frida

pid = int(sys.argv[1])
needle = sys.argv[2] if len(sys.argv) > 2 else "ConvertPositionToDepthOffset"
duration = 25.0


def hex_pattern(text: str, wide: bool) -> str:
    data = text.encode("utf-16-le") if wide else text.encode("ascii")
    return " ".join(f"{b:02x}" for b in data)


JS = r"""
function toHex(ptr, len) {
  try {
    const bytes = new Uint8Array(ptr.readByteArray(len));
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
    return s;
  } catch (e) { return 'read-error'; }
}
setTimeout(function () {
  const ranges = Process.enumerateRanges('r--').concat(Process.enumerateRanges('rw-'));
  for (const [label, pattern] of [['ascii', PATTERN_ASCII], ['utf16', PATTERN_UTF16]]) {
    let hits = 0, scanned = 0;
    for (const r of ranges) {
      if (hits >= 4) break;
      if (r.size > 1024 * 1024 * 1024) continue;
      try {
        const matches = Memory.scanSync(r.base, r.size, pattern);
        scanned += r.size;
        for (const m of matches) {
          if (hits >= 4) break;
          send({ label: label, addr: m.address.toString(), prot: r.protection, ctx: toHex(m.address.sub(64), 192) });
          hits++;
        }
      } catch (e) {}
    }
    send({ label: label, hits: hits, scanned: scanned });
  }
}, 50);
"""


def on_message(message, data):
    print(json.dumps(message)[:4000], flush=True)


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

src = (
    JS.replace("PATTERN_ASCII", json.dumps(hex_pattern(needle, False)))
    .replace("PATTERN_UTF16", json.dumps(hex_pattern(needle, True)))
)
script = session.create_script(src)
script.on("message", on_message)
script.load()
time.sleep(duration)
try:
    session.detach()
except Exception:
    pass
print("DONE")
