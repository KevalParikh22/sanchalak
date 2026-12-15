import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sanchalak-secure-perms-'));
process.env.SANCHALAK_HOME = home;

const { GLOBAL_SECRETS, loadConfig, writeSecrets } = await import('../src/config.js');
const { setupGlobal } = await import('../src/init.js');
const { doctorData } = await import('../src/doctor.js');

test('writing secrets secures an existing global folder and secrets file', { skip: process.platform === 'win32' }, () => {
  fs.chmodSync(home, 0o775);
  writeSecrets({ TEST_SECRET: 'value' });
  assert.equal(fs.statSync(home).mode & 0o777, 0o700);
  assert.equal(fs.statSync(GLOBAL_SECRETS).mode & 0o777, 0o600);
});

test('global setup secures its folder when creating secrets.env', { skip: process.platform === 'win32' }, () => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(home, { mode: 0o775 });
  setupGlobal();
  assert.equal(fs.statSync(home).mode & 0o777, 0o700);
  assert.equal(fs.statSync(GLOBAL_SECRETS).mode & 0o777, 0o600);
});

test('doctor warns for accessible global folder and secrets file, and is clear when private', { skip: process.platform === 'win32' }, async () => {
  fs.chmodSync(home, 0o775);
  fs.chmodSync(GLOBAL_SECRETS, 0o644);
  const cfg = loadConfig(home);
  const insecure = await doctorData(cfg);
  const folderIssue = insecure.ctrlIssues.find((issue) => issue.file === home);
  const secretsIssue = insecure.ctrlIssues.find((issue) => issue.file === GLOBAL_SECRETS);
  assert.equal(folderIssue?.level, 'warn');
  assert.match(folderIssue?.problem, /others on this machine can list/);
  assert.equal(folderIssue?.fix, `chmod 700 ${home}`);
  assert.equal(secretsIssue?.level, 'warn');
  assert.match(secretsIssue?.problem, /others on this machine can read/);
  assert.equal(secretsIssue?.fix, `chmod 600 ${GLOBAL_SECRETS}`);

  fs.chmodSync(home, 0o700);
  fs.chmodSync(GLOBAL_SECRETS, 0o600);
  const secure = await doctorData(cfg);
  assert.equal(secure.ctrlIssues.some((issue) => issue.file === home || issue.file === GLOBAL_SECRETS), false);
});

test('doctor warns when the verify command needs a program that is not installed', async () => {
  const cfg = loadConfig(home);
  const bad = await doctorData({ ...cfg, settings: { ...cfg.settings, verify: 'no-such-tool-xyz run test' } });
  const issue = bad.ctrlIssues.find((i) => i.file === 'verify');
  assert.equal(issue?.level, 'warn');
  assert.match(issue.problem, /no-such-tool-xyz/);
  assert.equal(bad.problems, (await doctorData({ ...cfg, settings: { ...cfg.settings, verify: 'npm test' } })).problems, 'a warning, not a problem');
});
