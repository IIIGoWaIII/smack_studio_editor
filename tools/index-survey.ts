import fs from "node:fs";
import path from "node:path";
import { parseTextureIndexBinary, parseTextureIndexJson } from "../packages/core/src/textureIndex";
const base = "D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters";
for (const name of fs.readdirSync(base)) {
  const dir = path.join(base, name);
  if (!fs.existsSync(path.join(dir, "character.txt"))) continue;
  const hasJson = fs.existsSync(path.join(dir, "texturesData.txt"));
  const hasBin = fs.existsSync(path.join(dir, "texturesDataBinary.txt"));
  let binInfo = "-", jsonInfo = "-";
  if (hasBin) {
    try { const b = await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(path.join(dir, "texturesDataBinary.txt"))));
      const pages = new Set(b.entries.map(e => e.atlasIndex));
      binInfo = `${b.entries.length} entries, pages [${[...pages].sort().join(",")}]`;
    } catch (e) { binInfo = "FAIL " + (e as Error).message.slice(0, 60); }
  }
  if (hasJson) {
    try { const j = parseTextureIndexJson(fs.readFileSync(path.join(dir, "texturesData.txt"), "utf8"));
      const pages = new Set(j.entries.map(e => e.atlasIndex));
      jsonInfo = `${j.entries.length} entries, pages [${[...pages].sort().join(",")}]`;
    } catch (e) { jsonInfo = "FAIL " + (e as Error).message.slice(0, 60); }
  }
  console.log(name.padEnd(22), "bin:", binInfo.padEnd(34), "json:", jsonInfo);
}
