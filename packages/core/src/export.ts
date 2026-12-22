import type { CharacterProject } from './format';

export interface JsonDoc<T = unknown> {
  value: T;
  /** Original source text (CRLF/LF preserved). */
  rawText: string;
  /** Path -> raw numeric lexeme for numbers parsed from source. */
  numberLexemes: Map<string, string>;
}

const NUM_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

export function parseWithLexemes<T = unknown>(text: string): JsonDoc<T> {
  const numberLexemes = new Map<string, string>();
  const value = JSON.parse(text) as T;
  // Scan source to collect number lexemes by structural path.
  collectNumberLexemes(text, numberLexemes);
  return { value, rawText: text, numberLexemes };
}

type Tok =
  | { t: 'punct'; v: string }
  | { t: 'str'; v: string }
  | { t: 'num'; v: string }
  | { t: 'lit'; v: string };

function collectNumberLexemes(text: string, out: Map<string, string>): void {
  // A small streaming tokenizer that tracks JSON structural path.
  let i = 0;
  const n = text.length;
  const stack: Array<{ kind: 'obj' | 'arr'; index: number; key?: string; expectingKey: boolean }> = [];
  const path = (): string => {
    let s = '';
    for (const f of stack) {
      if (f.kind === 'arr') s += `[${f.index}]`;
      else if (f.key !== undefined) s += s ? `.${escapeKey(f.key)}` : escapeKey(f.key);
    }
    return s;
  };

  const skipWs = () => { while (i < n) { const c = text.charCodeAt(i); if (c === 32 || c === 9 || c === 10 || c === 13) i++; else break; } };
  const readString = (): string => {
    // returns parsed string value, advances i past closing quote
    let j = i + 1;
    let outStr = '';
    while (j < n) {
      const ch = text[j]!;
      if (ch === '"') { i = j + 1; return outStr; }
      if (ch === '\\') {
        const nx = text[j + 1]!;
        if (nx === '"' || nx === '\\' || nx === '/') { outStr += nx; j += 2; continue; }
        if (nx === 'b') { outStr += '\b'; j += 2; continue; }
        if (nx === 'f') { outStr += '\f'; j += 2; continue; }
        if (nx === 'n') { outStr += '\n'; j += 2; continue; }
        if (nx === 'r') { outStr += '\r'; j += 2; continue; }
        if (nx === 't') { outStr += '\t'; j += 2; continue; }
        if (nx === 'u') { outStr += String.fromCharCode(parseInt(text.slice(j + 2, j + 6), 16)); j += 6; continue; }
        outStr += nx; j += 2; continue;
      }
      outStr += ch;
      j++;
    }
    i = j;
    return outStr;
  };

  const noteValue = (p: string) => {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (top.kind === 'arr') { top.index++; }
    else { top.key = undefined; top.expectingKey = true; }
  };

  const parseValue = () => {
    skipWs();
    if (i >= n) return;
    const ch = text[i]!;
    if (ch === '{') {
      stack.push({ kind: 'obj', index: 0, expectingKey: true });
      i++;
      skipWs();
      if (text[i] === '}') { i++; stack.pop(); noteValueAfter(); return; }
      while (i < n) {
        skipWs();
        if (text[i] !== '"') { i++; continue; }
        const key = readString();
        const top = stack[stack.length - 1]!;
        top.key = key;
        top.expectingKey = false;
        skipWs();
        if (text[i] === ':') i++;
        parseValue();
        skipWs();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; stack.pop(); noteValueAfter(); return; }
        i++;
      }
      return;
    }
    if (ch === '[') {
      stack.push({ kind: 'arr', index: 0, expectingKey: false });
      i++;
      skipWs();
      if (text[i] === ']') { i++; stack.pop(); noteValueAfter(); return; }
      while (i < n) {
        parseValue();
        skipWs();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; stack.pop(); noteValueAfter(); return; }
        i++;
      }
      return;
    }
    if (ch === '"') {
      const p = path();
      readString();
      void p;
      noteValueAfter();
      return;
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const start = i;
      NUM_RE.lastIndex = i;
      const m = NUM_RE.exec(text);
      if (m) {
        const lex = m[0];
        i = NUM_RE.lastIndex;
        const p = path();
        if (p) out.set(p, lex);
        else out.set('$', lex);
        noteValueAfter();
        return;
      }
    }
    // literal true/false/null
    if (text.startsWith('true', i)) { i += 4; noteValueAfter(); return; }
    if (text.startsWith('false', i)) { i += 5; noteValueAfter(); return; }
    if (text.startsWith('null', i)) { i += 4; noteValueAfter(); return; }
    i++;
  };

  const noteValueAfter = () => {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (top.kind === 'arr') top.index++;
    else { top.key = undefined; top.expectingKey = true; }
  };

  parseValue();
}

