// S2/S3: `batch --merge` and `batch --all`. sanchalak merges each task that passed into the current branch (one at a
// time), runs verify on the merged code, and stops at the first conflict or failing verify. With --all, every worker
// task in the plan runs, each starting as soon as its dependencies are merged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo, fakeBins } from './helpers.js';

isolateHome();
const { clearCooldowns, UsageError } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');
const { runBatch, formatBatch } = await import('../src/batch.js');
const { listWorktrees } = await import('../src/worktree.js');

const task = (id, deps = 'none', file = `src/${id}.js`) => `### ${id}: make ${id}
- **role:** build
- **depends on:** ${deps}
- **files:** \`${file}\`
- **acceptance:**
  - [ ] \`${file}\` exists
`;
const plan = (...tasks) => `# Plan\n## Open questions\n- [x] none\n## Tasks\n${tasks.join('\n')}\n### T9: check the release\n- **role:** controller\n`;
// the worktree's folder names the task. A task with dependencies records which earlier files it could see, so the test
// can tell it started from the merged code. MERGE_SHARED=1: every task writes the same file (a conflict).
const worker = `let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{const id=require('path').basename(process.cwd()).replace(/-h$/,'');
  const f=process.env.MERGE_SHARED?'src/shared.js':'src/'+id+'.js';if(process.env.MERGE_LAZY&&fs.existsSync(f)&&fs.readFileSync(f,'utf8').includes('<<<<<<<')){fs.writeFileSync(args[args.indexOf('-o')+1],'## RESULT: DONE\\n## Files changed\\n- none\\n## Checks run\\n- true\\n## Acceptance\\n- [x] 1. exists — evidence: '+f+':1\\n');return;}const saw=['T1','T2'].filter(x=>fs.existsSync('src/'+x+'.js')).join(',');
  setTimeout(()=>{const o=args[args.indexOf('-o')+1];fs.mkdirSync('src',{recursive:true});fs.writeFileSync(f,'// '+id+' saw '+saw+'\\n');
  fs.writeFileSync(o,'## RESULT: DONE\\n## Files changed\\n- '+f+'\\n## Checks run\\n- true\\n## Acceptance\\n- [x] 1. exists — evidence: '+f+':1\\n');},150);});`;
fakeBins({ 'm-a': worker, 'm-b': worker });
const cfgFor = (dir, settings = {}) => {
  const cfg = loadConfig(dir);
  cfg.providers = Object.fromEntries(['m-a', 'm-b'].map((b) => [b, { type: 'cli', preset: 'codex', enabled: true, bin: b, free: true }]));
  cfg.roles = { ...cfg.roles, build: ['m-a', 'm-b'] };
  cfg.settings = { ...cfg.settings, autoReview: false, verify: 'node -e 0', hedge: false, ...settings };
  return cfg;
};
const repo = (planText) => makeRepo({ files: { 'docs/plan/p.md': planText, 'src/.keep': '' } });

test('batch --all: runs every worker task, starts T3 after T1 and T2 are merged, merges all, leaves no worktrees', async () => {
  clearCooldowns();
  const { dir, git } = repo(plan(task('T1'), task('T2'), task('T3', 'T1, T2')));
  const b = await runBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', all: true });
  assert.equal(b.exitCode, 0, formatBatch(b));
  assert.deepEqual(b.results.map((r) => r.task), ['T1', 'T2', 'T3'], 'the controller task T9 is left out');
  assert.ok(b.warnings.some((w) => /T9 \(controller\): not a worker task/.test(w)));
  assert.equal(b.merged, 3);
  assert.equal(fs.readFileSync(path.join(dir, 'src/T3.js'), 'utf8'), '// T3 saw T1,T2\n', 'T3 started from the merged code');
  assert.equal(git('log', '--merges', '--format=%s').trim().split('\n').length, 3);
  assert.deepEqual(listWorktrees(dir), []);
  assert.equal(git('for-each-ref', '--format=%(refname:short)', 'refs/heads/sanchalak').trim(), '', 'merged branches deleted');
  assert.match(formatBatch(b), /3\/3 merged/);
  // sanchalak marked the merged tasks done in the plan, in one commit; the controller task is untouched
  const planNow = fs.readFileSync(path.join(dir, 'docs/plan/p.md'), 'utf8');
  assert.equal((planNow.match(/\*\*status:\*\* done/g) || []).length, 3);
  assert.deepEqual(b.marked, ['T1', 'T2', 'T3']);
  assert.match(git('log', '-1', '--format=%s'), /sanchalak: T1, T2, T3 done in docs\/plan\/p\.md/);
  assert.equal(git('status', '--porcelain', '--untracked-files=no').trim(), '');
  assert.match(formatBatch(b), /marked T1, T2, T3 status: done in the plan/);
  assert.match(formatBatch(b), /merged: [0-9a-f]+, verify passed on the merged code/);
});

