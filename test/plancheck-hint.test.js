import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { selfHint, checkPlan, formatPlanCheck } = await import('../src/plancheck.js');
const HINT = 'small: one file and a short task. If you have already found the fix, make it yourself; a worker costs you extra turns to plan, wait for and review.';
const task = (fields = '') => `### T1: tiny fix\n${fields}\n`;

test('self hint is limited to short build/fix tasks with at most one source file and short eta', () => {
  assert.equal(selfHint(task('- **files:** `src/a.js`')), HINT);
  assert.equal(selfHint(task('- **files:** `src/a.js`, `src/b.js`')), null);
  assert.equal(selfHint(task(`- **files:** \`src/a.js\`\n${'x'.repeat(700)}`)), null);
  assert.equal(selfHint(task('- **files:** `src/a.js`\n- **eta:** `1h`')), null);
  assert.equal(selfHint(task('- **role:** docs\n- **files:** `src/a.js`')), null);
  assert.equal(selfHint(task('- **files:** `src/a.js`, `test/a.test.js`')), HINT);
});

test('plan check row and formatter show the hint for a ready tiny task', () => {
  const plan = task('- **files:** `src/a.js`\n- **acceptance:** change the label shown\n- **verify:** `npm test`');
  const rows = checkPlan(plan);
  assert.equal(rows[0].hint, HINT);
  assert.ok(formatPlanCheck('p.md', rows).includes(`    → ${HINT}`));
});

test('route with plan task prints hint and includes it in JSON', () => {
  const plan = task('- **files:** `src/a.js`');
  const { dir } = makeRepo({ files: { 'docs/plan/p.md': plan } });
  const bin = path.resolve('bin/sanchalak.js');
  const run = (args) => execFileSync('node', [bin, 'route', ...args], { cwd: dir, encoding: 'utf8', env: process.env });
  assert.match(run(['--plan', 'docs/plan/p.md', '--task', 'T1']), /→ small: one file and a short task/);
  assert.equal(JSON.parse(run(['--plan', 'docs/plan/p.md', '--task', 'T1', '--json'])).hint, HINT);
});
