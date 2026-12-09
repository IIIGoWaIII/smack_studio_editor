"""Attach Frida to a running process with a generous timeout and run a script file,
printing every message it sends. Used where the MCP tool's attach timeout is too short."""
import json
import sys
import threading
import time

import frida

pid = int(sys.argv[1])
script_path = sys.argv[2]
duration = float(sys.argv[3]) if len(sys.argv) > 3 else 40.0

messages = []


def on_message(message, data):
    messages.append(message)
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
    print("ATTACH_TIMEOUT after 30s")
    sys.exit(3)

print(f"attached pid={pid}", flush=True)
src = open(script_path, "r", encoding="utf-8").read()
script = session.create_script(src)
script.on("message", on_message)
script.load()
print("script loaded", flush=True)
time.sleep(duration)
try:
    session.detach()
except Exception:
    pass
print(f"DONE messages={len(messages)}")
