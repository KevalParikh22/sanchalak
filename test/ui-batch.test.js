import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolateHome, makeRepo, uiScripts, uiScript } from './helpers.js';

isolateHome();
const { createUiServer } = await import('../src/ui/server.js');
const { listRuns } = await import('../src/runs.js');

const planText = `# Demo\n\n### T1: first task\n- **role:** build\n- **status:** todo\n- **depends on:** none\n- **files:** \`src/first.js\`\n- **acceptance:** first task returns its value\n\n### T2: second task\n- **role:** docs\n- **status:** done\n- **depends on:** T1\n- **files:** \`README.md\`\n- **acceptance:** README describes the first task\n`;

test('batch UI lists plans and safely validates and starts a batch', async () => {
  const { dir, git } = makeRepo({ files: { 'docs/plan/demo.md': planText, 'docs/plan/_TEMPLATE.md': '### X1: template' } });
  fs.mkdirSync(path.join(dir, '.sanchalak'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.sanchalak', 'config.json'), JSON.stringify({
    providers: {
      'codex-cli': { enabled: true },
      'claude-cli': { enabled: false },
    },
  }));
  const spawned = [];
  const ui = createUiServer({ cwd: dir, token: 'tok', spawnFn: (...args) => { spawned.push(args); return { unref() {} }; } });
  const port = await ui.listen(0);
  const call = (method, route, body) => fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json', 'x-sanchalak-token': 'tok' }, body: body === undefined ? undefined : JSON.stringify(body) });
  try {
    const listing = await (await call('GET', '/api/plans')).json();
    assert.equal(listing.plans.length, 1);
    assert.equal(listing.plans[0].plan, 'docs/plan/demo.md');
    assert.deepEqual(listing.plans[0].tasks.map(({ id, title, role, status, dependsOn }) => ({ id, title, role, status, dependsOn })), [
      { id: 'T1', title: 'first task', role: 'build', status: 'todo', dependsOn: 'none' },
      { id: 'T2', title: 'second task', role: 'docs', status: 'done', dependsOn: 'T1' },
    ]);
    for (const body of [
      null,
      [],
      { plan: 'docs/plan/no.md', tasks: ['T1'] },
      { plan: 'docs/plan/_TEMPLATE.md', tasks: ['X1'] },
      { plan: 'docs/plan/demo.md', tasks: [] },
      { plan: 'docs/plan/demo.md', tasks: 'T1' },
      { plan: 'docs/plan/demo.md', tasks: ['T9'] },
      { plan: '../outside.md', tasks: ['T1'] },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: 0 },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: 5 },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: 9 },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: 1.5 },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: '2' },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], provider: 'unknown-provider' },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], provider: 'claude-cli' },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], provider: 123 },
      { plan: 'docs/plan/demo.md', tasks: ['../src/first.js'] },
    ]) assert.equal((await call('POST', '/api/batch', body)).status, 400, JSON.stringify(body));

    const cliPath = fileURLToPath(new URL('../bin/sanchalak.js', import.meta.url));
    const started = await call('POST', '/api/batch', { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: 3 });
    assert.equal(started.status, 200);
    assert.deepEqual(await started.json(), { started: true });
    assert.equal(spawned[0][0], process.execPath);
    assert.deepEqual(spawned[0][1], [
      cliPath,
      'batch', '--plan', 'docs/plan/demo.md', '--tasks', 'T1', '--concurrency', '3',
    ]);
    assert.equal(spawned[0][2].detached, true);

    const withProv = await call('POST', '/api/batch', { plan: 'docs/plan/demo.md', tasks: ['T1', 'T2', 'T1'], provider: 'codex-cli' });
    assert.equal(withProv.status, 200);
    assert.deepEqual(spawned[1][1], [
      cliPath,
      'batch', '--plan', 'docs/plan/demo.md', '--tasks', 'T1,T2', '--provider', 'codex-cli', '--concurrency', '2',
    ]);

    fs.writeFileSync(path.join(dir, 'tracked'), 'dirty');
    git('add', 'tracked'); git('commit', '-qm', 'tracked');
    fs.writeFileSync(path.join(dir, 'tracked'), 'dirty again');
    const refused = await call('POST', '/api/batch', { plan: 'docs/plan/demo.md', tasks: ['T1'] });
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error, /--merge needs a clean checkout/);
    assert.equal(spawned.length, 2);
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('runs list and /api/runs mark only worktree commits merged into the current branch', async () => {
  const { dir, git } = makeRepo();
  const mergedCommit = git('rev-parse', 'HEAD').trim();
  git('switch', '-qc', 'side');
  fs.writeFileSync(path.join(dir, 'side.txt'), 'side');
  git('add', 'side.txt'); git('commit', '-qm', 'side commit');
  const unmergedCommit = git('rev-parse', 'HEAD').trim();
  git('switch', '-q', 'feat/x');

  const mkRun = (id, worktree) => {
    const runDir = path.join(dir, '.sanchalak', 'runs', id);
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify({
      role: 'build', task: 'T1', plan: 'docs/plan/demo.md', startedAt: '2026-12-06T00:00:00Z', outcome: 'verify-failed', attempts: [], worktree,
    }));
  };
  mkRun('20261206-3-build-T1', { branch: 'sanchalak/T1', commit: mergedCommit });
  mkRun('20261206-2-build-T2', { branch: 'sanchalak/T2', commit: unmergedCommit });
  mkRun('20261206-1-build-T3', null);

  const runs = listRuns(dir);
  assert.equal(runs[0].merged, true);
  assert.equal(runs[1].merged, false);
  assert.equal(runs[2].merged, false);

  const ui = createUiServer({ cwd: dir, token: 'tok' });
  const port = await ui.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/runs`, { headers: { 'x-sanchalak-token': 'tok' } });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.runs[0].merged, true);
    assert.equal(data.runs[1].merged, false);
    assert.equal(data.runs[2].merged, false);
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('Batches UI renders the task picker, controls, progress bars, and single tile actions', () => {
  const js = uiScript();
  assert.match(js, /Plan file/);
  assert.match(js, /id="batch-plan"/);
  assert.match(js, /id="batch-provider"/);
  assert.match(js, /id="batch-concurrency"/);
  assert.match(js, /id="batch-start"/);
  assert.match(js, /Role order \(recommended\)/);
  assert.match(js, /data-bstep/);
  assert.match(js, /dsSegBar\(p\.parts\)/);
  assert.match(js, /data-btask="\$\{esc\(t\.id\)\}"/);
  assert.match(js, /after \$\{esc\(t\.dependsOn\)\}/);
  assert.match(js, /<button type="button" class="btn small ghost" id="batch-help">What do the results mean\?<\/button>/);
  for (const label of ['done:', 'partial:', 'verify failed:', 'to check:', 'merged:']) {
    assert.ok(js.includes(label), `legend includes ${label}`);
  }
  assert.match(js, /if \(r\.merged\) return '<span class="batches-merged">✓ merged<\/span>';/);
  assert.match(js, /Retry with note/);
  assert.match(fs.readFileSync(new URL('../src/ui/pages/batches.css', import.meta.url), 'utf8'), /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
});
