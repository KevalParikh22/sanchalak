import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sanchalak-slots-'));
process.env.SANCHALAK_HOME = home;
const { withSlot } = await import('../src/cooldowns.js');
// a file:// URL, not a path: import() of a bare Windows path (D:\…) fails
const entry = new URL('../src/cooldowns.js', import.meta.url).href;
const slotDir = (name) => path.join(home, 'slots', name.replace(/[^a-zA-Z0-9._-]/g, ''));
const waitFor = async (file) => {
  for (let i = 0; i < 500; i++) { // up to 5 s: a child node process starts slowly when the whole suite runs
    if (fs.existsSync(file)) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${file}`);
};
const child = (code, args = []) => spawn(process.execPath, ['--input-type=module', '-e', code, entry, ...args], {
  env: { ...process.env, SANCHALAK_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'],
});
const exited = (proc) => new Promise((resolve, reject) => {
  let stderr = '';
  proc.stderr.on('data', (chunk) => { stderr += chunk; });
  proc.once('error', reject);
  proc.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`child exited ${code}: ${stderr}`)));
});

test('a second process waits for a held slot and runs after release', async () => {
  const ready = path.join(home, 'ready'), release = path.join(home, 'release');
  const first = child(`import fs from 'node:fs'; const { withSlot } = await import(process.argv[1]); await withSlot('provider', 1, async () => { fs.writeFileSync(${JSON.stringify(ready)}, ''); while (!fs.existsSync(${JSON.stringify(release)})) await new Promise(r => setTimeout(r, 10)); });`);
  await waitFor(ready);
  const ran = path.join(home, 'ran');
  const waiting = path.join(home, 'waiting');
  const second = child(`import fs from 'node:fs'; const { withSlot } = await import(process.argv[1]); let waits = 0; await withSlot('provider', 1, async () => fs.writeFileSync(${JSON.stringify(ran)}, ''), () => { waits++; fs.writeFileSync(${JSON.stringify(waiting)}, String(waits)); });`);
  await waitFor(waiting); // the second process has reached the held slot and is waiting
  const ranBeforeRelease = fs.existsSync(ran);
  const waitCount = fs.existsSync(waiting) ? fs.readFileSync(waiting, 'utf8') : '0';
  fs.writeFileSync(release, '');
  await Promise.all([exited(first), exited(second)]);
  assert.equal(ranBeforeRelease, false);
  assert.equal(fs.existsSync(ran), true);
  assert.equal(waitCount, '1');
});

test('a slot owned by a dead pid is reclaimed', async () => {
  const dir = slotDir('stale');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'slot-0'), '999999999 0');
  await withSlot('stale', 1, async () => {
    assert.equal(fs.existsSync(path.join(dir, 'slot-0')), true);
  });
});

test('a slot older than six hours is reclaimed', async () => {
  const dir = slotDir('old');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'slot-0');
  fs.writeFileSync(file, `${process.pid} 0`);
  const old = new Date(Date.now() - 7 * 60 * 60 * 1000);
  fs.utimesSync(file, old, old);
  await withSlot('old', 1, async () => assert.equal(fs.existsSync(file), true));
});

test('a throwing function releases its slot', async () => {
  await assert.rejects(withSlot('throws', 1, async () => { throw new Error('boom'); }), /boom/);
  const dir = slotDir('throws');
  assert.equal(fs.readdirSync(dir).length, 0);
});

test('provider names cannot escape the slots folder', async () => {
  await withSlot('../outside', 1, async () => {});
  assert.equal(fs.existsSync(path.join(home, 'outside')), false);
  assert.ok(fs.existsSync(path.join(home, 'slots', '..outside')));
});

test('zero or missing limits skip slot files', async () => {
  await withSlot('unlimited', 0, async () => {});
  await withSlot('also-unlimited', undefined, async () => {});
  assert.equal(fs.existsSync(slotDir('unlimited')), false);
  assert.equal(fs.existsSync(slotDir('also-unlimited')), false);
});
