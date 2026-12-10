// Probe: what are animationRigKeyframesDict_keys/timelineIds/values lengths, and what does
// a multi-entry contentList contain? Are entries per-timeline duplicates of the same rig?
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
interface Any { [k: string]: any }

for (const c of ['Buster', 'Kaien', 'Dagen', 'Granite', 'Cora']) {
  const j: Any = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  const rigTimelines = (j.animations ?? []).flatMap((a: Any) =>
    (a.animationTimelines ?? []).filter((t: Any) => t.timelineType === 'AnimationRig'),
  );
  const timelineCount = rigTimelines.length;
  const names = rigTimelines.slice(0, 20).map((t: Any) => t.name);
  // find an animation whose keyframes have multi-entry contentLists
  for (const a of j.animations ?? []) {
    const keys: number[] = a.animationRigKeyframesDict_keys ?? [];
    const tl: number[] = a.animationRigKeyframesDict_timelineIds ?? [];
    const values: Any[] = a.animationRigKeyframesDict_values ?? [];
    const multi = values.filter((v) => (v.contentList ?? []).length > 1);
    console.log(`\n${c}: rigTimelines=${timelineCount} firstNames=[${names.join(', ')}]`);
    console.log(`${c} anim "${a.name}": keys=${keys.length} timelineIds=${tl.length} values=${values.length} multiContent=${multi.length}`);
    if (multi.length) {
      const v = multi[0];
      const idx = values.indexOf(v);
      const rigById = new Map((j.animationRigs ?? []).map((r: Any) => [r.uniqueId, r]));
      const layerCount = (j.animationRigs ?? [])[0]?.animationRigLayers?.length ?? 0;
      console.log(`  frame=${keys[idx]} timelineId=${tl[idx]} contentLen=${v.contentList.length}`);
      v.contentList.forEach((ct: Any, i: number) => {
        const boneCount = (ct.boneTransformList ?? []).length;
        const lfd = (ct.layerFrameDatas ?? []).length;
        const boneHash = JSON.stringify(ct.boneTransformList?.slice(0, 3));
        console.log(`    [${i}] rig=${ct.animationRigName} bones=${boneCount} layers=${lfd} tweenEnabled=${ct.tweenEnabled} step=${ct.tweenStepSize} firstBones=${boneHash.slice(0, 120)}`);
      });
      // Are all timelineIds for this anim distinct per key? Which timelines do they map to?
      const tlNames = new Map((a.animationTimelines ?? []).map((t: Any) => [t.timelineId, t]));
      const distinct = new Set(tl);
      console.log(`  distinct timelineIds in dict: ${distinct.size} -> ${[...distinct].map((id) => `${tlNames.get(id)?.name ?? id}(${tlNames.get(id)?.timelineType})`).join(' | ')}`);
      // how does the pairs (frame,timeline) look
      const pairSeen = new Map<string, number>();
      for (let i = 0; i < keys.length; i++) {
        const k = `${keys[i]}:${tl[i]}`;
        pairSeen.set(k, (pairSeen.get(k) ?? 0) + 1);
      }
      const dupPairs = [...pairSeen.values()].filter((n) => n > 1).length;
      console.log(`  duplicate (frame,timeline) pairs: ${dupPairs}`);
    }
    if (multi.length > 0 && a.name !== 'Idle') break;
  }
}
