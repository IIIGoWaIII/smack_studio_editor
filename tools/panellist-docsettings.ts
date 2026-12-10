// Census of document-level settings we ignore in the flat composite:
// globalCanvasScale/Offset, scale, shieldScale, and rig outlineEnabled.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
for (const c of readdirSync(ROOT).sort()) {
  try {
    const j = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
    const rig = j.animationRigs?.[0];
    console.log(
      `${c.padEnd(12)} scale=${j.scale} shieldScale=${j.shieldScale} gCS=${j.globalCanvasScale} gCX=${j.globalCanvasOffsetX} gCY=${j.globalCanvasOffsetY} gCZ=${j.globalCanvasOffsetZ} outline=${rig?.outlineEnabled} layers=${rig?.animationRigLayers?.length}`,
    );
  } catch { /* skip */ }
}
