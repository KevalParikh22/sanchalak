// W4: a run whose process is gone is reported as stopped immediately (not "running" forever).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { listRuns, runDetail } = await import('../src/runs.js');

function putLive(root, id, live) {
  const dir = path.join(root, '.sanchalak', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'live.json'), JSON.stringify(live));
  // make the folder look freshly active so the idle rule alone would call it "running"
  const now = new Date();
  fs.utimesSync(dir, now, now);
  fs.utimesSync(path.join(dir, 'live.json'), now, now);
  return dir;
}

const base = { role: 'fix', task: 'T1', plan: 'docs/plan/p.md', startedAt: '2026-01-01T00:00:00.000Z', step: 'writing', since: '2026-01-01T00:00:00.000Z', limitMs: 0 };

test('a run whose process is gone on this host lists as stopped', () => {
  const { dir } = makeRepo();
  // pid that does not exist: signal 0 gives ESRCH
  putLive(dir, '20260101-1-fix-T1', { ...base, pid: 999999999, host: os.hostname() });
  const runs = listRuns(dir);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].state, 'stopped');
  assert.equal(runs[0].unfinished, true);
  assert.ok(runs[0].lastActivity, 'has lastActivity');
  const detail = runDetail(dir, '20260101-1-fix-T1');
  assert.equal(detail.state, 'stopped');
  assert.equal(detail.unfinished, true);
});

test("a run naming this test's own pid lists as running", () => {
  const { dir } = makeRepo();
  putLive(dir, '20260101-2-fix-T1', { ...base, pid: process.pid, host: os.hostname() });
  const runs = listRuns(dir);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].state, 'running');
  const detail = runDetail(dir, '20260101-2-fix-T1');
  assert.equal(detail.state, 'running');
});

test('a run from another host falls back to the idle rule', () => {
  const { dir } = makeRepo();
  // dead pid but different host: cannot tell, so fresh folder => running by idle rule
  const runDir = putLive(dir, '20260101-3-fix-T1', { ...base, pid: 999999999, host: 'some-other-host' });
  const runs = listRuns(dir);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].state, 'running');

  // and when the folder is old, the idle rule makes it stopped
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000); // older than STALE_MS (2h)
  fs.utimesSync(runDir, old, old);
  fs.utimesSync(path.join(runDir, 'live.json'), old, old);
  const runs2 = listRuns(dir);
  assert.equal(runs2[0].state, 'stopped');
});
