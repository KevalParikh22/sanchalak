import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeRepo } from './helpers.js';

function run(cwd, home, args = []) {
  return spawnSync(process.execPath, [fileURLToPath(new URL('../bin/sanchalak.js', import.meta.url)), 'learned', ...args], {
    cwd, encoding: 'utf8', env: { ...process.env, SANCHALAK_HOME: home, CI: '1', NO_UPDATE_NOTIFIER: '1' },
  });
}

test('learned prints aggregate role scores and JSON without run task text or notes', () => {
  const { dir, git } = makeRepo();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'learned-cli-home-'));
  const commit = git('rev-parse', 'HEAD').trim();
  const now = Date.now(), runs = path.join(dir, '.sanchalak', 'runs');
  for (let i = 0; i < 3; i++) {
    const id = `20261210-12000${i}-build-task${i}`, folder = path.join(runs, id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'summary.json'), JSON.stringify({ role: 'build', winner: 'worker', startedAt: new Date(now - 3 * 86400_000).toISOString(), task: 'SECRET TASK TEXT', notes: 'SECRET NOTES', worktree: { commit } }));
  }
  fs.writeFileSync(path.join(home, 'usage.jsonl'), Array.from({ length: 3 }, (_, i) => JSON.stringify({ ts: new Date(now - i * 1000).toISOString(), provider: 'worker', role: 'build', ok: true })).join('\n'));
  const plain = run(dir, home);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /build:/);
  assert.match(plain.stdout, /worker +accepted first pass 3\/3  ·  finished 3\/3/);
  assert.match(plain.stdout, /settings\.learnedRouting false \(sanchalak config\)/);
  assert.doesNotMatch(plain.stdout, /SECRET TASK TEXT|SECRET NOTES/);
  const json = run(dir, home, ['--json']);
  assert.equal(json.status, 0, json.stderr);
  const report = JSON.parse(json.stdout);
  assert.equal(report.build.acceptedScores.worker.n, 3);
  assert.equal(report.build.learnedScores.worker.ok, 3);
  assert.doesNotMatch(json.stdout, /SECRET TASK TEXT|SECRET NOTES/);
});

test('learned explains when no outcomes are available', () => {
  const { dir } = makeRepo();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'learned-cli-empty-'));
  const result = run(dir, home);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No routing outcomes learned yet\./);
});
