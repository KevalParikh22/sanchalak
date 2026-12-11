import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { isolateHome, makeRepo, fakeBins } from './helpers.js';

isolateHome();
const { dispatch, clearCooldowns } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');
let server, port;
before(async () => {
  server = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => body += d).on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ model: 'gemini-x', choices: [{ message: { content: '## Findings\nnone\n## VERDICT: APPROVE' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => server.close());

const REPORT = '## RESULT: DONE\n## Files changed\n- src/auth/login.js\n## Checks run\n- npm test\n## Acceptance\n- [x] 1. check — evidence: src/auth/login.js:1\n';
fakeBins({ 'ledger-worker': `const o=args[args.indexOf('-o')+1];fs.mkdirSync('src/auth',{recursive:true});fs.writeFileSync('src/auth/login.js','export const check = () => true;\\n');fs.writeFileSync(o,'${REPORT}');` });

test('run summary records reviewer tokens and a normalized retry note', async () => {
  clearCooldowns();
  const { dir } = makeRepo({ files: { 'docs/plan/p.md': '# Plan\n## Tasks\n### T1: login\n- **role:** build\n- **files:** src/auth/login.js\n- **acceptance:** check\n' } });
  const cfg = loadConfig(dir);
  cfg.providers['ledger-worker'] = { type: 'cli', enabled: true, bin: 'ledger-worker', preset: 'codex' };
  cfg.providers.judge = { type: 'openai', enabled: true, baseUrl: `http://127.0.0.1:${port}/v1`, apiKeyEnv: '', model: 'google/gemini-x' };
  cfg.settings = { ...cfg.settings, reviewers: ['judge'] };
  const summary = await dispatch(cfg, { role: 'build', planPath: 'docs/plan/p.md', taskId: 'T1', chain: ['ledger-worker'], note: '  fix   the  test ' });
  assert.deepEqual(summary.review.tokens, { input: 100, output: 20 });
  assert.equal(summary.note, 'fix the test');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, summary.runDir, 'summary.json'), 'utf8'));
  assert.deepEqual(saved.review.tokens, { input: 100, output: 20 });
  assert.equal(saved.note, 'fix the test');
});
