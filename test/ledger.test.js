import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeRepo, isolateHome, tmpdir } from './helpers.js';

isolateHome();
const { buildLedger, formatLedger } = await import('../src/ledger.js');
const { claudeProjectDir } = await import('../src/controllerusage.js');

const BIN = fileURLToPath(new URL('../bin/sanchalak.js', import.meta.url));

function putRun(root, id, task, summary) {
  const dir = path.join(root, '.sanchalak', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ role: 'build', plan: 'plan.md', task, startedAt: '2026-06-01T12:00:00Z', outcome: 'done', attempts: [], ...summary }));
}

function makeUnmergedBranchCommit(dir, git, branchName) {
  git('switch', '-qc', branchName);
  fs.writeFileSync(path.join(dir, `${branchName.replace(/\W+/g, '_')}.txt`), 'pending work\n');
  git('add', '-A');
  git('commit', '-qm', `work on ${branchName}`);
  const commit = git('rev-parse', 'HEAD').trim();
  git('switch', '-q', 'main');
  return commit;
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
  assert.equal(l.workers.cost, 2);
  assert.equal(l.workers.unpricedRuns, 1);
  assert.equal(l.workers.byProvider['codex-cli'].cost, 2);
  assert.equal(l.workers.byProvider.unknown.unpricedRuns, 1);
});

test('branch without a merge is pending; zero accepted has n/a per change', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = makeUnmergedBranchCommit(dir, git, 'sanchalak/T1');
  putRun(dir, '20260601-1-build-T1', 'T1', { worktree: { commit, branch: 'sanchalak/T1' }, attempts: [] });
  const l = buildLedger({ root: dir, now: Date.parse('2026-06-03T00:00:00Z') });
  assert.equal(l.tasks[0].state, 'pending');
  assert.equal(l.perAccepted.total, null);
  assert.match(formatLedger(l), /n\/a/);
});

test('dropped state and handedOn or continued runs prevent firstPass', () => {
  const { dir, git } = makeRepo({ branch: null });
  const mergedCommit = git('rev-parse', 'HEAD').trim();
  // T1: no branch and no merge -> dropped
  putRun(dir, '20260601-1-build-T1', 'T1', { attempts: [{ provider: 'unknown', tokens: { input: 10, output: 5 } }] });
  // T2: merged on first run, but escalated (handedOn > 0) -> accepted, not firstPass
  putRun(dir, '20260601-2-build-T2', 'T2', { worktree: { commit: mergedCommit, branch: 'sanchalak/T2' }, escalated: [{ from: 'a' }], attempts: [] });
  // T3: first run merged, second run continued -> accepted, not firstPass
  putRun(dir, '20260601-3-build-T3', 'T3', { startedAt: '2026-06-01T10:00:00Z', worktree: { commit: mergedCommit, branch: 'sanchalak/T3' }, attempts: [] });
  putRun(dir, '20260601-4-build-T3', 'T3', { startedAt: '2026-06-01T11:00:00Z', worktree: { commit: mergedCommit, branch: 'sanchalak/T3', continued: true }, attempts: [] });

  const l = buildLedger({ root: dir, days: 7, now: Date.parse('2026-06-03T00:00:00Z') });
  const byTask = Object.fromEntries(l.tasks.map((t) => [t.task, t]));
  assert.equal(byTask.T1.state, 'dropped');
  assert.equal(byTask.T2.state, 'accepted');
  assert.equal(byTask.T2.firstPass, false);
  assert.equal(byTask.T3.state, 'accepted');
  assert.equal(byTask.T3.firstPass, false);
  assert.equal(l.accepted, 2);
  assert.equal(l.firstPass, 0);
});

test('pair tokens, custom listPrices, and cache-inclusive worker input tokens are accounted accurately', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = git('rev-parse', 'HEAD').trim();
  putRun(dir, '20260601-1-build-T1', 'T1', {
    worktree: { commit, branch: 'sanchalak/T1' },
    attempts: [{ provider: 'anthropic', cost: 0.1, tokens: { input: 1050, output: 50, cacheRead: 900, cacheWrite: 100 } }],
    pair: { adversary: 'custom-cli', tokens: { input: 500_000, output: 100_000 } },
  });
  const l = buildLedger({
    root: dir,
    days: 7,
    settings: { listPrices: { 'custom-cli': { input: 2, output: 10 } } },
    now: Date.parse('2026-06-03T00:00:00Z'),
  });
  // attempt: 1050 + 50 = 1100; pair: 500_000 + 100_000 = 600_000
  assert.equal(l.workers.tokens, 601_100);
  // attempt: 0.1; pair: 0.5*2 + 0.1*10 = 2.0 -> total 2.1
  assert.ok(Math.abs(l.workers.cost - 2.1) < 1e-9);
  assert.equal(l.workers.unpricedRuns, 0);
});

