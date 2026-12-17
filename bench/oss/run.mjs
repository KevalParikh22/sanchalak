#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  claude as runClaude, cleanEnv, git, install as runInstall, listTasks, loadTask, score,
  sh, verdict, workerUsage, workspace,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RESULTS = path.join(ROOT, 'bench', 'local', 'oss');
const ALLOWED = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash'];
const DISALLOWED = ['WebSearch', 'WebFetch'];
// C states that Sanchalak is available and leaves the choice to its own rules, as a real user's setup would
const DELEGATE = 'Sanchalak is set up in this project. Use it as its rules in CLAUDE.md say: delegate the work worth delegating, and do the rest yourself.';
// --delegate: measures the workers on real repos, whatever the routine would choose
const FORCE = 'Sanchalak is set up in this project. Delegate this task to a worker with `sanchalak run` (do not write the fix yourself), then review the diff, run the tests and merge it as CLAUDE.md says.';
const tail = (output) => String(output || '').trimEnd().split(/\r?\n/).slice(-60).join('\n');

function command(commandText, dir, timeout) {
  const started = Date.now();
  const result = sh('bash', ['-lc', commandText], dir, { env: cleanEnv(), timeout });
  const ok = result.status === 0;
  return { ok, pass: ok, seconds: Math.round((Date.now() - started) / 1000), tail: tail(`${result.stdout || ''}${result.stderr || ''}${result.error ? `\n${result.error.message}` : ''}`) };
}

function initSanchalak(dir) {
  return sh(process.execPath, [path.join(ROOT, 'bin', 'sanchalak.js'), 'init', '--controller', 'claude-code', '--no-mcp'], dir, { env: cleanEnv() });
}

export async function runTask({ task, condition, model = 'sonnet', run = 1, delegate = false, deps = {} }) {
  if (!['A', 'C'].includes(condition)) throw new Error(`invalid condition: ${condition}`);
  const makeWorkspace = deps.workspace || workspace;
  const install = deps.install || runInstall;
  const claude = deps.claude || runClaude;
  const init = deps.init || initSanchalak;
  const scoreTask = deps.score || score;
  const work = makeWorkspace(task, task.base, deps.cacheRoot);
  try {
    const installed = await install(work.dir, task);
    if (!installed.ok) return { task: task.id, run, condition, model, pass: false, hiddenPass: false, suitePass: null, claude: null, workers: null, scoreTail: installed.tail };
    if (condition === 'C') {
      const initialized = await init(work.dir);
      if (initialized?.status !== undefined && initialized.status !== 0) throw new Error(`sanchalak init failed: ${String(initialized.error?.message || initialized.stderr || initialized.stdout || '').trim()}`);
      const added = git(work.dir, 'add', '-A');
      if (added.status !== 0) throw new Error(`git add failed: ${added.stderr}`);
      const committed = git(work.dir, 'commit', '-qm', 'sanchalak');
      if (committed.status !== 0) throw new Error(`git commit failed: ${committed.stderr}`);
    }
    const prompt = `${task.title}\n${task.text}\n\nMake the change and make sure the project's tests pass.${condition === 'C' ? `\n\n${delegate ? FORCE : DELEGATE}` : ''}`;
    const claudeResult = await claude(work.dir, prompt, { model, allowed: ALLOWED, disallowed: DISALLOWED, timeoutMs: 45 * 60_000 });
    // a Claude call that failed (usage limit, API error) is not a fail of the task: record it as an error to rerun
    if (claudeResult.ok === false) throw new Error(`claude failed: ${String(claudeResult.result || '').slice(0, 300)}`);
    const hidden = await scoreTask(work.dir, task, work.cache);
    const scored = verdict(task, hidden);
    let suite = { pass: true, tail: '' };
    if (task.testAll) suite = await (deps.command || command)(task.testAll, work.dir, 10 * 60_000);
    const suitePass = task.testAll ? Boolean(suite.pass ?? suite.ok) : null;
    const pass = scored.pass && (suitePass ?? true);
    const status = scored.status === 'timeout' ? 'timeout' : (pass ? 'pass' : 'fail');
    return {
      task: task.id, run, condition, model, ...(delegate ? { delegate } : {}), pass, hiddenPass: hidden.pass,
      status, f2p: scored.f2p, p2p: scored.p2p,
      suitePass,
      claude: { cost: claudeResult.cost, tokens: claudeResult.tokens, seconds: claudeResult.seconds, turns: claudeResult.turns, denied: claudeResult.denied, said: String(claudeResult.result || '').slice(-1500) },
      ...(condition === 'C' ? { workers: (deps.workerUsage || workerUsage)(work.dir) } : {}),
      scoreTail: tail(`${hidden.tail || ''}${suite.tail ? `\n${suite.tail}` : ''}`),
    };
  } finally {
    work.remove();
  }
}

