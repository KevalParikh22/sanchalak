import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo, fakeBins } from './helpers.js';
import { redactSecrets, taskPacket } from '../src/packet.js';
import { tokens } from '../src/where.js';

isolateHome();
fakeBins({ codex: `const out=args[args.indexOf('-o')+1];fs.writeFileSync(out,'## RESULT: DONE\\n## Files changed\\n- (none)\\n## Notes\\n- no change needed');process.stdout.write('');` });

test('packet includes short files whole and names importing tests', () => {
  const repo = makeRepo({ files: {
    'src/small.js': ['export function small() {', ...Array.from({ length: 17 }, (_, i) => `  // line ${i + 1}`), '}', ''].join('\n'),
    'test/small.test.js': "import { small } from '../src/small.js';\n",
  } });
  const packet = taskPacket(repo.dir, { files: ['src/small.js'], text: 'small' });
  assert.match(packet, /### src\/small\.js:1-20/);
  assert.match(packet, /Tests that import it: test\/small\.test\.js/);
});

test('packet selects matching definitions in large files and lists over-budget ranges', () => {
  const src = ['export function alpha() { return 1; }', ...Array.from({ length: 149 }, (_, i) => `// filler ${i}`), 'export function target() { return 2; }', ...Array.from({ length: 149 }, (_, i) => `// tail ${i}`), 'export function final() { return 3; }'].join('\n');
  const repo = makeRepo({ files: { 'src/large.js': src } });
  const packet = taskPacket(repo.dir, { files: ['src/large.js'], text: 'update target and final', budget: 450 });
  assert.match(packet, /### src\/large\.js:151-151/);
  assert.doesNotMatch(packet, /alpha/);
  assert.doesNotMatch(packet, /return 3/);
  assert.match(packet, /Not included \(read these ranges if you need them\):/);
  assert.match(packet, /- src\/large\.js:301-301 final/);
});

test('packet enforces 150-line boundary, matching rules, 8-def cap, and 3-test cap', () => {
  const exact150 = Array.from({ length: 150 }, (_, i) => `export const c${i} = ${i};`).join('\n');
  const manyDefs = [
    ...Array.from({ length: 10 }, (_, i) => `export function itemAlpha${i}() { return ${i}; }`),
    'export function run() { return "short"; }',
    'export function myfoobar() { return "3char"; }',
    'export function buildPacket() { return "4char"; }',
    ...Array.from({ length: 140 }, (_, i) => `// pad ${i}`),
  ].join('\n');
  const repo = makeRepo({ files: {
    'src/exact150.js': exact150,
    'src/many.py': manyDefs.replaceAll('export function ', 'def ').replaceAll('() {', '():').replaceAll('}', ''),
    'src/many.js': manyDefs,
    'test/t1.test.js': "import { buildPacket } from '../src/many.js';\n",
    'test/t2.test.js': "import { buildPacket } from '../src/many.js';\n",
    'test/t3.test.js': "import { buildPacket } from '../src/many.js';\n",
    'test/t4.test.js': "import { buildPacket } from '../src/many.js';\n",
  } });

  const p150 = taskPacket(repo.dir, { files: ['src/exact150.js'], text: 'unrelated' });
  assert.match(p150, /### src\/exact150\.js:1-150/);
  assert.doesNotMatch(p150, /Tests that import it:/);

  // named definitions first, then ones sharing 2+ task words; one shared word is not enough; at most 8
  const pMany = taskPacket(repo.dir, { files: ['src/many.js'], text: 'item alpha: fix run and buildPacket' });
  assert.equal((pMany.match(/### src\/many\.js:/g) || []).length, 8);
  assert.match(pMany, /function run\(\)/);
  assert.match(pMany, /function buildPacket\(\)/);
  assert.match(pMany, /itemAlpha0/);
  assert.doesNotMatch(pMany, /itemAlpha6/);
  const pTokens = taskPacket(repo.dir, { files: ['src/many.js'], text: 'RUN running foo packet alpha' });
  assert.match(pTokens, /function run\(\)/);
  assert.doesNotMatch(pTokens, /buildPacket\(\) \{/, 'one shared word (packet) is not enough');
  assert.doesNotMatch(pTokens, /itemAlpha/);
  assert.doesNotMatch(pTokens, /myfoobar/);
  const testsLine = pTokens.match(/Tests that import it: ([^\n]+)/)?.[1] || '';
  assert.equal(testsLine.split(', ').length, 3);
});

test('a definition of 150+ lines is a location, and a block that does not fit leaves room for later ones', () => {
  const long = ['export function huge() {', ...Array.from({ length: 160 }, () => '  x();'), '}', 'export function small() {', '  return 1;', '}'].join('\n');
  const repo = makeRepo({ files: { 'src/long.js': long } });
  const p = taskPacket(repo.dir, { files: ['src/long.js'], text: 'huge and small' });
  assert.match(p, /### src\/long\.js:163-165/);
  assert.match(p, /Not included[\s\S]*- src\/long\.js:1-162 huge/);
});

test('packet leaves missing, non-code, secret, empty, and unmatched large files out', () => {
  const bigNoMatch = ['export function alpha() { return 1; }', ...Array.from({ length: 155 }, (_, i) => `// line ${i}`)].join('\n');
  const repo = makeRepo({ files: { 'src/ok.js': 'export const ok = true;\n', 'src/big.js': bigNoMatch, 'README.md': '# docs\n', '.env': 'SECRET=never-read\n', 'auth.json': '{}\n' } });
  assert.equal(taskPacket(repo.dir, { files: ['src/missing.js', 'README.md', '.env', 'auth.json', '', null] }), '');
  assert.equal(taskPacket(repo.dir, { files: [] }), '');
  assert.equal(taskPacket(repo.dir, { files: ['src/big.js'], text: 'unrelated' }), '');
});

test('tokens remains exported for packet matching', () => {
  assert.ok(tokens('where does targetThing live').includes('targetThing'));
});

test('write agent prompts include the packet only when settings.packet is true, and read prompts omit it', async () => {
  const { loadConfig } = await import('../src/config.js');
  const { dispatch } = await import('../src/core.js');
  const run = async (packetSetting, extraOpts = {}, extraSettings = {}) => {
    const repo = makeRepo({ files: { 'src/small.js': 'export const small = 1;\nexport const second = 2;\n' } });
    const cfg = loadConfig(repo.dir);
    cfg.providers['codex-cli'] = { ...cfg.providers['codex-cli'], enabled: true, bin: 'codex', model: '' };
    cfg.roles.build = ['codex-cli'];
    cfg.roles.ask = ['codex-cli'];
    cfg.settings = { ...cfg.settings, packet: packetSetting, ...extraSettings, planGate: false, autoVerify: false, lessons: false, requireRepro: false };
    const summary = await dispatch(cfg, { role: 'build', task: 'change small', files: ['src/small.js'], chain: ['codex-cli'], noVerify: true, noReview: true, ...extraOpts });
    assert.deepEqual(summary.changed || [], []);
    const prompt = fs.readFileSync(path.join(repo.dir, summary.runDir, 'codex-cli.prompt.md'), 'utf8');
    return prompt;
  };
  assert.doesNotMatch(await run(undefined), /# Packet:/, 'off by default');
  const writePrompt = await run(true);
  assert.match(writePrompt, /# Packet: a head start, not the whole picture/);
  assert.ok(writePrompt.indexOf('## Context') < writePrompt.indexOf('# Packet: a head start, not the whole picture'));
  assert.doesNotMatch(await run(false), /# Packet: a head start, not the whole picture/);
  assert.doesNotMatch(await run(true, { role: 'ask', files: ['src/small.js'], task: 'explain small' }), /# Packet: a head start, not the whole picture/);
  const tinyBudgetPrompt = await run(true, {}, { packetBytes: 100 });
  assert.match(tinyBudgetPrompt, /Not included \(read these ranges if you need them\):/);
});

test("the user's key values and key-shaped strings never go into a packet", () => {
  const mine = 'my-own-provider-key-1234567890';
  const repo = makeRepo({ files: { 'src/cfg.js': `export const a = '${mine}';\nexport const b = 'sk-ant-abcdefghijklmnopqrstuv';\nexport const c = 'AKIAABCDEFGHIJKLMNOP';\nexport const sha = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';\n` } });
  const p = taskPacket(repo.dir, { files: ['src/cfg.js'], text: 'fix a', secrets: [mine] });
  assert.doesNotMatch(p, new RegExp(mine));
  assert.doesNotMatch(p, /sk-ant-abcdef|AKIAABCDEFGHIJKLMNOP/);
  assert.match(p, /e3b0c44298fc1c149afbf4c8996fb924/, 'an ordinary hash is left alone');
  assert.equal(redactSecrets('short', ['abc']), 'short', 'values under 8 characters are not treated as keys');
});
