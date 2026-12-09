"""Attach, run one memory pattern scan, print hits with context, detach.
Usage: python tools/frida_scan_pattern.py <pid> <pattern hex> <label> [duration]"""
import json
import sys
import threading
import time

import frida

pid = int(sys.argv[1])
pattern = sys.argv[2]
label = sys.argv[3]
duration = float(sys.argv[4]) if len(sys.argv) > 4 else 20.0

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
  let hits = 0, scanned = 0;
  for (const r of ranges) {
    if (hits >= 6) break;
    if (r.size > 1024 * 1024 * 1024) continue;
    try {
      const matches = Memory.scanSync(r.base, r.size, PATTERN);
      scanned += r.size;
      for (const m of matches) {
        if (hits >= 6) break;
        send({ addr: m.address.toString(), prot: r.protection, ctx: toHex(m.address.sub(64), 256) });
        hits++;
      }
    } catch (e) {}
  }
  send({ label: LABEL, hits: hits, scanned: scanned });
}, 50);
"""


def on_message(message, data):
    print(json.dumps(message)[:6000], flush=True)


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

src = JS.replace("PATTERN", json.dumps(pattern)).replace("LABEL", json.dumps(label))
script = session.create_script(src)
script.on("message", on_message)
script.load()
time.sleep(duration)
try:
    session.detach()
except Exception:
    pass
print("DONE")
