import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeBins, tmpdir } from './helpers.js';

fakeBins({ codex: `const out=args[args.indexOf('-o')+1]; for(let i=0;i<20;i++) console.log(JSON.stringify({type:'item.completed',item:{type:'command_execution',text:'x'.repeat(20000)}})); fs.writeFileSync(out,'## RESULT: DONE finished successfully with enough text');` });
const { runCli } = await import('../src/providers.js');
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'token-budget-repo-'));
const runDir = tmpdir('token-budget-run-');
const base = { mode: 'write', prompt: 'task', cwd, runDir, timeoutMs: 10_000, quotaRe: /quota/i };

test('codex live estimate stops at the budget and zero disables it', async () => {
  const stopped = await runCli('codex-cli', { type: 'cli', preset: 'codex' }, { ...base, tokenBudget: 50000 });
  console.log(stopped); assert.match(stopped.reason, /^over token budget \(~\d+ tokens, limit 50000\)/);
  const complete = await runCli('codex-cli', { type: 'cli', preset: 'codex' }, { ...base, tokenBudget: 0 });
  assert.equal(complete.ok, true);
  assert.match(complete.text, /RESULT: DONE/);
});

test('caller cancellation remains cancelled while a Codex budget is configured', async () => {
  const controller = new AbortController();
  const promise = runCli('codex-cli', { type: 'cli', preset: 'codex' }, { ...base, tokenBudget: 50000, signal: controller.signal });
  controller.abort();
  assert.equal((await promise).reason, 'cancelled');
});
