import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, tmpdir } from './helpers.js';

isolateHome();
const { missingVerifyTools, verifyToolWarning } = await import('../src/verify.js');

test('a verify command names the programs that are not installed', () => {
  assert.deepEqual(missingVerifyTools('npm run lint && node --test'), []);
  assert.deepEqual(missingVerifyTools('no-such-tool-xyz run lint && npm test | no-such-tool-xyz'), ['no-such-tool-xyz']);
  assert.deepEqual(missingVerifyTools('CI=1 FOO=bar no-such-tool-xyz test; cd sub && echo ok'), ['no-such-tool-xyz'], 'env assignments and builtins are skipped');
  assert.deepEqual(missingVerifyTools('<command>'), [], 'a placeholder is left to plan check');
  assert.deepEqual(missingVerifyTools(''), []);
});

test('a relative program path is checked against the project', () => {
  const root = tmpdir('verify-tools-');
  const bin = path.join(root, 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  assert.deepEqual(missingVerifyTools('node_modules/.bin/vitest run', root), ['node_modules/.bin/vitest']);
  fs.writeFileSync(path.join(bin, 'vitest'), '#!/bin/sh\n', { mode: 0o755 });
  if (process.platform !== 'win32') assert.deepEqual(missingVerifyTools('node_modules/.bin/vitest run', root), []);
});

test('the warning names the command and how to fix it', () => {
  assert.equal(verifyToolWarning('npm test'), null);
  assert.match(verifyToolWarning('no-such-tool-xyz test'), /needs no-such-tool-xyz.*sanchalak init --verify/);
});
