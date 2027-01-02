import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, isolateHome } from './helpers.js';

isolateHome();
const { acceptedScores, decidedRuns } = await import('../src/learned.js');
const { wilson } = await import('../src/evalstats.js');
const { smartOrder } = await import('../src/selector.js');

function put(root, id, summary) {
  const dir = path.join(root, '.sanchalak', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary));
}

function stamp(date) {
  const digits = date.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `${digits.slice(0, 8)}-${digits.slice(8)}`;
}

test('acceptedScores counts decided first-pass commits, excluding pending, old, continued and handed-on runs', () => {
  const { dir, git } = makeRepo({ branch: null });
  const now = Date.parse('2026-12-14T12:00:00Z');
  const merged = git('rev-parse', 'HEAD').trim();
  git('switch', '-qc', 'pending');
  fs.writeFileSync(path.join(dir, 'pending.txt'), 'pending');
  git('add', '-A'); git('commit', '-qm', 'pending');
  const unmerged = git('rev-parse', 'HEAD').trim();
  git('switch', '-q', 'main');
  const id = (at, suffix) => `${stamp(new Date(at))}-build-${suffix}`;
  for (let i = 0; i < 3; i++) put(dir, id(now - 4 * 86400_000 + i * 1000, `ok${i}`), { role: 'build', winner: 'good', startedAt: new Date(now - 4 * 86400_000).toISOString(), worktree: { commit: merged } });
  put(dir, id(now - 4 * 86400_000, 'continued'), { role: 'build', winner: 'good', startedAt: new Date(now - 4 * 86400_000).toISOString(), worktree: { commit: merged, continued: true } });
  put(dir, id(now - 4 * 86400_000, 'handed'), { role: 'build', winner: 'good', startedAt: new Date(now - 4 * 86400_000).toISOString(), worktree: { commit: merged }, escalated: [{ from: 'x' }] });
  put(dir, id(now - 4 * 86400_000, 'drop'), { role: 'build', winner: 'good', startedAt: new Date(now - 4 * 86400_000).toISOString(), worktree: { commit: unmerged } });
  put(dir, id(now - 1 * 86400_000, 'recent'), { role: 'build', winner: 'good', startedAt: new Date(now - 86400_000).toISOString() });
  put(dir, id(now - 40 * 86400_000, 'old'), { role: 'build', winner: 'good', startedAt: new Date(now - 40 * 86400_000).toISOString(), worktree: { commit: merged } });
  const scores = acceptedScores(dir, ['good'], { role: 'build', now });
  assert.equal(scores.good.n, 6);
  assert.equal(scores.good.ok, 3);
  assert.equal(scores.good.score, wilson(3, 6).low);
});

test('acceptedScores returns empty for a non-repository', () => {
  const dir = fs.mkdtempSync(path.join(process.env.SANCHALAK_HOME, 'not-a-repo-'));
  assert.deepEqual(acceptedScores(dir, ['p'], { role: 'build' }), {});
});

test('smartOrder prefers first-pass acceptance scores and explains the decision', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = git('rev-parse', 'HEAD').trim();
  const now = Date.now();
  const stampNow = stamp(new Date(now - 4 * 86400_000));
  const datePrefix = stampNow.slice(0, 8);
  const timePrefix = stampNow.slice(9);
  const add = (provider, index, accepted) => put(dir, `${datePrefix}-${timePrefix}-build-${provider}${index}`, {
    role: 'build', winner: provider, startedAt: new Date(now - 4 * 86400_000).toISOString(),
    worktree: { commit: accepted ? commit : 'f'.repeat(40) },
  });
  for (let i = 0; i < 3; i++) { add('good', i, true); add('poor', i, false); }
  const api = (name) => ({ name, p: { type: 'openai', enabled: true, baseUrl: 'https://api.example/v1', free: true } });
  const result = smartOrder([api('poor'), api('good')], { role: 'build', mode: 'write', body: 'x', files: ['src/a.js'], cfg: { root: dir, providers: {} } });
  assert.deepEqual(result.chain.map((e) => e.name), ['good', 'poor']);
  assert.match(result.note, /learned: good 3\/3 accepted on the first pass/);
});

test('decidedRuns: a retried task is not first-pass, a failure counts against the worker that tried, replays and in-place runs are left out', () => {
  const { dir, git } = makeRepo({ branch: null });
  const merged = git('rev-parse', 'HEAD').trim();
  const now = Date.now(), at = (d) => new Date(now - d * 86400_000).toISOString();
  const id = (d, s) => `${stamp(new Date(now - d * 86400_000))}-build-${s}`;
  put(dir, id(3, 'first'), { role: 'build', plan: 'p.md', task: 'T1', winner: 'a', startedAt: at(3), worktree: { id: 'T1', commit: merged } });
  put(dir, id(3, 'again'), { role: 'build', plan: 'p.md', task: 'T1', winner: 'a', startedAt: at(3), worktree: { id: 'T1', commit: merged, continued: true } });
  put(dir, id(3, 'failed'), { role: 'build', plan: 'p.md', task: 'T2', startedAt: at(3), attempts: [{ provider: 'b', skipped: true }, { provider: 'c', ok: false }], worktree: { id: 'T2' } });
  put(dir, id(3, 'replay'), { role: 'build', winner: 'a', startedAt: at(3), worktree: { id: 'T1-replay-a', commit: 'f'.repeat(40) } });
  put(dir, id(3, 'inplace'), { role: 'build', winner: 'a', startedAt: at(3) });
  put(dir, id(0.5, 'fresh'), { role: 'build', plan: 'p.md', task: 'T3', winner: 'd', startedAt: at(0.5), worktree: { id: 'T3', commit: merged.slice(0, 7) } }); // summaries store the short hash
  put(dir, id(0.5, 'waiting'), { role: 'build', plan: 'p.md', task: 'T4', winner: 'd', startedAt: at(0.5), worktree: { id: 'T4', commit: 'e'.repeat(40) } });
  const rows = Object.fromEntries(decidedRuns(dir).map((r) => [r.id.split('-').pop(), r]));
  assert.deepEqual(Object.keys(rows).sort(), ['again', 'failed', 'first', 'fresh', 'waiting']);
  assert.equal(rows.first.accepted, false, 'its task needed a retry');
  assert.equal(rows.failed.provider, 'c');
  assert.equal(rows.failed.decided, true);
  assert.equal(rows.failed.accepted, false);
  assert.equal(rows.fresh.decided, true, 'merged counts at once');
  assert.equal(rows.fresh.accepted, true);
  assert.equal(rows.waiting.decided, false, 'not merged yet and under 2 days');
});
