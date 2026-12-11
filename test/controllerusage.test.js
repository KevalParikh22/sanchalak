import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, tmpdir } from './helpers.js';

const home = isolateHome();
const { claudeProjectDir, controllerUsage } = await import('../src/controllerusage.js');

test('Claude project directory uses the encoded absolute project path', () => {
  assert.equal(claudeProjectDir('/var/www/html/conductor-ai', '/h/.claude'), '/h/.claude/projects/-var-www-html-conductor-ai');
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
    { type: 'user', ...row, message: { ...row.message, id: 'user' } }, '{broken json'];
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
});
