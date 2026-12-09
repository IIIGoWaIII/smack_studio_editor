// Throwaway research probe for the model-answer report. Counts the fields our
// parser/never reads: layerFrameData states, contentList sizes, canvas overrides,
// timeline fields, layerRotationMode, and any animation field we do not model.
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const only = process.argv[3];
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name)
  .filter((c) => !only || c === only);

const state = { Selected: 0, Nearest: 0, other: 0 } as Record<string, number>;
const rotMode = {} as Record<string, number>;
let contentListLenHist = {} as Record<number, number>;
let contentRigIds = new Set<string>();
let maxContents: { char: string; anim: string; frame: number; n: number; rigs: string[] } | null = null;
const timelineFieldSets = new Map<string, number>();
const animFieldCount = new Map<string, number>();
const overrideCanvasStats = { scale: 0, x: 0, y: 0, z: 0, tween: 0, total: 0 };
const canvasPerChar = {} as Record<string, { scale: number; x: number; y: number; z: number }>;
const layerConfigCounts = {} as Record<number, number>;
const nearestMultiConfig = { frames: 0, layers: 0 };
const selectedMultiConfig = { frames: 0, layers: 0 };
const activeConfigByState = { Selected: new Set<number>(), Nearest: new Set<number>() } as Record<string, Set<number>>;
const layerEnabledStats = { frames: 0, disabled: 0 };

for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8')) as Record<string, unknown>;
  canvasPerChar[c] = {
    scale: doc.globalCanvasScale as number,
    x: doc.globalCanvasOffsetX as number,
    y: doc.globalCanvasOffsetY as number,
    z: doc.globalCanvasOffsetZ as number,
  };
  for (const rig of (doc.animationRigs ?? []) as Array<Record<string, unknown>>) {
    for (const layer of (rig.animationRigLayers ?? []) as Array<Record<string, unknown>>) {
      const n = ((layer.configurationList ?? []) as unknown[]).length;
      layerConfigCounts[n] = (layerConfigCounts[n] ?? 0) + 1;
    }
  }
  for (const a of (doc.animations ?? []) as Array<Record<string, unknown>>) {
    for (const k of Object.keys(a)) animFieldCount.set(k, (animFieldCount.get(k) ?? 0) + 1);
    for (const tl of (a.animationTimelines ?? []) as Array<Record<string, unknown>>) {
      const keys = Object.keys(tl).sort().join(',');
      timelineFieldSets.set(keys, (timelineFieldSets.get(keys) ?? 0) + 1);
    }
    const keys = a.animationRigKeyframesDict_keys as number[];
    const values = a.animationRigKeyframesDict_values as Array<Record<string, unknown>>;
    const timelineIds = a.animationRigKeyframesDict_timelineIds as number[];
    const rigsById = new Map<string, Record<string, unknown>>(
      ((doc.animationRigs ?? []) as Array<Record<string, unknown>>).map((r) => [String(r.uniqueId), r]),
    );
    const timelines = (a.animationTimelines ?? []) as Array<Record<string, unknown>>;
    const tlById = new Map<number, Record<string, unknown>>(timelines.map((t) => [t.timelineId as number, t]));
    for (let i = 0; i < keys.length; i++) {
      const v = values[i]!;
      overrideCanvasStats.total++;
      if (v.overrideCanvasScale && v.overrideCanvasScale !== 1) overrideCanvasStats.scale++;
      if (v.overrideCanvasOffsetX) overrideCanvasStats.x++;
      if (v.overrideCanvasOffsetY) overrideCanvasStats.y++;
      if (v.overrideCanvasOffsetZ) overrideCanvasStats.z++;
      if (v.tweenDisabled) overrideCanvasStats.tween++;
      const contents = (v.contentList ?? []) as Array<Record<string, unknown>>;
      contentListLenHist[contents.length] = (contentListLenHist[contents.length] ?? 0) + 1;
      for (const ct of contents) contentRigIds.add(String(ct.animationRigUniqueId));
      if (!maxContents || contents.length > maxContents.n) {
        maxContents = {
          char: c, anim: String(a.name), frame: keys[i]!, n: contents.length,
          rigs: contents.map((ct) => String(ct.animationRigUniqueId)),
        };
      }
      // Resolve which rig each content targets, count config states per layer.
      const tid = timelineIds[i] as number | undefined;
      const tl = tid !== undefined ? tlById.get(tid) : undefined;
      const rigId = tl ? String(tl.animationRigUniqueId) : String(contents[0]?.animationRigUniqueId ?? '');
      const rig = rigsById.get(rigId);
      const layers = ((rig?.animationRigLayers ?? []) as Array<Record<string, unknown>>) ?? [];
      const layerById = new Map(layers.map((l) => [String(l.uniqueId), l]));
      const seenRigIds = new Set(contents.map((ct) => String(ct.animationRigUniqueId)));
      for (const ct of contents) {
        for (const fd of (ct.layerFrameDatas ?? []) as Array<Record<string, unknown>>) {
          const st = String(fd.layerConfigState ?? '');
          if (st.includes('Selected')) state.Selected++;
          else if (st.includes('Nearest')) state.Nearest++;
          else state.other++;
          (activeConfigByState[st.includes('Selected') ? 'Selected' : st.includes('Nearest') ? 'Nearest' : 'other'] ??= new Set());
          activeConfigByState[st.includes('Selected') ? 'Selected' : st.includes('Nearest') ? 'Nearest' : 'other']!.add(fd.activeConfigUniqueId as number);
          const rm = String(fd.layerRotationMode ?? '');
          rotMode[rm] = (rotMode[rm] ?? 0) + 1;
          if (fd.enabled === false) layerEnabledStats.disabled++;
          layerEnabledStats.frames++;
          const layer = layerById.get(String(fd.layerUniqueId));
          const cfgN = ((layer?.configurationList ?? []) as unknown[]).length;
          if (st.includes('Nearest') && cfgN > 1) { nearestMultiConfig.frames++; nearestMultiConfig.layers += cfgN; }
          if (st.includes('Selected') && cfgN > 1) { selectedMultiConfig.frames++; selectedMultiConfig.layers += cfgN; }
        }
      }
      // Do multiple contents in one keyframe carry DIFFERENT boneTransformLists?
      if (contents.length > 1) {
        const rigsSeen = contents.map((ct) => String(ct.animationRigUniqueId));
        if (new Set(rigsSeen).size > 1 && !contentListLenHist[rigsSeen.length + 1000]) {
          contentListLenHist[rigsSeen.length + 1000] = 1;
        }
      }
    }
  }
}

