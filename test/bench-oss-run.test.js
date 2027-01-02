import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkTasks, runTask } from '../bench/oss/run.mjs';
import { workspace } from '../bench/oss/lib.mjs';

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.email=fixture@example.test', '-c', 'user.name=fixture', ...args], { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed`);
  return result.stdout.trim();
}

function fixture(root) {
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'feature.js'), 'export const answer = () => 0;\n');
  fs.mkdirSync(path.join(repo, 'test'));
  fs.writeFileSync(path.join(repo, 'test/existing.test.js'), "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\ntest('old behavior', () => assert.equal(1, 1));\n");
  git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(repo, 'feature.js'), 'export const answer = () => 42;\n');
  fs.writeFileSync(path.join(repo, 'test/hidden.test.js'), "import assert from 'node:assert/strict';\nimport { answer } from '../feature.js';\nassert.equal(answer(), 42);\n");
  git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'merge');
  const merge = git(repo, 'rev-parse', 'HEAD');
  const task = { id: 'fixture-1', repo: 'fixture/repo', url: repo, base, merge, pr: 1, issue: null,
    title: 'Fix answer', text: 'Make answer equal 42', hidden: ['test/hidden.test.js'], install: 'true', test: 'node --test {files}' };
  return { repo, task };
}

test('check verifies base failure and merge pass using local fixture', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-check-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  const rows = await checkTasks([task], { workspace: (item, commit) => workspace(item, commit, path.join(root, 'cache')) });
  assert.deepEqual(rows, [{ task: task.id, basePass: false, mergePass: true, fair: true }]);
});

test('check --write stores fail-to-pass and pass-to-pass while preserving other task fields', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-write-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  const repo = task.url;
  fs.writeFileSync(path.join(repo, 'test/hidden.test.js'), "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\nconst fs = require('node:fs');\ntest('new feature', () => assert.match(fs.readFileSync('feature.js', 'utf8'), /42/));\n");
  git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'tap tests');
  task.merge = git(repo, 'rev-parse', 'HEAD');
  task.hidden = ['test/existing.test.js', 'test/hidden.test.js'];
  task.reporter = 'node-tap';
  task.test = 'node --test --test-reporter=tap {files}';
  task.excluded = [{ name: 'manual', reason: 'keep me' }];
  const folder = path.join(root, 'tasks'); fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, `${task.id}.json`), `${JSON.stringify(task, null, 2)}\n`);
  // Base doesn't contain the new test file, but does contain the old passing test.
  const rows = await checkTasks([task], {
    workspace: (item, commit) => workspace(item, commit, path.join(root, 'cache')),
    write: true, taskFolder: folder,
  });
  assert.deepEqual(rows[0].failToPass, ['new feature']);
  assert.deepEqual(rows[0].passToPass, ['old behavior']);
  assert.equal(rows[0].fair, true);
  const rawSaved = fs.readFileSync(path.join(folder, `${task.id}.json`), 'utf8');
  assert.ok(rawSaved.endsWith('\n'));
  const saved = JSON.parse(rawSaved);
  assert.equal(rawSaved, `${JSON.stringify(saved, null, 2)}\n`);
  assert.deepEqual(saved.failToPass, ['new feature']);
  assert.deepEqual(saved.passToPass, ['old behavior']);
  assert.deepEqual(saved.excluded, task.excluded);
  assert.equal(saved.reporter, 'node-tap');
});

test('A scores the Claude edit; no-op fails; both conditions share prompt and tool limits', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-a-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  const seen = [];
  const deps = {
    workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
    install: () => ({ ok: true, tail: '' }),
    claude: (dir, prompt, options) => {
      seen.push({ prompt, options });
      fs.writeFileSync(path.join(dir, 'feature.js'), 'export const answer = () => 42;\n');
      return { cost: 0.1, tokens: { input: 1, output: 2 }, seconds: 3, turns: 1, denied: [] };
    },
  };
  const a = await runTask({ task, condition: 'A', deps });
  const c = await runTask({ task, condition: 'C', deps: { ...deps, init: (dir) => { fs.writeFileSync(path.join(dir, '.sanchalak-init'), 'initialized'); return { status: 0 }; } } });
  assert.equal(a.pass, true);
  assert.equal(c.pass, true);
  assert.equal(seen[0].prompt, `${task.title}\n${task.text}\n\nMake the change and make sure the project's tests pass.`);
  assert.equal(seen[1].prompt.replace(/\n\nSanchalak is set up[\s\S]*$/, ''), seen[0].prompt);
  await runTask({ task, condition: 'C', delegate: true, deps: { ...deps, init: (dir) => { fs.writeFileSync(path.join(dir, '.sanchalak-init'), 'initialized'); return { status: 0 }; } } });
  assert.match(seen[2].prompt, /Delegate this task to a worker/);
  for (const { options } of seen) {
    assert.deepEqual(options.allowed, ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash']);
    assert.deepEqual(options.disallowed, ['WebSearch', 'WebFetch']);
  }
});

test('no-op Claude call fails hidden score', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-noop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  const result = await runTask({ task, condition: 'A', deps: {
    workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
    install: () => ({ ok: true }),
    claude: () => ({ cost: 0, tokens: {}, seconds: 0, turns: 0, denied: [] }),
  } });
  assert.equal(result.pass, false);
});

