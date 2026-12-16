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
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600); // Windows has no permission bits
  const after = fs.readFileSync(file, 'utf8');
  assert.equal(after.includes(value), false);
  assert.equal(after.includes('sk-12345678901234567890'), false);
  assert.deepEqual(scanSecrets({ root, secrets }), []);

  // The scan also includes the two global state files, which are absent in this isolated home.
  assert.equal(GLOBAL_DIR, globalDir);
});

test('a symlinked runs folder is not followed', { skip: process.platform === 'win32' }, () => {
  const root = tmpdir('sanchalak-secret-link-');
  const outside = tmpdir('sanchalak-secret-outside-');
  fs.writeFileSync(path.join(outside, 'x.log'), 'sk-12345678901234567890\n');
  fs.mkdirSync(path.join(root, '.sanchalak'), { recursive: true });
  fs.symlinkSync(outside, path.join(root, '.sanchalak', 'runs'));
  assert.deepEqual(scanSecrets({ root, secrets: [] }), []);
});

test('sanchalak keys scan --fix --json on the CLI', async () => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const root = tmpdir('sanchalak-secret-cli-');
  execFileSync('git', ['init', '-q'], { cwd: root });
  const value = 'cli_secret_value_123456789';
  fs.writeFileSync(path.join(GLOBAL_DIR, 'secrets.env'), `CLI_TEST_API_KEY=${value}\nPLACE_API_KEY=your-api-key-here\n`, { mode: 0o600 });
  const runDir = path.join(root, '.sanchalak', 'runs', 'r1');
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'w.log'), `got ${value}\nyour-api-key-here\n`);
  const cli = (...args) => spawnSync(process.execPath, [path.resolve('bin/sanchalak.js'), 'keys', 'scan', ...args], { cwd: root, env: { ...process.env, SANCHALAK_HOME: GLOBAL_DIR }, encoding: 'utf8' });
  const before = cli('--json');
  assert.equal(before.status, 1);
  assert.deepEqual(JSON.parse(before.stdout).map((f) => f.what), ['your key CLI_TEST_API_KEY'], 'a placeholder value is not a finding');
  assert.ok(!before.stdout.includes(value));
  const fixed = cli('--fix', '--json');
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.deepEqual(JSON.parse(fixed.stdout), []);
  assert.ok(!fs.readFileSync(path.join(runDir, 'w.log'), 'utf8').includes(value));
});
