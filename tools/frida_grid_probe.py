# Bounded runtime probe: attach to the shipping build and look for the editor grid's
# reflection data. Writes findings to stdout; never modifies the target.
#
# usage: python tools/frida_grid_probe.py <pid>
import sys
import frida

pid = int(sys.argv[1])
session = frida.attach(pid)
script = session.create_script(
    """
    const mods = Process.enumerateModules();
    const main = mods.filter(m => /SmackStudio-Win64-Shipping/i.test(m.name))[0];
    const out = { module: main ? { base: main.base.toString(), size: main.size } : null };

    // Does the FName still live in memory, and where?
    const needle = 'CharacterEditorGridBrightnessMultiplier';
    const ranges = Process.enumerateRanges('r--').concat(Process.enumerateRanges('rw-'));
    const hits = [];
    for (const r of ranges) {
      if (hits.length >= 8) break;
      try {
        const found = Memory.scanSync(r.base, r.size, needle.split('').map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' '));
        for (const f of found) hits.push({ range: r.base.toString(), addr: f.address.toString() });
      } catch (e) {}
    }
    out.stringHits = hits;

    // Look for Unreal's GNames: a pointer array of chunk pointers; a UName entry begins with
    // the length. Instead of guessing, report whether the string sits inside a plausible
    // FNameEntry (immediately preceded by a 2-byte header) so a follow-up can walk it.
    out.nameEntryContext = hits.slice(0, 3).map(h => {
      const a = ptr(h.addr);
      try {
        const before = a.sub(2).readU16();
        return { addr: a.toString(), prevU16: before, asciiLenGuess: before & 0x3ff };
      } catch (e) {
        return { addr: a.toString(), error: String(e) };
      }
    });

    send(out);
    """
)
results = []
script.on("message", lambda message, data: results.append(message))
script.load()
import time
time.sleep(3)
print(results)
session.detach()
