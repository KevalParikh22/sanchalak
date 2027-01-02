// 6b: the "do it yourself" hint for small tasks follows how this project's small tasks fared when handed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, isolateHome } from './helpers.js';

isolateHome();
const { selfHint, smallTaskRecord, checkPlan } = await import('../src/plancheck.js');

const SMALL = '### T1: fix rounding\n- **role:** fix\n- **files:** `src/a.js`\n- **acceptance:** rounds half up';
const BIG = '### T2: cart\n- **role:** build\n- **files:** `src/a.js`, `src/b.js`\n- **acceptance:** works';

test('the hint follows the record: default without data, gone when workers do well, firmer when they don\'t', () => {
  assert.match(selfHint(SMALL), /^small: one file/);
  assert.match(selfHint(SMALL, { accepted: 2, n: 4 }), /^small: one file/, 'under 5 tasks: not enough to go on');
  assert.equal(selfHint(SMALL, { accepted: 19, n: 20 }), null, 'workers get small tasks right: hand them out');
  assert.match(selfHint(SMALL, { accepted: 1, n: 10 }), /^small: only 1 of 10 small tasks .* Do it yourself\.$/);
  assert.match(selfHint(SMALL, { accepted: 5, n: 8 }), /^small: one file[\s\S]*\(5 of 8 small tasks/);
  assert.equal(selfHint(BIG, { accepted: 1, n: 10 }), null, 'only small tasks get the hint');
  const [row] = checkPlan(`# p\n\n${SMALL}\n`, { verifyCmd: 'npm test', record: { accepted: 1, n: 10 } });
  assert.match(row.hint, /Do it yourself/);
});

test('smallTaskRecord counts decided small build/fix tasks once each; a retried task is not accepted', () => {
  const { dir, git } = makeRepo({ branch: null });
  const merged = git('rev-parse', 'HEAD').trim();
  fs.mkdirSync(path.join(dir, 'docs', 'plan'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'plan', 'p.md'), `# p\n\n${SMALL}\n\n${BIG}\n\n${SMALL.replace('T1', 'T3')}\n`);
  const now = Date.now(), at = new Date(now - 3 * 86400_000);
  const stamp = at.toISOString().replace(/[-:T]/g, '').slice(0, 8);
  const put = (id, s) => {
    const d = path.join(dir, '.sanchalak', 'runs', `${stamp}-120000-${id}`);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'summary.json'), JSON.stringify({ role: 'fix', plan: 'docs/plan/p.md', winner: 'w', startedAt: at.toISOString(), ...s }));
  };
  put('t1', { task: 'T1', worktree: { id: 'T1', commit: merged } }); // small, accepted first pass
  put('t2', { task: 'T2', role: 'build', worktree: { id: 'T2', commit: merged } }); // not small: left out
  put('t3a', { task: 'T3', worktree: { id: 'T3', commit: 'f'.repeat(40) } }); // small, returned...
  put('t3b', { task: 'T3', worktree: { id: 'T3', commit: merged, continued: true } }); // ...then merged after a retry
  assert.deepEqual(smallTaskRecord(dir, { now }), { accepted: 1, n: 2 });
  assert.deepEqual(smallTaskRecord(path.join(dir, 'nowhere')), { accepted: 0, n: 0 });
});
