// A project whose code must not go to providers that may log or train on prompts: settings.blockPromptLogging.
import './isolate.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { privacyNote } from '../src/catalog.js';
import { resolveChain } from '../src/core.js';

test('privacyNote: catalog warnings, built-in aliases, OpenCode Zen models, and a per-provider override', () => {
  assert.match(privacyNote('kilo-free', { type: 'openai' }), /may log prompts/, 'alias → catalog entry');
  assert.match(privacyNote('my-kilo', { type: 'openai', catalog: 'kilo' }), /may log prompts/, 'added from the catalog');
  assert.match(privacyNote('opencode', { type: 'cli', preset: 'opencode', model: 'opencode/big-pickle' }), /training/);
  assert.equal(privacyNote('opencode', { type: 'cli', preset: 'opencode', model: 'anthropic/claude-sonnet-5-5' }), null, 'own key, not Zen');
  assert.equal(privacyNote('codex-cli', { type: 'cli', preset: 'codex' }), null);
  assert.equal(privacyNote('gemini-api', { type: 'openai', privacy: false }), null, 'a paid key can clear it');
  assert.equal(privacyNote('local-gw', { type: 'openai', privacy: 'Logs everything.' }), 'Logs everything.', 'or mark one');
});

test('blockPromptLogging skips those providers for every role; off, they are used as before', () => {
  const providers = {
    kilo: { type: 'openai', enabled: true, baseUrl: 'https://k', catalog: 'kilo', apiKeyOptional: true },
    local: { type: 'openai', enabled: true, baseUrl: 'http://localhost:1', catalog: 'ollama', apiKeyOptional: true },
  };
  const cfg = (settings) => ({ root: process.cwd(), providers, roles: { build: ['kilo', 'local'], review: ['kilo', 'local'] }, settings });
  for (const role of ['build', 'review']) {
    const on = resolveChain(cfg({ blockPromptLogging: true }), role);
    assert.match(on.find((c) => c.name === 'kilo').skip, /may log or train on prompts \(blockPromptLogging\)/);
    assert.equal(on.find((c) => c.name === 'local').skip, undefined);
    assert.equal(resolveChain(cfg({}), role).find((c) => c.name === 'kilo').skip, undefined);
  }
});
