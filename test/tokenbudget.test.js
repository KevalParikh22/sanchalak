import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolateHome, makeRepo, fakeBins, tmpdir } from './helpers.js';

isolateHome();

fakeBins({
  codex: `const out=args[args.indexOf('-o')+1]; if (process.env.FINAL_ONLY) { console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'## RESULT: DONE '+'x'.repeat(300000)}})); fs.writeFileSync(out,'## RESULT: DONE finished successfully with enough text'); } else for(let i=0;i<20;i++) console.log(JSON.stringify({type:'item.completed',item:{type:'command_execution',text:'x'.repeat(20000)}})); fs.writeFileSync(out,'## RESULT: DONE finished successfully with enough text');`,
  agy: `console.log(JSON.stringify({status:'SUCCESS',response:'## RESULT: DONE finished successfully with enough text',usage:{input_tokens:1234,output_tokens:56}}));`,
  'second-cli': `fs.writeFileSync(process.env.SECOND_RAN_MARKER, 'ran'); console.log('## RESULT: DONE backup ran');`,
});

const { runCli } = await import('../src/providers.js');
const { dispatch, clearCooldowns } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');
const BIN = fileURLToPath(new URL('../bin/sanchalak.js', import.meta.url));
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'token-budget-repo-'));
const runDir = tmpdir('token-budget-run-');
const base = { mode: 'write', prompt: 'task', cwd, runDir, timeoutMs: 10_000, quotaRe: /quota/i };

test('codex live estimate stops at the budget and zero disables it', async () => {
  const stopped = await runCli('codex-cli', { type: 'cli', preset: 'codex' }, { ...base, tokenBudget: 50000 });
  assert.equal(stopped.ok, false);
  assert.match(stopped.reason, /^over token budget \(~\d+ tokens, limit 50000\)/);
  assert.match(stopped.log, /stopped: token budget[\s\S]*item\.completed/, "the log keeps what the worker did before the stop");
  assert.ok(stopped.tokens.input > 50000);
  assert.equal(stopped.tokens.output, 0);

  const complete = await runCli('codex-cli', { type: 'cli', preset: 'codex' }, { ...base, tokenBudget: 0 });
  assert.equal(complete.ok, true);
  assert.match(complete.text, /RESULT: DONE/);
});

test('the closing report never trips the budget: the work is already done', async () => {
  process.env.FINAL_ONLY = '1';
  try {
    const res = await runCli('codex-cli', { type: 'cli', preset: 'codex' }, { ...base, tokenBudget: 50000 });
    assert.equal(res.ok, true, res.reason);
    assert.match(res.text, /RESULT: DONE/);
  } finally { delete process.env.FINAL_ONLY; }
});

test('non-codex workers without live events are not stopped and record real tokens', async () => {
  const res = await runCli('antigravity', { type: 'cli', preset: 'antigravity' }, { ...base, tokenBudget: 100 });
  assert.equal(res.ok, true);
  assert.deepEqual(res.tokens, { input: 1234, output: 56 });
});

test('caller cancellation remains cancelled while a Codex budget is configured', async () => {
  const controller = new AbortController();
  const promise = runCli('codex-cli', { type: 'cli', preset: 'codex' }, { ...base, tokenBudget: 50000, signal: controller.signal });
  controller.abort();
  assert.equal((await promise).reason, 'cancelled');
});

test('dispatch stops the chain on over token budget without running the second provider', async () => {
  clearCooldowns();
  const { dir } = makeRepo();
  const marker = path.join(tmpdir('token-budget-marker-'), 'second-ran');
  process.env.SECOND_RAN_MARKER = marker;
  try {
    const cfg = loadConfig(dir);
    cfg.providers = {
      'codex-cli': { type: 'cli', preset: 'codex', enabled: true },
      backup: { type: 'cli', enabled: true, bin: 'second-cli', write: ['{prompt}'], read: ['{prompt}'] },
    };
    cfg.settings = { ...cfg.settings, autoVerify: false, escalate: false, packet: false };

    const s = await dispatch(cfg, { role: 'build', task: 'do work', chain: ['codex-cli', 'backup'], tokenBudget: 50000 });
    assert.equal(s.winner, null);
    assert.equal(s.attempts.length, 1);
    assert.match(s.attempts[0].reason, /^over token budget \(~\d+ tokens, limit 50000\)/);
    assert.equal(s.attempts[0].next, 'the worker read more than the budget allows: give it a smaller task, list the files it needs, or raise --token-budget');
    assert.equal(fs.existsSync(marker), false, 'second provider must not run after budget stop');
  } finally {
    delete process.env.SECOND_RAN_MARKER;
  }
});

test('settings.workerTokenBudget applies by default and opts.tokenBudget overrides it', async () => {
  clearCooldowns();
  const { dir } = makeRepo();
  const cfg = loadConfig(dir);
  cfg.providers = { 'codex-cli': { type: 'cli', preset: 'codex', enabled: true } };
  cfg.settings = { ...cfg.settings, autoVerify: false, escalate: false, packet: false, workerTokenBudget: 50000 };

  const stopped = await dispatch(cfg, { role: 'build', task: 'do work', chain: ['codex-cli'] });
  assert.equal(stopped.winner, null);
  assert.match(stopped.attempts[0].reason, /^over token budget \(~\d+ tokens, limit 50000\)/);

  const disabled = await dispatch(cfg, { role: 'build', task: 'do work', chain: ['codex-cli'], tokenBudget: 0 });
  assert.equal(disabled.winner, 'codex-cli');
});

test('CLI parses --token-budget for run/batch/retry, rejects bad values, and documents it in help', () => {
  const help = execFileSync(process.execPath, [BIN, 'help', 'all'], { encoding: 'utf8' });
  assert.match(help, /--token-budget N/);

  const { dir } = makeRepo();
  for (const args of [
    ['run', 'build', 'task', '--token-budget', '-1'],
    ['run', 'build', 'task', '--token-budget', 'abc'],
    ['run', 'build', 'task', '--token-budget', '1.5'],
    ['run', 'build', 'task', '--token-budget', ''],
    ['batch', '--plan', 'p.md', '--tasks', 'T1', '--token-budget', '-1'],
  ]) {
    let err;
    try {
      execFileSync(process.execPath, [BIN, ...args], { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
    } catch (e) { err = e; }
    assert.ok(err, `expected failure for ${args.join(' ')}`);
    assert.equal(err.status, 2);
    assert.match(err.stderr, /--token-budget must be a non-negative integer/);
  }

  const home = tmpdir('token-budget-cli-home-');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    version: 1,
    providers: { 'codex-cli': { type: 'cli', preset: 'codex', enabled: true } },
    settings: { autoVerify: false, escalate: false, packet: false },
  }));
  let runOut;
  try {
    runOut = execFileSync(process.execPath, [BIN, 'run', 'build', 'do work', '--provider', 'codex-cli', '--token-budget', '50000', '--json'], {
      cwd: dir, env: { ...process.env, SANCHALAK_HOME: home }, encoding: 'utf8', stdio: 'pipe',
    });
  } catch (e) { runOut = e.stdout; }
  const summary = JSON.parse(runOut);
  assert.match(summary.attempts[0].reason, /^over token budget \(~\d+ tokens, limit 50000\)/);
  assert.match(summary.attempts[0].next, /--token-budget/);
});
