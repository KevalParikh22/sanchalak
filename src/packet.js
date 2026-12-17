import fs from 'node:fs';
import path from 'node:path';
import { loadMap, testsFor } from './codemap.js';
import { CODE, SECRET } from './context.js';
import { tokens } from './where.js';
import { SECRET_VARS } from './util.js';

const language = (file) => ({ js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'tsx', jsx: 'jsx', py: 'python', rb: 'ruby', sh: 'bash' }[path.extname(file).slice(1).toLowerCase()] || path.extname(file).slice(1).toLowerCase());

// keys with a known shape: OpenAI/Anthropic-style sk-, GitHub, AWS, Google, Slack tokens, private key blocks
const KEY_SHAPED = /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abprs]-[A-Za-z0-9-]{10,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

/** Code goes to another company's model: the user's own key values and key-shaped strings are blanked first. */
export function redactSecrets(text, secrets = []) {
  let out = String(text);
  for (const v of secrets) if (typeof v === 'string' && v.length >= 8) out = out.split(v).join('[redacted]');
  return out.replace(KEY_SHAPED, '[redacted]');
}

export function redactLoaded(text) {
  const values = [...SECRET_VARS].map((name) => process.env[name]).filter((value) => typeof value === 'string').sort((a, b) => b.length - a.length);
  return redactSecrets(text, values);
}

export function taskPacket(root, { files = [], text = '', budget = 24000, secrets = [] } = {}) {
  const uniqueFiles = [...new Set((files || []).filter((f) => typeof f === 'string' && f.trim()).map((f) => f.trim().replace(/\\/g, '/').replace(/^\.\//, '')))];
  if (!uniqueFiles.some((f) => CODE.test(f) && !SECRET.test(f))) return '';
  const query = String(text ?? '');
  const map = loadMap(root), terms = tokens(query).filter((word) => word.length >= 4);
  const named = (name) => Boolean(name) && new RegExp(`(^|[^A-Za-z0-9_$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_$])`, 'i').test(query);
  const blocks = [], omitted = [];
  for (const file of uniqueFiles) {
    if (!CODE.test(file) || SECRET.test(file) || !map.files[file]) continue;
    let full = '';
    try { full = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n'); } catch { continue; }
    const lines = full.split('\n');
    const defs = map.files[file].defs || [];
    // what the task names first, then definitions sharing at least 2 of its words; a word in common is noise
    const shared = (d) => terms.filter((w) => d.name.toLowerCase().includes(w.toLowerCase())).length;
    const picked = defs.filter((d) => d.kind !== 'method' || named(d.name.split('.').pop()))
      .map((d) => ({ ...d, rank: named(d.name) || named(d.name.split('.').pop()) ? 100 : shared(d) }))
      .filter((d) => d.rank >= 2).sort((a, b) => b.rank - a.rank || a.start - b.start).slice(0, 8).sort((a, b) => a.start - b.start);
    const ranges = lines.length <= 150 ? [{ start: 1, end: lines.length, name: '' }] : picked;
    for (const range of ranges) {
      // a very long definition is a location to read in parts, not code to paste
      if (range.end - range.start >= 150) { blocks.push({ file, start: range.start, end: range.end, name: range.name, text: null }); continue; }
      const code = redactSecrets(lines.slice(range.start - 1, range.end).join('\n'), secrets);
      blocks.push({ file, start: range.start, end: range.end, name: range.name, text: `### ${file}:${range.start}-${range.end}\n\n\`\`\`${language(file)}\n${code}\n\`\`\`` });
    }
    const tests = ranges.length ? testsFor(map, file).slice(0, 3) : [];
    if (tests.length) blocks.push({ text: `Tests that import it: ${tests.join(', ')}` });
  }
  if (!blocks.some((b) => b.file)) return '';
  // B: "only when it isn't enough" made Codex stop early on real repos (2 of 14 fixes vs 6 of 14 without a packet)
  const heading = '# Packet: a head start, not the whole picture\n\nParts of the files this task names, so you don\'t have to find them. Fix the cause, not only these lines: read the callers, the related code and the tests the fix needs, as you would without this packet (sanchalak where "<name>" finds a definition).';
  let result = heading;
  for (const block of blocks) {
    // a block that doesn't fit is listed and the smaller ones after it still get their chance
    if (block.text === null || result.length + 2 + block.text.length > budget) {
      if (block.file) omitted.push(`- ${block.file}:${block.start}-${block.end}${block.name ? ` ${block.name}` : ''}`);
      continue;
    }
    result += `\n\n${block.text}`;
  }
  if (omitted.length) result += `\n\nNot included (read these ranges if you need them):\n${omitted.join('\n')}`;
  return result;
}
