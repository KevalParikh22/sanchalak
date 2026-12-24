import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { isolateHome, makeRepo, fakeBins } from './helpers.js';

isolateHome();
const { dispatch, clearCooldowns } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');
const { independentReview, swarmReview } = await import('../src/review.js');
const { runPair } = await import('../src/pair.js');

let server, port;
before(async () => {
  server = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => body += d).on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ model: 'gemini-x', choices: [{ message: { content: '## Findings\nnone\n## VERDICT: APPROVE' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => server.close());

const REPORT = '## RESULT: DONE\n## Files changed\n- src/auth/login.js\n## Checks run\n- npm test\n## Acceptance\n- [x] 1. check() returns true — evidence: src/auth/login.js:1\n';
fakeBins({ 'ledger-worker': `const o=args[args.indexOf('-o')+1];fs.mkdirSync('src/auth',{recursive:true});fs.writeFileSync('src/auth/login.js','export const check = () => true;\\n');fs.writeFileSync(o,${JSON.stringify(REPORT)});` });

test('run summary records reviewer tokens and a normalized retry note', async () => {
  clearCooldowns();
  const { dir } = makeRepo({ files: {
    'package.json': JSON.stringify({ name: 'r', type: 'module', scripts: { test: 'node -e "process.exit(0)"' } }),
    'docs/plan/p.md': '# Plan\n## Tasks\n### T1: login\n- **role:** build\n- **files:** `src/auth/login.js`\n- **acceptance:**\n  - [ ] `check()` returns true\n',
  } });
  const cfg = loadConfig(dir);
  cfg.providers['ledger-worker'] = { type: 'cli', enabled: true, bin: 'ledger-worker', preset: 'codex' };
  cfg.providers.judge = { type: 'openai', enabled: true, baseUrl: `http://127.0.0.1:${port}/v1`, apiKeyEnv: '', model: 'google/gemini-x' };
  cfg.settings = { ...cfg.settings, reviewers: ['judge'] };
  const summary = await dispatch(cfg, { role: 'build', planPath: 'docs/plan/p.md', taskId: 'T1', chain: ['ledger-worker'], note: '  fix   the  test ' });
  assert.deepEqual(summary.review.tokens, { input: 100, output: 20 });
  assert.equal(summary.review.cost, undefined);
  assert.equal(summary.note, 'fix the test');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, summary.runDir, 'summary.json'), 'utf8'));
  assert.deepEqual(saved.review.tokens, { input: 100, output: 20 });
  assert.equal(saved.note, 'fix the test');
});

test('retry note collapses whitespace, caps at 300 chars, and ignores blank notes', async () => {
  clearCooldowns();
  const { dir } = makeRepo({ files: {
    'package.json': JSON.stringify({ name: 'r', type: 'module', scripts: { test: 'node -e "process.exit(0)"' } }),
    'docs/plan/p.md': '# Plan\n## Tasks\n### T1: login\n- **role:** build\n- **files:** `src/auth/login.js`\n- **acceptance:**\n  - [ ] `check()` returns true\n',
  } });
  const cfg = loadConfig(dir);
  cfg.providers['ledger-worker'] = { type: 'cli', enabled: true, bin: 'ledger-worker', preset: 'codex' };
  const longNote = `  ${'word '.repeat(80)}  `;
  const s1 = await dispatch(cfg, { role: 'build', planPath: 'docs/plan/p.md', taskId: 'T1', chain: ['ledger-worker'], noReview: true, note: longNote });
  assert.equal(s1.note.length, 300);
  assert.ok(!/\s{2,}/.test(s1.note));
  const s2 = await dispatch(cfg, { role: 'build', planPath: 'docs/plan/p.md', taskId: 'T1', chain: ['ledger-worker'], noReview: true, allowDirty: true, note: '   \n\t  ' });
  assert.equal(s2.note, undefined);
});

