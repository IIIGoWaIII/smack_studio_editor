import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

// The game's character library. Point SMACK_CHARACTERS_DIR elsewhere to open a
// different install or a working copy.
const CHARACTERS_DIR =
  process.env.SMACK_CHARACTERS_DIR ??
  'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

const MIME: Record<string, string> = {
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ogg': 'audio/ogg',
};

function serveCharacterLibrary(): Plugin {
  return {
    name: 'smack-character-library',
    configureServer(server: ViteDevServer) {
      const root = path.resolve(CHARACTERS_DIR);

      server.middlewares.use('/api/characters', async (_req: IncomingMessage, res: ServerResponse) => {
        try {
          const entries = await fs.readdir(root, { withFileTypes: true });
          const names: string[] = [];
          for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            try {
              await fs.access(path.join(root, entry.name, 'character.txt'));
              names.push(entry.name);
            } catch {
              // not a character folder
            }
          }
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(names.sort()));
          server.config.logger.info(`[characters] listed ${names.length} from ${root}`);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `cannot read ${root}`, detail: String(err) }));
          server.config.logger.error(`[characters] cannot read ${root}: ${String(err)}`);
        }
      });

      server.middlewares.use('/game', async (req: IncomingMessage, res: ServerResponse) => {
        const urlPath = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
        const file = path.resolve(root, '.' + urlPath);
        if (file !== root && !file.startsWith(root + path.sep)) {
          res.statusCode = 403;
          res.end('outside character library');
          return;
        }
        try {
          if (path.basename(file) === 'assets.json') {
            const dir = path.dirname(file);
            const items = await fs.readdir(dir, { recursive: true, withFileTypes: true });
            const names = items.filter(item => item.isFile()).map(item =>
              path.relative(dir, path.join(item.parentPath, item.name)).split(path.sep).join('/'));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(names));
            return;
          }
          const data = await fs.readFile(file);
          res.setHeader(
            'Content-Type',
            MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
          );
          res.setHeader('Cache-Control', 'no-store');
          res.end(data);
        } catch (err) {
          // Answering with the SPA index here is what makes a client see "Unexpected
          // token '<'". Say what is missing instead.
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `not found in character library: ${urlPath}` }));
          server.config.logger.warn(`[characters] 404 ${file} (${String(err)})`);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveCharacterLibrary()],
  server: {
    port: 5273,
    host: true,
    watch: {
      // Public assets are read-only files copied in by setup:characters, and watching
      // multi-megabyte PNGs crashes the watcher with EBUSY on Windows.
      ignored: ['**/public/characters/**'],
    },
  },
});
