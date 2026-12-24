import fs from 'node:fs';
import path from 'node:path';
import { GLOBAL_DIR } from './util.js';
import { redactSecrets } from './packet.js';

const MAX_SIZE = 20 * 1024 * 1024;

function filesUnder(dir) {
  const files = [];
  // a symlinked runs or dataset folder could point anywhere: --fix would rewrite files outside .sanchalak
  try { if (fs.lstatSync(dir).isSymbolicLink()) return files; } catch { return files; }
  const walk = (at) => {
    let entries;
    try { entries = fs.readdirSync(at, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && entry.name !== 'secrets.env') files.push(file);
    }
  };
  walk(dir);
  return files;
}

function candidates(root) {
  return [...filesUnder(path.join(root, '.sanchalak', 'runs')),
    ...filesUnder(path.join(root, '.sanchalak', 'dataset')),
    path.join(GLOBAL_DIR, 'usage.jsonl'), path.join(GLOBAL_DIR, 'state.json')];
}

export function scanSecrets({ root, secrets = [] } = {}) {
  const known = (secrets || []).filter((s) => s && typeof s.value === 'string' && s.value.length >= 8);
  const found = [];
  for (const file of new Set(candidates(root || process.cwd()))) {
    let stat, text;
    try {
      stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_SIZE) continue;
      text = fs.readFileSync(file, 'utf8');
    } catch { continue; }
    text.split(/\r?\n/).forEach((line, i) => {
      const onLine = new Set();
      for (const secret of known) if (line.includes(secret.value)) onLine.add(`your key ${secret.name}`);
      // the same rule --fix redacts with, so whatever the scan reports, --fix removes
      if (redactSecrets(line) !== line) onLine.add('a key-shaped string');
      for (const what of onLine) found.push({ file, line: i + 1, what });
    });
  }
  return found;
}

export function fixSecrets(findings, secrets = []) {
  const changed = [];
  for (const file of new Set((findings || []).map((f) => f.file))) {
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_SIZE) continue;
      const before = fs.readFileSync(file, 'utf8');
      const after = redactSecrets(before, secrets.map((s) => s.value).sort((a, b) => b.length - a.length));
      if (after === before) continue;
      fs.writeFileSync(file, after, { mode: stat.mode & 0o777 });
      fs.chmodSync(file, stat.mode & 0o777);
      changed.push(file);
    } catch { /* a file may have disappeared or become unreadable since the scan */ }
  }
  return changed;
}
