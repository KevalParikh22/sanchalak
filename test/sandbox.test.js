import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { which } from '../src/util.js';
import { sandboxKind, sandboxArgv, linkedTargets, runSandboxed } from '../src/sandbox.js';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const has = (list) => (n) => (list.includes(n) ? `/usr/bin/${n}` : null);

test('sandbox choice: bwrap by default where it works, env wins, auto picks bwrap on Linux, a missing named one is an error', () => {
  const works = () => true, broken = () => false;
  assert.deepEqual(sandboxKind({}, { env: {}, which: has(['bwrap']), platform: 'linux', probe: works }), { kind: 'bwrap' });
  assert.deepEqual(sandboxKind({}, { env: {}, which: has(['bwrap']), platform: 'linux', probe: broken }), { kind: null }, 'installed but refused by the kernel: unsandboxed');
  assert.deepEqual(sandboxKind({}, { env: {}, which: has(['docker', 'podman']), platform: 'linux', probe: works }), { kind: null }, 'no container unless asked');
  assert.deepEqual(sandboxKind({}, { env: {}, which: has(['docker']), platform: 'darwin', probe: works }), { kind: null });
  assert.deepEqual(sandboxKind({ sandbox: 'off' }, { env: {}, which: has(['bwrap']), platform: 'linux', probe: works }), { kind: null });
  assert.deepEqual(sandboxKind({ sandbox: 'auto' }, { env: {}, which: has(['docker', 'bwrap']), platform: 'linux' }), { kind: 'bwrap' });
  assert.deepEqual(sandboxKind({ sandbox: 'auto' }, { env: {}, which: has(['docker', 'bwrap']), platform: 'darwin' }), { kind: 'docker' });
  assert.equal(sandboxKind({ sandbox: 'auto' }, { env: {}, which: has([]) }).kind, null);
  assert.equal(sandboxKind({ sandbox: 'off' }, { env: { SANCHALAK_SANDBOX: 'bwrap' }, which: has(['bwrap']), platform: 'linux' }).kind, 'bwrap');
  assert.match(sandboxKind({ sandbox: 'docker' }, { env: {}, which: has([]) }).error, /"docker" is not installed/);
  assert.match(sandboxKind({ sandbox: 'bwrap' }, { env: {}, which: has(['bwrap']), platform: 'darwin' }).error, /Linux only/);
});

test('bwrap argv: home hidden, then read-only binds, then the task folder writable last', { skip: process.platform === 'win32' }, () => {
  const home = tmp('sb-home-'), cwd = tmp('sb-cwd-'), bin = path.join(home, '.nvm/bin');
  fs.mkdirSync(bin, { recursive: true });
  const { file, args } = sandboxArgv('bwrap', { line: 'npm test', cwd, home, env: { HOME: home }, path: `${bin}:/usr/bin` });
  assert.equal(file, 'bwrap');
  const s = args.join(' ');
  for (const must of ['--unshare-all', '--new-session', '--ro-bind / /', '--tmpfs /tmp', `--tmpfs ${home}`, `--ro-bind ${bin} ${bin}`, `--bind ${cwd} ${cwd}`, '--setenv HOME /tmp']) assert.ok(s.includes(must), must);
  assert.ok(s.indexOf(`--tmpfs ${home}`) < s.indexOf(`--ro-bind ${bin}`), 'home hidden before its bins come back');
  assert.ok(s.lastIndexOf('--bind') === s.indexOf(`--bind ${cwd}`), 'the task folder is the last bind');
  assert.deepEqual(args.slice(-3), ['bash', '-c', 'npm test']);
});

test('docker argv: no network, same-path mounts, env names only, an image with bash', () => {
  const cwd = tmp('sb-cwd-');
  const { file, args } = sandboxArgv('docker', { line: 'npm test', cwd, env: { OPENAI_API_KEY: 'sk-secret', CI: '1' }, uid: 1000, gid: 1000 });
  assert.equal(file, 'docker');
  const s = args.join(' ');
  for (const must of ['--network none', `-v ${cwd}:${cwd}`, `-w ${cwd}`, '-e CI', 'docker.io/library/node:22-bookworm bash -c npm test']) assert.ok(s.includes(must), must);
  assert.ok(!s.includes('sk-secret'), 'env values never in argv');
});

test('a missing named sandbox runs nothing and fails', async () => {
  let ran = false;
  const r = await runSandboxed('touch ran', { cwd: tmp('sb-'), env: {}, settings: { sandbox: 'podman' }, runShell: async () => { ran = true; return { code: 0 }; } });
  if (which('podman')) return;
  assert.equal(ran, false);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not installed: the command was not run/);
});

test('off runs the command as today and says it was not sandboxed', async () => {
  const cwd = tmp('sb-');
  const r = await runSandboxed('echo hi > out.txt', { cwd, env: process.env, settings: { sandbox: 'off' } });
  assert.equal(r.code, 0);
  assert.equal(r.sandbox, 'none');
  assert.equal(fs.readFileSync(path.join(cwd, 'out.txt'), 'utf8').trimEnd(), 'hi');
});

