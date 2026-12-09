# Second-stage runtime probe: decide whether the grid's FName is a real FNameEntry and whether
# the chunk it lives in is referenced by a name-chunk table (the GNames array).
#
# usage: python tools/frida_gnames_probe.py <pid>
import sys
import time

import frida

pid = int(sys.argv[1])
session = frida.attach(pid)
script = session.create_script(
    """
    const NAME = 'CharacterEditorGridBrightnessMultiplier';
    const LEN = NAME.length;
    const hex = NAME.split('').map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ');
    const mods = Process.enumerateModules();
    const main = mods.filter(m => /SmackStudio-Win64-Shipping/i.test(m.name))[0];

    // 1. every copy of the string, with its preceding int16 header decoded
    const hits = [];
    for (const r of Process.enumerateRanges('rw-')) {
      if (hits.length >= 24) break;
      try {
        for (const f of Memory.scanSync(r.base, r.size, hex)) {
          const a = f.address;
          let header = -1;
          try { header = a.sub(2).readU16(); } catch (e) {}
          hits.push({
            addr: a.toString(),
            header,
            len: header >= 0 ? header & 0x3ff : -1,
            wide: header >= 0 ? (header & 0x8000) !== 0 : false,
            looksLikeNameEntry: header >= 0 && (header & 0x3ff) === LEN && (header & 0x8000) === 0,
          });
        }
      } catch (e) {}
    }

    // 2. for each hit, is any pointer in the module's data pointing at it (a chunk/table ref)?
    const refs = [];
    for (const h of hits) {
      const target = ptr(h.addr);
      const pat = target.toString().replace('0x', '').match(/../g).reverse().join(' ');
      let refCount = 0;
      const refAddrs = [];
      try {
        for (const f of Memory.scanSync(main.base, main.size, pat)) {
          refCount += 1;
          if (refAddrs.length < 3) refAddrs.push(f.address.toString());
        }
      } catch (e) {}
      refs.push({ addr: h.addr, moduleRefs: refCount, refAddrs });
    }

    send({ moduleBase: main.base.toString(), len: LEN, hits, refs });
    """
)
results = []
script.on("message", lambda message, data: results.append(message))
script.load()
time.sleep(4)
print(results)
session.detach()
