// Does our Katsuro match the bake on Walk frames BEFORE the 99+ keys?
import { run } from './research-answer-glm';
await run('Katsuro', 'Walk', [99, 100, 102, 105, 108, 110, 114], { pinRootXY: true }, 'pinRoot');
await run('Katsuro', 'Walk', [99, 100, 102, 105, 108, 110, 114], { pinRootXY: true, planarDelta: 'projDiff' }, 'pinRoot+projDiff');
