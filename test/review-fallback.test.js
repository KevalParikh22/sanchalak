// B2: T5's review never ran. The only reviewers from another family were a dead route and one returning 503, and a
// free route with a run-time model didn't count. Now a dead route goes last, and that free route is a last resort.
import './isolate.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo, tmpdir } from './helpers.js';

const { independentReview } = await import('../src/review.js');

test('dead reviewers go last, and a free route of unknown family reviews when the known ones fail', async () => {
  const row = (provider) => JSON.stringify({ ts: new Date().toISOString(), provider, ok: false, reason: 'exit 1', role: 'review', kind: 'agent' });
  fs.writeFileSync(path.join(process.env.SANCHALAK_HOME, 'usage.jsonl'), [row('dead'), row('dead'), row('dead')].join('\n') + '\n');
  const { dir } = makeRepo({ files: { 'src/checkout.js': 'export const a = 1;\n' } });
  fs.writeFileSync(path.join(dir, 'src/checkout.js'), 'export const a = 2;\n');
  const providers = {
    agy: { type: 'cli', preset: 'antigravity' },
    dead: { type: 'openai', baseUrl: 'https://x', model: 'gpt-6' },
    down: { type: 'openai', baseUrl: 'https://y', model: 'gpt-6-mini' },
    kilo: { type: 'openai', baseUrl: 'https://z' },
  };
  const cfg = { root: dir, providers, roles: { review: ['dead', 'down', 'kilo'] }, settings: {} };
  const tried = [];
  const deps = {
    cfg, runDir: tmpdir(), timeoutMs: 1000, quotaRe: /quota/,
    resolveChain: (_c, _r, { chain }) => chain.map((name) => ({ name, p: providers[name] })),
    loadPrompt: () => 'review {{task}}',
    runProvider: async (name) => { tried.push(name); return name === 'kilo' ? { ok: true, text: '## Findings\n- none\n## VERDICT: APPROVE' } : { ok: false, reason: 'server 503' }; },
    changedRanges: () => ({ 'src/checkout.js': [[1, 1]] }),
  };
  const r = await independentReview({ work: dir, base: 'HEAD', worker: 'agy', section: '### T5', reasons: ['security-related files: src/checkout.js'], deps });
  assert.deepEqual(tried, ['down', 'kilo'], 'the failing known family first, then the unknown family; the dead route would come last');
  assert.equal(r.reviewer, 'kilo');
  assert.match(r.warning, /family is unknown/);
});

test('a reviewer that hit a passing 503 or timeout gets one more try when the others fail', async () => {
  const { dir } = makeRepo({ files: { 'src/checkout.js': 'export const a = 1;\n' } });
  fs.writeFileSync(path.join(dir, 'src/checkout.js'), 'export const a = 2;\n');
  const providers = {
    agy: { type: 'cli', preset: 'antigravity' },
    slow: { type: 'openai', baseUrl: 'https://y', model: 'gpt-6-mini' },
    kilo: { type: 'openai', baseUrl: 'https://z' },
  };
  const cfg = { root: dir, providers, roles: { review: ['slow', 'kilo'] }, settings: {} };
  const tried = [];
  const answers = { slow: [{ ok: false, reason: 'network: UND_ERR_HEADERS_TIMEOUT' }, { ok: true, text: '## Findings\n- none\n## VERDICT: APPROVE' }], kilo: [{ ok: false, reason: 'server 503' }] };
  const deps = {
    cfg, runDir: tmpdir(), timeoutMs: 1000, quotaRe: /quota/,
    resolveChain: (_c, _r, { chain }) => chain.map((name) => ({ name, p: providers[name] })),
    loadPrompt: () => 'review {{task}}',
    runProvider: async (name) => { tried.push(name); return answers[name].shift() || { ok: false, reason: 'server 503' }; },
    changedRanges: () => ({ 'src/checkout.js': [[1, 1]] }),
  };
  const r = await independentReview({ work: dir, base: 'HEAD', worker: 'agy', section: '### T5', reasons: ['security-related files: src/checkout.js'], deps });
  assert.deepEqual(tried, ['slow', 'kilo', 'slow'], 'one retry in total, for the first passing failure');
  assert.equal(r.reviewer, 'slow');
});

test('a reviewer that fails most of its recent reviews goes after a healthy one of unknown family', async () => {
  const day = 86_400_000;
  const row = (ok, ago) => JSON.stringify({ ts: new Date(Date.now() - ago).toISOString(), provider: 'flaky', ok, reason: ok ? 'ok' : 'network: UND_ERR_HEADERS_TIMEOUT', role: 'review', kind: 'chat' });
  // 1 of 6 ok over the last days, and the latest one ok, so the last-3-failed check alone would keep it first
  fs.writeFileSync(path.join(process.env.SANCHALAK_HOME, 'usage.jsonl'), [row(false, 5 * day), row(false, 4 * day), row(false, 3 * day), row(false, 2 * day), row(false, day), row(true, 1000)].join('\n') + '\n');
  const { dir } = makeRepo({ files: { 'src/checkout.js': 'export const a = 1;\n' } });
  fs.writeFileSync(path.join(dir, 'src/checkout.js'), 'export const a = 2;\n');
  const providers = {
    agy: { type: 'cli', preset: 'antigravity' },
    flaky: { type: 'openai', baseUrl: 'https://y', model: 'glm-5.3-flash' },
    kilo: { type: 'openai', baseUrl: 'https://z' },
  };
  const cfg = { root: dir, providers, roles: { review: ['flaky', 'kilo'] }, settings: {} };
  const tried = [];
  const deps = {
    cfg, runDir: tmpdir(), timeoutMs: 1000, quotaRe: /quota/,
    resolveChain: (_c, _r, { chain }) => chain.map((name) => ({ name, p: providers[name] })),
    loadPrompt: () => 'review {{task}}',
    runProvider: async (name) => { tried.push(name); return { ok: true, text: '## Findings\n- none\n## VERDICT: APPROVE' }; },
    changedRanges: () => ({ 'src/checkout.js': [[1, 1]] }),
  };
  const r = await independentReview({ work: dir, base: 'HEAD', worker: 'agy', section: '### T5', reasons: ['security-related files: src/checkout.js'], deps });
  assert.deepEqual(tried, ['kilo']);
  assert.equal(r.reviewer, 'kilo');
  fs.rmSync(path.join(process.env.SANCHALAK_HOME, 'usage.jsonl'));
});
