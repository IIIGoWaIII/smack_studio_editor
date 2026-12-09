// Check the grab-locator pixel space across all characters: median(grab.y / hurtboxTopY)
// should be a stable pixels-per-rig-unit constant if grab locators use a fitted 256 cell.
import { readdirSync, readFileSync } from 'node:fs';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const out: string[] = [];
for (const name of readdirSync(root)) {
  let doc;
  try {
    doc = JSON.parse(readFileSync(`${root}/${name}/character.txt`, 'utf8'));
  } catch {
    continue;
  }
  const ratios: number[] = [];
  for (const a of doc.animations ?? []) {
    const gk: number[] = a.grabLocatorKeyframesDict_keys ?? [];
    const gv = a.grabLocatorKeyframesDict_values ?? [];
    const hk: number[] = a.playerHitboxKeyframesDict_keys ?? [];
    const hv = a.playerHitboxKeyframesDict_values ?? [];
    const byFrame = new Map<number, any>();
    hk.forEach((f, i) => byFrame.set(f, hv[i]));
    gk.forEach((f, i) => {
      const grab = gv[i]?.contentList?.[0];
      const hit = byFrame.get(f);
      if (!grab || !hit?.contentList?.length) return;
      const top = Math.max(...hit.contentList.map((h: any) => h.y + h.height / 2));
      if (top > 0) ratios.push(grab.position.y / top);
    });
  }
  ratios.sort((x, y) => x - y);
  const med = ratios.length ? ratios[Math.floor(ratios.length / 2)] : NaN;
  const rig = doc.animationRigs?.[0];
  out.push(`${name.padEnd(12)} grabs=${String(ratios.length).padStart(4)} medianRatio=${Number.isFinite(med) ? med.toFixed(2) : '-'} bones=${rig?.bones?.length ?? 0} scale=${doc.scale}`);
}
console.log(out.join('\n'));
