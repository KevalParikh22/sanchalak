import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadMap, testsFor } from './codemap.js';

// question words that say nothing about where the code is
const STOP = new Set(['where', 'what', 'which', 'how', 'why', 'the', 'and', 'for', 'does', 'did', 'are', 'was', 'with', 'from', 'into', 'this', 'that', 'code', 'file', 'function', 'find', 'show', 'get']);

export function tokens(query) {
  const all = (String(query).match(/[A-Za-z0-9_$]+/g) || []).filter((w) => !STOP.has(w.toLowerCase()));
  const words = all.flatMap((word) => [word, ...word.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[_\s-]+/)]);
  // "lessons" also finds promoteLesson
  const singular = words.filter((w) => /[^s]s$/i.test(w) && w.length > 4).map((w) => w.slice(0, -1));
  return [...new Set([...words, ...singular].filter((x) => x.length >= 3 && !STOP.has(x.toLowerCase())))];
}

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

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
  if (!terms.length) return [];
  // the query's words run together ("claude price" → claudePrice, CLAUDE_PRICE)
  const joined = squash((String(query).match(/[A-Za-z0-9_$]+/g) || []).filter((w) => !STOP.has(w.toLowerCase())).join(''));
  const credited = new Set(); // each word counts once per result, so a long function doesn't win on volume
  const add = (file, def, score, hitLine = null, term = null) => {
    const start = def?.start ?? hitLine ?? 1, end = def?.end ?? start;
    const key = `${file}:${start}-${end}`;
    const item = results.get(key) || { file, start, end, name: def?.name || path.posix.basename(file), kind: def?.kind || 'file', score: 0, _hit: hitLine };
    item.score += score;
    (item._terms ||= new Set()).add(term ? term.toLowerCase() : '\0joined');
    if (hitLine && !def) item._hit = hitLine;
    results.set(key, item);
  };
  for (const [file, entry] of Object.entries(map.files)) {
    for (const def of entry.defs || []) {
      if (joined.length >= 6 && squash(def.name.split('.').pop()) === joined) add(file, def, 90, null, joined);
    }
    for (const def of entry.defs || []) for (const term of terms) {
      if (def.name === term) add(file, def, 100, null, term);
      else if (def.name.toLowerCase() === term.toLowerCase()) add(file, def, 90, null, term);
      else if (def.name.toLowerCase().includes(term.toLowerCase())) add(file, def, 40, null, term);
    }
    for (const term of terms) if (file.toLowerCase().includes(term.toLowerCase())) {
      add(file, null, 25, 1, term); // the file itself: crediting its first definition would boost an unrelated name
    }
  }
  for (const term of terms) for (const hit of contentHits(root, term)) {
    const entry = map.files[hit.file]; if (!entry) continue;
    // the innermost definition holding the line (a method before its class)
    const def = (entry.defs || []).filter((d) => hit.line >= d.start && hit.line <= d.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
    const key = `${term.toLowerCase()}\0${hit.file}\0${def ? def.start : 'file'}`;
    if (credited.has(key)) continue;
    credited.add(key);
    add(hit.file, def, 10, def ? null : hit.line, term);
  }
  const callers = new Map();
  for (const [file, entry] of Object.entries(map.files)) for (const imported of entry.imports || []) callers.set(imported, (callers.get(imported) || 0) + 1);
  // a result matching more of the query's words beats one matching a single word many ways
  for (const item of results.values()) { item.score *= item._terms.size; delete item._terms; }
  const sorted = [...results.values()].sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.start - b.start);
  // weak matches far below the best one are noise the asker would pay to read
  const top = sorted[0]?.score || 0;
  const ranked = sorted.filter((item) => item.score >= top / 5).slice(0, limit).map((item, i) => {
    let text = '';
    try { text = requireText(root, item.file); } catch {}
    const start = item._hit && item.kind === 'file' ? Math.max(1, item._hit - 3) : item.start;
    // the best match shows its whole definition when short (often no second read is needed); the rest, a location only
    const whole = i === 0 && item.end - item.start < 40;
    const end = item._hit && item.kind === 'file' ? Math.min(text.split('\n').length, item._hit + 3) : whole ? item.end : Math.min(item.end, item.start + 11);
    if (i > 0) text = '';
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
  return `${results.map((r) => `${r.kind === 'file' ? (r.start > 1 ? `${r.file}:${r.start}` : r.file) : `${r.file}:${r.start}-${r.end}`}  ${r.name} (${r.kind})${r.tests.length ? `  · tests: ${r.tests.slice(0, 3).join(', ')}${r.tests.length > 3 ? ` +${r.tests.length - 3} more` : ''}` : ''}${r.callers ? ` · used by ${r.callers} files` : ''}${r.snippet ? `\n${r.snippet.split('\n').map((l) => `    ${l}`).join('\n')}` : ''}`).join('\n\n')}\n\nRead only these ranges (offset/limit).`;
}
