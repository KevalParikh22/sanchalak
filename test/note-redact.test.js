import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { addLesson, readLessons, lessonsFile } = await import('../src/lessons.js');
const { dispatch, clearCooldowns } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');

test('key-shaped values in lessons are stored redacted', () => {
  const { dir } = makeRepo();
  const lesson = addLesson(dir, { text: 'Use ghp_abcdefghijklmnopqrstuvwxyz1234567890 safely' });
  assert.equal(lesson.text, 'Use [redacted] safely');
  assert.equal(readLessons(dir)[0].text, 'Use [redacted] safely');
});

test('note secrets are redacted in worker prompts and stored lessons', async () => {
  clearCooldowns();
  const secret = 'service-token-value-12345';
  process.env.MY_SERVICE_TOKEN = secret;
  const { dir } = makeRepo();
  const cfg = loadConfig(dir);
  cfg.providers.note_test = { type: 'openai', enabled: true, baseUrl: 'http://fake/v1', apiKeyEnv: '', model: 'mock' };
  cfg.settings = { ...cfg.settings, autoVerify: false, chatRepair: false, contextPack: false, lessons: true };
  const originalFetch = globalThis.fetch;
  let prompt = '';
  globalThis.fetch = async (_url, options) => {
    prompt = JSON.parse(options.body).messages[1].content;
    return { status: 200, ok: true, headers: new Headers(), text: async () => JSON.stringify({ choices: [{ message: { content: '<<<FILE src/result.js\nexport const result = true;\nFILE>>>\n## RESULT: DONE' } }] }) };
  };
  try {
    await dispatch(cfg, { role: 'build', task: 'Add result.', note: `Remember ${secret}`, chain: ['note_test'], noVerify: true });
    assert.match(prompt, /Remember \[redacted\]/);
    assert.doesNotMatch(prompt, new RegExp(secret));
    const stored = readLessons(dir).find((lesson) => lesson.source === 'note');
    assert.equal(stored.text, 'Remember [redacted]');
    assert.doesNotMatch(fs.readFileSync(lessonsFile(dir), 'utf8'), new RegExp(secret));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.MY_SERVICE_TOKEN;
  }
});
