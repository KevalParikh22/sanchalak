import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { costAtList } from '../../src/ledger.js';
import { workerListPrice } from '../../src/prices.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TASKS = path.join(ROOT, 'bench', 'oss', 'tasks');
const CACHE = path.join(ROOT, 'bench', 'local', 'oss-cache');
const TIMEOUT = 10 * 60_000;

export const sh = (cmd, args, cwd, extra = {}) => spawnSync(cmd, args, {
  cwd, encoding: 'utf8', maxBuffer: 64 << 20, ...extra,
});
export const git = (cwd, ...args) => sh('git', [
  '-c', 'user.email=bench@sanchalak.local', '-c', 'user.name=bench', ...args,
], cwd);
export const cleanEnv = () => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
};

function checked(result, command) {
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${String(result.stderr || result.stdout).trim()}`);
  return result;
}

export function loadTask(id, folder = TASKS) {
  let task;
  try {
    task = JSON.parse(fs.readFileSync(path.join(folder, `${id}.json`), 'utf8'));
  } catch (error) {
    throw new Error(`task ${id}: ${error.message}`);
  }
  if (!task || typeof task !== 'object' || Array.isArray(task)) throw new Error(`task ${id}: invalid task JSON`);
  const required = ['id', 'repo', 'url', 'base', 'merge', 'pr', 'issue', 'title', 'text', 'hidden', 'install', 'test'];
  for (const field of required) {
    if (!(field in task)) throw new Error(`task ${id}: missing field ${field}`);
  }
  for (const field of ['id', 'repo', 'url', 'title', 'text', 'install', 'test']) {
    if (typeof task[field] !== 'string' || !task[field].trim()) throw new Error(`task ${id}: invalid field ${field}`);
  }
  if (typeof task.base !== 'string' || !/^[a-f\d]{7,64}$/i.test(task.base)) throw new Error(`task ${id}: invalid field base`);
  if (typeof task.merge !== 'string' || !/^[a-f\d]{7,64}$/i.test(task.merge)) throw new Error(`task ${id}: invalid field merge`);
  if (!Number.isInteger(task.pr) || task.pr <= 0) throw new Error(`task ${id}: invalid field pr`);
  if (task.issue !== null && (typeof task.issue !== 'string' || !task.issue.trim())) throw new Error(`task ${id}: invalid field issue`);
  if (!Array.isArray(task.hidden) || task.hidden.length === 0 || task.hidden.some((file) => typeof file !== 'string' || !file.trim())) {
    throw new Error(`task ${id}: invalid field hidden`);
  }
  if (!task.test.includes('{files}')) throw new Error(`task ${id}: invalid field test (must contain {files})`);
  if (task.reporter !== undefined && !['vitest', 'node-tap'].includes(task.reporter)) throw new Error(`task ${id}: invalid field reporter`);
  return task;
}

export function listTasks(folder = TASKS) {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort();
}

export function workspace(task, commit, cacheRoot = CACHE) {
  fs.mkdirSync(cacheRoot, { recursive: true });
  const cache = path.join(cacheRoot, task.repo.replaceAll('/', '__'));
  if (!path.resolve(cache).startsWith(`${path.resolve(cacheRoot)}${path.sep}`)) {
    throw new Error(`invalid repo: ${task.repo}`);
  }
  if (fs.existsSync(cache)) {
    const origin = git(cache, 'remote', 'get-url', 'origin');
    if (origin.status !== 0 || origin.stdout.trim() !== task.url) {
      fs.rmSync(cache, { recursive: true, force: true });
    }
  }
  if (!fs.existsSync(cache)) checked(sh('git', ['clone', '--filter=blob:none', task.url, cache], ROOT), 'git clone');
  if (git(cache, 'cat-file', '-e', `${commit}^{commit}`).status !== 0) {
    if (git(cache, 'fetch', 'origin', commit).status !== 0) {
      checked(git(cache, 'fetch', 'origin'), 'git fetch');
    }
  }
  // on the real disk, not os.tmpdir(): /tmp can be a small RAM disk, and each workspace installs a project's dependencies
  const workRoot = path.join(cacheRoot, '..', 'oss-work');
  fs.mkdirSync(workRoot, { recursive: true });
  const dir = fs.mkdtempSync(path.join(workRoot, 'run-'));
  try {
    checked(git(cache, 'worktree', 'add', '--detach', dir, commit), 'git worktree add');
    // Cut the workspace loose from the cache: a worktree shares the cache's branches and later history,
    // where a run can find the real fix or an earlier run's answer. Keep only this commit's files.
    fs.rmSync(path.join(dir, '.git'), { force: true });
    git(cache, 'worktree', 'prune');
    checked(git(dir, 'init', '-q'), 'git init');
    checked(git(dir, 'add', '-A'), 'git add');
    checked(git(dir, 'commit', '-q', '--no-verify', '-m', `base ${commit.slice(0, 12)}`), 'git commit');
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    git(cache, 'worktree', 'prune');
    throw error;
  }
  return {
    dir,
    cache,
    remove() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function tail(output) {
  return String(output || '').trimEnd().split(/\r?\n/).slice(-60).join('\n');
}

function runCommand(command, dir) {
  const started = Date.now();
  const result = sh('bash', ['-lc', command], dir, { env: cleanEnv(), timeout: TIMEOUT });
  const errorMsg = result.error ? `\n${result.error.message}` : '';
  return {
    result,
    seconds: Math.round((Date.now() - started) / 1000),
    tail: tail(`${result.stdout || ''}${result.stderr || ''}${errorMsg}`),
  };
}

export function parseVitestJson(text, dir) {
  const report = JSON.parse(text);
  const tests = {};
  // vitest reports real paths: on macOS a /var/... workspace is /private/var/...
  let real = dir;
  try { real = fs.realpathSync(dir); } catch { /* keep dir */ }
  for (const file of report.testResults || []) {
    const abs = path.resolve(dir, file.name);
    const relative = path.relative(abs.startsWith(real + path.sep) ? real : dir, abs).split(path.sep).join('/');
    for (const assertion of file.assertionResults || []) {
      tests[`${relative} > ${assertion.fullName}`] = assertion.status;
    }
  }
  return tests;
}

export function parseTap(text) {
  const tests = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*(ok|not ok)\s+\d+\s+-\s+(.+?)(?:\s+#\s*(?:SKIP|TODO)\b.*)?\s*$/i);
    if (match) tests[match[2]] = match[1] === 'ok' ? 'passed' : 'failed';
  }
  return tests;
}

export function verdict(task, scored) {
  const excluded = new Set((task.excluded || []).map((item) => item.name));
  if (scored.timedOut) return { status: 'timeout', pass: false, f2p: { passed: 0, total: (task.failToPass || []).filter((name) => !excluded.has(name)).length }, p2p: { passed: 0, total: (task.passToPass || []).length } };
  if (!task.failToPass) return { status: scored.pass ? 'pass' : 'fail', pass: scored.pass, f2p: { passed: 0, total: 0 }, p2p: { passed: 0, total: 0 } };
  const tests = scored.tests || {};
  const f2pNames = task.failToPass.filter((name) => !excluded.has(name));
  const f2pPassed = f2pNames.filter((name) => tests[name] === 'passed').length;
  const p2pPassed = (task.passToPass || []).filter((name) => tests[name] === 'passed').length;
  const pass = f2pPassed === f2pNames.length && p2pPassed === (task.passToPass || []).length;
  return { status: pass ? 'pass' : 'fail', pass, f2p: { passed: f2pPassed, total: f2pNames.length }, p2p: { passed: p2pPassed, total: (task.passToPass || []).length } };
}

export function install(dir, task) {
  const { result, seconds, tail: output } = runCommand(task.install, dir);
  return { ok: result.status === 0, seconds, tail: output };
}

// source: the repo that holds the merge commit (the cache); the workspace itself has only the base commit
export function score(dir, task, source = dir) {
  const originals = new Map();
  try {
    if (git(source, 'cat-file', '-e', `${task.merge}^{commit}`).status !== 0 &&
        git(source, 'remote', 'get-url', 'origin').status === 0) {
      git(source, 'fetch', 'origin', task.merge);
    }
    for (const file of task.hidden) {
      const target = path.resolve(dir, file);
      if (!target.startsWith(`${path.resolve(dir)}${path.sep}`)) throw new Error(`invalid hidden path: ${file}`);
      if (!originals.has(target)) {
        if (fs.existsSync(target)) originals.set(target, fs.readFileSync(target));
        else originals.set(target, null);
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const content = git(source, 'show', `${task.merge}:${file}`);
      checked(content, `git show ${task.merge}:${file}`);
      fs.writeFileSync(target, content.stdout);
    }
    const files = task.hidden.map((file) => `'${file.replaceAll("'", "'\\''")}'`).join(' ');
    let command = task.test.replaceAll('{files}', files);
    let reportFile;
    if (task.reporter === 'vitest') {
      reportFile = path.join(os.tmpdir(), `bench-oss-vitest-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
      command += ` --reporter=json --outputFile='${reportFile}'`;
    }
    try {
      const { result, seconds, tail: output } = runCommand(command, dir);
      let tests = null;
      if (task.reporter === 'vitest' && fs.existsSync(reportFile)) {
        try { tests = parseVitestJson(fs.readFileSync(reportFile, 'utf8'), dir); } catch { /* incomplete report */ }
      }
      if (task.reporter === 'node-tap') tests = parseTap(result.stdout || '');
      return { pass: result.status === 0, code: result.status ?? 1, seconds, tail: output,
        tests, timedOut: result.error?.code === 'ETIMEDOUT' };
    } finally { if (reportFile) fs.rmSync(reportFile, { force: true }); }
  } finally {
    for (const [file, content] of originals) {
      if (content === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, content);
    }
  }
}

