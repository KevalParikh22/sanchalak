import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, isolateHome } from './helpers.js';

isolateHome();
const { acceptedScores } = await import('../src/learned.js');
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
    ...(accepted ? { worktree: { commit } } : {}),
  });
  for (let i = 0; i < 3; i++) { add('good', i, true); add('poor', i, false); }
  const api = (name) => ({ name, p: { type: 'openai', enabled: true, baseUrl: 'https://api.example/v1', free: true } });
  const result = smartOrder([api('poor'), api('good')], { role: 'build', mode: 'write', body: 'x', files: ['src/a.js'], cfg: { root: dir, providers: {} } });
  assert.deepEqual(result.chain.map((e) => e.name), ['good', 'poor']);
  assert.match(result.note, /learned: good 3\/3 accepted on the first pass/);
});
