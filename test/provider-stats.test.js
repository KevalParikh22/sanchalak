// One provider's statistics for the UI: its recent attempts, success rate, median time, roles and errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { providerStats } = await import('../src/provider-stats.js');

/** Write a finished run's summary.json into the project's .sanchalak/runs/<id>/. */
function putRun(dir, id, summary) {
  const d = path.join(dir, '.sanchalak', 'runs', id);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'summary.json'), JSON.stringify({ attempts: [], ...summary }));
}

test('a provider with 3 ok and 1 failed attempt across runs: 75%, median of the ok ones, its roles, one error', () => {
  const { dir } = makeRepo();
  putRun(dir, '2026-11-04T10-00-00-build', { role: 'build', mode: 'write', startedAt: '2026-11-04T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: true, seconds: 10 }] });
  putRun(dir, '2026-11-03T10-00-00-fix', { role: 'fix', mode: 'write', startedAt: '2026-11-03T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: true, seconds: 30 }] });
  putRun(dir, '2026-11-02T10-00-00-build', { role: 'build', mode: 'write', startedAt: '2026-11-02T10:00:00.000Z', attempts: [{ provider: 'codex', ok: true, seconds: 5 }, { provider: 'opencode', ok: true, seconds: 20 }] });
  putRun(dir, '2026-11-01T10-00-00-docs', { role: 'docs', mode: 'write', startedAt: '2026-11-01T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: false, seconds: 40, reason: 'exit 1: boom' }] });

  const st = providerStats({ root: dir, name: 'opencode' });
  assert.deepEqual(st.recent, [
    { runId: '2026-11-04T10-00-00-build', ok: true, seconds: 10, at: '2026-11-04T10:00:00.000Z' },
    { runId: '2026-11-03T10-00-00-fix', ok: true, seconds: 30, at: '2026-11-03T10:00:00.000Z' },
    { runId: '2026-11-02T10-00-00-build', ok: true, seconds: 20, at: '2026-11-02T10:00:00.000Z' },
    { runId: '2026-11-01T10-00-00-docs', ok: false, seconds: 40, at: '2026-11-01T10:00:00.000Z' },
  ]);
  assert.equal(st.successRate, 75);
  assert.equal(st.medianSeconds, 20);
  assert.deepEqual(st.roles, ['build', 'fix', 'docs']);
  assert.deepEqual(st.errors, [{ runId: '2026-11-01T10-00-00-docs', reason: 'exit 1: boom', at: '2026-11-01T10:00:00.000Z' }]);
});

test('a provider with no attempts gets nulls and empty lists', () => {
  const { dir } = makeRepo();
  putRun(dir, '2026-11-02T10-00-00-build', { role: 'build', mode: 'write', startedAt: '2026-11-02T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: true, seconds: 10 }] });

  assert.deepEqual(providerStats({ root: dir, name: 'ghost' }), { recent: [], successRate: null, medianSeconds: null, roles: [], errors: [] });
});

test('last limits recent, and the rate and median are taken from those attempts only', () => {
  const { dir } = makeRepo();
  putRun(dir, '2026-11-03T10-00-00-build', { role: 'build', mode: 'write', startedAt: '2026-11-03T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: true, seconds: 10 }] });
  putRun(dir, '2026-11-02T10-00-00-build', { role: 'build', mode: 'write', startedAt: '2026-11-02T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: true, seconds: 20 }] });
  putRun(dir, '2026-11-01T10-00-00-build', { role: 'build', mode: 'write', startedAt: '2026-11-01T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: false, seconds: 30, reason: 'exit 1' }] });

  const st = providerStats({ root: dir, name: 'opencode', last: 2 });
  assert.deepEqual(st.recent.map((a) => a.runId), ['2026-11-03T10-00-00-build', '2026-11-02T10-00-00-build']);
  assert.equal(st.successRate, 100);
  assert.equal(st.medianSeconds, 15); // even count: the mean of the two middle times
  assert.deepEqual(st.errors, [{ runId: '2026-11-01T10-00-00-build', reason: 'exit 1', at: '2026-11-01T10:00:00.000Z' }]);
});

test('a bad provider name is refused', () => {
  const { dir } = makeRepo();
  const msg = /letters, digits, dots, underscores or dashes/;
  assert.throws(() => providerStats({ root: dir, name: '../x' }), msg);
  assert.throws(() => providerStats({ root: dir, name: '' }), msg);
  assert.throws(() => providerStats({ root: dir, name: 42 }), msg);
});

test('unfinished runs are skipped', () => {
  const { dir } = makeRepo();
  putRun(dir, '2026-11-02T10-00-00-build', { role: 'build', mode: 'write', startedAt: '2026-11-02T10:00:00.000Z', attempts: [{ provider: 'opencode', ok: true, seconds: 10 }] });
  // still going: no summary.json, only live.json (a newer run, so it comes first)
  const running = path.join(dir, '.sanchalak', 'runs', '2026-11-03T10-00-00-fix');
  fs.mkdirSync(running, { recursive: true });
  fs.writeFileSync(path.join(running, 'live.json'), JSON.stringify({ role: 'fix', startedAt: '2026-11-03T10:00:00.000Z', step: 'worker' }));

  const st = providerStats({ root: dir, name: 'opencode' });
  assert.deepEqual(st.recent.map((a) => a.runId), ['2026-11-02T10-00-00-build']);
  assert.deepEqual(st.roles, ['build']);
});

test('errors: the five newest failed attempts, each reason cut to 200 characters', () => {
  const { dir } = makeRepo();
  const long = 'x'.repeat(250);
  for (let i = 1; i <= 6; i++) {
    const id = `2026-11-0${7 - i}T10-00-00-build`; // i = 1 is the newest
    putRun(dir, id, { role: 'build', mode: 'write', startedAt: `2026-11-0${7 - i}T10:00:00.000Z`, attempts: [{ provider: 'opencode', ok: false, seconds: i, reason: i === 1 ? long : `reason ${i}` }] });
  }

  const st = providerStats({ root: dir, name: 'opencode' });
  assert.equal(st.errors.length, 5);
  assert.deepEqual(st.errors.map((e) => e.runId), [
    '2026-11-06T10-00-00-build', '2026-11-05T10-00-00-build', '2026-11-04T10-00-00-build', '2026-11-03T10-00-00-build', '2026-11-02T10-00-00-build',
  ]);
  assert.equal(st.errors[0].reason.length, 200);
  assert.equal(st.errors[1].reason, 'reason 2');
});
