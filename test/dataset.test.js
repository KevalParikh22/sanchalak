import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, isolateHome, tmpdir } from './helpers.js';

isolateHome();
const { buildDataset, writeDataset, formatDataset } = await import('../src/dataset.js');

function put(root, id, summary, card) {
  const dir = path.join(root, '.sanchalak', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary));
  if (card) fs.writeFileSync(path.join(dir, 'task.md'), card);
}

test('accepted runs become task → diff pairs; secrets are redacted and key files left out', () => {
  const { dir, git } = makeRepo({ branch: null });
  const base = git('rev-parse', '--short', 'HEAD').trim();
  const USER_KEY = 'my-own-key-value-123456';
  fs.writeFileSync(path.join(dir, 'app.js'), `export const a = 1; // ${USER_KEY} sk-abcdefghijklmnopqrstuv\n`);
  fs.writeFileSync(path.join(dir, '.env'), 'TOKEN=very-secret-value\n');
  git('add', '-A'); git('commit', '-qm', 'worker');
  const commit = git('rev-parse', '--short', 'HEAD').trim();
  const now = Date.now(), started = new Date(now - 3 * 86400_000).toISOString();
  const stamp = new Date(now - 3 * 86400_000).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const id = (s) => `${stamp.slice(0, 8)}-${stamp.slice(8)}-build-${s}`;
  put(dir, id('T1'), { role: 'build', winner: 'codex-cli', plan: 'p.md', task: 'T1', startedAt: started, changed: ['app.js', '.env'], verify: { status: 'PASS' }, worktree: { base, commit } }, `Add a. Key ${USER_KEY}`);
  put(dir, id('T2'), { role: 'build', winner: 'codex-cli', plan: 'p.md', task: 'T2', startedAt: started, worktree: { base, commit: 'deadbee' } }, 'Dropped task');

  const data = buildDataset(dir, { secrets: [USER_KEY], now });
  assert.deepEqual(data.counts, { decided: 2, accepted: 1, pairs: 1, returned: 1, needed: 300 });
  const ok = data.records.find((r) => r.task === 'T1');
  assert.equal(ok.accepted, true);
  assert.equal(ok.verify, 'PASS');
  assert.deepEqual(ok.changed, ['app.js'], 'key files are not listed');
  assert.match(ok.diff, /export const a = 1/);
  assert.doesNotMatch(ok.diff, /\.env|very-secret-value/, 'key files never enter the diff');
  const all = JSON.stringify(data.records);
  assert.ok(!all.includes(USER_KEY) && !all.includes('sk-abcdefghijklmnopqrstuv'), 'the user key and key-shaped strings are redacted');
  const dropped = data.records.find((r) => r.task === 'T2');
  assert.equal(dropped.accepted, false);
  assert.equal(dropped.diff, null);

  const file = path.join(tmpdir('dataset-'), 'out', 'runs.jsonl');
  writeDataset(file, data.records);
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 2);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.match(formatDataset(data, file), /1 of about 300 needed/);
});

test('no run history gives an empty dataset', () => {
  const data = buildDataset(tmpdir('dataset-empty-'));
  assert.deepEqual(data.counts, { decided: 0, accepted: 0, pairs: 0, returned: 0, needed: 300 });
});
