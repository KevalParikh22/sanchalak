import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, tmpdir } from './helpers.js';

const globalDir = isolateHome();
const { scanSecrets, fixSecrets } = await import('../src/secretscan.js');
const { GLOBAL_DIR } = await import('../src/util.js');

test('scans run and dataset files and redacts findings while preserving modes', () => {
  const root = tmpdir('sanchalak-secret-scan-');
  const runDir = path.join(root, '.sanchalak', 'runs');
  fs.mkdirSync(runDir, { recursive: true });
  const file = path.join(runDir, 'run.jsonl');
  const value = 'test_secret_value_123456789';
  fs.writeFileSync(file, `{"token":"${value}"}\n{"note":"sk-12345678901234567890"}\nclean\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  fs.writeFileSync(path.join(runDir, 'clean.jsonl'), 'all clear\n');
  const secrets = [{ name: 'TEST_API_KEY', value }];

  const findings = scanSecrets({ root, secrets });
  assert.deepEqual(findings, [
    { file, line: 1, what: 'your key TEST_API_KEY' },
    { file, line: 2, what: 'a key-shaped string' },
  ]);
  assert.equal(JSON.stringify(findings).includes(value), false);

  assert.deepEqual(fixSecrets(findings, secrets), [file]);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const after = fs.readFileSync(file, 'utf8');
  assert.equal(after.includes(value), false);
  assert.equal(after.includes('sk-12345678901234567890'), false);
  assert.deepEqual(scanSecrets({ root, secrets }), []);

  // The scan also includes the two global state files, which are absent in this isolated home.
  assert.equal(GLOBAL_DIR, globalDir);
});
