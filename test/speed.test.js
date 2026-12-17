// Speed-aware routing: measured run times decide the order for small tasks, and batch spreads a wave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo } from './helpers.js';

const home = isolateHome();
const { speedStats, smartOrder } = await import('../src/selector.js');
const { spreadChains } = await import('../src/batch.js');
const { loadConfig } = await import('../src/config.js');

const usage = (rows) => fs.writeFileSync(path.join(home, 'usage.jsonl'), rows.map(([provider, ok, seconds, role = 'build', reason = ok ? 'ok' : 'exit 1']) => JSON.stringify({ ts: new Date().toISOString(), provider, ok, seconds, role, reason, kind: 'agent' })).join('\n') + '\n');
const agent = (name) => ({ name, p: { type: 'cli', enabled: true, bin: name } });

test('speed stats: median of successful runs, success rate, rate limits ignored', () => {
  usage([['slow', true, 200], ['slow', true, 180], ['slow', true, 300], ['fast', true, 30], ['fast', true, 40], ['fast', false, 5], ['fast', false, 2, 'build', 'quota'], ['few', true, 1]]);
  const s = speedStats(['slow', 'fast', 'few'], 'build');
  assert.deepEqual(s.slow, { n: 3, okRate: 1, median: 200, cost: 0 }, 'no list price and no recorded cost: a free route');
  assert.equal(s.fast.n, 3, 'the quota failure is not counted');
  assert.equal(s.fast.median, 40);
  assert.equal(s.few, undefined, 'too few runs to judge');
});

test('small tasks go to the fast, reliable provider first; big tasks keep your order', () => {
  usage([['slow', true, 200], ['slow', true, 190], ['slow', true, 210], ['fast', true, 35], ['fast', true, 30], ['fast', true, 40], ['flaky', true, 5], ['flaky', false, 3], ['flaky', false, 3]]);
  const entries = [agent('slow'), agent('flaky'), agent('fast')];
  const small = smartOrder(entries, { role: 'build', mode: 'write', body: 'x', files: ['src/a.js'] });
  assert.deepEqual(small.chain.map((e) => e.name), ['fast', 'slow', 'flaky'], 'flaky is fast but fails: not first');
  assert.match(small.note, /fastest reliable first: fast ~35s, slow ~200s/);
  const big = smartOrder(entries, { role: 'build', mode: 'write', body: 'x', files: ['a.js', 'b.js', 'c.js'] });
  assert.deepEqual(big.chain.map((e) => e.name), ['slow', 'fast', 'flaky'], 'your order, but the unreliable one after the reliable ones');
});

test('batch: each task goes where it should finish soonest, at most 2 per provider; unknown providers spread evenly', () => {
  usage([['slow', true, 200], ['slow', true, 190], ['slow', true, 210], ['fast', true, 35], ['fast', true, 30], ['fast', true, 40]]);
  const { dir } = makeRepo();
  const cfg = loadConfig(dir);
  cfg.providers = { slow: { type: 'cli', enabled: true, bin: 'node' }, fast: { type: 'cli', enabled: true, bin: 'node' }, a: { type: 'cli', enabled: true, bin: 'node' }, b: { type: 'cli', enabled: true, bin: 'node' } };
  const items = ['T1', 'T2', 'T3', 'T4'].map((id) => ({ id, role: 'build', files: ['src/x.js'], section: `### ${id}: x\n- **files:** \`src/x.js\`` }));
  cfg.roles = { ...cfg.roles, build: ['slow', 'fast'] };
  assert.deepEqual(spreadChains(cfg, items).map((t) => t.chain[0]), ['fast', 'fast', 'slow', 'slow'], 'the fast one takes two, the cap sends the rest on');
  cfg.settings = { ...cfg.settings, maxParallelPerProvider: 4 };
  assert.deepEqual(spreadChains(cfg, items).map((t) => t.chain[0]), ['fast', 'fast', 'fast', 'fast'], 'with room, the fast one takes them all (35s ×2.5 still beats 200s)');
  cfg.roles = { ...cfg.roles, build: ['a', 'b'] };
  cfg.settings = { ...cfg.settings, maxParallelPerProvider: 2 };
  assert.deepEqual(spreadChains(cfg, items).map((t) => t.chain[0]), ['a', 'b', 'a', 'b'], 'no history: an even spread');
});