test('linkedTargets finds dependency folders linked from outside', () => {
  const cwd = tmp('sb-wt-'), deps = tmp('sb-deps-');
  fs.symlinkSync(deps, path.join(cwd, 'node_modules'), 'dir');
  assert.deepEqual(linkedTargets(cwd), [fs.realpathSync(deps)]);
});

test('real bwrap: your home is unreadable, only the task folder is writable, no network, node and linked deps work', { skip: process.platform !== 'linux' || !which('bwrap') || process.env.SANCHALAK_SANDBOXED === '1' }, async () => {
  const home = tmp('sb-realhome-'), cwd = tmp('sb-task-'), deps = tmp('sb-deps-');
  const secret = path.join(home, 'secrets.env');
  fs.writeFileSync(secret, 'OPENAI_API_KEY=sk-private');
  fs.writeFileSync(path.join(deps, 'dep.js'), 'module.exports = 42;\n');
  fs.symlinkSync(deps, path.join(cwd, 'node_modules'), 'dir');
  const real = os.homedir();
  const sh = (line) => runSandboxed(line, { cwd, env: { ...process.env, HOME: home }, settings: { sandbox: 'bwrap' } });
  const planted = await sh(`cat ${JSON.stringify(secret)}`);
  assert.notEqual(planted.code, 0, 'a file in HOME, read by its full path');
  assert.ok(!planted.stdout.includes('sk-private'));
  // your real home shows only the PATH folders put back read-only (so tools there still run), nothing else
  const allowed = new Set((process.env.PATH || '').split(path.delimiter).filter((d) => d.startsWith(real + path.sep)).map((d) => d.slice(real.length + 1).split(path.sep)[0]));
  const seen = (await sh(`ls -A ${JSON.stringify(real)}`)).stdout.split('\n').filter(Boolean);
  assert.deepEqual(seen.filter((n) => !allowed.has(n)), [], 'nothing else of your home is visible');
  assert.notEqual((await sh(`ls ${JSON.stringify(path.join(real, '.ssh'))} ${JSON.stringify(path.join(real, '.config'))}`)).code, 0, '~/.ssh and ~/.config are not there');
  const outside = tmp('sb-outside-');
  assert.notEqual((await sh(`touch ${JSON.stringify(path.join(outside, 'x'))}`)).code, 0, 'no writes outside the task folder');
  assert.equal((await sh('touch inside && test -f inside')).code, 0, 'writes in the task folder');
  assert.equal((await sh('echo ok > /tmp/scratch && cat /tmp/scratch')).stdout.trim(), 'ok', '/tmp is writable (its own)');
  assert.equal((await sh(`node -e "process.exit(require('${path.join(cwd, 'node_modules/dep.js')}') === 42 ? 0 : 3)"`)).code, 0, 'node and linked deps');
  const net = await sh(`node -e "const s=require('net').connect(80,'1.1.1.1');s.setTimeout(2000,()=>process.exit(2));s.on('connect',()=>process.exit(0));s.on('error',()=>process.exit(1))"`);
  assert.notEqual(net.code, 0, 'no network');
  assert.equal((await sh('echo $HOME')).stdout.trim(), '/tmp');
});

test('real bwrap: git works in a worktree whose main checkout is hidden, and its refs stay read-only', { skip: process.platform !== 'linux' || !which('bwrap') || process.env.SANCHALAK_SANDBOXED === '1' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const main = tmp('sb-main-'), wt = path.join(tmp('sb-wts-'), 'w');
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' }).toString();
  git(main, 'init', '-q'); git(main, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'first');
  git(main, 'worktree', 'add', '-q', wt);
  // /tmp is a fresh tmpfs inside bwrap, so the main checkout there is hidden like one under your home would be
  const sh = (line) => runSandboxed(line, { cwd: wt, env: process.env, settings: { sandbox: 'bwrap' } });
  const log = await sh('git log --oneline');
  assert.equal(log.code, 0, log.stderr);
  assert.match(log.stdout, /first/);
  assert.notEqual((await sh('git -c user.email=t@t -c user.name=t commit -q --allow-empty -m x')).code, 0, 'no commits from inside');
});

test('inside one of our sandboxes, no nested sandbox is attempted', () => {
  const has = () => true;
  assert.deepEqual(sandboxKind({ sandbox: 'auto' }, { env: { SANCHALAK_SANDBOXED: '1' }, which: has, platform: 'linux' }), { kind: null, note: 'already inside a sandbox' });
  assert.deepEqual(sandboxKind({ sandbox: 'bwrap' }, { env: { SANCHALAK_SANDBOXED: '1' }, which: has, platform: 'linux' }).kind, null);
  assert.ok(sandboxArgv('bwrap', { line: 'x', cwd: tmp('sb-mark-'), env: {}, path: '/usr/bin' }).args.join(' ').includes('--setenv SANCHALAK_SANDBOXED 1'));
});

