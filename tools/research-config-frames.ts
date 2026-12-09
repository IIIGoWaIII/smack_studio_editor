// Throwaway: per-animation/frame layer config state for selected layers.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Ari';
const doc = JSON.parse(readFileSync(join(dir, 'character.txt'), 'utf8')) as any;
const rig = doc.animationRigs[0];
const layers = rig.animationRigLayers.filter((l: any) => l.configurationList.length > 1);
for (const a of doc.animations) {
  const lines: string[] = [];
  for (let i = 0; i < (a.animationRigKeyframesDict_values ?? []).length; i++) {
    const v = a.animationRigKeyframesDict_values[i];
    const c = v.contentList?.[0];
    if (!c) continue;
    const f = a.animationRigKeyframesDict_keys[i];
    const desc = layers.map((l: any) => {
      const fd = c.layerFrameDatas.find((x: any) => x.layerUniqueId === l.uniqueId);
      const cfg = l.configurationList.find((x: any) => x.uniqueId === (fd?.activeConfigUniqueId ?? -1));
      return `${l.uniqueId}=${fd?.layerConfigState?.replace('LAYERCONFIGSTATE_', '')?.replace('Config', '')}:${cfg?.name ?? fd?.activeConfigUniqueId}`;
    }).join(' ');
    if (/Selected/.test(desc) || i < 4) lines.push(`  f=${f} ${desc}`);
  }
  if (lines.length) console.log(`${a.name}: ${lines.length} lines\n${lines.slice(0, 8).join('\n')}`);
}
