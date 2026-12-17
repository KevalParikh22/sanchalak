import test from 'node:test';
import assert from 'node:assert/strict';
import { CLAUDE_PRICES, claudePrice, priceClaude, workerListPrice } from '../src/prices.js';

test('Claude price table exposes the configured model rates', () => {
  assert.equal(CLAUDE_PRICES['claude-fable-5-2'].input, 8);
  assert.equal(CLAUDE_PRICES['claude-haiku-5-5'].output, 0.50);
  assert.deepEqual(claudePrice('claude-opus-5-5-20261101'), {
    input: 4, output: 20, cacheRead: 0.20, cacheWrite: 5,
  });
  assert.equal(claudePrice('claude-opus-5').input, 5);
  assert.equal(claudePrice('claude-opus-5-5-extra').input, 4);
});

test('unknown and synthetic Claude models have no price', () => {
  assert.equal(claudePrice('<synthetic>'), null);
  assert.equal(claudePrice('unknown-model'), null);
  assert.equal(claudePrice(null), null);
});

test('Claude cost prices input, output, cache reads, and cache writes separately', () => {
  assert.equal(priceClaude('claude-sonnet-5-5', {
    input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6,
  }), 14.6);
  assert.equal(priceClaude('unknown-model', { input: 1 }), null);
  assert.equal(priceClaude('claude-sonnet-5-5', null), null);
});

test('worker list prices use defaults and allow per-provider overrides', () => {
  assert.deepEqual(workerListPrice('codex-cli', {}), { input: 1.25, output: 10, cacheRead: 0.125 });
  assert.deepEqual(workerListPrice('antigravity-cli', {}), { input: 1.25, output: 10, cacheRead: 0.125 });
  assert.equal(workerListPrice('codex-cli', {
    listPrices: { 'codex-cli': { input: 2, output: 8 } },
  }).output, 8);
  assert.deepEqual(workerListPrice('codex-cli', {
    listPrices: { 'codex-cli': { output: 8 } },
  }), { input: 1.25, output: 8, cacheRead: 0.125 });
  assert.equal(workerListPrice('opencode', {}), null);
});
