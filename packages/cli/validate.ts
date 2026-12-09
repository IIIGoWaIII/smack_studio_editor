// Validate a character folder without writing anything.
//
//   npx tsx packages/cli/validate.ts "D:/Games/.../Data/Characters/Ari"
//
// Exits 0 when the folder is loadable, 1 when the index or document has errors.

import { validateCharacterFolder } from '../app/src/io/characterFolder';
import { bytes, fail, loadFolder } from './lib';

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (!dir) fail('usage: npx tsx packages/cli/validate.ts <character-folder>');

  const loaded = await loadFolder(dir);
  const report = validateCharacterFolder({
    project: loaded.project,
    index: loaded.index,
    atlases: loaded.atlases,
    hadJsonIndex: loaded.hadJsonIndex,
  });

  const tags = new Map<string, number>();
  for (const entry of loaded.index.entries) tags.set(entry.tag, (tags.get(entry.tag) ?? 0) + 1);

  console.log(`folder        ${loaded.dir}`);
  console.log(`character     ${loaded.project.name || '(empty name)'} v${loaded.project.versionNumber}`);
  console.log(`animations    ${loaded.project.animations.length}`);
  console.log(`rigs/layers   ${loaded.project.animationRigs.length}/${loaded.project.animationRigs[0]?.animationRigLayers.length ?? 0}`);
  console.log(`atlases       ${loaded.atlases.length} (${loaded.atlases.map((p) => `${p.width}x${p.height}`).join(', ')})`);
  console.log(`records       ${loaded.index.entries.length}`);
  console.log(`tags          ${[...tags].map(([tag, n]) => `${tag}=${n}`).join(', ') || '(none)'}`);
  console.log(`atlas bytes   ${bytes(loaded.atlases.reduce((sum, p) => sum + p.data.length, 0))}`);

  for (const warning of report.warnings) console.log(`warning: ${warning}`);
  for (const error of report.errors) console.log(`ERROR:   ${error}`);
  console.log(
    report.errors.length === 0
      ? `OK (${report.warnings.length} warning(s))`
      : `FAILED (${report.errors.length} error(s), ${report.warnings.length} warning(s))`,
  );
  process.exit(report.errors.length === 0 ? 0 : 1);
}

void main();
