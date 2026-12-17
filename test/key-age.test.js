import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isolateHome } from './helpers.js';

const home = isolateHome();
const { GLOBAL_SECRETS, loadConfig, secretsMeta, writeSecrets } = await import('../src/config.js');
const { keyList } = await import('../src/setup.js');
const { doctorData } = await import('../src/doctor.js');
const metaFile = `${home}/secrets-meta.json`;

test('saving keys records dates without values and removing keys drops metadata', () => {
  const value = 'private-test-secret-value';
  writeSecrets({ GROQ_API_KEY: value });
  const meta = secretsMeta();
  assert.ok(meta.GROQ_API_KEY.setAt);
  assert.ok(Number.isFinite(Date.parse(meta.GROQ_API_KEY.setAt)));
  if (process.platform !== 'win32') assert.equal(fs.statSync(metaFile).mode & 0o777, 0o600); // Windows has no unix modes
  assert.equal(fs.readFileSync(metaFile, 'utf8').includes(value), false);
  assert.equal(fs.existsSync(GLOBAL_SECRETS), true);
  writeSecrets({ GROQ_API_KEY: null });
  assert.equal(secretsMeta().GROQ_API_KEY, undefined);
});

test('keyList exposes the saved set date', () => {
  writeSecrets({ GROQ_API_KEY: 'private-test-secret-value' });
  const item = keyList(loadConfig(home)).find((key) => key.name === 'GROQ_API_KEY');
  assert.ok(item.setAt);
  assert.equal(Number.isFinite(Date.parse(item.setAt)), true);
});

test('doctor warns for keys older than the configured maximum age only', async () => {
  writeSecrets({ GROQ_API_KEY: 'private-test-secret-value', OPENROUTER_API_KEY: 'another-private-test-value' });
  const meta = secretsMeta();
  meta.GROQ_API_KEY.setAt = new Date(Date.now() - 200 * 86400000).toISOString();
  meta.OPENROUTER_API_KEY.setAt = new Date().toISOString();
  fs.writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(metaFile, 0o600);
  const { ctrlIssues } = await doctorData(loadConfig(home));
  const old = ctrlIssues.find((issue) => issue.problem === 'GROQ_API_KEY was set 200 days ago');
  assert.equal(old?.level, 'warn');
  assert.equal(old?.fix, 'rotate it at the provider, then: sanchalak keys set GROQ_API_KEY');
  assert.equal(ctrlIssues.some((issue) => issue.problem.startsWith('OPENROUTER_API_KEY was set')), false);
});
