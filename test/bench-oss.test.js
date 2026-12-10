import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadTask, score, workspace } from '../bench/oss/lib.mjs';

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.email=fixture@example.test', '-c', 'user.name=fixture', ...args], {
    cwd, encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed`);
  return result.stdout.trim();
}

test('OSS task loading, workspaces, and hidden-test scoring', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-oss-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const tasks = path.join(root, 'tasks');
  fs.mkdirSync(repo);
  fs.mkdirSync(tasks);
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
  assert.equal(git(work.dir, 'rev-parse', 'HEAD'), base);
  assert.equal(fs.existsSync(path.join(work.dir, 'test/hidden.test.js')), false);

  assert.equal(score(work.dir, loaded).pass, false);
  assert.equal(fs.existsSync(path.join(work.dir, 'test/hidden.test.js')), false);
  const mergeWork = workspace(loaded, merge);
  t.after(() => mergeWork.remove());
  assert.equal(score(mergeWork.dir, loaded).pass, true);
  assert.equal(fs.existsSync(path.join(mergeWork.dir, 'test/hidden.test.js')), false);
});