export function claude(dir, prompt, { model = 'sonnet', allowed = [], disallowed = [], timeoutMs = 60 * 60_000 } = {}) {
  const started = Date.now();
  const result = sh('claude', ['-p', prompt, '--output-format', 'json', '--model', model,
    '--permission-mode', 'acceptEdits',
    ...(allowed.length ? ['--allowedTools', ...allowed] : []),
    ...(disallowed.length ? ['--disallowedTools', ...disallowed] : [])], dir,
  { env: cleanEnv(), timeout: timeoutMs });
  let json = null;
  try { json = JSON.parse(result.stdout); } catch { /* output was not JSON */ }
  const usage = json?.usage || {};
  return {
    ok: !!json && !json.is_error, cost: json?.total_cost_usd ?? null,
    tokens: { input: usage.input_tokens || 0, output: usage.output_tokens || 0,
      cacheRead: usage.cache_read_input_tokens || 0, cacheWrite: usage.cache_creation_input_tokens || 0 },
    seconds: Math.round((Date.now() - started) / 1000), turns: json?.num_turns ?? null,
    result: String(json?.result || result.stderr || result.stdout || '').slice(0, 4000),
    denied: (json?.permission_denials || []).map((denial) => ({ tool: denial.tool_name, input: JSON.stringify(denial.tool_input || {}).slice(0, 300) })),
  };
}

