import fs from 'node:fs';
import path from 'node:path';
import { CODE, SKIP, SECRET, DEFS, projectFiles } from './context.js';

const BRACE = /\.(m?js|cjs|jsx|tsx?|php|go|java|kt|rs|cs|swift)$/i;
const words = (s) => s.split(/(?<=[a-z0-9])(?=[A-Z])|[_\s-]+/).filter((x) => x.length >= 3);

function maskedLines(text) {
  let quote = '', escaped = false, lineComment = false;
  return text.split('\n').map((line) => {
    let out = '';
    for (let i = 0; i < line.length; i++) {
      const c = line[i], n = line[i + 1];
      if (lineComment) { out += ' '; continue; }
      if (quote) {
        out += ' ';
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === quote) quote = '';
        continue;
      }
      if (c === '/' && n === '/') { lineComment = true; out += '  '; i++; continue; }
      if (c === '"' || c === "'" || c === '`') { quote = c; out += ' '; continue; }
      out += c;
    }
    lineComment = false;
    return out;
  });
}

function definitionKind(line) {
  if (/\bclass\b/.test(line)) return 'class';
  if (/\b(?:interface|type|enum)\b/.test(line)) return 'type';
  if (/\b(?:function|func)\b/.test(line)) return /\bfunc\b/.test(line) ? 'func' : 'function';
  if (/\bdef\b/.test(line)) return 'def';
  if (/\b(?:const|let|var)\b/.test(line)) return 'const';
  return 'function';
}

function rangeEnd(lines, start, file) {
  const zero = start - 1;
  if (/\.(py|rb)$/i.test(file)) {
    const indent = (lines[zero].match(/^\s*/) || [''])[0].length;
    let end = start;
    for (let i = zero + 1; i < lines.length; i++) {
      if (lines[i].trim() && (lines[i].match(/^\s*/) || [''])[0].length <= indent) break;
      if (lines[i].trim()) end = i + 1;
    }
    return end;
  }
  if (!BRACE.test(file)) return start;
  const clean = maskedLines(lines.join('\n'));
  let depth = 0, opened = false;
  for (let i = zero; i < clean.length; i++) {
    for (const c of clean[i]) {
      if (c === '{') { depth++; opened = true; }
      if (c === '}' && opened && --depth === 0) return i + 1;
    }
  }
  return start;
}

export function fileDefs(text, file) {
  const lines = text.split('\n'), out = [], seen = new Set();
  for (const re of DEFS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      if (!m[1]) continue;
      const start = text.slice(0, m.index).split('\n').length;
      const name = m[1].split(',')[0].trim().split(/\s+as\s+/).pop();
      if (!name || seen.has(`${name}:${start}`)) continue;
      seen.add(`${name}:${start}`);
      out.push({ name, kind: definitionKind(lines[start - 1] || ''), start, end: rangeEnd(lines, start, file) });
    }
  }
  if (/\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(file)) {
    let cls = null, classEnd = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/\bclass\s+([\w$]+)/.test(lines[i])) { cls = lines[i].match(/\bclass\s+([\w$]+)/)[1]; classEnd = rangeEnd(lines, i + 1, file); continue; }
      if (!cls || i + 1 >= classEnd) continue;
      const m = lines[i].match(/^\s*(?:(?:async|static|get|set|public|private|protected|readonly)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/);
      if (m && !['if', 'for', 'while', 'switch', 'catch'].includes(m[1])) out.push({ name: `${cls}.${m[1]}`, kind: 'method', start: i + 1, end: rangeEnd(lines, i + 1, file) });
    }
  }
  if (/\.py$/i.test(file)) {
    const stack = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(\s*)(class|def)\s+([A-Za-z_]\w*)/);
      if (!m) continue;
      const indent = m[1].length;
      while (stack.length && stack.at(-1).indent >= indent) stack.pop();
      if (m[2] === 'class') stack.push({ name: m[3], indent, class: true });
      else if (stack.some((item) => item.class)) out.push({ name: `${stack.filter((item) => item.class).at(-1).name}.${m[3]}`, kind: 'method', start: i + 1, end: rangeEnd(lines, i + 1, file) });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function fileImports(text, file, exists) {
  const found = new Set();
  const add = (spec) => {
    if (!spec.startsWith('.')) return;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
    for (const candidate of [base, ...['.js', '.mjs', '.ts', '.tsx'].map((x) => base + x), base + '/index.js', base + '/index.ts']) if (exists(candidate)) { found.add(candidate); break; }
  };
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(|\brequire\s*\(|^\s*import\s*)["']([^"']+)["']/gm)) add(m[1]);
  for (const m of text.matchAll(/\bfrom\s+([.]{1,2}(?:\.[\w]+)*)\s+import/g)) {
    let rel = m[1].startsWith('..') ? '../'.repeat((m[1].match(/\.\./g) || []).length) : './'.repeat((m[1].match(/\./g) || []).length - 1);
    const mod = m[1].replace(/^\.+/, '').replaceAll('.', '/');
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), rel + mod));
    for (const c of [base, base + '.py', base + '/__init__.py']) if (exists(c)) { found.add(c); break; }
  }
  return [...found];
}

export function loadMap(root) {
  const mapPath = path.join(root, '.sanchalak', 'map.json');
  let old = { files: {} };
  try { old = JSON.parse(fs.readFileSync(mapPath, 'utf8')); if (old.version !== 1 || !old.files) old = { files: {} }; } catch {}
  const files = {};
  const listed = projectFiles(root).filter((f) => CODE.test(f) && !SKIP.test(f) && !SECRET.test(f));
  for (const file of listed) {
    let stat; try { stat = fs.statSync(path.join(root, file)); } catch { continue; }
    const prior = old.files[file];
    if (prior && prior.mtimeMs === stat.mtimeMs && prior.size === stat.size) { files[file] = prior; continue; }
    let text = '';
    if (stat.size < 400_000) { try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch { continue; } }
    files[file] = { mtimeMs: stat.mtimeMs, size: stat.size, defs: text ? fileDefs(text, file) : [], imports: text ? fileImports(text, file, (p) => listed.includes(p)) : [] };
  }
  const result = { version: 1, files };
  fs.mkdirSync(path.dirname(mapPath), { recursive: true });
  fs.writeFileSync(mapPath, JSON.stringify(result, null, 2) + '\n');
  return result;
}

export function testsFor(map, file) {
  return Object.entries(map.files).filter(([p, entry]) => /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\./.test(p) && entry.imports?.includes(file)).map(([p]) => p);
}