test('independentReview and swarmReview sum tokens and known costs across all calls including failures', async () => {
  const { dir: work } = makeRepo();
  const runDir = path.join(work, '.sanchalak', 'runs', 'r1');
  fs.mkdirSync(runDir, { recursive: true });
  const providers = {
    a: { type: 'openai', model: 'claude-sonnet', price: { input: 2, output: 10 } },
    b: { type: 'openai', model: 'gemini-pro' },
    c: { type: 'openai', model: 'qwen-coder', price: { input: 1, output: 5 } },
  };
  const makeDeps = (outputs) => ({
    cfg: { providers, settings: { reviewers: ['a', 'b', 'c'] }, roles: {} },
    resolveChain: (_cfg, _role, { chain }) => chain.map((name) => ({ name, p: providers[name] })),
    runProvider: async (name) => outputs[name],
    loadPrompt: () => '',
    timeoutMs: 1000,
    quotaRe: /quota/i,
    runDir,
    compactDiff: () => ({ empty: false, text: '+x' }),
    changedRanges: () => ({ 'src/a.js': [[1, 1]] }),
  });

  const single = await independentReview({
    work, base: 'HEAD', worker: 'w', workerModel: 'gpt-5', section: '', reasons: ['test'],
    deps: makeDeps({
      a: { ok: false, log: 'fail', tokens: { input: 50, output: 10 } },
      b: { ok: true, text: '## Findings\nnone\n## VERDICT: APPROVE', log: '', tokens: { input: 100, output: 20 } },
    }),
  });
  assert.deepEqual(single.tokens, { input: 150, output: 30 });
  assert.ok(Math.abs(single.cost - (50 * 2 + 10 * 10) / 1e6) < 1e-12);

  const swarm = await swarmReview({
    work, base: 'HEAD', worker: 'w', workerModel: 'gpt-5', section: '', reasons: ['security'],
    deps: makeDeps({
      a: { ok: true, text: '## Findings\nnone\n## VERDICT: APPROVE', log: '', tokens: { input: 100, output: 20 }, cost: 0.001 },
      b: { ok: false, log: 'err', tokens: { input: 30, output: 5 } },
      c: { ok: true, text: '## Findings\nnone\n## VERDICT: APPROVE', log: '', tokens: { input: 200, output: 40 } },
    }),
  });
  assert.deepEqual(swarm.tokens, { input: 330, output: 65 });
  assert.ok(Math.abs(swarm.cost - (0.001 + (200 * 1 + 40 * 5) / 1e6)) < 1e-12);

  const allFail = await swarmReview({
    work, base: 'HEAD', worker: 'w', workerModel: 'gpt-5', section: '', reasons: ['security'],
    deps: makeDeps({
      a: { ok: false, log: 'err', tokens: { input: 40, output: 5 } },
      b: { ok: false, log: 'err', tokens: { input: 60, output: 10 } },
      c: { ok: false, log: 'err' },
    }),
  });
  assert.match(allFail.skipped, /every reviewer failed/);
  assert.deepEqual(allFail.tokens, { input: 100, output: 15 });
  assert.ok(Math.abs(allFail.cost - (40 * 2 + 5 * 10) / 1e6) < 1e-12);
});

test('runPair records adversary tokens and known cost on pair result', async () => {
  const { dir } = makeRepo({ files: { 'src/a.js': 'export const a = 1;\n' } });
  const git = (d, args) => { try { return execFileSync('git', args, { cwd: d, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
  const cfg = { settings: {}, providers: { codex: { type: 'cli', preset: 'codex' }, kilo: { type: 'openai', model: 'anthropic/claude-sonnet' } } };
  const chain = [{ name: 'codex', p: cfg.providers.codex }, { name: 'kilo', p: cfg.providers.kilo }];
  const impl = { winner: 'codex', model: '', worktree: { id: 'T1', dir, base: 'HEAD' } };

  const p1 = await runPair(cfg, { role: 'build' }, impl, {
    dispatchOnce: async () => ({
      winner: 'kilo',
      attempts: [
        { provider: 'kilo', ok: false, tokens: { input: 40, output: 5 }, cost: null },
        { provider: 'kilo', ok: true, tokens: { input: 100, output: 20 }, cost: 0.0025 },
      ],
    }),
    runVerify: async () => ({ status: 'PASS' }),
    resolveChain: () => chain,
    compactDiff: () => ({ text: '+export const a = 1;' }),
    git,
  });
  assert.deepEqual(p1.tokens, { input: 140, output: 25 });
  assert.equal(p1.cost, 0.0025);

  const p2 = await runPair(cfg, { role: 'build' }, impl, {
    dispatchOnce: async () => ({
      winner: 'kilo',
      attempts: [{ provider: 'kilo', ok: true, tokens: { input: 80, output: 10 }, cost: null }],
    }),
    runVerify: async () => ({ status: 'PASS' }),
    resolveChain: () => chain,
    compactDiff: () => ({ text: '+export const a = 1;' }),
    git,
  });
  assert.deepEqual(p2.tokens, { input: 80, output: 10 });
  assert.equal(p2.cost, undefined);
});
