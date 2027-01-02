// Day-by-day run and first-try series for the Overview, oldest first, ending with today (local calendar days).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { dailySeries, qualityStats } = await import('../src/stats.js');

const writeRun = (dir, id, {
  at,
  role = 'build',
  mode,
  outcome = 'done',
  attempts = 1,
  escalated = [],
  continued = false,
  tokensSaved = 0,
} = {}) => {
  const d = path.join(dir, '.sanchalak', 'runs', id);
  fs.mkdirSync(d, { recursive: true });
  const summary = {
    role,
    ...(mode !== undefined ? { mode } : {}),
    startedAt: new Date(at).toISOString(),
    winner: outcome === 'failed' ? null : 'w',
    attempts: Array.from({ length: attempts }, () => ({ provider: 'w', ok: outcome !== 'failed' })),
    verify: outcome === 'done'
      ? { status: 'PASS', cmd: 'npm test' }
      : outcome === 'verify-failed'
        ? { status: 'FAIL', cmd: 'npm test' }
        : null,
    status: outcome === 'partial' ? '## RESULT: PARTIAL' : '## RESULT: DONE',
    warnings: [],
    ...(escalated.length ? { escalated } : {}),
    ...(continued ? { worktree: { continued: true } } : {}),
    ...(tokensSaved ? { tokensSaved: { tokens: tokensSaved } } : {}),
  };
  fs.writeFileSync(path.join(d, 'summary.json'), JSON.stringify(summary));
};

const writeUnfinished = (dir, id, at) => {
  const d = path.join(dir, '.sanchalak', 'runs', id);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'live.json'), JSON.stringify({ role: 'build', startedAt: new Date(at).toISOString(), step: 'running' }));
};

test('empty project gives 7 zero entries, oldest first, ending with today', () => {
  const { dir } = makeRepo();
  const now = new Date(2026, 10, 14, 15, 30).getTime();
  const series = dailySeries({ root: dir, now });
  assert.equal(series.length, 7);
  assert.deepEqual(series.map((d) => d.day), [
    '2026-11-08',
    '2026-11-09',
    '2026-11-10',
    '2026-11-11',
    '2026-11-12',
    '2026-11-13',
    '2026-11-14',
  ]);
  for (const row of series) {
    assert.deepEqual(
      { runs: row.runs, done: row.done, writeTasks: row.writeTasks, firstTry: row.firstTry, firstTryRate: row.firstTryRate, tokensSaved: row.tokensSaved },
      { runs: 0, done: 0, writeTasks: 0, firstTry: 0, firstTryRate: 0, tokensSaved: 0 },
    );
  }
});

test('counts runs across today, yesterday, and ignores 10-day-old and unfinished runs', () => {
  const { dir } = makeRepo();
  const now = new Date(2026, 10, 14, 14, 0).getTime();
  const todayMid = new Date(2026, 10, 14, 10, 0).getTime();
  const yesterdayMid = new Date(2026, 10, 13, 16, 0).getTime();
  const tenDaysAgo = new Date(2026, 10, 4, 12, 0).getTime();

  // Today:
  // 1) build done, 1 attempt, no hand-off, not continued -> firstTry, tokensSaved 100
  writeRun(dir, '20261114-100000-build-a', { at: todayMid, role: 'build', mode: 'write', outcome: 'done', attempts: 1, tokensSaved: 100 });
  // 2) fix done, 2 attempts (fallback) -> done & writeTask, NOT firstTry, tokensSaved 250
  writeRun(dir, '20261114-100100-fix-b', { at: todayMid + 60_000, role: 'fix', outcome: 'done', attempts: 2, tokensSaved: 250 });
  // 3) test failed -> run & writeTask, NOT done, NOT firstTry
  writeRun(dir, '20261114-100200-test-c', { at: todayMid + 120_000, role: 'test', outcome: 'failed', attempts: 1 });
  // 4) ask read done -> run & done, NOT writeTask, tokensSaved 50
  writeRun(dir, '20261114-100300-ask-d', { at: todayMid + 180_000, role: 'ask', mode: 'read', outcome: 'done', attempts: 1, tokensSaved: 50 });
  // 5) unfinished run today -> ignored
  writeUnfinished(dir, '20261114-100400-build-e', todayMid + 240_000);

  // Yesterday:
  // 1) docs done, handedOn -> done & writeTask, NOT firstTry
  writeRun(dir, '20261113-160000-docs-f', { at: yesterdayMid, role: 'docs', outcome: 'done', attempts: 1, escalated: ['other'] });
  // 2) mode:'write' with custom role, continued -> done & writeTask, NOT firstTry
  writeRun(dir, '20261113-160100-custom-g', { at: yesterdayMid + 60_000, role: 'review', mode: 'write', outcome: 'done', attempts: 1, continued: true });
  // 3) build done, firstTry, tokensSaved 300
  writeRun(dir, '20261113-160200-build-h', { at: yesterdayMid + 120_000, role: 'build', outcome: 'done', attempts: 1, tokensSaved: 300 });
  // 4) build partial -> run & writeTask, NOT done, NOT firstTry
  writeRun(dir, '20261113-160300-build-i', { at: yesterdayMid + 180_000, role: 'build', outcome: 'partial', attempts: 1 });

  // 10 days ago: outside the 7-day window -> not counted
  writeRun(dir, '20261104-120000-build-old', { at: tenDaysAgo, role: 'build', outcome: 'done', attempts: 1, tokensSaved: 999 });

  const series = dailySeries({ root: dir, now });
  assert.equal(series.length, 7);
  assert.equal(series[0].day, '2026-11-08');
  assert.equal(series[6].day, '2026-11-14');

  // Days 0..4 have 0
  for (let i = 0; i < 5; i++) {
    assert.equal(series[i].runs, 0);
    assert.equal(series[i].firstTryRate, 0);
    assert.equal(series[i].tokensSaved, 0);
  }

  // Yesterday (index 5): 4 runs, 3 done, 4 writeTasks, 1 firstTry -> 25%, 300 tokensSaved
  assert.deepEqual(series[5], {
    day: '2026-11-13',
    runs: 4,
    done: 3,
    writeTasks: 4,
    firstTry: 1,
    firstTryRate: 25,
    tokensSaved: 300,
  });

  // Today (index 6): 4 runs, 3 done, 3 writeTasks, 1 firstTry -> 33%, 400 tokensSaved
  assert.deepEqual(series[6], {
    day: '2026-11-14',
    runs: 4,
    done: 3,
    writeTasks: 3,
    firstTry: 1,
    firstTryRate: 33,
    tokensSaved: 400,
  });
});

