// 7b: keys in the OS keychain. The keychain tool is faked: a script that keeps "service/account" → value in a JSON file
// and logs its argv, so the test can also prove a value never goes on a command line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, fakeBins, tmpdir } from './helpers.js';

const home = isolateHome();
const store = path.join(tmpdir('keychain-'), 'store.json');
process.env.FAKE_KEYCHAIN = store;
fakeBins({ 'secret-tool': `
const file = process.env.FAKE_KEYCHAIN; const db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { argv: [], keys: {} };
db.argv.push(args.join(' '));
const key = args[args.indexOf('account') + 1];
if (args[0] === 'store') { db.keys[key] = fs.readFileSync(0, 'utf8'); }
else if (args[0] === 'lookup') { if (db.keys[key] == null) { fs.writeFileSync(file, JSON.stringify(db)); process.exit(1); } process.stdout.write(db.keys[key]); }
else if (args[0] === 'clear') delete db.keys[key];
fs.writeFileSync(file, JSON.stringify(db));` });

const { writeSecrets, moveKeys, keyStore, GLOBAL_SECRETS } = await import('../src/config.js');
const { loadEnvFile, SECRET_VARS } = await import('../src/util.js');
const { keychainKind, clearKeychainCache } = await import('../src/keychain.js');
const db = () => JSON.parse(fs.readFileSync(store, 'utf8'));
const VALUE = 'gsk_' + 'testvalue0123456789abcdef';

test('keys move to the keychain and back; the file keeps only a placeholder; values never go on a command line', { skip: process.platform !== 'linux' }, () => {
  assert.equal(keychainKind(), 'secret-service');
  assert.equal(keyStore(), 'file', 'the file is the default');
  writeSecrets({ GROQ_API_KEY: VALUE });
  assert.match(fs.readFileSync(GLOBAL_SECRETS, 'utf8'), new RegExp(`GROQ_API_KEY=${VALUE}`));

  const { moved, inFile } = moveKeys('keychain');
  assert.deepEqual([moved, inFile], [['GROQ_API_KEY'], []]);
  assert.equal(keyStore(), 'keychain');
  const text = fs.readFileSync(GLOBAL_SECRETS, 'utf8');
  assert.match(text, /^GROQ_API_KEY=@keychain$/m);
  assert.ok(!text.includes(VALUE), 'the value left the file');
  assert.equal(db().keys.GROQ_API_KEY, VALUE);
  assert.ok(db().argv.every((a) => !a.includes(VALUE)), 'passed on stdin, not argv');

  // a fresh load reads it back from the keychain
  delete process.env.GROQ_API_KEY; clearKeychainCache();
  assert.equal(loadEnvFile(GLOBAL_SECRETS).GROQ_API_KEY, VALUE);
  assert.equal(process.env.GROQ_API_KEY, VALUE);
  assert.ok(SECRET_VARS.has('GROQ_API_KEY'));

  // a new key goes straight to the keychain; removing one clears it there too
  writeSecrets({ OPENROUTER_API_KEY: 'sk-or-' + 'v1abcdefghijklmnop' });
  assert.match(fs.readFileSync(GLOBAL_SECRETS, 'utf8'), /^OPENROUTER_API_KEY=@keychain$/m);
  writeSecrets({ OPENROUTER_API_KEY: null });
  assert.equal(db().keys.OPENROUTER_API_KEY, undefined);
  assert.throws(() => writeSecrets({ X_KEY: '@keychain' }), /placeholder/);

  // a key the keychain doesn't have stays unset (not the placeholder text)
  fs.appendFileSync(GLOBAL_SECRETS, 'MISSING_KEY=@keychain\n');
  delete process.env.MISSING_KEY; clearKeychainCache();
  assert.equal(loadEnvFile(GLOBAL_SECRETS).MISSING_KEY, undefined);
  assert.equal(process.env.MISSING_KEY, undefined);

  // back to the file
  delete process.env.GROQ_API_KEY; clearKeychainCache();
  assert.deepEqual(moveKeys('file').moved, ['GROQ_API_KEY']);
  assert.match(fs.readFileSync(GLOBAL_SECRETS, 'utf8'), new RegExp(`^GROQ_API_KEY=${VALUE}$`, 'm'));
  assert.equal(db().keys.GROQ_API_KEY, undefined, 'removed from the keychain');
  if (process.platform !== 'win32') assert.equal(fs.statSync(GLOBAL_SECRETS).mode & 0o777, 0o600);
});

test('no keychain: keys store keychain says so and nothing moves', () => {
  process.env.SANCHALAK_KEYCHAIN = 'off';
  try {
    assert.equal(keychainKind(), null);
    assert.throws(() => moveKeys('keychain'), /no keychain on this machine/);
    assert.equal(keyStore(), 'file');
  } finally { delete process.env.SANCHALAK_KEYCHAIN; }
});
