// F1: a run shows its plan task's title, read from the plan file the run names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { listRuns, runDetail } = await import('../src/runs.js');

const PLAN = `# Plan: demo

## Tasks

### U2: Show task titles in the run list
- **role:** fix
- **files:** \`src/runs.js\`
- **acceptance:**
  - [ ] run rows show the task title

### U3: Another task
- **role:** docs
`;

const BASE = { role: 'fix', attempts: [{ provider: 'a', ok: true }], winner: 'a', status: '## RESULT: DONE', verify: { status: 'PASS' } };

function putRun(root, id, summary) {
  const dir = path.join(root, '.sanchalak', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ ...BASE, ...summary }));
}

test('listRuns gives each run its plan task title, and null when the plan or task is gone', () => {
  const { dir } = makeRepo({ files: { 'docs/plan/ui-fixes.md': PLAN, '.gitignore': '.sanchalak/\n' } });
  fs.mkdirSync(path.join(dir, 'docs', 'plan', 'broken.md')); // a directory: reading it throws
  putRun(dir, '20261206-1-fix-U2', { task: 'U2', plan: 'docs/plan/ui-fixes.md' });
  putRun(dir, '20261206-2-fix-U9', { task: 'U9', plan: 'docs/plan/ui-fixes.md' }); // task not in the plan
  putRun(dir, '20261206-3-fix-U2', { task: 'U2', plan: 'docs/plan/missing.md' }); // plan file is gone
  putRun(dir, '20261206-4-fix-U2', { task: 'U2', plan: 'docs/plan/broken.md' }); // plan cannot be read
  putRun(dir, '20261206-5-fix', { role: 'fix' }); // no task or plan

  const byId = Object.fromEntries(listRuns(dir).map((r) => [r.id, r]));
  assert.equal(byId['20261206-1-fix-U2'].title, 'Show task titles in the run list');
  assert.equal(byId['20261206-2-fix-U9'].title, null);
  assert.equal(byId['20261206-3-fix-U2'].title, null);
  assert.equal(byId['20261206-4-fix-U2'].title, null, 'an unreadable plan never throws');
  assert.equal(byId['20261206-5-fix'].title, null);
});

test('runDetail gives the run its title too, and never throws on a missing plan', () => {
  const { dir } = makeRepo({ files: { 'docs/plan/ui-fixes.md': PLAN, '.gitignore': '.sanchalak/\n' } });
  putRun(dir, '20261206-6-fix-U2', { task: 'U2', plan: 'docs/plan/ui-fixes.md' });
  putRun(dir, '20261206-7-fix-U2', { task: 'U2', plan: 'docs/plan/missing.md' });

  assert.equal(runDetail(dir, '20261206-6-fix-U2').title, 'Show task titles in the run list');
  assert.equal(runDetail(dir, '20261206-7-fix-U2').title, null);
});