function escapeKey(key: string): string {
  // Use bracket notation for keys that aren't simple identifiers to keep path unambiguous
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) return key;
  return JSON.stringify(key); // fallback
}function detectLineEnding(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

export function stringify<T>(doc: JsonDoc<T>): string {
  const eol = detectLineEnding(doc.rawText || '\r\n');
  return writeValue(doc.value, '', eol, doc.numberLexemes, '');
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pathJoin(base: string, key: string | number): string {
  if (typeof key === 'number') return `${base}[${key}]`;
  const ident = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key);
  if (base === '') return ident ? key : JSON.stringify(key);
  return ident ? `${base}.${key}` : `${base}.${JSON.stringify(key)}`;
}

function formatNumber(value: number, path: string, lexemes: Map<string, string>): string {
  const lex = lexemes.get(path);
  if (lex !== undefined) {
    // only reuse if it parses to the same value (including -0)
    const parsed = Number(lex);
    if (Object.is(parsed, value) || (parsed === value && !(Object.is(parsed, -0) !== Object.is(value, -0)))) {
      return lex;
    }
  }
  const formatted = formatNumber17g(value);
  return Number.isFinite(value) && !Object.is(Number(formatted), value) ? String(value) : formatted;
}

// Format number like C's %.17g with round-half-to-even, preserving -0.
export function formatNumber17g(value: number): string {
  if (Object.is(value, -0)) return '-0';
  if (!Number.isFinite(value)) {
    // shouldn't happen after sanitise, but keep JSON-safe
    if (Number.isNaN(value)) return '0';
    return value < 0 ? '-0' : '0';
  }
  // Use JS default for integers in safe range? No, need %.17g behavior.
  // %.17g chooses %f or %e based on exponent: if P > X >= -4 use decimal, else scientific.
  // P=17 significant digits.
  const abs = Math.abs(value);
  // determine decimal exponent
  const exp10 = abs === 0 ? 0 : Math.floor(Math.log10(abs));
  // %g: use fixed if -4 <= exp10 < 17, else scientific
  if (exp10 >= -4 && exp10 < 17) {
    // fixed-style with 17 significant digits total
    const digitsAfter = Math.max(0, 16 - exp10);
    // round to digitsAfter decimal places with half-even
    const rounded = roundHalfEven(abs, digitsAfter);
    let s = rounded.toFixed(digitsAfter);
    // trim trailing zeros and maybe decimal point, but %.17g removes trailing zeros
    s = trimFixed(s);
    // but we must ensure 17 significant digits? %.17g prints up to 17 significant digits.
    // Actually %.17g gives 17 significant digits, then trims trailing zeros in g mode.
    // Easier: generate 17 significant digits then trim.
    const sig = toSigDigits(abs, 17);
    return (value < 0 ? '-' : '') + trimSig(sig);
  }
  // scientific
  const sig = toSigDigitsSci(abs, 17);
  return (value < 0 ? '-' : '') + sig;
}

function roundHalfEven(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  // Use BigInt-ish via string? No. Use epsilon-safe method.
  const n = value * factor;
  const floor = Math.floor(n);
  const frac = n - floor;
  if (Math.abs(frac - 0.5) < 1e-12) {
    return (floor % 2 === 0 ? floor : floor + 1) / factor;
  }
  return Math.round(n) / factor;
}

function trimFixed(s: string): string {
  if (!s.includes('.')) return s;
  s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

function toSigDigits(value: number, sig: number): string {
  // Return decimal string with up to sig significant digits (no exponent), may include dot.
  if (value === 0) return '0';
  const exp10 = Math.floor(Math.log10(value));
  const decimals = Math.max(0, sig - 1 - exp10);
  // build via BigInt to be exact for rounding
  return roundToDecimalsString(value, decimals);
}

function roundToDecimalsString(value: number, decimals: number): string {
  // Render value rounded to `decimals` decimal places with round-half-even.
  // Use integer arithmetic on a scaled BigInt representation.
  // Convert value to a string with enough precision first.
  const s = value.toExponential(20); // plenty
  const m = s.match(/^(\d)\.(\d+)e([+-]?\d+)$/);
  if (!m) return String(value);
  const digits = (m[1] + m[2]!).replace(/^0+/, '') || '0';
  const exp = parseInt(m[3]!, 10); // value = digits * 10^(exp - (digits.length-1))
  // We want value * 10^decimals rounded half-even to integer
  const scaleExp = exp - (digits.length - 1) + decimals; // power of 10 multiplier for digits
  let intStr: string;
  if (scaleExp >= 0) {
    intStr = digits + '0'.repeat(scaleExp);
  } else {
    const cut = digits.length + scaleExp; // index where fractional starts
    if (cut <= 0) {
      // 0 . 000... digits
      const zeros = -cut;
      const frac = '0'.repeat(zeros) + digits;
      intStr = roundHalfEvenString('0', frac);
    } else {
      const whole = digits.slice(0, cut);
      const frac = digits.slice(cut);
      intStr = roundHalfEvenString(whole, frac);
    }
    // intStr is integer value of round(value * 10^decimals)
    return formatScaledInt(intStr, decimals);
  }
  // no fractional part
  return formatScaledInt(intStr, decimals);
}

function roundHalfEvenString(whole: string, frac: string): string {
  if (frac.length === 0) return whole || '0';
  const rest = frac.slice(1);
  const first = frac[0]!;
  const restNonZero = /[1-9]/.test(rest);
  let w = BigInt(whole || '0');
  if (first > '5' || (first === '5' && restNonZero)) {
    w = w + 1n;
  } else if (first === '5' && !restNonZero) {
    // half-even: round to even
    if (w % 2n !== 0n) w = w + 1n;
  }
  return w.toString();
}

function formatScaledInt(intStr: string, decimals: number): string {
  const neg = false;
  let s = intStr.replace(/^0+(?=\d)/, '');
  if (decimals <= 0) return s;
  while (s.length <= decimals) s = '0' + s;
  const dot = s.length - decimals;
  let out = s.slice(0, dot) + '.' + s.slice(dot);
  // trim trailing zeros
  out = out.replace(/0+$/, '').replace(/\.$/, '');
  return out;
}

function trimSig(s: string): string {
  // s may be like 123.4500 or 0.0012300
  if (!s.includes('.')) return s;
  s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

function toSigDigitsSci(value: number, sig: number): string {
  if (value === 0) return '0';
  const exp10 = Math.floor(Math.log10(value));
  const decimals = sig - 1;
  const mant = roundToDecimalsString(value / Math.pow(10, exp10), decimals);
  // mant may have rounded up to 10
  let mStr = mant;
  let e = exp10;
  if (mStr.startsWith('10') && !mStr.startsWith('10.')) {
    // e.g. 10 -> 1e+1
  }
  // normalize
  const mNumParts = mStr.split('.');
  if (mNumParts[0]!.length > 1) {
    // rounded up like 10
    const asNum = Number(mStr);
    e = exp10 + 1;
    mStr = roundToDecimalsString(value / Math.pow(10, e), decimals);
  }
  mStr = trimSig(mStr);
  const sign = e >= 0 ? '+' : '-';
  const eStr = String(Math.abs(e)).padStart(2, '0');
  return `${mStr}e${sign}${eStr}`;
}
function writeValue(value: unknown, indent: string, eol: string, lexemes: Map<string, string>, path: string): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return formatNumber(value, path, lexemes);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return writeArray(value, indent, eol, lexemes, path);
  if (isPlainObject(value)) return writeObject(value, indent, eol, lexemes, path);
  return JSON.stringify(value);
}

function writeArray(arr: unknown[], indent: string, eol: string, lexemes: Map<string, string>, path: string): string {
  if (arr.length === 0) return '[]';
  // UE writes numeric arrays inline as `[ a, b ]`; string arrays and object arrays go
  // multiline (verified against staticSpriteSheets vs boneIndices in the shipped file).
  const allNumbers = arr.every((v) => typeof v === 'number');
  if (allNumbers) {
    const parts = arr.map((v, i) => writeValue(v, indent, eol, lexemes, pathJoin(path, i)));
    return '[ ' + parts.join(', ') + ' ]';
  }
  const childIndent = indent + '\t';
  const items: string[] = [];
  for (let i = 0; i < arr.length; i++) {
    const p = pathJoin(path, i);
    items.push(childIndent + writeValue(arr[i], childIndent, eol, lexemes, p));
  }
  return '[' + eol + items.join(',' + eol) + eol + indent + ']';
}

function writeObject(obj: Record<string, unknown>, indent: string, eol: string, lexemes: Map<string, string>, path: string): string {
  const keys = Object.keys(obj);
  if (keys.length === 0) {
    // empty map: "{\n\t}" style at current indent
    // but we need to include the newline+indent inside
    return '{' + eol + indent + '}';
  }
  const childIndent = indent + '\t';
  const parts: string[] = [];
  for (const key of keys) {
    const p = pathJoin(path, key);
    const v = obj[key];
    const k = JSON.stringify(key);
    if (isPlainObject(v)) {
      // object-valued member: brace on a new line, no space before the newline (%.17g files)
      parts.push(childIndent + k + ':' + eol + childIndent + writeValue(v, childIndent, eol, lexemes, p));
    } else if (Array.isArray(v)) {
      // arrays keep bracket on key line
      parts.push(childIndent + k + ': ' + writeValue(v, childIndent, eol, lexemes, p));
    } else {
      parts.push(childIndent + k + ': ' + writeValue(v, childIndent, eol, lexemes, p));
    }
  }
  return '{' + eol + parts.join(',' + eol) + eol + indent + '}';
}

export interface SanitizeReport {
  replacedNonFinite: number;
  clampedEuler: number;
  removedDanglingTextures: number;
  normalizedQuats: number;
  removedNaNObjects: number;
  details: string[];
}

const ABSURD_EULER = 1e10;
const FLT_MIN = 1.1754943508e-38;

export function sanitize(project: unknown): SanitizeReport {
  const report: SanitizeReport = { replacedNonFinite: 0, clampedEuler: 0, removedDanglingTextures: 0, normalizedQuats: 0, removedNaNObjects: 0, details: [] };
  walk(project, report, new Set());
  return report;
}

function walk(value: unknown, report: SanitizeReport, seen: Set<object>): void {
  if (typeof value !== 'object' || value === null) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    // remove dangling transient texture refs in arrays of strings? The doc says:
    // "drop the containing array element, report the count, never invent a name"
    // These appear at animations[].staticSpriteSheets[] as strings/refs.
    for (let i = value.length - 1; i >= 0; i--) {
      const item = value[i];
      if (typeof item === 'string' && item.includes('/Engine/Transient')) {
        value.splice(i, 1);
        report.removedDanglingTextures++;
        continue;
      }
      if (isPlainObject(item)) {
        // also check object members that are transient paths
        let removed = false;
        for (const [k, v] of Object.entries(item)) {
          if (typeof v === 'string' && v.includes('/Engine/Transient')) {
            // drop the containing array element
            value.splice(i, 1);
            report.removedDanglingTextures++;
            removed = true;
            break;
          }
        }
        if (removed) continue;
      }
      walk(item, report, seen);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) {
        obj[k] = 0;
        report.replacedNonFinite++;
        continue;
      }
      // euler/absurd values on specific fields
      if ((k === 'rotation' || k === 'tilt' || k === 'spin')) {
        const av = Math.abs(v);
        if ((av > 0 && av < FLT_MIN) || av >= ABSURD_EULER) {
          obj[k] = 0;
          report.clampedEuler++;
        }
      }
    } else if (isPlainObject(v)) {
      // normalize quat objects
      if (k === 'rotationQuat' && typeof v['x'] === 'number' && typeof v['y'] === 'number' && typeof v['z'] === 'number' && typeof v['w'] === 'number') {
        const qx = v['x'] as number;
        const qy = v['y'] as number;
        const qz = v['z'] as number;
        const qw = v['w'] as number;
        const norm = Math.hypot(qx, qy, qz, qw);
        if (norm === 0 || !Number.isFinite(norm)) {
          v['x'] = 0; v['y'] = 0; v['z'] = 0; v['w'] = 1;
          report.normalizedQuats++;
        } else if (Math.abs(norm - 1) > 1e-3) {
          v['x'] = qx / norm; v['y'] = qy / norm; v['z'] = qz / norm; v['w'] = qw / norm;
          report.normalizedQuats++;
        }
      }
      walk(v, report, seen);
    } else if (Array.isArray(v)) {
      walk(v, report, seen);
    } else if (typeof v === 'string') {
      // leave
    }
  }
}