test('matches qualityStats writeTasks, firstTry, and tokensSaved definitions', () => {
  const { dir } = makeRepo();
  const base = Date.now() - 60_000;
  writeRun(dir, 'r1', { at: base, role: 'build', outcome: 'done', attempts: 1, tokensSaved: 120 });
  writeRun(dir, 'r2', { at: base + 1000, role: 'fix', outcome: 'done', attempts: 2, tokensSaved: 80 });
  writeRun(dir, 'r3', { at: base + 2000, role: 'ask', mode: 'read', outcome: 'done', attempts: 1, tokensSaved: 30 });
  writeRun(dir, 'r4', { at: base + 3000, role: 'docs', outcome: 'verify-failed', attempts: 1 });

  const q = qualityStats({ root: dir, days: 7 });
  const series = dailySeries({ root: dir, days: 7 });
  const totals = series.reduce((acc, row) => ({
    runs: acc.runs + row.runs,
    writeTasks: acc.writeTasks + row.writeTasks,
    firstTry: acc.firstTry + row.firstTry,
    tokensSaved: acc.tokensSaved + row.tokensSaved,
  }), { runs: 0, writeTasks: 0, firstTry: 0, tokensSaved: 0 });

  assert.deepEqual(totals, {
    runs: q.runs,
    writeTasks: q.writeTasks,
    firstTry: q.firstTry,
    tokensSaved: q.contextKeptOut,
  });
});

test('read-only day has firstTryRate 0 (no write tasks)', () => {
  const { dir } = makeRepo();
  const now = new Date(2026, 10, 14, 12, 0).getTime();
  writeRun(dir, '20261114-120000-ask-a', { at: now - 1000, role: 'ask', mode: 'read', outcome: 'done', tokensSaved: 42 });
  const series = dailySeries({ root: dir, days: 2, now });
  assert.equal(series.length, 2);
  assert.deepEqual(series[1], {
    day: '2026-11-14',
    runs: 1,
    done: 1,
    writeTasks: 0,
    firstTry: 0,
    firstTryRate: 0,
    tokensSaved: 42,
  });
});

test('days roll over at local midnight when now crosses 00:00', () => {
  const { dir } = makeRepo();
  const beforeMidnight = new Date(2026, 10, 14, 23, 59, 0).getTime();
  const afterMidnight = new Date(2026, 10, 15, 0, 1, 0).getTime();

  // Run at 00:05 on Nov 14 local time, and run at 23:55 on Nov 13 local time
  writeRun(dir, '20261113-235500-build-prev', { at: new Date(2026, 10, 13, 23, 55, 0).getTime(), role: 'build', outcome: 'done' });
  writeRun(dir, '20261114-000500-build-curr', { at: new Date(2026, 10, 14, 0, 5, 0).getTime(), role: 'build', outcome: 'done' });

  const s1 = dailySeries({ root: dir, days: 3, now: beforeMidnight });
  assert.deepEqual(s1.map((d) => [d.day, d.runs]), [
    ['2026-11-12', 0],
    ['2026-11-13', 1],
    ['2026-11-14', 1],
  ]);

  const s2 = dailySeries({ root: dir, days: 3, now: afterMidnight });
  assert.deepEqual(s2.map((d) => [d.day, d.runs]), [
    ['2026-11-13', 1],
    ['2026-11-14', 1],
    ['2026-11-15', 0],
  ]);
});

test('edge cases: missing root, days = 0, invalid startedAt, and future runs', () => {
  const emptyNoRoot = dailySeries({ now: new Date(2026, 10, 14, 12, 0).getTime() });
  assert.equal(emptyNoRoot.length, 7);
  assert.deepEqual(dailySeries({ days: 0 }), []);

  const { dir } = makeRepo();
  const now = new Date(2026, 10, 14, 12, 0).getTime();
  // Future run tomorrow
  writeRun(dir, '20261115-120000-build-future', { at: new Date(2026, 10, 15, 12, 0).getTime(), role: 'build', outcome: 'done' });
  // Invalid startedAt
  const badDir = path.join(dir, '.sanchalak', 'runs', '20261114-120000-build-bad');
  fs.mkdirSync(badDir, { recursive: true });
  fs.writeFileSync(path.join(badDir, 'summary.json'), JSON.stringify({
    role: 'build', startedAt: 'not-a-date', winner: 'w', attempts: [{ provider: 'w', ok: true }], verify: { status: 'PASS' },
  }));

  const series = dailySeries({ root: dir, now });
  assert.equal(series.every((r) => r.runs === 0), true);
});
