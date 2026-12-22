// Copies the character files the editor needs out of a game install into
// packages/app/public/characters, which is what vite serves for a built app.
//
// usage: node scripts/prepare-characters.mjs [names...]
// env:   SMACK_CHARACTERS_DIR

import fs from 'node:fs/promises';
import path from 'node:path';

const CHARACTERS_DIR =
  process.env.SMACK_CHARACTERS_DIR ??
  'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

const OUT_DIR = path.resolve('packages/app/public/characters');
const WANTED = /^(character\.txt|texturesData[^\\/]*\.txt|atlas\d+\.png|preview\.png|stockIcon\.png)$/;

const requested = process.argv.slice(2);
const names = requested.length ? requested : ['Ari'];

await fs.mkdir(OUT_DIR, { recursive: true });

for (const name of names) {
  const src = path.join(CHARACTERS_DIR, name);
  const dst = path.join(OUT_DIR, name);
  const entries = await fs.readdir(src, { withFileTypes: true }).catch(() => null);
  if (!entries) {
    console.warn(`skip ${name}: not found in ${CHARACTERS_DIR}`);
    continue;
  }
  await fs.mkdir(dst, { recursive: true });
  const assets = [];
  for (const dir of ['CustomSounds', 'Projectiles', 'Spritesheets']) {
    if (!entries.some(e => e.isDirectory() && e.name === dir)) continue;
    const source = path.join(src, dir);
    await fs.cp(source, path.join(dst, dir), { recursive: true });
    for (const item of await fs.readdir(source, { recursive: true, withFileTypes: true })) {
      if (item.isFile()) assets.push(path.relative(src, path.join(item.parentPath, item.name)).split(path.sep).join('/'));
    }
  }
  await fs.writeFile(path.join(dst, 'assets.json'), JSON.stringify([...assets, ...entries.filter(e => e.isFile()).map(e => e.name)]));
  let copied = 0;
  let bytes = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !WANTED.test(entry.name)) continue;
    const from = path.join(src, entry.name);
    await fs.copyFile(from, path.join(dst, entry.name));
    copied++;
    bytes += (await fs.stat(from)).size;
  }
  console.log(`${name}: ${copied} files, ${(bytes / 1048576).toFixed(1)} MB`);
}

const available = [];
for (const entry of await fs.readdir(OUT_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  await fs.access(path.join(OUT_DIR, entry.name, 'character.txt')).then(
    () => available.push(entry.name),
    () => undefined,
  );
}
available.sort();

await fs.writeFile(
  path.join(OUT_DIR, 'characters.json'),
  `${JSON.stringify({ characters: available }, null, 2)}\n`,
);
console.log(`manifest: ${available.length} characters -> ${path.join(OUT_DIR, 'characters.json')}`);