test('partial feature fix reports fail with f2p 1/2', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-partial-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  const result = await runTask({ task: { ...task, reporter: 'node-tap', failToPass: ['one', 'two'], passToPass: [] }, condition: 'A', deps: {
    workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
    install: () => ({ ok: true }),
    claude: (dir) => {
      fs.writeFileSync(path.join(dir, 'feature.js'), 'export const answer = () => 42;\n');
      return { cost: 0, tokens: {}, seconds: 0, turns: 0, denied: [] };
    },
    score: async () => ({ pass: true, tests: { one: 'passed', two: 'failed' }, timedOut: false }),
  } });
  assert.equal(result.pass, false);
  assert.equal(result.status, 'fail');
  assert.deepEqual(result.f2p, { passed: 1, total: 2 });
  assert.deepEqual(result.p2p, { passed: 0, total: 0 });
});

test('C initializes Sanchalak and includes delegation in prompt', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-c-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  let initCalls = 0;
  let prompt;
  const result = await runTask({ task, condition: 'C', deps: {
    workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
    install: () => ({ ok: true }),
    init: (dir) => { initCalls++; fs.writeFileSync(path.join(dir, '.sanchalak-init'), 'initialized'); return { status: 0 }; },
    claude: (_dir, value) => { prompt = value; return { cost: 0, tokens: {}, seconds: 0, turns: 0, denied: [] }; },
  } });
  assert.equal(initCalls, 1);
  assert.match(prompt, /Sanchalak is set up in this project\. Use it as its rules in CLAUDE\.md say/);
  assert.equal(result.condition, 'C');
});

test('testAll suite command gates final pass status', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-suite-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  const deps = {
    workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
    install: () => ({ ok: true, tail: '' }),
    claude: (dir) => {
      fs.writeFileSync(path.join(dir, 'feature.js'), 'export const answer = () => 42;\n');
      return { cost: 0.1, tokens: { input: 1, output: 1 }, seconds: 1, turns: 1, denied: [] };
    },
  };

  const passResult = await runTask({ task: { ...task, testAll: 'true' }, condition: 'A', deps });
  assert.equal(passResult.hiddenPass, true);
  assert.equal(passResult.suitePass, true);
  assert.equal(passResult.pass, true);
  assert.equal(passResult.status, 'pass');

  const failResult = await runTask({ task: { ...task, testAll: 'echo suite-failed && exit 1' }, condition: 'A', deps });
  assert.equal(failResult.hiddenPass, true);
  assert.equal(failResult.suitePass, false);
  assert.equal(failResult.pass, false);
  assert.equal(failResult.status, 'fail');
  assert.match(failResult.scoreTail, /suite-failed/);
});

test('C commits Sanchalak init with bench identity and records workerUsage', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-c-real-'));
  const prevHome = process.env.SANCHALAK_HOME;
  process.env.SANCHALAK_HOME = path.join(root, 'sanchalak-home');
  t.after(() => {
    if (prevHome === undefined) delete process.env.SANCHALAK_HOME;
    else process.env.SANCHALAK_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { task } = fixture(root);
  let commitMsg;
  let commitEmail;
  let hasClaudeCmds = false;
  const result = await runTask({ task, condition: 'C', deps: {
    workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
    install: () => ({ ok: true, tail: '' }),
    claude: (dir) => {
      commitMsg = git(dir, 'log', '-1', '--pretty=%s');
      commitEmail = git(dir, 'log', '-1', '--pretty=%ae');
      hasClaudeCmds = fs.existsSync(path.join(dir, '.claude', 'commands', 'sanchalak-plan.md'));
      fs.writeFileSync(path.join(dir, 'feature.js'), 'export const answer = () => 42;\n');
      return { cost: 0.2, tokens: { input: 3, output: 4 }, seconds: 2, turns: 2, denied: [] };
    },
  } });
  assert.equal(commitMsg, 'sanchalak');
  assert.equal(commitEmail, 'bench@sanchalak.local');
  assert.equal(hasClaudeCmds, true);
  assert.equal(result.pass, true);
  assert.deepEqual(result.workers, { runs: 0, tokens: 0, cost: 0, providers: {} });
});

test('install failure short-circuits before Claude and CLI handles check and usage errors', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-cli-'));
  try {
    const { task } = fixture(root);
    let claudeCalled = false;
    const failed = await runTask({ task, condition: 'A', deps: {
      workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
      install: () => ({ ok: false, tail: 'install boom' }),
      claude: () => { claudeCalled = true; return {}; },
    } });
    assert.equal(claudeCalled, false);
    assert.equal(failed.pass, false);
    assert.equal(failed.claude, null);
    assert.equal(failed.scoreTail, 'install boom');

    const bad = spawnSync(process.execPath, ['bench/oss/run.mjs', 'B'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);

    // an explicitly empty selection: without --tasks, check would clone and install the real benchmark tasks
    const checkEmpty = spawnSync(process.execPath, ['bench/oss/run.mjs', 'check', '--tasks', ','], { encoding: 'utf8' });
    assert.equal(checkEmpty.status, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a failed Claude call is an error to rerun, not a task fail', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-run-claude-fail-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { task } = fixture(root);
  const deps = {
    workspace: (item) => workspace(item, item.base, path.join(root, 'cache')),
    install: () => ({ ok: true, tail: '' }),
    claude: () => ({ ok: false, cost: 0, tokens: {}, seconds: 4, turns: 1, result: 'usage limit reached', denied: [] }),
  };
  await assert.rejects(runTask({ task, condition: 'A', deps }), /claude failed: usage limit reached/);
});