export function workerUsage(dir) {
  const runs = path.join(dir, '.sanchalak', 'runs');
  const output = { runs: 0, tokens: 0, cost: 0, providers: {} };
  let names = [];
  try { names = fs.readdirSync(runs); } catch { return output; }
  for (const name of names) {
    let summary;
    try { summary = JSON.parse(fs.readFileSync(path.join(runs, name, 'summary.json'), 'utf8')); } catch { continue; }
    output.runs++;
    for (const attempt of summary.attempts || []) {
      output.tokens += (attempt.tokens?.input || 0) + (attempt.tokens?.output || 0);
      // a subscription CLI reports no cost: price its tokens at list prices, as the ledger does
      output.cost += attempt.cost ?? (attempt.tokens ? costAtList(attempt.tokens, workerListPrice(attempt.provider)) || 0 : 0);
      if (!attempt.skipped) output.providers[attempt.provider] = (output.providers[attempt.provider] || 0) + 1;
    }
    // the independent review is worker spend too (tokens summed over its reviewers, priced at the one that answered)
    const review = summary.review;
    if (review?.tokens) {
      output.tokens += (review.tokens.input || 0) + (review.tokens.output || 0);
      output.cost += review.cost ?? (costAtList(review.tokens, workerListPrice(review.reviewer)) || 0);
      output.reviews = (output.reviews || 0) + 1;
    }
  }
  return output;
}