test('batch --merge: a conflict goes back to the task once; it takes in the branch, resolves the markers, and merges', async () => {
  clearCooldowns();
  process.env.MERGE_SHARED = '1';
  try {
    const { dir, git } = repo(plan(task('T1', 'none', 'src/T1.js'), task('T2', 'none', 'src/T2.js'), task('T3', 'T1, T2', 'src/shared.js')));
    const events = [];
    const b = await runBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', tasks: ['T1', 'T2', 'T3'], merge: true, concurrency: 2, allowScope: true, onEvent: (e) => events.push(e) });
    assert.equal(b.exitCode, 0, formatBatch(b));
    assert.equal(b.merged, 3);
    const retried = b.results.filter((r) => r.mergeRetry);
    assert.equal(retried.length, 1, formatBatch(b));
    assert.deepEqual(retried[0].mergeRetry.conflicted, ['src/shared.js']);
    assert.ok(events.some((e) => e.type === 'merge-retry' && e.why === 'conflict'));
    assert.match(formatBatch(b), /merge conflicted \(conflict in src\/shared\.js\); sent back to the task once/);
    assert.match(retried[0].summary.note, /conflicts are committed with their markers .* in: src\/shared\.js/, 'the worker was told what to fix');
    assert.ok(!/^(<{7}|>{7})/m.test(fs.readFileSync(path.join(dir, 'src/shared.js'), 'utf8')), 'no markers reach the branch');
    assert.equal(git('status', '--porcelain', '--untracked-files=no').trim(), '');
  } finally { delete process.env.MERGE_SHARED; }
});

test('batch --merge: a retry that leaves the conflict markers is not merged, and the batch stops', async () => {
  clearCooldowns();
  process.env.MERGE_SHARED = '1'; process.env.MERGE_LAZY = '1';
  try {
    const { dir, git } = repo(plan(task('T1', 'none', 'src/T1.js'), task('T2', 'none', 'src/T2.js')));
    const b = await runBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', tasks: ['T1', 'T2'], merge: true, concurrency: 2, allowScope: true });
    assert.equal(b.exitCode, 3, formatBatch(b));
    assert.equal(b.merged, 1);
    const r = b.results.find((x) => x.mergeRetry);
    assert.equal(r.merge.status, 'not-merged');
    assert.match(r.merge.why, /left conflict markers/);
    assert.match(formatBatch(b), /conflict markers are still in src\/shared\.js/);
    assert.ok(git('for-each-ref', '--format=%(refname:short)', 'refs/heads/sanchalak').includes(`sanchalak/${r.task}`), 'its branch is kept for you');
    assert.ok(!/^<{7}/m.test(fs.readFileSync(path.join(dir, 'src/shared.js'), 'utf8')));
  } finally { delete process.env.MERGE_SHARED; delete process.env.MERGE_LAZY; }
});