test('podman keeps your user id inside, so the task folder stays writable and its files stay yours; docker gets no such flag', () => {
  const cwd = tmp('sb-podman-');
  assert.ok(sandboxArgv('podman', { line: 'x', cwd, env: {}, uid: 1000, gid: 1000 }).args.includes('--userns=keep-id'));
  assert.ok(!sandboxArgv('docker', { line: 'x', cwd, env: {}, uid: 1000, gid: 1000 }).args.includes('--userns=keep-id'));
});

test('real podman: writes in the task folder (owned by you), cannot read your home or reach the network', { skip: process.platform !== 'linux' || !which('podman') || process.env.SANCHALAK_SANDBOXED === '1' || !!process.env.CI }, async () => {
  // podman reads HOME for its own image store, so keep the real one; the secret sits in a folder outside the task instead
  const home = tmp('sb-phome-'), cwd = tmp('sb-ptask-');
  fs.writeFileSync(path.join(home, 'planted'), 'secret');
  const env = process.env;
  const run = (line) => runSandboxed(line, { cwd, env, settings: { sandbox: 'podman' } });
  const w = await run('node -e "require(\'fs\').writeFileSync(\'out.txt\', \'ok\')"');
  assert.equal(w.code, 0, 'writes in the task folder');
  assert.equal(fs.statSync(path.join(cwd, 'out.txt')).uid, process.getuid(), 'the file is yours on the host');
  assert.notEqual((await run(`cat ${path.join(home, 'planted')}`)).code, 0, 'home is hidden');
  assert.notEqual((await run('node -e "require(\'net\').connect(80,\'1.1.1.1\').on(\'connect\',()=>process.exit(0)).on(\'error\',()=>process.exit(1)).setTimeout(3000,()=>process.exit(1))"')).code, 0, 'no network');
});

// Docker Engine itself (not podman's docker-compatible CLI): GitHub's Ubuntu runners have it, so CI runs this
const dockerUp = () => { try { return !!which('docker') && spawnSync('docker', ['info'], { stdio: 'ignore', timeout: 20_000 }).status === 0; } catch { return false; } };
test('real docker: files stay yours, home hidden, no network, env values reach it, linked deps and git in a worktree work', { skip: process.platform !== 'linux' || process.env.SANCHALAK_SANDBOXED === '1' || !dockerUp(), timeout: 600_000 }, async () => {
  const home = tmp('sb-dhome-'), deps = tmp('sb-ddeps-');
  fs.writeFileSync(path.join(home, 'planted'), 'secret');
  fs.writeFileSync(path.join(deps, 'dep.js'), 'module.exports = 42;\n');
  const main = tmp('sb-dmain-'), cwd = path.join(tmp('sb-dwts-'), 'w');
  const git = (dir, ...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString();
  git(main, 'init', '-q'); git(main, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'first');
  git(main, 'worktree', 'add', '-q', cwd);
  fs.symlinkSync(deps, path.join(cwd, 'node_modules'), 'dir');
  const env = { ...process.env, SB_PROBE: 'from-host' };
  const run = (line) => runSandboxed(line, { cwd, env, settings: { sandbox: 'docker' }, timeoutMs: 540_000 });
  const w = await run('node -e "require(\'fs\').writeFileSync(\'out.txt\', \'ok\')"'); // the first call may pull the image
  assert.equal(w.code, 0, w.stderr);
  assert.equal(w.sandbox, 'docker');
  assert.equal(fs.statSync(path.join(cwd, 'out.txt')).uid, process.getuid(), 'the file is yours on the host');
  assert.notEqual((await run(`cat ${path.join(home, 'planted')}`)).code, 0, 'home is hidden');
  assert.notEqual((await run('node -e "require(\'net\').connect(80,\'1.1.1.1\').on(\'connect\',()=>process.exit(0)).on(\'error\',()=>process.exit(1)).setTimeout(3000,()=>process.exit(1))"')).code, 0, 'no network');
  assert.equal((await run('echo $SB_PROBE')).stdout.trim(), 'from-host', 'env values pass by name');
  assert.equal((await run(`node -e "process.exit(require('${path.join(cwd, 'node_modules/dep.js')}') === 42 ? 0 : 3)"`)).code, 0, 'linked deps');
  const log = await run('git log --oneline');
  assert.equal(log.code, 0, log.stderr);
  assert.match(log.stdout, /first/, 'git history through the read-only main checkout');
  assert.notEqual((await run('touch /outside-task')).code, 0, 'nothing writable outside the task folder');
});

test('the verify line names the sandbox, and a sandboxed failure says how to turn it off', async () => {
  const { sandboxNote } = await import('../src/verify.js');
  assert.equal(sandboxNote({ status: 'PASS', sandbox: 'none' }), '');
  assert.equal(sandboxNote({ status: 'PASS', sandbox: 'bwrap' }), ' (sandbox: bwrap, no network)');
  assert.match(sandboxNote({ status: 'FAIL', sandbox: 'bwrap' }), /SANCHALAK_SANDBOX=off/);
  assert.equal(sandboxNote({ status: 'FAIL', sandbox: 'none', sandboxError: 'sandbox "docker" is not installed' }), ' (sandbox: sandbox "docker" is not installed)');
});
