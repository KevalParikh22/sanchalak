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
  git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(repo, 'feature.js'), 'export const answer = () => 42;\n');
  fs.mkdirSync(path.join(repo, 'test'));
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
  assert.equal(seen[1].prompt.replace(/\n\nPlan this task[\s\S]*$/, ''), seen[0].prompt);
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
  assert.match(prompt, /delegate the coding with Sanchalak \/sanchalak-plan, then \/sanchalak-build/);
  assert.equal(result.condition, 'C');
});
