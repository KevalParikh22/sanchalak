// CLI live progress: a status line for a run and a live table for a batch on a terminal; the plain lines when piped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { isolateHome, makeRepo, fakeBins } from './helpers.js';

isolateHome();
const { runProgress, batchProgress, clock } = await import('../src/progress.js');
const { runBatch } = await import('../src/batch.js');
const { clearCooldowns } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');
const stream = (tty) => { const s = { isTTY: tty, columns: 100, out: '', write(x) { s.out += x; } }; return s; };
const plain = (t) => t.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');

test('clock reads minutes and seconds', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(65_400), '1:05');
  assert.equal(clock(20 * 60_000), '20:00');
});

test('a run on a terminal: event lines as before, plus one status line with the step and the time against the limit', () => {
  const s = stream(true); let t = 1000;
  const p = runProgress({ stream: s, now: () => t });
  p.line('trying codex-cli (agent)…');
  p.step({ type: 'try', provider: 'codex-cli', limitMs: 20 * 60_000 });
  t += 42_000; p.step({ type: 'unknown' });
  p.line('codex-cli finished');
  p.step({ type: 'verify' });
  p.stop();
  const out = plain(s.out);
  assert.match(out, /sanchalak: trying codex-cli \(agent\)…\n/);
  assert.match(out, /codex-cli is working · 0:00 of 20:00/);
  assert.match(out, /sanchalak: codex-cli finished\n/);
  assert.match(out, /running verify · 0:00/);
  assert.ok(s.out.endsWith('\r\x1b[2K'), 'the status line is cleared at the end');
});

test('a run when piped: only the plain lines, nothing redrawn', () => {
  const s = stream(false);
  const p = runProgress({ stream: s });
  p.line('trying good (agent)…');
  p.line('good finished', 'attempt 2');
  p.step({ type: 'try', provider: 'good', limitMs: 1000 });
  p.stop();
  assert.equal(s.out, 'sanchalak: trying good (agent)…\nsanchalak [attempt 2]: good finished\n');
});

test('a batch on a terminal: one row per task, redrawn in place, with worker, state and time', () => {
  const s = stream(true); let t = 0;
  const b = batchProgress(['T1', 'T2'], { stream: s, now: () => t });
  b.event({ task: 'T1', type: 'try', provider: 'opencode', limitMs: 600_000 });
  t = 30_000; b.event({ task: 'T2', type: 'try', provider: 'kilo-free' });
  t = 45_000; b.event({ task: 'T1', type: 'done', outcome: 'done' });
  b.event({ task: 'T2', type: 'fail', provider: 'kilo-free', reason: 'quota' });
  b.stop();
  const last = plain(s.out.split('\x1b[2F').at(-1)).trim().split('\n');
  assert.equal(last.length, 2);
  assert.match(last[0], /^✓ T1 +done +opencode +0:45$/);
  assert.match(last[1], /^. T2 +kilo-free failed: quota +kilo-free +0:15$/);
  assert.ok(s.out.includes('\x1b[2F'), 'the table moves the cursor up to redraw');
});

test('a batch when piped: the plain lines batch always printed', () => {
  const s = stream(false);
  const b = batchProgress(['T1'], { stream: s });
  b.event({ task: 'T1', type: 'start', provider: 'good' });
  b.event({ task: 'T1', type: 'try', provider: 'good' });
  b.event({ task: 'T1', type: 'done', outcome: 'done' });
  b.stop();
  assert.equal(s.out, 'sanchalak [T1]: starting (first choice: good)\nsanchalak [T1]: trying good…\nsanchalak [T1]: done\n');
});