console.log('== globalCanvas per character ==');
for (const [c, v] of Object.entries(canvasPerChar)) console.log(` ${c}: scale=${v.scale} off=(${v.x},${v.y},${v.z})`);
console.log('== layerFrameData states ==', state, 'rotModes:', rotMode);
console.log('== contentList length hist ==', contentListLenHist);
console.log('== max contents in one keyframe ==', maxContents);
console.log('== overrideCanvas keyframes (nonzero/total) ==', overrideCanvasStats);
console.log('== configs per layer hist ==', layerConfigCounts);
console.log('== Nearest on multi-config layers: frames==', nearestMultiConfig.frames, 'Selected multi:', selectedMultiConfig.frames);
console.log('== activeConfigUniqueId values: Selected sample ==', [...activeConfigByState.Selected].slice(0, 20));
console.log('== activeConfigUniqueId values: Nearest distinct ==', [...activeConfigByState.Nearest].size);
console.log('== layerFrameData disabled ==', layerEnabledStats);
console.log('== distinct contentList rig ids ==', [...contentRigIds]);
console.log('== timeline field sets ==');
for (const [k, n] of timelineFieldSets) console.log(` ${n}x [${k}]`);
console.log('== animation field coverage (x chars: n) ==');
for (const [k, n] of [...animFieldCount].sort((a, b) => b[1] - a[1])) console.log(` ${k}: ${n}`);
