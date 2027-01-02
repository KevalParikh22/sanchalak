import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, tmpdir } from './helpers.js';

const home = isolateHome();
const { claudeProjectDir, controllerUsage } = await import('../src/controllerusage.js');

const WIN = process.platform === 'win32';

test('Claude project directory uses the encoded absolute project path', () => {
  if (WIN) assert.equal(claudeProjectDir('C:\\Users\\k\\proj', 'C:\\h\\.claude'), 'C:\\h\\.claude\\projects\\C--Users-k-proj');
  else assert.equal(claudeProjectDir('/var/www/html/conductor-ai', '/h/.claude'), '/h/.claude/projects/-var-www-html-conductor-ai');
});

test('duplicate lines count a message once; invalid and out of window lines are skipped', () => {
  const claudeDir = tmpdir('claude-logs-');
  const root = '/var/www/html/conductor-ai';
  const dir = claudeProjectDir(root, claudeDir);
  fs.mkdirSync(dir, { recursive: true });
  const row = { type: 'assistant', timestamp: '2026-05-02T12:00:00Z', message: { id: 'same', model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 5 } } };
  const lines = [row, { ...row, timestamp: '2026-05-02T12:00:01Z' }, { ...row, timestamp: '2026-05-02T12:00:02Z' },
    { ...row, timestamp: '2026-05-01T23:59:59Z', message: { ...row.message, id: 'before' } },
    { ...row, timestamp: '2026-05-03T00:00:01Z', message: { ...row.message, id: 'after' } },
    { ...row, type: 'user', message: { ...row.message, id: 'user' } }, '{broken json'];
  fs.writeFileSync(path.join(dir, 'session.jsonl'), lines.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join('\n'));
  const result = controllerUsage(root, { since: '2026-05-02T00:00:00Z', until: '2026-05-03T00:00:00Z', claudeDir });
  assert.equal(result.turns, 1);
  assert.deepEqual(result.tokens, { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 });
  assert.equal(result.byModel['claude-sonnet-5-5'].turns, 1);
});

test('missing Claude project folder returns zero usage', () => {
  const result = controllerUsage('/not/a/project', { claudeDir: home });
  assert.equal(result.turns, 0);
  assert.equal(result.cost, 0);
  assert.equal(result.unpriced, 0);
  assert.deepEqual(result.byModel, {});
});

test('claudeProjectDir respects CLAUDE_CONFIG_DIR when claudeDir is omitted', () => {
  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = '/custom/claude-dir';
  try {
    // Windows resolves a rooted path onto the current drive (D:\\var\\www\\…), and Claude Code encodes it the same way
    const project = path.resolve('/var/www/html/conductor-ai').replace(/[^a-z\d]/gi, '-');
    assert.equal(project, WIN ? project : '-var-www-html-conductor-ai');
    assert.equal(claudeProjectDir('/var/www/html/conductor-ai'), path.join('/custom/claude-dir', 'projects', project));
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = prev;
  }
});