test('batch overflow goes to a cheap reliable route, not a pricey faster one, unless priority is speed', () => {
  const row = (provider, seconds, cost) => JSON.stringify({ ts: new Date().toISOString(), provider, ok: true, seconds, role: 'build', reason: 'ok', kind: 'agent', cost });
  fs.writeFileSync(path.join(home, 'usage.jsonl'), [1, 2, 3].flatMap(() => [row('fast', 30, 0.07), row('pricey', 90, 0.25), row('free', 150, 0)]).join('\n') + '\n');
  assert.equal(speedStats(['pricey'], 'build').pricey.cost, 0.25);
  const { dir } = makeRepo();
  const cfg = loadConfig(dir);
  cfg.providers = Object.fromEntries(['fast', 'pricey', 'free'].map((n) => [n, { type: 'cli', enabled: true, bin: 'node' }]));
  cfg.roles = { ...cfg.roles, build: ['fast', 'pricey', 'free'] };
  const items = ['T1', 'T2', 'T3'].map((id) => ({ id, role: 'build', files: ['src/x.js'], section: `### ${id}: x\n- **files:** \`src/x.js\`` }));
  assert.deepEqual(spreadChains(cfg, items).map((t) => t.chain[0]), ['fast', 'fast', 'free'], 'balanced: the third goes to the free route');
  cfg.settings = { ...cfg.settings, maxParallelPerProvider: 2 };
  assert.deepEqual(spreadChains(cfg, items, { priority: 'speed' }).map((t) => t.chain[0]), ['fast', 'fast', 'pricey'], 'speed: the faster one');
});

test('cold start: a provider with no history counts as average, so it gets tried and measured; an unreliable one stays last', async () => {
  const { expectedSeconds } = await import('../src/selector.js');
  usage([['slow', true, 200], ['slow', true, 190], ['slow', true, 210], ['fast', true, 35], ['fast', true, 30], ['fast', true, 40], ['flaky', true, 5], ['flaky', false, 3], ['flaky', false, 3]]);
  const secs = expectedSeconds(speedStats(['slow', 'fast', 'flaky', 'fresh'], 'build'), ['slow', 'fast', 'flaky', 'fresh']);
  assert.deepEqual(['fast', 'fresh', 'slow', 'flaky'].map(secs), [35, 117.5, 200, Infinity]);
  const order = smartOrder([agent('slow'), agent('flaky'), agent('fresh'), agent('fast')], { role: 'build', mode: 'write', body: 'x', files: ['src/a.js'] });
  assert.deepEqual(order.chain.map((e) => e.name), ['fast', 'fresh', 'slow', 'flaky'], 'the new one before the slow one, not last');
  assert.match(order.note, /fresh \(new: no history yet\)/);
  const { dir } = makeRepo();
  const cfg = loadConfig(dir);
  cfg.providers = { slow: { type: 'cli', enabled: true, bin: 'node' }, fast: { type: 'cli', enabled: true, bin: 'node' }, fresh: { type: 'cli', enabled: true, bin: 'node' } };
  cfg.roles = { ...cfg.roles, build: ['slow', 'fast', 'fresh'] };
  const items = ['T1', 'T2', 'T3', 'T4'].map((id) => ({ id, role: 'build', files: ['src/x.js'], section: `### ${id}: x\n- **files:** \`src/x.js\`` }));
  assert.deepEqual(spreadChains(cfg, items).map((t) => t.chain[0]), ['fast', 'fast', 'fresh', 'fresh'], 'the new provider gets the work the fast one has no room for');
});

test('a route whose recent work mostly failed goes after the reliable ones, even when it is free; speed puts the fastest first', () => {
  const chat = (name) => ({ name, p: { type: 'openai', enabled: true, baseUrl: 'https://x.test/v1', free: true } });
  // free API route: replies, but its work failed verify 7 times in 10 (B2: NVIDIA went first on every small task)
  usage([...Array.from({ length: 7 }, () => ['nim', false, 60, 'build', 'verify failed']), ['nim', true, 50], ['nim', true, 40], ['nim', true, 45],
    ['codex', true, 55], ['codex', true, 50], ['codex', true, 48], ['free2', true, 90], ['free2', true, 95], ['free2', true, 100]]);
  const task = { role: 'build', mode: 'write', body: 'x', files: ['src/a.js'] };
  const o = smartOrder([chat('nim'), agent('codex'), chat('free2')], task);
  assert.deepEqual(o.chain.map((e) => e.name), ['free2', 'codex', 'nim'], 'a reliable free route still goes first; the unreliable one goes last');
  assert.match(o.note, /after the reliable ones: nim \(30% of recent work passed\)/);
  const s = smartOrder([chat('nim'), agent('codex'), chat('free2')], { ...task, priority: 'speed' });
  assert.deepEqual(s.chain.map((e) => e.name), ['codex', 'free2', 'nim'], 'speed: the faster agent before the slower free route');
  assert.match(s.note, /priority speed: fastest reliable first/);
  const big = smartOrder([chat('nim'), agent('codex')], { ...task, files: ['a.js', 'b.js', 'c.js'] });
  assert.deepEqual(big.chain.map((e) => e.name), ['codex', 'nim']);
});
