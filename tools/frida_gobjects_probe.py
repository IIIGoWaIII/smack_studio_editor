# Bounded GObjects signature scan: look for Unreal's TUObjectArray in a running build.
# Reports candidates only; modifies nothing.
#
# usage: python tools/frida_gobjects_probe.py <pid>
import sys
import time

import frida

pid = int(sys.argv[1])
session = frida.attach(pid)
script = session.create_script(
    """
    const mods = Process.enumerateModules();
    const main = mods.filter(m => /SmackStudio-Win64-Shipping/i.test(m.name))[0];
    const modLo = main.base;
    const modHi = main.base.add(main.size);

    const inModule = v => {
      try { return v >= modLo && v < modHi; } catch (e) { return false; }
    };

    // TUObjectArray (chunked, UE 4.23+): { FUObjectItem** Chunks; int32 MaxElements;
    //   int32 NumElements; int32 MaxChunks; int32 NumChunks; }  (32 bytes, 8-byte aligned)
    const candidates = [];
    for (const r of Process.enumerateRanges('rw-')) {
      if (candidates.length >= 6) break;
      if (r.size > 0x4000000) continue;
      let buf;
      try { buf = r.base.readByteArray(r.size); } catch (e) { continue; }
      if (!buf) continue;
      const dv = new DataView(buf);
      for (let off = 0; off + 32 <= r.size; off += 8) {
        const num = dv.getInt32(off + 12, true);
        const max = dv.getInt32(off + 8, true);
        if (num < 1000 || max < num || max > 5000000) continue;
        if (!inModule(dv.getUint32(off + 4, true)) === false) continue; // high half of ptr must be 0 for heap
        const chunksPtr = dv.getUint32(off, true);
        if (chunksPtr < 0x10000) continue;
        let first;
        try { first = ptr(chunksPtr).readPointer(); } catch (e) { continue; }
        if (!first || first.isNull()) continue;
        let vt = null;
        let cls = null;
        try {
          vt = first.readPointer();
          cls = first.add(0x10).readPointer();
        } catch (e) { continue; }
        if (!inModule(vt)) continue;
        let clsVt = null;
        try { clsVt = cls.readPointer(); } catch (e) {}
        const ok = clsVt && inModule(clsVt);
        candidates.push({
          at: r.base.add(off).toString(),
          num, max,
          chunks: chunksPtr.toString(16),
          firstObj: first.toString(),
          vtableInModule: true,
          classVtableInModule: !!ok,
        });
        if (candidates.length >= 6) break;
      }
    }
    send({ moduleBase: main.base.toString(), candidates });
    """
)
results = []
script.on("message", lambda message, data: results.append(message))
script.load()
time.sleep(6)
print(results)
session.detach()
