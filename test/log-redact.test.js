import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome } from './helpers.js';

isolateHome();
const { writeSecrets, loadConfig } = await import('../src/config.js');
const { redactLoaded } = await import('../src/packet.js');
const { runVerify } = await import('../src/verify.js');
const { tmpdir } = await import('./helpers.js');

test('redactLoaded removes loaded secrets and key-shaped strings', () => {
  writeSecrets({ TEST_API_KEY: 'value-of-test-key-123' });
  loadConfig();
  const redacted = redactLoaded('x value-of-test-key-123 y sk-abcdefghijklmnopqrstuv');
  assert.doesNotMatch(redacted, /value-of-test-key-123|sk-abcdefghijklmnopqrstuv/);
  assert.match(redacted, /\[redacted\]/);
  assert.equal(redactLoaded('abc'), 'abc');
});

test('runVerify redacts a loaded key echoed by its verify command', async () => {
  const key = 'loaded-verify-key-value-123';
  writeSecrets({ TEST_API_KEY: key });
  loadConfig();
  const root = tmpdir('sanchalak-verify-redact-');
  const logFile = path.join(root, 'verify.log');
  const result = await runVerify(root, { verify: `node -e "console.log(process.argv[1])" ${key}` }, logFile);
  assert.equal(result.status, 'PASS');
  const log = fs.readFileSync(logFile, 'utf8');
  assert.doesNotMatch(log, new RegExp(key));
  assert.match(log, /\[redacted\]/);
  assert.doesNotMatch(result.tail, new RegExp(key), 'the tail stored in the run summary is redacted too');
});
