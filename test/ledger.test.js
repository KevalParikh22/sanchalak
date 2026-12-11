import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, isolateHome } from './helpers.js';

isolateHome();
const { buildLedger, formatLedger } = await import('../src/ledger.js');

function putRun(root, id, task, summary) {
  const dir = path.join(root, '.sanchalak', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ role: 'build', plan: 'plan.md', task, startedAt: '2026-06-01T12:00:00Z', outcome: 'done', attempts: [], ...summary }));
}

test('ledger groups accepted first pass and retry tasks; reported and list prices plus review tokens count', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = git('rev-parse', 'HEAD').trim();
  const wt = { commit, branch: 'sanchalak/T1' };
  putRun(dir, '20260601-1-build-T1', 'T1', { worktree: wt, attempts: [{ provider: 'codex-cli', cost: 0.5, tokens: { input: 1_000_000, output: 0 } }] });
  putRun(dir, '20260601-2-build-T2', 'T2', { startedAt: '2026-06-01T12:00:00Z', worktree: { ...wt, continued: true }, attempts: [{ provider: 'codex-cli', tokens: { input: 1_000_000, output: 0 } }], review: { reviewer: 'codex-cli', cost: 0.25, tokens: { input: 100, output: 20 } } });
  putRun(dir, '20260602-2-build-T2', 'T2', { startedAt: '2026-06-02T12:00:00Z', worktree: wt, attempts: [{ provider: 'unknown', tokens: { input: 10, output: 5 } }] });
  const l = buildLedger({ root: dir, days: 10, now: Date.parse('2026-06-03T00:00:00Z') });
  assert.equal(l.accepted, 2);
  assert.equal(l.firstPass, 1);
  assert.equal(l.workers.tokens, 2_000_135);
  assert.equal(l.workers.cost, 13.25);
  assert.equal(l.workers.unpricedRuns, 1);
});

test('branch without a merge is pending; zero accepted has n/a per change', () => {
  const { dir } = makeRepo({ branch: null });
  putRun(dir, '20260601-1-build-T1', 'T1', { worktree: { branch: 'sanchalak/T1' }, attempts: [] });
  const l = buildLedger({ root: dir, now: Date.parse('2026-06-03T00:00:00Z') });
  assert.equal(l.tasks[0].state, 'pending');
  assert.equal(l.perAccepted.total, null);
  assert.match(formatLedger(l), /n\/a/);
});