export async function checkTasks(tasks, deps = {}) {
  const makeWorkspace = deps.workspace || workspace;
  const install = deps.install || runInstall;
  const scoreTask = deps.score || score;
  const rows = [];
  for (const task of tasks) {
    const phases = [];
    for (const commit of [task.base, task.merge]) {
      const work = makeWorkspace(task, commit, deps.cacheRoot);
      try {
        const installed = await install(work.dir, task);
        const result = installed.ok ? await scoreTask(work.dir, task, work.cache) : { pass: false, tail: installed.tail, tests: null };
        phases.push({ pass: result.pass, tail: result.tail, tests: result.tests });
      } finally { work.remove(); }
    }
    const failToPass = task.reporter ? Object.keys(phases[1].tests || {}).filter((name) => phases[0].tests?.[name] !== 'passed' && phases[1].tests?.[name] === 'passed') : undefined;
    const passToPass = task.reporter ? Object.keys(phases[0].tests || {}).filter((name) => phases[0].tests[name] === 'passed' && phases[1].tests?.[name] === 'passed') : undefined;
    if (deps.write && task.reporter) {
      const file = path.join(deps.taskFolder || path.join(ROOT, 'bench', 'oss', 'tasks'), `${task.id}.json`);
      const existing = JSON.parse(fs.readFileSync(file, 'utf8'));
      existing.failToPass = failToPass;
      existing.passToPass = passToPass;
      fs.writeFileSync(file, `${JSON.stringify(existing, null, 2)}\n`);
    }
    rows.push({ task: task.id, basePass: phases[0].pass, mergePass: phases[1].pass,
      fair: task.reporter ? failToPass.length > 0 : !phases[0].pass && phases[1].pass,
      ...(task.reporter ? { failToPass, passToPass } : {}) });
  }
  return rows;
}

function option(argv, key, fallback) {
  const index = argv.indexOf(`--${key}`);
  return index < 0 || index + 1 >= argv.length ? fallback : argv[index + 1];
}

async function main(argv) {
  const condition = argv[0];
  if (!['check', 'A', 'C'].includes(condition)) {
    console.error('usage: node bench/oss/run.mjs check|A|C [--tasks a,b] [--model sonnet] [--runs 1] [--delegate]');
    return 2;
  }
  const tasksArg = option(argv, 'tasks', null);
  const selected = tasksArg === null ? listTasks() : tasksArg.split(',').map((id) => id.trim()).filter(Boolean);
  const tasks = selected.map((id) => loadTask(id));
  if (condition === 'check') {
    const rows = await checkTasks(tasks, { write: argv.includes('--write') });
    console.log('task                 base   merge  fair  f2p  p2p');
    for (const row of rows) console.log(`${row.task.padEnd(20)} ${row.basePass ? 'pass' : 'fail'}   ${row.mergePass ? 'pass' : 'fail'}   ${row.fair ? 'yes' : 'NO'}   ${row.failToPass?.length ?? '-'}   ${row.passToPass?.length ?? '-'}`);
    return rows.every((row) => row.fair) ? 0 : 1;
  }
  const model = option(argv, 'model', 'sonnet');
  const runs = Number(option(argv, 'runs', '1'));
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
  const results = [];
  const started = Date.now();
  fs.mkdirSync(RESULTS, { recursive: true });
  const file = path.join(RESULTS, `${new Date().toISOString().replace(/[:.]/g, '-')}-${condition}.json`);
  // which Sanchalak was measured: the commit, and whether the checkout had uncommitted changes
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).stdout?.trim() || null;
  const dirty = !!spawnSync('git', ['status', '--porcelain', '--', 'src', 'bin', 'defaults', 'templates'], { cwd: repoRoot, encoding: 'utf8' }).stdout?.trim();
  const commit = head ? `${head}${dirty ? '+dirty' : ''}` : null;
  // saved after every run, and one task's error doesn't stop the rest: a pilot runs for hours
  for (const task of tasks) for (let run = 1; run <= runs; run++) {
    let result;
    try { result = await runTask({ task, condition, model, run, delegate: argv.includes('--delegate') }); }
    catch (error) { result = { task: task.id, run, condition, model, pass: false, hiddenPass: false, suitePass: null, claude: null, workers: null, error: String(error.message || error).slice(0, 2000) }; }
    results.push({ ...result, commit });
    fs.writeFileSync(file, `${JSON.stringify(results, null, 2)}\n`);
    console.error(`${task.id} run ${run}: ${result.pass ? 'pass' : result.error ? `error: ${result.error.split('\n')[0]}` : (result.status || 'fail')}${result.claude?.cost != null ? ` · $${result.claude.cost.toFixed(4)}` : ''}`);
  }
  const cost = results.reduce((sum, item) => sum + (item.claude?.cost || 0), 0);
  const tokens = results.reduce((sum, item) => sum + (item.claude?.tokens?.input || 0) + (item.claude?.tokens?.output || 0), 0);
  console.log('task                 run  status   f2p      p2p');
  for (const item of results) console.log(`${item.task.padEnd(20)} ${String(item.run).padEnd(4)} ${(item.status || (item.pass ? 'pass' : 'fail')).padEnd(8)} ${item.f2p ? `${item.f2p.passed}/${item.f2p.total}`.padEnd(8) : '-'.padEnd(8)} ${item.p2p ? `${item.p2p.passed}/${item.p2p.total}` : '-'}`);
  console.log(`passed ${results.filter((item) => item.pass).length}/${results.length} · Claude $${cost.toFixed(4)} · ${tokens} tokens · ${Math.round((Date.now() - started) / 1000)}s`);
  console.log(`saved: ${file}`);
  return results.every((item) => item.pass) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