test('filters by days window and plan, and merges Claude session usage into perAccepted', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = git('rev-parse', 'HEAD').trim();
  const claudeDir = tmpdir('ledger-claude-');
  const projectLogs = claudeProjectDir(dir, claudeDir);
  fs.mkdirSync(projectLogs, { recursive: true });
  fs.writeFileSync(path.join(projectLogs, 's.jsonl'), [
    JSON.stringify({ type: 'assistant', timestamp: '2026-06-02T10:00:00Z', message: { id: 'c1', model: 'claude-sonnet-5-5', usage: { input_tokens: 1_000_000, output_tokens: 100_000 } } }),
    JSON.stringify({ type: 'assistant', timestamp: '2026-05-01T10:00:00Z', message: { id: 'old', model: 'claude-sonnet-5-5', usage: { input_tokens: 1_000_000, output_tokens: 100_000 } } }),
  ].join('\n'));

  putRun(dir, '20260602-1-build-T1', 'T1', { plan: 'a.md', startedAt: '2026-06-02T12:00:00Z', worktree: { commit, branch: 'sanchalak/T1' }, attempts: [{ provider: 'codex-cli', cost: 1, tokens: { input: 100, output: 50 } }] });
  putRun(dir, '20260602-2-build-T2', 'T2', { plan: 'b.md', startedAt: '2026-06-02T12:00:00Z', worktree: { commit, branch: 'sanchalak/T2' }, attempts: [{ provider: 'codex-cli', cost: 4, tokens: { input: 100, output: 50 } }] });
  putRun(dir, '20260501-1-build-T3', 'T3', { plan: 'a.md', startedAt: '2026-05-01T12:00:00Z', worktree: { commit, branch: 'sanchalak/T3' }, attempts: [{ provider: 'codex-cli', cost: 9, tokens: { input: 100, output: 50 } }] });

  const l = buildLedger({ root: dir, days: 7, plan: 'a.md', claudeDir, now: Date.parse('2026-06-03T00:00:00Z') });
  assert.equal(l.plan, 'a.md');
  assert.equal(l.tasks.length, 1);
  assert.equal(l.accepted, 1);
  assert.equal(l.claude.turns, 1);
  assert.equal(l.claude.tokens, 1_100_000);
  // claude-sonnet-5-5: 1M * 2 + 0.1M * 10 = 3.0
  assert.ok(Math.abs(l.claude.cost - 3) < 1e-9);
  assert.ok(Math.abs(l.perAccepted.claude - 3) < 1e-9);
  assert.ok(Math.abs(l.perAccepted.workers - 1) < 1e-9);
  assert.ok(Math.abs(l.perAccepted.total - 4) < 1e-9);
});

test('formatLedger names unknown prices as unknown and never shows $0 for unpriced runs', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = git('rev-parse', 'HEAD').trim();
  const claudeDir = tmpdir('ledger-claude-unknown-');
  const projectLogs = claudeProjectDir(dir, claudeDir);
  fs.mkdirSync(projectLogs, { recursive: true });
  fs.writeFileSync(path.join(projectLogs, 's.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: '2026-06-02T10:00:00Z', message: { id: 'c1', model: '<synthetic>', usage: { input_tokens: 100, output_tokens: 50 } },
  }));

  putRun(dir, '20260602-1-build-T1', 'T1', {
    startedAt: '2026-06-02T12:00:00Z',
    worktree: { commit, branch: 'sanchalak/T1' },
    attempts: [{ provider: 'mystery-provider', tokens: { input: 100, output: 50 } }],
  });

  const l = buildLedger({ root: dir, days: 7, claudeDir, now: Date.parse('2026-06-03T00:00:00Z') });
  const out = formatLedger(l);
  assert.match(out, /^1 changes accepted \(1 on the first pass\)/);
  assert.match(out, /unknown/i);
  assert.doesNotMatch(out, /\$0(\.0+)?\b/);
});

test('sanchalak ledger --json prints valid JSON matching the ledger shape', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = git('rev-parse', 'HEAD').trim();
  const nowIso = new Date().toISOString();
  putRun(dir, '20260601-1-build-T1', 'T1', { startedAt: nowIso, worktree: { commit, branch: 'sanchalak/T1' }, attempts: [{ provider: 'codex-cli', cost: 0.5, tokens: { input: 100, output: 50 } }] });
  const raw = execFileSync(process.execPath, [BIN, 'ledger', '--days', '7', '--plan', 'plan.md', '--json'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_CONFIG_DIR: tmpdir('ledger-cli-claude-'), SANCHALAK_HOME: tmpdir('ledger-cli-home-') },
  });
  const parsed = JSON.parse(raw);
  assert.equal(parsed.days, 7);
  assert.equal(parsed.plan, 'plan.md');
  assert.equal(parsed.accepted, 1);
  assert.equal(parsed.firstPass, 1);
  assert.equal(parsed.workers.tokens, 150);
  assert.equal(parsed.workers.cost, 0.5);
});

test('Codex cached input is priced at the cached rate', () => {
  const { dir, git } = makeRepo({ branch: null });
  const commit = git('rev-parse', 'HEAD').trim();
  putRun(dir, '20260601-1-build-T1', 'T1', {
    worktree: { commit, branch: 'sanchalak/T1' },
    attempts: [{ provider: 'codex-cli', tokens: { input: 1_000_000, cacheRead: 800_000, output: 10_000 } }],
  });
  const l = buildLedger({ root: dir, days: 7, now: Date.parse('2026-06-03T00:00:00Z') });
  // 200k uncached × 1.25 + 800k cached × 0.125 + 10k output × 10 = 0.25 + 0.1 + 0.1
  assert.ok(Math.abs(l.workers.cost - 0.45) < 1e-9, String(l.workers.cost));
});
