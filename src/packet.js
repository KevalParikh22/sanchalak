import fs from 'node:fs';
import path from 'node:path';
import { loadMap, testsFor } from './codemap.js';
import { CODE, SECRET } from './context.js';
import { tokens } from './where.js';

const language = (file) => ({ js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'tsx', jsx: 'jsx', py: 'python', rb: 'ruby', sh: 'bash' }[path.extname(file).slice(1).toLowerCase()] || path.extname(file).slice(1));

export function taskPacket(root, { files = [], text = '', budget = 24000 } = {}) {
  const map = loadMap(root), terms = tokens(text).filter((word) => word.length >= 4);
  const named = (name) => new RegExp(`(^|[^A-Za-z0-9_$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_$])`, 'i').test(text);
  const blocks = [], omitted = [];
  for (const file of [...new Set(files)]) {
    if (!CODE.test(file) || SECRET.test(file) || !map.files[file]) continue;
    const full = fs.readFileSync(path.join(root, file), 'utf8');
    const lines = full.split('\n');
    const defs = map.files[file].defs || [];
    const ranges = lines.length <= 150 ? [{ start: 1, end: lines.length, name: '' }] : defs.filter((d) => named(d.name) || terms.some((word) => d.name.toLowerCase().includes(word.toLowerCase()))).slice(0, 8);
    for (const range of ranges) {
      const code = lines.slice(range.start - 1, range.end).join('\n');
      blocks.push({ file, start: range.start, end: range.end, name: range.name, text: `### ${file}:${range.start}-${range.end}\n\n\`\`\`${language(file)}\n${code}\n\`\`\`` });
    }
    const tests = testsFor(map, file).slice(0, 3);
    blocks.push({ text: `Tests that import it: ${tests.join(', ')}` });
  }
  if (!blocks.some((b) => b.file)) return '';
  const heading = '# Packet: the code this task touches\n\nStart from this packet. Open other files, or other parts of these files, only when it isn\'t enough, and then read only the line ranges you need (sanchalak where "<name>" finds them).';
  let result = heading;
  let overflow = false;
  for (const block of blocks) {
    if (overflow || result.length + 2 + block.text.length > budget) {
      overflow = true;
      if (block.file) omitted.push(`- ${block.file}:${block.start}-${block.end}${block.name ? ` ${block.name}` : ''}`);
      continue;
    }
    result += `\n\n${block.text}`;
  }
  if (omitted.length) result += `\n\nNot included (read these ranges if you need them):\n${omitted.join('\n')}`;
  return result;
}
