import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { createUiServer } = await import('../src/ui/server.js');
const { listRuns } = await import('../src/runs.js');

const planText = `# Demo\n\n### T1: first task\n- **role:** build\n- **status:** todo\n- **depends on:** none\n- **files:** \`src/first.js\`\n- **acceptance:** first task returns its value\n\n### T2: second task\n- **role:** docs\n- **status:** done\n- **depends on:** T1\n- **files:** \`README.md\`\n- **acceptance:** README describes the first task\n`;

test('batch UI lists plans and safely validates and starts a batch', async () => {
  const { dir, git } = makeRepo({ files: { 'docs/plan/demo.md': planText, 'docs/plan/_TEMPLATE.md': '### X1: template' } });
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
      { plan: 'docs/plan/no.md', tasks: ['T1'] },
      { plan: 'docs/plan/demo.md', tasks: ['T9'] },
      { plan: '../outside.md', tasks: ['T1'] },
      { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: 9 },
      { plan: 'docs/plan/demo.md', tasks: ['../src/first.js'] },
    ]) assert.equal((await call('POST', '/api/batch', body)).status, 400);
    const started = await call('POST', '/api/batch', { plan: 'docs/plan/demo.md', tasks: ['T1'], concurrency: 3 });
    assert.equal(started.status, 200);
    assert.deepEqual(await started.json(), { started: true });
    assert.deepEqual(spawned[0][1].slice(1), [
      new URL('../bin/sanchalak.js', import.meta.url).pathname,
      'batch', '--plan', 'docs/plan/demo.md', '--tasks', 'T1', '--concurrency', '3',
    ]);
    fs.writeFileSync(path.join(dir, 'tracked'), 'dirty');
    git('add', 'tracked'); git('commit', '-qm', 'tracked');
    fs.writeFileSync(path.join(dir, 'tracked'), 'dirty again');
    const refused = await call('POST', '/api/batch', { plan: 'docs/plan/demo.md', tasks: ['T1'] });
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error, /--merge needs a clean checkout/);
    assert.equal(spawned.length, 1);
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('runs list marks a worktree commit merged into the current branch', () => {
  const { dir, git } = makeRepo();
  const commit = git('rev-parse', 'HEAD').trim();
  const runDir = path.join(dir, '.sanchalak', 'runs', '20261206-1-build-T1');
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify({
    role: 'build', task: 'T1', plan: 'docs/plan/demo.md', startedAt: '2026-12-06T00:00:00Z', outcome: 'done', attempts: [], worktree: { commit },
  }));
  assert.equal(listRuns(dir)[0].merged, true);
});
