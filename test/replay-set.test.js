import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, isolateHome } from './helpers.js';

isolateHome();
const { parseSet, acceptedRuns, replayAccepted } = await import('../src/replay.js');

test('parseSet parses JSON values and preserves strings', () => {
  assert.deepEqual(parseSet(['packet=false', 'packetBytes=1200', 'contextPack=auto', 'smartSelect=null']), { packet: false, packetBytes: 1200, contextPack: 'auto', smartSelect: null });
});

test('parseSet refuses keys outside learning settings and names allowed keys', () => {
  assert.throws(() => parseSet(['provider=evil']), /allowed: packet, packetBytes, contextPack, contextPackBytes, workerTokenBudget, promptOptimizer, smartSelect, learnedRouting/);
});

function setup() {
  const { dir, git } = makeRepo({ branch: null, files: { 'docs/plan/p.md': '# Plan\n## Tasks\n### T1: one\n- **role:** build\n### T2: two\n- **role:** build\n' } });
  git('add', '-A'); git('commit', '-qm', 'plan', '--allow-empty');
  const head = git('rev-parse', 'HEAD').trim();
  const put = (id, s) => { const d = path.join(dir, '.sanchalak/runs', id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'summary.json'), JSON.stringify(s)); };
  const at = new Date(Date.now() - 3 * 86400_000).toISOString();
  const day = at.slice(0, 10).replace(/-/g, '');
  const base = { role: 'build', plan: 'docs/plan/p.md', startedAt: at, winner: 'codex-cli', verify: { status: 'PASS' }, report: '## RESULT: DONE', attempts: [{ provider: 'codex-cli', ok: true, tokens: { input: 1000, output: 0 } }] };
  put(`${day}-000001-build-T1`, { ...base, task: 'T1', worktree: { id: 'T1', base: head, commit: head } });
  put(`${day}-000002-build-T2`, { ...base, task: 'T2', worktree: { id: 'T2', base: head, commit: 'f'.repeat(40) } });
  return { dir };
}

test('acceptedRuns lists only first-pass accepted runs that can be replayed', () => {
  const { dir } = setup();
  assert.deepEqual(acceptedRuns(dir).map((r) => r.summary.task), ['T1']);
});

test('replayAccepted overrides only the given settings and gives the verdict', async () => {
  const { dir } = setup();
  const cfg = { root: dir, settings: { packet: true, verify: 'npm test' } };
  for (const [tokens, outcomeDone, verdict] of [[500, true, 'cheaper at the same pass rate'], [2000, true, 'not cheaper'], [100, false, 'fewer passed']]) {
    let seen;
    const dispatch = async (c) => { seen = c.settings; return { winner: 'codex-cli', verify: { status: outcomeDone ? 'PASS' : 'FAIL' }, report: '## RESULT: DONE', attempts: [{ provider: 'codex-cli', ok: true, tokens: { input: tokens, output: 0 } }] }; };
    const r = await replayAccepted(cfg, { provider: 'codex-cli', set: { packet: false }, dispatch });
    assert.deepEqual(seen, { packet: false, verify: 'npm test' });
    assert.equal(cfg.settings.packet, true, 'the given cfg is unchanged');
    assert.equal(r.total.runs, 1);
    assert.equal(r.total.verdict, verdict);
  }
});