test('a batch race: the row names the worker that won, not the one that started last, and ignores the loser', () => {
  const s = stream(true); let t = 0;
  const b = batchProgress(['T1'], { stream: s, now: () => t });
  b.event({ task: 'T1', type: 'start', provider: 'codex-cli' });
  b.event({ task: 'T1', type: 'try', provider: 'codex-cli', sample: 1 });
  b.event({ task: 'T1', type: 'try', provider: 'antigravity-cli', sample: 2 });
  const racing = plain(s.out.split('\x1b[1F').at(-1)).trim();
  assert.match(racing, /2 workers racing +racing \(2\)/);
  t = 30_000; b.event({ task: 'T1', type: 'verify', sample: 1 });
  b.event({ task: 'T1', type: 'race-won', provider: 'codex-cli', sample: 1 });
  b.event({ task: 'T1', type: 'fail', provider: 'antigravity-cli', reason: 'cancelled', sample: 2 }); // the loser, stopped
  b.event({ task: 'T1', type: 'merge', branch: 'sanchalak/T1-s1' });
  b.event({ task: 'T1', type: 'verify' });
  t = 34_000; b.event({ task: 'T1', type: 'done', outcome: 'done' });
  b.stop();
  const out = plain(s.out);
  assert.ok(!/merging sanchalak\/T1-s1 +antigravity-cli/.test(out), 'never shows the loser while merging');
  assert.match(out, /merging sanchalak\/T1-s1 +codex-cli/);
  assert.match(plain(s.out.split('\x1b[1F').at(-1)).trim(), /^✓ T1 +done +codex-cli +0:34$/);
  assert.ok(!out.includes('antigravity-cli failed'), "the loser's cancel isn't shown as a failure");
});

test('a batch hedge: the slow attempt stopping reads as stopped, and the row ends on the winner', () => {
  const s = stream(true); let t = 0;
  const b = batchProgress(['T2'], { stream: s, now: () => t });
  b.event({ task: 'T2', type: 'try', provider: 'antigravity-cli' });
  t = 46_000; b.event({ task: 'T2', type: 'hedge', provider: 'nvidia-nim', from: 'antigravity-cli' });
  b.event({ task: 'T2', type: 'try', provider: 'nvidia-nim' });
  t = 80_000; b.event({ task: 'T2', type: 'ok', provider: 'nvidia-nim' });
  b.event({ task: 'T2', type: 'fail', provider: 'antigravity-cli', reason: 'cancelled' });
  let row = plain(s.out.split('\x1b[1F').at(-1)).trim();
  assert.match(row, /antigravity-cli stopped: other won +nvidia-nim/);
  b.event({ task: 'T2', type: 'hedge-won', provider: 'nvidia-nim' });
  b.event({ task: 'T2', type: 'done', outcome: 'done' });
  b.stop();
  row = plain(s.out.split('\x1b[1F').at(-1)).trim();
  assert.match(row, /^✓ T2 +done +nvidia-nim +1:20$/);
});

test('a batch row after a failure names the provider that took over', () => {
  const s = stream(true);
  const b = batchProgress(['T3'], { stream: s, now: () => 0 });
  b.event({ task: 'T3', type: 'try', provider: 'kilo-free' });
  b.event({ task: 'T3', type: 'fail', provider: 'kilo-free', reason: 'quota' });
  b.event({ task: 'T3', type: 'try', provider: 'opencode' });
  b.stop();
  assert.match(plain(s.out.split('\x1b[1F').at(-1)).trim(), /opencode is working +opencode/);
});

test('a batch when piped: review and reviewed lines after done', () => {
  const s = stream(false);
  const b = batchProgress(['T1', 'T2', 'T3'], { stream: s });
  b.event({ task: 'T1', type: 'done', outcome: 'done' });
  b.event({ task: 'T1', type: 'review' });
  b.event({ task: 'T1', type: 'reviewed', review: { reviewer: 'codex-cli', findings: [{}, {}] } });
  b.event({ task: 'T2', type: 'done', outcome: 'done' });
  b.event({ task: 'T2', type: 'review' });
  b.event({ task: 'T2', type: 'reviewed', review: { reviewer: 'judge' } });
  b.event({ task: 'T3', type: 'done', outcome: 'done' });
  b.event({ task: 'T3', type: 'review' });
  b.event({ task: 'T3', type: 'reviewed', review: { skipped: 'every reviewer failed' } });
  b.event({ task: 'T3', type: 'reviewed', review: null });
  b.stop();
  assert.equal(s.out, [
    'sanchalak [T1]: done',
    'sanchalak [T1]: independent review (the batch waits for it)…',
    'sanchalak [T1]: review: codex-cli · 2 finding(s)',
    'sanchalak [T2]: done',
    'sanchalak [T2]: independent review (the batch waits for it)…',
    'sanchalak [T2]: review: judge · 0 finding(s)',
    'sanchalak [T3]: done',
    'sanchalak [T3]: independent review (the batch waits for it)…',
    'sanchalak [T3]: review skipped: every reviewer failed',
  ].join('\n') + '\n');
});

