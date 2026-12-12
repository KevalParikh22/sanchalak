import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const CLI = fileURLToPath(new URL('../bin/sanchalak.js', import.meta.url));
const KEY = 'zq9-live-key-value-0099';
const { dir } = makeRepo({ files: { 'src/a.js': 'export const a = 1;\n' } });
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString();
git('add', '-A'); git('commit', '-qm', 'base', '--allow-empty');
const base = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
for (const b of ['sanchalak/T1', 'sanchalak/T2']) {
  git('checkout', '-q', '-b', b, base);
  fs.writeFileSync(path.join(dir, 'src/a.js'), `export const a = 2; // ${b}\n`);
  git('commit', '-qam', b);
}
git('checkout', '-q', base);
const run = path.join(dir, '.sanchalak/runs/20260101-000000-build-T1');
fs.mkdirSync(run, { recursive: true });
fs.writeFileSync(path.join(run, 'summary.json'), JSON.stringify({ worktree: { id: 'T1', branch: 'sanchalak/T1' }, verify: { status: 'PASS', cmd: 'npm test' } }));
fs.writeFileSync(path.join(run, 'report.md'), `## RESULT: DONE\nchanged a; the key was ${KEY}\n`);
fs.writeFileSync(path.join(run, 'test-report.md'), '# Test report\nTester: kilo; implementer checked: codex\n');
const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, MY_SERVICE_TOKEN: KEY } });

test('sanchalak diff on a task branch prints both reports and verify before the diff, keys redacted', () => {
  const r = cli('diff', 'sanchalak/T1');
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout;
  assert.match(out, /## Change report[\s\S]*changed a[\s\S]*## Test report[\s\S]*Tester: kilo[\s\S]*verify: PASS \(npm test\)[\s\S]*## Diff[\s\S]*src\/a\.js/);
  assert.ok(out.indexOf('## Change report') < out.indexOf('export const a = 2'));
  assert.doesNotMatch(out, new RegExp(KEY));
  assert.match(out, /\[redacted\]/);
});

test('--no-reports prints the diff alone, and a branch without a run prints only the diff', () => {
  for (const args of [['diff', 'sanchalak/T1', '--no-reports'], ['diff', 'sanchalak/T2']]) {
    const r = cli(...args);
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /## Change report|## Test report/);
    assert.match(r.stdout, /export const a = 2/);
  }
});

function mcpDiff(args) {
  const env = { ...process.env, MY_SERVICE_TOKEN: KEY }; delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, [CLI, 'mcp'], { cwd: dir, env, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const reply = new Promise((resolve) => child.stdout.on('data', (d) => {
    buf += d;
    for (const line of buf.split('\n').slice(0, -1)) { const msg = JSON.parse(line); if (msg.id === 2) resolve(msg); }
  }));
  const send = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  send(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  send(2, 'tools/call', { name: 'sanchalak_diff', arguments: args });
  return reply.finally(() => child.stdin.end());
}

test('the MCP tool sanchalak_diff shows the reports first, redacted', async () => {
  const text = (await mcpDiff({ target: 'sanchalak/T1' })).result.content[0].text;
  assert.match(text, /## Change report[\s\S]*## Test report[\s\S]*## Diff[\s\S]*export const a = 2/);
  assert.doesNotMatch(text, new RegExp(KEY));
});

test('a diff target that looks like a git option is refused and writes nothing', async () => {
  const out = path.join(dir, 'written-by-git');
  const msg = await mcpDiff({ target: `--output=${out}..HEAD` });
  assert.ok(msg.result?.isError || msg.error, JSON.stringify(msg));
  assert.equal(fs.existsSync(out), false);
});
