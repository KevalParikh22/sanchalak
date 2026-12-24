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
  assert.deepEqual(tried, ['down', 'dead', 'kilo'], 'the dead route after the merely failing one, the unknown family last');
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
