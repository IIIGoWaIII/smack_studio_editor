// Inventory of the shipped character document, by category. Prints the exact value
// shapes of every keyframe category so the docs cite real fields, not guesses.
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const anims = doc.animations;

function uniqKeys(list) {
  return [...new Set(list.flatMap((o) => (o && typeof o === 'object' ? Object.keys(o) : [])))].sort();
}
function sampleShape(label, values) {
  const first = values.find((v) => v && typeof v === 'object');
  console.log(`\n## ${label}  (${values.length} values)`);
  console.log(`keys: ${uniqKeys(values).join(', ')}`);
  if (first) console.log(`first: ${JSON.stringify(first).slice(0, 1200)}`);
}

const cats = ['sprite', 'action', 'playerHitbox', 'attackHitbox', 'triggerHitbox', 'grabLocator', 'stageObjectTransform', 'bakedSprite'];
for (const c of cats) {
  const values = anims.flatMap((a) => a[`${c}KeyframesDict_values`] ?? []);
  sampleShape(c, values);
}

// Layer frame data and rig keyframe content
const rigValues = anims.flatMap((a) => a.animationRigKeyframesDict_values ?? []);
const contents = rigValues.flatMap((v) => v.contentList ?? []);
sampleShape('layerFrameDatas', contents.flatMap((c) => c.layerFrameDatas ?? []));

// action scripts, nested
const actions = anims.flatMap((a) => a.actionKeyframesDict_values ?? []);
const nested = [];
const walk = (list) => {
  for (const a of list ?? []) {
    if (!a || typeof a !== 'object') continue;
    nested.push(a);
    walk(a.childActions);
  }
};
for (const v of actions) walk(v.actions ?? v.actionList ?? [v]);
console.log(`\n## action nodes collected: ${nested.length}`);
console.log(`keys: ${uniqKeys(nested).join(', ')}`);
const types = {};
for (const a of nested) {
  const t = a.frameActionType ?? a.actionType ?? a.type;
  if (t) types[t] = (types[t] ?? 0) + 1;
}
console.log(`action type field candidates: ${JSON.stringify(Object.keys(nested[0] ?? {}))}`);
console.log(`types: ${JSON.stringify(types, null, 1).slice(0, 4000)}`);

// event action lists
console.log(`\n## eventActionLists keys: ${uniqKeys(doc.eventActionLists ?? []).join(', ')}`);
console.log(JSON.stringify((doc.eventActionLists ?? []).slice(0, 1), null, 1).slice(0, 1500));

// variables
console.log(`\n## globalVariables (${(doc.globalVariables ?? []).length}): ${uniqKeys(doc.globalVariables ?? []).join(', ')}`);
console.log(JSON.stringify((doc.globalVariables ?? []).slice(0, 3), null, 1).slice(0, 1200));
console.log(`\n## localVariables (${(doc.localVariables ?? []).length}): ${uniqKeys(doc.localVariables ?? []).join(', ')}`);

// hitbox shapes
for (const c of ['playerHitbox', 'attackHitbox', 'triggerHitbox', 'grabLocator']) {
  const values = anims.flatMap((a) => a[`${c}KeyframesDict_values`] ?? []);
  const inner = values.flatMap((v) => v.hitboxes ?? v.contentList ?? [v]);
  console.log(`\n### ${c} inner keys: ${uniqKeys(inner).join(', ')}`);
  console.log(JSON.stringify(inner.slice(0, 1), null, 1).slice(0, 1400));
}

// sprite keyframe sample
const spriteVals = anims.flatMap((a) => a.spriteKeyframesDict_values ?? []);
console.log(`\n### sprite sample: ${JSON.stringify(spriteVals[0], null, 1).slice(0, 900)}`);

// baked sprite sample
const baked = anims.flatMap((a) => a.bakedSpriteKeyframesDict_values ?? []);
console.log(`\n### bakedSprite sample: ${JSON.stringify(baked[0], null, 1).slice(0, 600)}`);
console.log(`bakedSprite count: ${baked.length}`);
