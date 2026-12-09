// Verifies the reverse-engineering document set is complete and well formed.
// Fails if any feature doc is missing, empty, or missing a required section.
import { readFileSync, existsSync } from 'node:fs';

const required = [
  '01-editor-shell-camera.md',
  '02-depth-3d-pipeline.md',
  '03-rig-authoring.md',
  '04-sprite-atlas.md',
  '05-sprite-painting.md',
  '06-timeline-keyframes.md',
  '07-animation-playback.md',
  '08-hitboxes.md',
  '09-action-scripting.md',
  '10-projectiles.md',
  '11-character-document.md',
  '12-import-export-baking.md',
  '13-undo-clipboard.md',
  '14-canvas-settings.md',
];

const sections = ['## What our editor needs', '## Evidence'];

let bad = 0;
for (const name of required) {
  const path = `docs/features/${name}`;
  if (!existsSync(path)) {
    console.log(`MISSING ${path}`);
    bad++;
    continue;
  }
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n').length;
  const missing = sections.filter((s) => !text.includes(s));
  const hasEvidenceRows = (text.match(/^\|/gm) ?? []).length >= 3;
  if (lines < 40 || missing.length || !hasEvidenceRows) {
    console.log(`INCOMPLETE ${path} lines=${lines} missing=${missing.join(',') || '-'} tableRows=${hasEvidenceRows}`);
    bad++;
  } else {
    console.log(`ok ${path} lines=${lines}`);
  }
}

console.log(bad === 0 ? '\nAll feature documents present.' : `\n${bad} problem(s).`);
process.exit(bad === 0 ? 0 : 1);