export function exportCharacter(project: CharacterProject, doc?: JsonDoc<CharacterProject>): string {
  if (doc) {
    // Update the doc value in place reference already done by caller; stringify with lexemes.
    return stringify({ ...doc, value: project });
  }
  // No lexeme doc: format fresh.
  const fake: JsonDoc<CharacterProject> = { value: project, rawText: '\n', numberLexemes: new Map() };
  // Default to CRLF to match game files.
  fake.rawText = '\r\n';
  return stringify(fake);
}export function parseWithLexemesText(text: string): { value: unknown; numberLexemes: Map<string, string>; lineEnding: string } {
  // Tolerant pre-scan: replace -nan/nan/inf/-inf tokens outside strings.
  const sanitized = sanitizeNonFiniteTokens(text);
  const lexemes = new Map<string, string>();
  collectNumberLexemes(sanitized, lexemes);
  const value = JSON.parse(sanitized) as unknown;
  return { value, numberLexemes: lexemes, lineEnding: detectLineEnding(text) };
}

function sanitizeNonFiniteTokens(text: string): string {
  // Replace only outside JSON strings.
  let out = '';
  let i = 0;
  let inString = false;
  let escaped = false;
  while (i < text.length) {
    const ch = text[i]!;
    if (inString) {
      out += ch;
      if (escaped) { escaped = false; i++; continue; }
      if (ch === '\\') { escaped = true; i++; continue; }
      if (ch === '"') { inString = false; }
      i++;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; i++; continue; }
    // match -nan, nan, inf, -inf (case-insensitive) at token boundary
    const rest = text.slice(i, i + 5).toLowerCase();
    if (rest.startsWith('-nan')) { out += '0'; i += 4; continue; }
    if (rest.startsWith('nan')) { out += '0'; i += 3; continue; }
    if (rest.startsWith('-inf')) { out += '0'; i += 4; continue; }
    if (rest.startsWith('inf')) { out += '0'; i += 3; continue; }
    out += ch;
    i++;
  }
  return out;
}

export function parseCharacterText(text: string): JsonDoc<CharacterProject> {
  const { value, numberLexemes, lineEnding } = parseWithLexemesText(text);
  return { value: value as CharacterProject, rawText: text, numberLexemes };
}

export function stringifyCharacter(doc: JsonDoc<CharacterProject>): string {
  const eol = detectLineEnding(doc.rawText || '\r\n');
  return writeValue(doc.value, '', eol, doc.numberLexemes, '');
}export function exportCharacterText(project: CharacterProject, sourceDoc?: JsonDoc<CharacterProject>): string {
  if (sourceDoc) {
    // ensure value is the project ref
    const doc: JsonDoc<CharacterProject> = { value: project, rawText: sourceDoc.rawText, numberLexemes: sourceDoc.numberLexemes };
    return stringifyCharacter(doc);
  }
  const doc: JsonDoc<CharacterProject> = { value: project, rawText: '\r\n', numberLexemes: new Map() };
  return stringifyCharacter(doc);
}