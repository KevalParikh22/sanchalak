import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  cleanEnv,
  install,
  listTasks,
  loadTask,
  parseTap,
  parseVitestJson,
  score,
  verdict,
  workerUsage,
  workspace,
} from '../bench/oss/lib.mjs';

test('report parsers and per-test verdicts', () => {
  assert.deepEqual(parseVitestJson(JSON.stringify({ testResults: [
    { name: '/work/a.test.js', assertionResults: [
      { fullName: 'suite works', status: 'passed' }, { fullName: 'suite breaks', status: 'failed' },
    ] },
    { name: '/work/sub/b.test.js', assertionResults: [{ fullName: 'pending case', status: 'skipped' }] },
  ] }), '/work'), {
    'a.test.js > suite works': 'passed', 'a.test.js > suite breaks': 'failed',
    'sub/b.test.js > pending case': 'skipped',
  });
  assert.deepEqual(parseTap('TAP version 13\nok 1 - old case\nnot ok 2 - new case\nok 3 - fix #42\nok 4 - skipped case # SKIP\n'), {
    'old case': 'passed', 'new case': 'failed', 'fix #42': 'passed', 'skipped case': 'passed',
  });
  assert.deepEqual(parseTap(''), {});
  const task = { failToPass: ['new'], passToPass: ['old'] };
  assert.deepEqual(verdict(task, { tests: { new: 'passed', old: 'passed' }, pass: true }), {
    status: 'pass', pass: true, f2p: { passed: 1, total: 1 }, p2p: { passed: 1, total: 1 },
  });
  assert.deepEqual(verdict(task, { tests: { new: 'failed', old: 'passed' }, pass: false }), {
    status: 'fail', pass: false, f2p: { passed: 0, total: 1 }, p2p: { passed: 1, total: 1 },
  });
  const excludedVerdict = verdict({ ...task, excluded: [{ name: 'new', reason: 'flaky' }] }, { tests: { new: 'failed', old: 'passed' }, pass: false });
  assert.equal(excludedVerdict.pass, true);
  assert.equal(excludedVerdict.status, 'pass');
  assert.deepEqual(excludedVerdict.f2p, { passed: 0, total: 0 });
  assert.equal(verdict(task, { tests: { new: 'passed', old: 'failed' }, pass: false }).pass, false);
  assert.equal(verdict(task, { tests: { old: 'passed' }, pass: false }).pass, false);
  const timeoutVerdict = verdict(task, { timedOut: true, tests: {}, pass: false });
  assert.equal(timeoutVerdict.status, 'timeout');
  assert.equal(timeoutVerdict.pass, false);
  assert.equal(verdict({ id: 'no-f2p' }, { pass: true, tests: null, timedOut: false }).pass, true);
  assert.equal(verdict({ id: 'no-f2p' }, { pass: false, tests: null, timedOut: false }).status, 'fail');
});

