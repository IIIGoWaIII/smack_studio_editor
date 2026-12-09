// Throwaway #3: which contentList entry matches the rig's boneIndex set?
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
for (const folder of process.argv.slice(2)) {
  const doc = JSON.parse(readFileSync(join(folder, 'character.txt'), 'utf8')) as any;
  const name = folder.split(/[\\/]/).pop();
  const rig = doc.animationRigs?.[0];
  const boneIds = new Set((rig.bones ?? []).map((b: any) => b.boneIndex));
  console.log(`\n===== ${name}: rig.bones boneIndex sample=[${[...boneIds].slice(0, 8).join(',')}] count=${boneIds.size} =====`);
  console.log('rig bone names:', (rig.bones ?? []).slice(0, 6).map((b: any) => `${b.name}:${b.boneIndex}:parent=${b.parentIndex}`).join(' | '));
  let perIndex = new Map<number, { total: number; full: number; partial: number; none: number; sampleFrame: string }>();
  let zeroLen = 0;
  const samples: string[] = [];
  for (const a of doc.animations ?? []) {
    const keys = a.animationRigKeyframesDict_keys ?? [];
    const dup = keys.length - new Set(keys).size;
    if (dup) samples.push(`${a.name}: keys=${keys.length} dup=${dup}`);
    const values = a.animationRigKeyframesDict_values ?? [];
    for (let i = 0; i < values.length; i++) {
      const list = values[i]?.contentList ?? [];
      if (!list.length) { zeroLen++; continue; }
      for (let ci = 0; ci < list.length; ci++) {
        const bt = list[ci].boneTransformList ?? [];
        const match = bt.filter((t: any) => boneIds.has(t.boneIndex)).length;
        const e = perIndex.get(ci) ?? { total: 0, full: 0, partial: 0, none: 0, sampleFrame: '' };
        e.total++;
        if (bt.length && match === bt.length) e.full++;
        else if (match) e.partial++;
        else e.none++;
        if (!e.sampleFrame && ci > 0) e.sampleFrame = `${a.name}[${i}] frame=${keys[i]} bones=${bt.length} match=${match} firstIds=${bt.slice(0, 4).map((t: any) => t.boneIndex).join(',')}`;
        perIndex.set(ci, e);
      }
    }
  }
  console.log('key duplicates notes:', samples.slice(0, 10).join(' ; '), 'empty contents:', zeroLen);
  console.log('per content index vs rig boneIndex:', JSON.stringify([...perIndex.entries()].sort((a, b) => a[0] - b[0]).map(([i, e]) => [i, e.total, `full=${e.full} partial=${e.partial} none=${e.none}`, e.sampleFrame])));
  // For Granite Idle, dump per-content boneIndex and compare to rig; also compare layerFrameDatas
  const idle = (doc.animations ?? []).find((a: any) => a.name === 'Idle');
  if (idle) {
    const v = idle.animationRigKeyframesDict_values[0];
    console.log('Idle keys:', JSON.stringify(idle.animationRigKeyframesDict_keys.slice(0, 15)), 'n=', idle.animationRigKeyframesDict_keys.length);
    console.log('Idle value0 contents:', v?.contentList?.length);
    for (let ci = 0; ci < (v?.contentList?.length ?? 0); ci++) {
      const c = v.contentList[ci];
      const bt = c.boneTransformList ?? [];
      const match = bt.filter((t: any) => boneIds.has(t.boneIndex)).length;
      console.log(`  c${ci}: bones=${bt.length} match=${match} ids=${bt.slice(0, 4).map((t: any) => t.boneIndex).join(',')} fds=${(c.layerFrameDatas ?? []).length} enabled=${(c.layerFrameDatas ?? []).filter((f: any) => f.enabled).length} x0=${bt[0]?.x?.toFixed(3)} y0=${bt[0]?.y?.toFixed(3)}`);
    }
  }
}