test('aggregates tokens, costs priced turns, counts unpriced turns, and ignores non-jsonl or non-object lines', () => {
  const claudeDir = tmpdir('claude-cost-');
  const root = '/var/www/html/conductor-ai';
  const dir = claudeProjectDir(root, claudeDir);
  fs.mkdirSync(dir, { recursive: true });

  const sessionA = [
    'null',
    '123',
    '',
    JSON.stringify({ type: 'assistant', timestamp: '2026-05-02T00:00:00Z', message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 1_000_000, output_tokens: 500_000, cache_read_input_tokens: 2_000_000, cache_creation_input_tokens: 400_000 } } }),
    JSON.stringify({ type: 'assistant', timestamp: '2026-05-03T00:00:00Z', message: { id: 'm2', model: '<synthetic>', usage: { input_tokens: 100, output_tokens: 50 } } }),
    JSON.stringify({ type: 'assistant', timestamp: '2026-05-02T10:00:00Z', message: { id: 'no-usage', model: 'claude-sonnet-5-5' } }),
  ];
  const sessionB = [
    JSON.stringify({ type: 'assistant', timestamp: '2026-05-02T12:00:00Z', message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 1_000_000, output_tokens: 500_000 } } }),
    JSON.stringify({ type: 'assistant', timestamp: '2026-05-02T13:00:00Z', message: { id: 'm3', model: 'claude-sonnet-5-5', usage: { input_tokens: 500_000, output_tokens: 100_000 } } }),
  ];

  fs.writeFileSync(path.join(dir, 'a.jsonl'), sessionA.join('\n'));
  fs.writeFileSync(path.join(dir, 'b.jsonl'), sessionB.join('\n'));
  fs.writeFileSync(path.join(dir, 'ignore.txt'), sessionB.join('\n'));

  const result = controllerUsage(root, {
    since: '2026-05-02T00:00:00Z',
    until: '2026-05-03T00:00:00Z',
    claudeDir,
  });

  // m1: (1*2 + 0.5*10 + 2*0.1 + 0.4*2.5) = 2 + 5 + 0.2 + 1 = 8.2
  // m3: (0.5*2 + 0.1*10) = 1 + 1 = 2.0
  // m2 (<synthetic>): unpriced
  assert.equal(result.turns, 3);
  assert.equal(result.unpriced, 1);
  assert.deepEqual(result.tokens, { input: 1_500_100, output: 600_050, cacheRead: 2_000_000, cacheWrite: 400_000 });
  assert.ok(Math.abs(result.cost - 10.2) < 1e-9);
  assert.equal(result.byModel['claude-sonnet-5-5'].turns, 2);
  assert.ok(Math.abs(result.byModel['claude-sonnet-5-5'].cost - 10.2) < 1e-9);
  assert.deepEqual(result.byModel['<synthetic>'], { turns: 1, cost: 0 });
});

test('invalid or inverted since/until window returns zero usage', () => {
  const claudeDir = tmpdir('claude-window-');
  const root = '/var/www/html/conductor-ai';
  const dir = claudeProjectDir(root, claudeDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 's.jsonl'), JSON.stringify({
    type: 'assistant',
    timestamp: '2026-05-02T12:00:00Z',
    message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 5 } },
  }));

  assert.equal(controllerUsage(root, { since: 'not-a-date', claudeDir }).turns, 0);
  assert.equal(controllerUsage(root, { since: '2026-05-05T00:00:00Z', until: '2026-05-01T00:00:00Z', claudeDir }).turns, 0);
});

test('subagent logs under <session>/subagents count as Claude usage', () => {
  const claudeDir = tmpdir('claude-sub-');
  const root = '/var/www/html/conductor-ai';
  const dir = claudeProjectDir(root, claudeDir);
  fs.mkdirSync(path.join(dir, 's1', 'subagents'), { recursive: true });
  const line = (id) => JSON.stringify({ type: 'assistant', timestamp: '2026-05-02T12:00:00Z', message: { id, model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 5 } } });
  fs.writeFileSync(path.join(dir, 's1.jsonl'), line('main'));
  fs.writeFileSync(path.join(dir, 's1', 'subagents', 'agent-a.jsonl'), line('sub'));
  assert.equal(controllerUsage(root, { claudeDir }).turns, 2);
});

test('a log is parsed once and read again only when it grows; a log older than the window is skipped', () => {
  const claudeDir = tmpdir('claude-logs-cache-');
  const root = '/var/www/html/cache-check';
  const dir = claudeProjectDir(root, claudeDir);
  fs.mkdirSync(dir, { recursive: true });
  const turn = (id, at) => JSON.stringify({ type: 'assistant', timestamp: at, message: { id, model: 'claude-sonnet-5-5', usage: { input_tokens: 1, output_tokens: 1 } } }) + '\n';
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
  const file = path.join(dir, 'live.jsonl');
  fs.writeFileSync(file, turn('a', iso(now - 60_000)));
  const since = new Date(now - 86_400_000);
  assert.equal(controllerUsage(root, { since, claudeDir }).turns, 1);
  fs.appendFileSync(file, turn('b', iso(now - 30_000)));
  assert.equal(controllerUsage(root, { since, claudeDir }).turns, 2, 'the appended turn is counted');
  // a log whose last write is before the window is not opened at all
  const old = path.join(dir, 'old.jsonl');
  fs.writeFileSync(old, turn('c', iso(now - 10 * 86_400_000)));
  fs.utimesSync(old, new Date(now - 10 * 86_400_000), new Date(now - 10 * 86_400_000));
  assert.equal(controllerUsage(root, { since, claudeDir }).turns, 2);
  assert.equal(controllerUsage(root, { claudeDir }).turns, 3, 'without a window every log counts');
});
