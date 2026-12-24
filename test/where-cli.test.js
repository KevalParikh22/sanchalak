import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolateHome, makeRepo } from './helpers.js';

const home = isolateHome();
const CLI = fileURLToPath(new URL('../bin/sanchalak.js', import.meta.url));
const { dir } = makeRepo({ files: {
  'src/price.js': 'export function formatPrice(cents) {\n  return `$${(cents / 100).toFixed(2)}`;\n}\n',
  'test/price.test.js': "import { formatPrice } from '../src/price.js';\n",
} });
const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });

test('sanchalak where --json gives the definition and its range', () => {
  const r = cli('where', 'formatPrice', '--json');
  assert.equal(r.status, 0, r.stderr);
  const [first] = JSON.parse(r.stdout);
  assert.deepEqual([first.file, first.start, first.end, first.tests], ['src/price.js', 1, 3, ['test/price.test.js']]);
});

test('sanchalak where without a query is a usage error', () => {
  const r = cli('where');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: sanchalak where/);
});

test('the MCP tool sanchalak_where answers with the formatted text', async () => {
  const env = { ...process.env, SANCHALAK_HOME: home }; delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, [CLI, 'mcp'], { cwd: dir, env, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const reply = new Promise((resolve) => child.stdout.on('data', (d) => {
    buf += d;
    for (const line of buf.split('\n').slice(0, -1)) { const msg = JSON.parse(line); if (msg.id === 2) resolve(msg); }
  }));
  const send = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  send(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  send(2, 'tools/call', { name: 'sanchalak_where', arguments: { query: 'formatPrice' } });
  const msg = await reply;
  child.stdin.end();
  assert.match(msg.result.content[0].text, /^src\/price\.js:1-3 {2}formatPrice \(function\)/);
  assert.ok(!msg.result.isError);
});