test('batch --merge with mergeRetry off stops at a conflict: the merge is undone, the checkout is clean, dependents never start', async () => {
  clearCooldowns();
  process.env.MERGE_SHARED = '1';
  try {
    // the plan doesn't say T1 and T2 share a file, so they run at once and the second merge conflicts
    const { dir, git } = repo(plan(task('T1', 'none', 'src/T1.js'), task('T2', 'none', 'src/T2.js'), task('T3', 'T1, T2', 'src/shared.js')));
    const b = await runBatch(cfgFor(dir, { mergeRetry: false }), { planPath: 'docs/plan/p.md', tasks: ['T1', 'T2', 'T3'], merge: true, concurrency: 2, allowScope: true });
    assert.equal(b.exitCode, 3);
    assert.equal(b.merged, 1);
    const conflict = b.results.find((r) => r.merge?.status === 'conflict');
    assert.ok(conflict, formatBatch(b));
    assert.deepEqual(conflict.merge.files, ['src/shared.js']);
    assert.equal(git('status', '--porcelain', '--untracked-files=no').trim(), '', 'the conflicted merge was aborted');
    assert.ok(b.results.find((r) => r.task === 'T3').blocked);
    assert.match(formatBatch(b), /NOT MERGED: conflict in src\/shared\.js/);
    assert.match(formatBatch(b), /stopped: +after T\d's merge \(conflict\)/);
  } finally { delete process.env.MERGE_SHARED; }
});

test('batch --merge: tasks that list the same file run one after the other and both merge', async () => {
  clearCooldowns();
  process.env.MERGE_SHARED = '1';
  try {
    const { dir } = repo(plan(task('T1', 'none', 'src/shared.js'), task('T2', 'none', 'src/shared.js')));
    const events = [];
    const b = await runBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', tasks: ['T1', 'T2'], merge: true, concurrency: 2, onEvent: (e) => events.push(e) });
    assert.equal(b.exitCode, 0, formatBatch(b));
    assert.equal(b.merged, 2);
    assert.ok(events.some((e) => e.type === 'wait' && /shares src\/shared\.js with T\d/.test(e.reason)));
  } finally { delete process.env.MERGE_SHARED; }
});

test('batch --merge: a failing verify on the merged code keeps that merge, says how to undo it, and stops', async () => {
  clearCooldowns();
  const { dir } = repo(plan(task('T1'), task('T2', 'T1')));
  // passes in T1's worktree (no merge commits there), fails on the branch once T1 is merged
  const b = await runBatch(cfgFor(dir, { verify: `node -e "process.exit(require('child_process').execSync('git log --merges --oneline').toString().trim() ? 1 : 0)"` }), { planPath: 'docs/plan/p.md', tasks: ['T1', 'T2'], merge: true });
  assert.equal(b.exitCode, 3);
  assert.equal(b.results[0].merge.status, 'verify-failed');
  assert.equal(b.results[0].mergeRetry.first, 'verify-failed', 'sent back once before the batch stopped');
  assert.ok(b.results[1].blocked);
  assert.match(formatBatch(b), /merge broke verify .*sent back to the task once/);
  assert.match(formatBatch(b), /verify FAILED on the merged code .*git reset --hard HEAD~1/);
});

test('batch --merge refuses a dirty checkout and dependency cycles; without --merge dependencies are still refused', async () => {
  clearCooldowns();
  const { dir } = repo(plan(task('T1', 'T2'), task('T2', 'T1')));
  await assert.rejects(runBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', all: true }), /depends on itself/);
  await assert.rejects(runBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', tasks: ['T1', 'T2'] }), /depends on T2 in the same batch/);
  fs.writeFileSync(path.join(dir, 'docs/plan/p.md'), plan(task('T1')) + '\nedited\n');
  await assert.rejects(runBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', all: true }), (e) => e instanceof UsageError && /clean checkout/.test(e.message));
});

test('batch --all skips tasks already marked status: done (a re-run picks up what is left)', async () => {
  const { planBatch } = await import('../src/batch.js');
  const done = task('T1').replace('- **role:** build', '- **role:** build\n- **status:** done');
  const { dir } = repo(plan(done, task('T2', 'T1')));
  const { items, warnings } = planBatch(cfgFor(dir), { planPath: 'docs/plan/p.md', all: true, merge: true });
  assert.deepEqual(items.map((t) => t.id), ['T2']);
  assert.ok(warnings.includes('T1: status done, skipped'));
});

test('balanced: a task with no cheap route free waits for the cheap one instead of spilling to a pricey one', async () => {
  const usageFile = path.join(process.env.SANCHALAK_HOME, 'usage.jsonl');
  const row = (provider, cost) => JSON.stringify({ ts: new Date().toISOString(), provider, ok: true, seconds: provider === 'm-a' ? 30 : 60, role: 'build', reason: 'ok', kind: 'agent', cost });
  fs.writeFileSync(usageFile, [1, 2, 3].flatMap(() => [row('m-a', 0.07), row('m-b', 0.25)]).join('\n') + '\n');
  try {
    const { dir } = repo(plan(task('T1'), task('T2')));
    const events = [];
    const b = await runBatch(cfgFor(dir, { maxParallelPerProvider: 1 }), { planPath: 'docs/plan/p.md', tasks: ['T1', 'T2'], concurrency: 2, onEvent: (e) => events.push(e) });
    assert.deepEqual(b.results.map((r) => r.summary?.winner), ['m-a', 'm-a'], 'both on the cheap route');
    assert.ok(events.some((e) => e.type === 'wait' && e.task === 'T2' && /waits for m-a/.test(e.reason)), 'T2 said it was waiting');
  } finally { fs.rmSync(usageFile, { force: true }); }
});
