import fs from 'node:fs';
import path from 'node:path';
import { GLOBAL_DIR } from './util.js';
import { SECRET_VARS } from './util.js';
import { redactSecrets } from './packet.js';

const file = () => path.join(GLOBAL_DIR, 'audit.jsonl');

export function audit(event, fields = {}) {
  try {
    fs.mkdirSync(GLOBAL_DIR, { recursive: true, mode: 0o700 });
    const secrets = [...SECRET_VARS].map((name) => process.env[name]).filter((value) => typeof value === 'string' && value.length >= 8);
    const safe = Object.fromEntries(Object.entries(fields).filter(([name]) => name.toLowerCase() !== 'key' && !/value|secret|token|password/i.test(name))
      .map(([name, value]) => [name, typeof value === 'string' ? redactSecrets(value, secrets) : value]));
    if (safe.project) safe.project = path.basename(safe.project);
    fs.appendFileSync(file(), `${JSON.stringify({ ts: new Date().toISOString(), event, ...safe })}\n`, { mode: 0o600 });
    fs.chmodSync(file(), 0o600);
  } catch { /* audit logging must never break a command */ }
}

export function readAudit({ days = 7 } = {}) {
  let text;
  try { text = fs.readFileSync(file(), 'utf8'); } catch { return []; }
  const since = Date.now() - Number(days) * 86_400_000;
  return text.split('\n').filter(Boolean).flatMap((line) => {
    try { const entry = JSON.parse(line); return Date.parse(entry.ts) >= since ? [entry] : []; } catch { return []; }
  });
}
