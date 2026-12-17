import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isolateHome, makeRepo } from './helpers.js';

isolateHome();
const { wantsPair, pickAdversary, adversaryTask, changedInterface, brokenTestFiles, runPair, pairLine, formatTestReport } = await import('../src/pair.js');

const git = (dir, args) => { try { return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const commitAll = (dir, msg) => { git(dir, ['add', '-A']); git(dir, ['commit', '-q', '-m', msg]); };
const cfg = { settings: {}, providers: { codex: { type: 'cli', preset: 'codex' }, kilo: { type: 'openai', model: 'anthropic/claude-sonnet' } } };
const chain = [{ name: 'codex', p: cfg.providers.codex }, { name: 'kilo', p: cfg.providers.kilo }];

test('wantsPair: --pair, the plan field, settings.pair per role; never for test or docs', () => {
  assert.equal(wantsPair('build', { opts: { pair: true } }), true);
  assert.equal(wantsPair('fix', { section: '- **pair:** yes' }), true);
  assert.equal(wantsPair('build', { settings: { pair: ['build'] } }), true);
  assert.equal(wantsPair('fix', { settings: { pair: ['build'] } }), false);
  assert.equal(wantsPair('build', { opts: { pair: false }, section: '**pair:** yes' }), false);
  assert.equal(wantsPair('docs', { opts: { pair: true } }), false);
  assert.equal(wantsPair('test', { opts: { pair: true } }), false);
  assert.equal(wantsPair('build', {}), false);
});

test('the adversary comes from another model family, or pairing is skipped with a reason', () => {
  assert.equal(pickAdversary(cfg, chain, 'codex').name, 'kilo');
  assert.match(pickAdversary(cfg, [chain[0]], 'codex').skip, /another model family/);
  const t = adversaryTask('add slugify', { files: ['src/slug.js'], defs: ['src/slug.js:1  export function slugify(s) {'] });
  assert.match(t, /Only add or change test files[\s\S]*add slugify[\s\S]*- src\/slug\.js[\s\S]*export function slugify\(s\)/);
});

test('the tester gets the changed files and their signatures, never the implementation', () => {
  const { dir } = makeRepo({ files: { 'src/slug.js': 'export function slugify(s) {\n  return s.toLowerCase().replace(/ +/g, "-");\n}\nclass Cache {\n  get(k) { return k; }\n}\n', 'test/slug.test.js': 'test("x", () => {});\n' } });
  const defs = changedInterface(dir, ['src/slug.js', 'test/slug.test.js', 'src/gone.js']);
  assert.deepEqual(defs, ['src/slug.js:1  export function slugify(s) {', 'src/slug.js:4  class Cache {']);
  const t = adversaryTask('add slugify', { files: ['src/slug.js'], defs });
  assert.doesNotMatch(t, /toLowerCase|```diff/, 'no body and no diff');
  assert.equal(changedInterface(dir, ['src/slug.js'], 1).length, 1, 'capped');
});

test('a test file that fails to load is broken, not a found bug', () => {
  assert.deepEqual(brokenTestFiles('test/edge.test.js:3\nSyntaxError: Unexpected token', ['test/edge.test.js', 'test/ok.test.js']), ['test/edge.test.js']);
  assert.deepEqual(brokenTestFiles('Error [ERR_MODULE_NOT_FOUND]: Cannot find module x imported from test/x.test.js', ['test/x.test.js']), ['test/x.test.js']);
  assert.deepEqual(brokenTestFiles('AssertionError: expected 2 got 3 at test/edge.test.js:4', ['test/edge.test.js']), []);
});

test('test report formatter includes pairing outcome and caps output at 15 lines', () => {
  const report = formatTestReport({
    adversary: 'kilo', implementer: 'codex', testsAdded: ['test/a.test.js'], reverted: ['src/x.js'],
    failedBefore: 2, rounds: 1, fixed: false, firstFailures: Array.from({ length: 20 }, (_, i) => `failure ${i + 1}`).join('\n'),
  });
  assert.match(report, /Tester: kilo; implementer checked: codex/);
  assert.match(report, /Test files added: test\/a\.test\.js/);
  assert.match(report, /Non-test files touched and reverted: src\/x\.js/);
  assert.match(report, /Tests failed before fix round: 2/);
  assert.match(report, /Fix round: did not make tests pass/);
  assert.match(report, /failure 1[\s\S]*failure 5/);
  assert.doesNotMatch(report, /failure 6/);
  assert.ok(report.split('\n').length <= 15);
});

function setup() {
  const { dir } = makeRepo({ files: { 'src/a.js': 'export const a = 1;\n' } });
  commitAll(dir, 'impl');
  const impl = { winner: 'codex', model: '', worktree: { id: 'T1', dir, base: 'HEAD~1' } };
  return { dir, impl };
}
const deps = (dir, { adversary, fixer, verifies }) => {
  const calls = [];
  let v = 0;
  return {
    calls,
    dispatchOnce: async (_cfg, o) => { calls.push(o); if (o.role === 'test') adversary(dir); else fixer?.(dir); commitAll(dir, `step ${calls.length}`); return o.role === 'test' ? { winner: 'kilo' } : { winner: 'codex', verify: verifies[v++] }; },
    runVerify: async () => verifies[v++],
    resolveChain: () => chain,
    compactDiff: () => ({ text: '+export const a = 1;' }),
    git,
  };
};

test('the adversary finds nothing: its tests stay and nobody is asked to fix anything', async () => {
  const { dir, impl } = setup();
  impl.runDir = 'runs/run-1';
  fs.mkdirSync(path.join(dir, impl.runDir), { recursive: true });
  fs.writeFileSync(path.join(dir, impl.runDir, 'report.md'), 'implemented');
  const d = deps(dir, { adversary: (w) => fs.writeFileSync(path.join(w, 'test/edge.test.js'), 'ok'), verifies: [{ status: 'PASS' }] });
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  const p = await runPair({ ...cfg, root: dir }, { role: 'build' }, impl, d);
  const reportPath = path.join(dir, impl.runDir, 'test-report.md');
  assert.ok(fs.existsSync(reportPath), 'written beside report.md');
  assert.match(fs.readFileSync(reportPath, 'utf8'), /Tester: kilo; implementer checked: codex/);
  assert.ok(fs.readFileSync(reportPath, 'utf8').split('\n').length <= 15);
  assert.equal(p.foundNothing, true);
  assert.deepEqual(p.testsAdded, ['test/edge.test.js']);
  assert.equal(d.calls.length, 1, 'only the adversary ran');
  assert.equal(d.calls[0].role, 'test');
  assert.deepEqual(d.calls[0].chain, ['kilo']);
  assert.equal(d.calls[0].continue, true);
  assert.match(pairLine(p), /kilo wrote 1 test file\(s\); found nothing/);
});

test('real failures go back to the implementer once; non-test edits by the adversary are reverted', async () => {
  const { dir, impl } = setup();
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  const d = deps(dir, {
    adversary: (w) => { fs.writeFileSync(path.join(w, 'test/edge.test.js'), 'fails'); fs.writeFileSync(path.join(w, 'src/a.js'), 'export const a = 999;\n'); },
    fixer: (w) => fs.writeFileSync(path.join(w, 'src/a.js'), 'export const a = 2;\n'),
    verifies: [{ status: 'FAIL', tail: 'AssertionError at test/edge.test.js:1' }, { status: 'PASS' }],
  });
  const p = await runPair(cfg, { role: 'build', note: 'orig' }, impl, d);
  assert.deepEqual(p.reverted, ['src/a.js']);
  assert.equal(fs.readFileSync(path.join(dir, 'src/a.js'), 'utf8'), 'export const a = 2;\n', 'the implementer fixed it; the adversary\'s edit was undone first');
  assert.equal(p.fixed, true);
  assert.equal(p.rounds, 1);
  assert.deepEqual(d.calls[1].chain, ['codex']);
  assert.match(d.calls[1].note, /^orig\n\nAn adversary \(kilo\) wrote tests that fail/);
  assert.match(pairLine(p), /1 failed; fixed in round 1 \(1 non-test edit\(s\) reverted\)/);
});

test('still failing after the round is reported; a broken test file is dropped, not blamed', async () => {
  const { dir, impl } = setup();
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  const d = deps(dir, {
    adversary: (w) => { fs.writeFileSync(path.join(w, 'test/broken.test.js'), '(('); fs.writeFileSync(path.join(w, 'test/real.test.js'), 'x'); },
    verifies: [{ status: 'FAIL', tail: 'test/broken.test.js:1\nSyntaxError: Unexpected end\nAssertionError in test/real.test.js' }, { status: 'FAIL', tail: 'AssertionError in test/real.test.js' }, { status: 'FAIL', tail: 'AssertionError in test/real.test.js' }],
  });
  const p = await runPair(cfg, { role: 'fix' }, impl, d);
  assert.deepEqual(p.dropped, ['test/broken.test.js']);
  assert.ok(!fs.existsSync(path.join(dir, 'test/broken.test.js')));
  assert.equal(p.fixed, false);
  assert.match(pairLine(p), /still failing after round 1 \(1 broken test file\(s\) dropped\)/);
});

test('without a worktree, pairing is skipped and says why', async () => {
  const p = await runPair(cfg, { role: 'build' }, { winner: 'codex' }, deps('/nowhere', { adversary: () => {}, verifies: [] }));
  assert.match(p.skipped, /needs a worktree/);
});

test('the tester is told which files changed, and a key value in the task never reaches it', async () => {
  const { dir, impl } = setup();
  fs.appendFileSync(path.join(dir, 'src/a.js'), 'export function b() {}\n');
  commitAll(dir, 'impl 2');
  const key = 'zq9-live-key-value-0042';
  const keyed = { ...cfg, providers: { ...cfg.providers, mine: { type: 'api', apiKey: key } } };
  const d = deps(dir, { adversary: () => {}, verifies: [{ status: 'PASS' }] });
  await runPair(keyed, { role: 'build', section: `add a; the key is ${key}` }, impl, d);
  const sent = d.calls[0].task;
  assert.match(sent, /- src\/a\.js[\s\S]*src\/a\.js:2  export function b\(\) \{\}/);
  assert.doesNotMatch(sent, new RegExp(key));
  assert.match(sent, /\[redacted\]/);
});

test('a key value in the tester\'s failure output is redacted in test-report.md', async () => {
  const { dir, impl } = setup();
  const key = 'zq9-live-key-value-0077';
  const keyed = { ...cfg, root: dir, providers: { ...cfg.providers, mine: { type: 'api', apiKey: key } } };
  impl.runDir = 'runs/run-k';
  fs.mkdirSync(path.join(dir, impl.runDir), { recursive: true });
  const d = deps(dir, { adversary: (w) => fs.writeFileSync(path.join(w, 'test/edge.test.js'), 'x'), verifies: [{ status: 'FAIL', tail: `edge.test.js failed: token ${key}` }, { status: 'FAIL', tail: `still failing with ${key}` }] });
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  await runPair(keyed, { role: 'build' }, impl, d);
  const text = fs.readFileSync(path.join(dir, impl.runDir, 'test-report.md'), 'utf8');
  assert.doesNotMatch(text, new RegExp(key));
  assert.match(text, /\[redacted\]/);
});

test('the signature list never reads a secret file or a link out of the worktree', () => {
  const { dir } = makeRepo({ files: { 'src/ok.js': 'export function ok() {}\n', 'config/secrets.js': 'export function leak() {}\n' } });
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'pair-outside-'));
  fs.writeFileSync(path.join(outside, 'private.js'), 'export function privateThing() {}\n');
  fs.symlinkSync(path.join(outside, 'private.js'), path.join(dir, 'src/link.js'));
  const defs = changedInterface(dir, ['src/ok.js', 'config/secrets.js', 'src/link.js']);
  assert.deepEqual(defs, ['src/ok.js:1  export function ok() {}']);
});
