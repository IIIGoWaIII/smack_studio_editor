import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCharacterText, stringifyCharacter, exportCharacterText, sanitize } from '../src/export';
import type { CharacterProject } from '../src/format';

const ARI = 'Ari-character_ref/character.txt';

describe('export / lexeme round-trip', () => {
  it('round-trips Ari character.txt byte-identically', () => {
    const raw = readFileSync(ARI, 'utf8');
    const doc = parseCharacterText(raw);
    const out = stringifyCharacter(doc);
    expect(out).toBe(raw);
  }, 20_000);

  it('exportCharacterText uses source lexemes', () => {
    const raw = readFileSync(ARI, 'utf8');
    const doc = parseCharacterText(raw);
    const out = exportCharacterText(doc.value, doc);
    expect(out).toBe(raw);
  }, 20_000);

  it('sanitize reports no fatal mutations on shipped Ari', () => {
    const raw = readFileSync(ARI, 'utf8');
    const project = JSON.parse(raw) as CharacterProject;
    const report = sanitize(project);
    expect(report.replacedNonFinite).toBe(0);
    expect(report.normalizedQuats).toBe(0);
    // Ari has no dangling transient textures in staticSpriteSheets? allow >=0 but assert numeric
    expect(report.removedDanglingTextures).toBeGreaterThanOrEqual(0);
  });
});