test('score supports vitest reporter temp file cleanup and node-tap per-test results', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-reporters-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cache = path.join(root, 'cache');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'emit-vitest.mjs'), [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    "const outArg = process.argv.find((a) => a.startsWith('--outputFile='));",
    "const outFile = outArg.slice('--outputFile='.length);",
    "fs.writeFileSync(path.join(process.cwd(), 'report-path.txt'), outFile);",
    "fs.writeFileSync(outFile, JSON.stringify({ testResults: [{ name: path.join(process.cwd(), 'test/a.test.js'), assertionResults: [{ fullName: 'works', status: 'passed' }] }] }));",
  ].join('\n'));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  fs.mkdirSync(path.join(repo, 'test'));
  fs.writeFileSync(path.join(repo, 'test/a.test.js'), "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\ntest('tap works', () => assert.equal(1, 1));\n");
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'merge');
  const merge = git(repo, 'rev-parse', 'HEAD');

  const work = workspace({ id: 'r', repo: 'fixture/rep', url: repo, base, merge }, base, cache);
  t.after(() => work.remove());

  const vitestScore = score(work.dir, {
    id: 'v', merge, hidden: ['test/a.test.js'], reporter: 'vitest',
    test: 'node emit-vitest.mjs {files}',
  }, work.cache);
  const reportPath = fs.readFileSync(path.join(work.dir, 'report-path.txt'), 'utf8');
  assert.equal(reportPath.startsWith(work.dir), false);
  assert.equal(fs.existsSync(reportPath), false);
  assert.deepEqual(vitestScore.tests, { 'test/a.test.js > works': 'passed' });
  assert.equal(vitestScore.timedOut, false);

  const tapScore = score(work.dir, {
    id: 't', merge, hidden: ['test/a.test.js'], reporter: 'node-tap',
    test: 'node --test --test-reporter=tap {files}',
  }, work.cache);
  assert.deepEqual(tapScore.tests, { 'tap works': 'passed' });
  assert.equal(tapScore.timedOut, false);

  const plainScore = score(work.dir, {
    id: 'p', merge, hidden: ['test/a.test.js'],
    test: 'node --test {files}',
  }, work.cache);
  assert.equal(plainScore.tests, null);
  assert.equal(plainScore.timedOut, false);
});

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.email=fixture@example.test', '-c', 'user.name=fixture', ...args], {
    cwd, encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed`);
  return result.stdout.trim();
}

function makeFixtureRepo(root, name = 'repo') {
  const repo = path.join(root, name);
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'feature.js'), 'export const answer = () => 0;\n');
  fs.mkdirSync(path.join(repo, 'test'));
  fs.writeFileSync(path.join(repo, 'test/existing.test.js'), "import assert from 'node:assert/strict';\nassert.equal(1, 1);\n");
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(repo, 'feature.js'), 'export const answer = () => 42;\n');
  fs.writeFileSync(path.join(repo, 'test/hidden.test.js'), "import assert from 'node:assert/strict';\nimport { answer } from '../feature.js';\nassert.equal(answer(), 42);\n");
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'merge');
  const merge = git(repo, 'rev-parse', 'HEAD');
  return { repo, base, merge };
}

test('OSS task loading, workspaces, and hidden-test scoring', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { repo, base, merge } = makeFixtureRepo(root);
  const tasks = path.join(root, 'tasks');
  fs.mkdirSync(tasks);
  const task = {
    id: 'fixture-1', repo: 'fixture/repo', url: repo, base, merge, pr: 1, issue: null,
    title: 'fixture', text: 'Implement answer', hidden: ['test/hidden.test.js'],
    install: 'true', test: 'node --test {files}',
  };
  fs.writeFileSync(path.join(tasks, 'fixture-1.json'), JSON.stringify(task));

  const invalid = { ...task };
  delete invalid.title;
  fs.writeFileSync(path.join(tasks, 'missing.json'), JSON.stringify(invalid));
  assert.throws(() => loadTask('missing', tasks), /missing field title/);
  const loaded = loadTask('fixture-1', tasks);
  const work = workspace(loaded, base);
  t.after(() => work.remove());
  assert.equal(git(work.dir, 'rev-parse', 'HEAD^{tree}'), git(work.cache, 'rev-parse', `${base}^{tree}`));
  assert.equal(fs.existsSync(path.join(work.dir, 'test/hidden.test.js')), false);
  // nothing in the workspace leads to the fix: one commit, one branch, no remote, merge commit absent
  assert.equal(git(work.dir, 'rev-list', '--all', '--count'), '1');
  assert.equal(git(work.dir, 'remote'), '');
  assert.equal(git(work.dir, 'for-each-ref', '--format=%(refname)').split('\n').length, 1);
  assert.equal(spawnSync('git', ['cat-file', '-e', `${merge}^{commit}`], { cwd: work.dir }).status === 0, false);

  assert.equal(score(work.dir, loaded, work.cache).pass, false);
  assert.equal(fs.existsSync(path.join(work.dir, 'test/hidden.test.js')), false);

  fs.writeFileSync(path.join(work.dir, 'feature.js'), 'export const answer = () => 42;\n');
  assert.equal(score(work.dir, loaded, work.cache).pass, true);
  assert.equal(fs.existsSync(path.join(work.dir, 'test/hidden.test.js')), false);

  const mergeWork = workspace(loaded, merge);
  t.after(() => mergeWork.remove());
  assert.equal(score(mergeWork.dir, loaded, mergeWork.cache).pass, true);
  assert.equal(fs.existsSync(path.join(mergeWork.dir, 'test/hidden.test.js')), true);

  work.remove();
  mergeWork.remove();
  assert.equal(fs.existsSync(work.dir), false);
  assert.equal(fs.existsSync(mergeWork.dir), false);
});

test('loadTask validates schema fields and listTasks sorts ids', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-validate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tasks = path.join(root, 'tasks');
  fs.mkdirSync(tasks);

  assert.deepEqual(listTasks(path.join(root, 'nope')), []);

  const valid = {
    id: 'task-b', repo: 'owner/repo', url: 'https://example.test/repo.git',
    base: '0123456789abcdef', merge: 'fedcba9876543210', pr: 42,
    issue: 'https://example.test/issues/1', title: 't', text: 'desc',
    hidden: ['test/a.test.js'], install: 'true', test: 'node --test {files}',
  };
  fs.writeFileSync(path.join(tasks, 'task-b.json'), JSON.stringify(valid));
  fs.writeFileSync(path.join(tasks, 'task-a.json'), JSON.stringify({ ...valid, id: 'task-a', issue: null }));
  fs.writeFileSync(path.join(tasks, 'notes.txt'), 'ignore');
  assert.deepEqual(listTasks(tasks), ['task-a', 'task-b']);
  assert.equal(loadTask('task-b', tasks).pr, 42);

  const cases = [
    ['non-object', null, /invalid task JSON/],
    ['bad-base', { ...valid, base: 'not-hex' }, /invalid field base/],
    ['short-base', { ...valid, base: 'abc' }, /invalid field base/],
    ['num-merge', { ...valid, merge: 1234567 }, /invalid field merge/],
    ['empty-hidden', { ...valid, hidden: [] }, /invalid field hidden/],
    ['blank-hidden', { ...valid, hidden: [''] }, /invalid field hidden/],
    ['no-files-placeholder', { ...valid, test: 'node --test' }, /invalid field test/],
    ['bad-pr', { ...valid, pr: 0 }, /invalid field pr/],
    ['bad-issue', { ...valid, issue: 123 }, /invalid field issue/],
    ['empty-title', { ...valid, title: '  ' }, /invalid field title/],
  ];
  for (const [name, payload, pattern] of cases) {
    fs.writeFileSync(path.join(tasks, `${name}.json`), JSON.stringify(payload));
    assert.throws(() => loadTask(name, tasks), pattern, name);
  }
});

test('workspace recovers from stale cache url and fetches new commits', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-cache-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cache = path.join(root, 'cache');
  const first = makeFixtureRepo(root, 'repo-one');
  const task1 = {
    id: 't1', repo: 'fixture/stale', url: first.repo, base: first.base, merge: first.merge,
    pr: 1, issue: null, title: 't', text: 'd', hidden: ['test/hidden.test.js'],
    install: 'true', test: 'node --test {files}',
  };
  const w1 = workspace(task1, first.base, cache);
  w1.remove();

  // Delete original repo and create a new repo at a different path with the same task.repo
  fs.rmSync(first.repo, { recursive: true, force: true });
  const second = makeFixtureRepo(root, 'repo-two');
  const task2 = { ...task1, url: second.repo, base: second.base, merge: second.merge };
  const w2 = workspace(task2, second.base, cache);
  t.after(() => w2.remove());
  assert.equal(git(w2.dir, 'rev-parse', 'HEAD^{tree}'), git(w2.cache, 'rev-parse', `${second.base}^{tree}`));

  // Add a third commit after initial clone and verify workspace fetches it
  fs.writeFileSync(path.join(second.repo, 'feature.js'), 'export const answer = () => 99;\n');
  git(second.repo, 'add', '-A');
  git(second.repo, 'commit', '-qm', 'third');
  const third = git(second.repo, 'rev-parse', 'HEAD');
  const w3 = workspace(task2, third, cache);
  t.after(() => w3.remove());
  assert.equal(git(w3.dir, 'rev-parse', 'HEAD^{tree}'), git(w3.cache, 'rev-parse', `${third}^{tree}`));
});

test('install, score file restoration, quoting, tail truncation, and workerUsage', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-misc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cache = path.join(root, 'cache');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(repo, 'test'));
  fs.writeFileSync(path.join(repo, 'test/existing.test.js'), "import assert from 'node:assert/strict';\nassert.equal(1, 1);\n");
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');

  // Modify existing test AND add a test file with a space in its name; emit 70 lines to test tail truncation
  fs.writeFileSync(path.join(repo, 'test/existing.test.js'), "import assert from 'node:assert/strict';\nfor (let i = 1; i <= 70; i++) console.log('line-' + i);\nassert.equal(2, 2);\n");
  fs.writeFileSync(path.join(repo, 'test/with space.test.js'), "import assert from 'node:assert/strict';\nassert.equal(3, 3);\n");
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'merge');
  const merge = git(repo, 'rev-parse', 'HEAD');

  const task = {
    id: 'restore', repo: 'fixture/restore', url: repo, base, merge, pr: 2, issue: null,
    title: 'restore', text: 'restore', hidden: ['test/existing.test.js', 'test/with space.test.js'],
    install: 'echo installed', test: 'node --test {files}',
  };
  const work = workspace(task, base, cache);
  t.after(() => work.remove());

  const okInstall = install(work.dir, task);
  assert.equal(okInstall.ok, true);
  assert.match(okInstall.tail, /installed/);
  assert.equal(install(work.dir, { ...task, install: 'exit 3' }).ok, false);

  const res = score(work.dir, task, work.cache);
  assert.equal(res.pass, true);
  assert.equal(res.code, 0);
  assert.ok(res.tail.split('\n').length <= 60);
  assert.equal(fs.existsSync(path.join(work.dir, 'test/with space.test.js')), false);
  assert.equal(
    fs.readFileSync(path.join(work.dir, 'test/existing.test.js'), 'utf8'),
    "import assert from 'node:assert/strict';\nassert.equal(1, 1);\n",
  );

  // cleanEnv removes NODE_TEST_CONTEXT
  const prevContext = process.env.NODE_TEST_CONTEXT;
  process.env.NODE_TEST_CONTEXT = '1';
  try {
    assert.equal('NODE_TEST_CONTEXT' in cleanEnv(), false);
  } finally {
    if (prevContext === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = prevContext;
  }

  // workerUsage reads .sanchalak/runs/*/summary.json
  assert.deepEqual(workerUsage(work.dir), { runs: 0, tokens: 0, cost: 0, providers: {} });
  const run1 = path.join(work.dir, '.sanchalak', 'runs', 'r1');
  const run2 = path.join(work.dir, '.sanchalak', 'runs', 'r2');
  fs.mkdirSync(run1, { recursive: true });
  fs.mkdirSync(run2, { recursive: true });
  fs.writeFileSync(path.join(run1, 'summary.json'), JSON.stringify({
    attempts: [
      { provider: 'codex-cli', tokens: { input: 10, output: 5 }, cost: 0.1 },
      { provider: 'gemini-cli', tokens: { input: 2, output: 3 }, cost: 0.05, skipped: true },
    ],
  }));
  fs.writeFileSync(path.join(run2, 'summary.json'), '{not-json');
  const usage = workerUsage(work.dir);
  assert.equal(usage.runs, 1);
  assert.equal(usage.tokens, 20);
  assert.ok(Math.abs(usage.cost - 0.15) < 1e-9);
  assert.deepEqual(usage.providers, { 'codex-cli': 1 });
  // no reported cost: Codex tokens at list prices, cached input at the cached rate
  fs.writeFileSync(path.join(run2, 'summary.json'), JSON.stringify({ attempts: [{ provider: 'codex-cli', tokens: { input: 1_000_000, cacheRead: 800_000, output: 10_000 } }] }));
  assert.ok(Math.abs(workerUsage(work.dir).cost - 0.6) < 1e-9);
  // the independent review counts too, priced at the reviewer's list price
  fs.writeFileSync(path.join(run2, 'summary.json'), JSON.stringify({ attempts: [], review: { reviewer: 'antigravity-cli', tokens: { input: 1_000_000, output: 100_000 } } }));
  const withReview = workerUsage(work.dir);
  assert.equal(withReview.reviews, 1);
  assert.equal(withReview.tokens, 20 + 1_100_000);
  assert.ok(Math.abs(withReview.cost - (0.15 + 1.25 + 1)) < 1e-9);
});

test('vitest paths match when the workspace path is a symlink (macOS /var → /private/var)', { skip: process.platform === 'win32' }, () => {
  // vitest reports resolved paths, and on macOS os.tmpdir() is itself under a symlink
  const real = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-real-')));
  const link = `${real}-link`;
  fs.symlinkSync(real, link);
  try {
    const report = JSON.stringify({ testResults: [{ name: path.join(real, 'test/a.test.js'), assertionResults: [{ fullName: 'works', status: 'passed' }] }] });
    assert.deepEqual(parseVitestJson(report, link), { 'test/a.test.js > works': 'passed' });
  } finally { fs.rmSync(link, { force: true }); fs.rmSync(real, { recursive: true, force: true }); }
});

test('OSS W mode: the fix files a plan would name (no tests, docs or the hidden file)', async (t) => {
  const { fixFiles } = await import('../bench/oss/run.mjs');
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'oss-w-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: repo, encoding: 'utf8' });
  g('init', '-q');
  fs.writeFileSync(path.join(repo, 'a.ts'), '1');
  g('add', '-A'); g('commit', '-qm', 'base');
  const base = g('rev-parse', 'HEAD').stdout.trim();
  for (const f of ['src/x.ts', 'src/tests/y.test.ts', 'src/z.spec.ts', 'README.md', '.changeset/c.md', 'h.test.ts']) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), '2');
  }
  fs.writeFileSync(path.join(repo, 'a.ts'), '2');
  g('add', '-A'); g('commit', '-qm', 'fix');
  const merge = g('rev-parse', 'HEAD').stdout.trim();
  assert.deepEqual(fixFiles({ base, merge, hidden: ['h.test.ts'] }, repo).sort(), ['a.ts', 'src/x.ts']);
});
