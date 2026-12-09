import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/editor/Dopesheet.tsx';
let t = readFileSync(p, 'utf8');
t = t.replace(
  '  const [drag, setDrag] = useState<DragState | null>(null);',
  '  const [drag, setDrag] = useState<DragState | null>(null);\n  const [scrubbing, setScrubbing] = useState(false);',
);
t = t.replace(
  '    if (y < RULER_H) {\n      setFrame(frameForX(x));\n      return;\n    }',
  '    if (y < RULER_H) {\n      e.currentTarget.setPointerCapture(e.pointerId);\n      setScrubbing(true);\n      setFrame(frameForX(x));\n      return;\n    }',
);
t = t.replace(
  '    if (drag) {',
  '    if (scrubbing) {\n      setFrame(frameForX(x));\n      return;\n    }\n    if (drag) {',
);
t = t.replace(
  '  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {\n    if (!drag) return;',
  '  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {\n    if (scrubbing) {\n      setScrubbing(false);\n      return;\n    }\n    if (!drag) return;',
);
writeFileSync(p, t);
console.log('dopesheet scrub patched:', t.includes('scrubbing'));