test('a batch on a terminal: a task under review shows reviewing, then returns to done', () => {
  const s = stream(true); let t = 0;
  const b = batchProgress(['T1'], { stream: s, now: () => t });
  b.event({ task: 'T1', type: 'try', provider: 'opencode', limitMs: 600_000 });
  t = 45_000; b.event({ task: 'T1', type: 'done', outcome: 'done' });
  t = 46_000; b.event({ task: 'T1', type: 'review' });
  const underReview = plain(s.out.split('\x1b[1F').at(-1)).trim();
  assert.match(underReview, /^. T1 +reviewing +opencode +0:46$/);
  t = 55_000; b.event({ task: 'T1', type: 'reviewed', review: { reviewer: 'judge', findings: [] } });
  b.stop();
  const afterReview = plain(s.out.split('\x1b[1F').at(-1)).trim();
  assert.match(afterReview, /^✓ T1 +done +opencode +0:55$/);
});

test('runBatch emits review and reviewed events when a deferred review runs or is skipped', async () => {
  const PLAN = `# Plan
## Open questions
- [x] none
## Tasks
### T1: login check
- **role:** build
- **files:** \`src/auth/login.js\`
- **acceptance:**
  - [ ] \`check('a', 'a')\` returns true
`;
  const REPORT = '## RESULT: DONE\\n## Files changed\\n- src/auth/login.js\\n## Checks run\\n- npm test\\n## Acceptance\\n- [x] 1. check — evidence: src/auth/login.js:2\\n';
  fakeBins({ 'prog-rv-worker': `let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{const o=args[args.indexOf('-o')+1];fs.mkdirSync('src/auth',{recursive:true});fs.writeFileSync('src/auth/login.js','// login\\nexport const check = (a, b) => a === b;\\n');fs.writeFileSync(o,'${REPORT}');});` });
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => b += d).on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ model: 'm', choices: [{ message: { content: '## Findings\n1. [severity: low] `src/auth/login.js:2`: note\n## VERDICT: APPROVE\n' } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const setup = (reviewerModel) => {
      clearCooldowns();
      const { dir } = makeRepo({ files: { 'docs/plan/p.md': PLAN, 'package.json': JSON.stringify({ name: 'r', type: 'module', scripts: { test: 'node --test' } }) } });
      const cfg = loadConfig(dir);
      cfg.providers.worker = { type: 'cli', preset: 'codex', enabled: true, bin: 'prog-rv-worker' };
      cfg.providers.judge = { type: 'openai', enabled: true, baseUrl: `http://127.0.0.1:${port}/v1`, apiKeyEnv: '', model: reviewerModel };
      cfg.roles = { ...cfg.roles, build: ['worker'] };
      cfg.settings = { ...cfg.settings, reviewers: ['judge'] };
      return cfg;
    };

    const s1 = stream(false);
    const b1 = batchProgress(['T1'], { stream: s1 });
    await runBatch(setup('google/gemini-x'), { planPath: 'docs/plan/p.md', tasks: ['T1'], onEvent: (e) => b1.event(e) });
    b1.stop();
    const lines1 = s1.out.trim().split('\n');
    const doneIdx = lines1.indexOf('sanchalak [T1]: done');
    assert.ok(doneIdx >= 0);
    assert.deepEqual(lines1.slice(doneIdx + 1), [
      'sanchalak [T1]: independent review (the batch waits for it)…',
      'sanchalak [T1]: review: judge · 1 finding(s)',
    ]);

    const s2 = stream(false);
    const b2 = batchProgress(['T1'], { stream: s2 });
    await runBatch(setup('openai/gpt-x'), { planPath: 'docs/plan/p.md', tasks: ['T1'], onEvent: (e) => b2.event(e) });
    b2.stop();
    const lines2 = s2.out.trim().split('\n');
    const doneIdx2 = lines2.indexOf('sanchalak [T1]: done');
    assert.ok(doneIdx2 >= 0);
    assert.equal(lines2[doneIdx2 + 1], 'sanchalak [T1]: independent review (the batch waits for it)…');
    assert.match(lines2[doneIdx2 + 2], /^sanchalak \[T1\]: review skipped: no ready reviewer from another model family than openai$/);
    assert.equal(lines2.length, doneIdx2 + 3);
  } finally {
    server.close();
  }
});
