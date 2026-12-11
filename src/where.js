import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadMap, testsFor } from './codemap.js';

function tokens(query) {
  const all = String(query).match(/[A-Za-z0-9_$]+/g) || [];
  return [...new Set(all.flatMap((word) => [word, ...word.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[_\s-]+/)]).filter((x) => x.length >= 3))];
}

function contentHits(root, token) {
  try {
    return execFileSync('git', ['grep', '-n', '-I', '-i', '-w', '--untracked', '-m', '200', token, '--', '.'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 8 << 20 }).trim().split('\n').filter(Boolean).map((line) => {
      const m = line.match(/^([^:]+):(\d+):(.*)$/);
      return m && { file: m[1], line: Number(m[2]), text: m[3] };
    }).filter(Boolean);
  } catch { return []; }
}

function snippetAt(text, start, end) {
  const lines = text.split('\n');
  return lines.slice(Math.max(0, start - 1), Math.min(lines.length, end)).join('\n');
}

export function where(root, query, { limit = 5, budget = 4000 } = {}) {
  const map = loadMap(root), terms = tokens(query), results = new Map();
  const add = (file, def, score, hitLine = null) => {
    const start = def?.start ?? hitLine ?? 1, end = def?.end ?? start;
    const key = `${file}:${start}-${end}`;
    const item = results.get(key) || { file, start, end, name: def?.name || path.posix.basename(file), kind: def?.kind || 'file', score: 0, _hit: hitLine };
    item.score += score;
    if (hitLine && !def) item._hit = hitLine;
    results.set(key, item);
  };
  for (const [file, entry] of Object.entries(map.files)) {
    for (const def of entry.defs || []) for (const term of terms) {
      if (def.name === term) add(file, def, 100);
      else if (def.name.toLowerCase() === term.toLowerCase()) add(file, def, 90);
      else if (def.name.toLowerCase().includes(term.toLowerCase())) add(file, def, 40);
    }
    for (const term of terms) if (file.toLowerCase().includes(term.toLowerCase())) {
      const def = entry.defs?.[0]; add(file, def, 25);
    }
  }
  for (const term of terms) for (const hit of contentHits(root, term)) {
    const entry = map.files[hit.file]; if (!entry) continue;
    const def = entry.defs?.find((d) => hit.line >= d.start && hit.line <= d.end);
    add(hit.file, def, 10, hit.line);
  }
  const callers = new Map();
  for (const [file, entry] of Object.entries(map.files)) for (const imported of entry.imports || []) callers.set(imported, (callers.get(imported) || 0) + 1);
  const ranked = [...results.values()].sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.start - b.start).slice(0, limit).map((item) => {
    let text = '';
    try { text = requireText(root, item.file); } catch {}
    const start = item._hit && item.kind === 'file' ? Math.max(1, item._hit - 3) : item.start;
    const end = item._hit && item.kind === 'file' ? Math.min(text.split('\n').length, item._hit + 3) : Math.min(item.end, item.start + 11);
    return { ...item, snippet: text ? snippetAt(text, start, end) : '', tests: testsFor(map, item.file), callers: callers.get(item.file) || 0 };
  });
  let used = 0;
  for (const item of ranked) {
    const cost = JSON.stringify(item).length;
    if (used + cost > budget) item.snippet = '';
    else used += cost;
    delete item._hit;
  }
  return ranked;
}

function requireText(root, file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

export function formatWhere(results, query) {
  if (!results.length) return `Nothing found for "${query}". Try a function or file name.`;
  return `${results.map((r) => `${r.file}:${r.start}-${r.end}  ${r.name} (${r.kind})${r.tests.length ? `  · tests: ${r.tests.join(', ')}` : ''}${r.callers ? ` · used by ${r.callers} files` : ''}${r.snippet ? `\n${r.snippet.split('\n').map((l) => `    ${l}`).join('\n')}` : ''}`).join('\n\n')}\n\nRead only these ranges (offset/limit).`;
}
