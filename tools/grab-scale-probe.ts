// Test the grab locator's pixel scale directly: for frames that have both a hurtbox and
// a grab locator, compare grab.position.y (pixels) with the hurtbox top in rig units.
// If the game uses one canvas, the ratio should cluster at the true px/unit constant.
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync('Ari-character_ref/character.txt', 'utf8'));
const rows: string[] = [];
const ratios: number[] = [];

for (const a of doc.animations) {
  const gk: number[] = a.grabLocatorKeyframesDict_keys ?? [];
  const gv = a.grabLocatorKeyframesDict_values ?? [];
  const hk: number[] = a.playerHitboxKeyframesDict_keys ?? [];
  const hv = a.playerHitboxKeyframesDict_values ?? [];
  const hitByFrame = new Map<number, any>();
  hk.forEach((f, i) => hitByFrame.set(f, hv[i]));
  gk.forEach((f, i) => {
    const grab = gv[i]?.contentList?.[0];
    const hit = hitByFrame.get(f);
    if (!grab || !hit?.contentList?.length) return;
    const top = Math.max(...hit.contentList.map((h: any) => h.y + h.height / 2));
    const bottom = Math.min(...hit.contentList.map((h: any) => h.y - h.height / 2));
    if (top <= 0) return;
    const ratio = grab.position.y / top;
    ratios.push(ratio);
    if (rows.length < 12)
      rows.push(
        `${a.name.padEnd(18)} f${String(f).padStart(3)} grabY=${grab.position.y.toFixed(1)} hurtTop=${top.toFixed(2)}u ` +
          `hurtBottom=${bottom.toFixed(2)}u  grabY/hurtTop=${ratio.toFixed(2)}`,
      );
  });
}

console.log(rows.join('\n'));
ratios.sort((x, y) => x - y);
const q = (p: number) => ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * p))];
console.log(`\npairs=${ratios.length} min=${q(0).toFixed(2)} p25=${q(0.25).toFixed(2)} median=${q(0.5).toFixed(2)} p75=${q(0.75).toFixed(2)} max=${ratios[ratios.length - 1].toFixed(2)}`);
console.log(`\ngrab canvas height implied if grabY spans the character (8.35u): ${(q(0.5) * 8.35).toFixed(0)} px`);
