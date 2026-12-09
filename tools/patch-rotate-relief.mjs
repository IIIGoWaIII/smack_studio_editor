import { readFileSync, writeFileSync } from 'node:fs';

// --- Stage.tsx: relief prop ---
let p = 'packages/app/src/viewport/Stage.tsx';
let t = readFileSync(p, 'utf8');
t = t.replace('  showDepthDebug?: boolean;', '  showDepthDebug?: boolean;\n  /** Extrusion multiplier for the depth slab (1 = physical). */\n  relief?: number;');
t = t.replace(
  "      extrude: props.mode === '3d',\n      index: props.index,\n      side: 0,",
  "      extrude: props.mode === '3d',\n      index: props.index,\n      side: 0,\n      relief: props.relief ?? 1,",
);
t = t.replace(
  '[props.selectedBone, props.mode, props.index]',
  '[props.selectedBone, props.mode, props.index, props.relief]',
);
writeFileSync(p, t);

// --- App.tsx: relief slider + world-axis rotation ---
p = 'packages/app/src/App.tsx';
t = readFileSync(p, 'utf8');
t = t.replace(
  "  const [space, setSpace] = useState<'local' | 'world'>('local');",
  "  const [space, setSpace] = useState<'local' | 'world'>('local');\n  const [relief, setRelief] = useState(1.5);",
);
t = t.replace(
  "            showDepthDebug={showDepth}\n            selectedBone={pickedBone}",
  "            showDepthDebug={showDepth}\n            relief={relief}\n            selectedBone={pickedBone}",
);
t = t.replace(
  `            <label className="check" title="Colour each layer by its depth sort key (z + depth offset)">
              <input type="checkbox" checked={showDepth} onChange={(e) => setShowDepth(e.target.checked)} /> depth
            </label>`,
  `            <label className="check" title="Colour each layer by its depth sort key (z + depth offset)">
              <input type="checkbox" checked={showDepth} onChange={(e) => setShowDepth(e.target.checked)} /> depth
            </label>
            <label className="check" title="Depth extrusion strength in 3d mode (1 = physical units from maxDepth)">
              relief
              <input
                type="range"
                min={0}
                max={4}
                step={0.1}
                value={relief}
                onChange={(e) => setRelief(Number(e.target.value))}
              />
              <span className="muted">{relief.toFixed(1)}</span>
            </label>`,
);

t = t.replace(
  `    if (tx.kind === 'rotate') {
      const angle = dx * 0.6 * DEG;
      const delta = { x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) };
      const q = normalizeQuat(mulQuat(tx.start.quat, delta));
      setValueLive('rotationQuat', q);
      return;
    }`,
  `    if (tx.kind === 'rotate') {
      const angle = dx * 0.6 * DEG;
      const s2 = Math.sin(angle / 2);
      const c2 = Math.cos(angle / 2);
      // No axis = local roll (in-plane). X/Y/Z = rotate around that WORLD axis; Y is the
      // turn the Smack Studio editor shows when it spins the character.
      if (tx.axis === null) {
        setValueLive('rotationQuat', normalizeQuat(mulQuat(tx.start.quat, { x: 0, y: 0, z: s2, w: c2 })));
        return;
      }
      const d =
        tx.axis === 'x'
          ? { x: s2, y: 0, z: 0, w: c2 }
          : tx.axis === 'y'
            ? { x: 0, y: s2, z: 0, w: c2 }
            : { x: 0, y: 0, z: s2, w: c2 };
      const parent = tx.parentQuat ?? { x: 0, y: 0, z: 0, w: 1 };
      const worldNext = mulQuat(d, mulQuat(parent, tx.start.quat));
      setValueLive('rotationQuat', normalizeQuat(mulQuat(conjQuat(parent), worldNext)));
      return;
    }`,
);
writeFileSync(p, t);
console.log('patched:', t.includes('worldNext'), t.includes('relief={relief}'));
