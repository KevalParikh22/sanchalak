import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolateHome } from './helpers.js';

isolateHome();
const { writeSecrets, loadConfig } = await import('../src/config.js');
const { redactLoaded } = await import('../src/packet.js');

test('redactLoaded removes loaded secrets and key-shaped strings', () => {
  writeSecrets({ TEST_API_KEY: 'value-of-test-key-123' });
  loadConfig();
  const redacted = redactLoaded('x value-of-test-key-123 y sk-abcdefghijklmnopqrstuv');
  assert.doesNotMatch(redacted, /value-of-test-key-123|sk-abcdefghijklmnopqrstuv/);
  assert.match(redacted, /\[redacted\]/);
  assert.equal(redactLoaded('abc'), 'abc');
});
