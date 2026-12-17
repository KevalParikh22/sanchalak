import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome } from './helpers.js';

const home = isolateHome();
const { audit, readAudit } = await import('../src/audit.js');
const file = path.join(home, 'audit.jsonl');

test('audit writes entries to a mode 600 file and filters by days', () => {
  audit('key.set', { name: 'API_KEY', project: '/work/demo' });
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600); // Windows has no unix modes
  assert.equal(readAudit({ days: 1 }).length, 1);
  const old = { ts: new Date(Date.now() - 3 * 86_400_000).toISOString(), event: 'old' };
  fs.appendFileSync(file, `${JSON.stringify(old)}\n`);
  assert.equal(readAudit({ days: 1 }).length, 1);
  assert.equal(readAudit({ days: 4 }).length, 2);
});

test('audit drops fields that could contain secrets', () => {
  audit('test', { name: 'safe', value: 'private', key: 'private', secretText: 'private', token: 'private', password: 'private' });
  const entry = readAudit({ days: 1 }).at(-1);
  assert.equal(entry.name, 'safe');
  for (const field of ['value', 'key', 'secretText', 'token', 'password']) assert.equal(field in entry, false);
});

test('audit write errors never throw', () => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.writeFileSync(home, 'block directory creation');
  assert.doesNotThrow(() => audit('test', {}));
});
