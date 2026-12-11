import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo, fakeBins } from './helpers.js';
import { taskPacket } from '../src/packet.js';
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
  const packet = taskPacket(repo.dir, { files: ['src/large.js'], text: 'target', budget: 600 });
  assert.match(packet, /### src\/large\.js:151-151/);
  assert.match(packet, /Not included \(read these ranges if you need them\):/);
  assert.match(packet, /- src\/large\.js:301-301 final/);
});

test('packet leaves missing, non-code, and secret files out', () => {
  const repo = makeRepo({ files: { 'src/ok.js': 'export const ok = true;\n', 'README.md': '# docs\n', '.env': 'SECRET=never-read\n' } });
  assert.equal(taskPacket(repo.dir, { files: ['src/missing.js', 'README.md', '.env'] }), '');
});

test('tokens remains exported for packet matching', () => {
  assert.ok(tokens('where does targetThing live').includes('targetThing'));
});

test('write agent prompts include the packet unless settings.packet is false', async () => {
  const { loadConfig } = await import('../src/config.js');
  const { dispatch } = await import('../src/core.js');
  const run = async (packetSetting) => {
    const repo = makeRepo({ files: { 'src/small.js': 'export const small = 1;\n' } });
    const cfg = loadConfig(repo.dir);
    cfg.providers['codex-cli'] = { ...cfg.providers['codex-cli'], enabled: true, bin: 'codex', model: '' };
    cfg.roles.build = ['codex-cli'];
    cfg.settings = { ...cfg.settings, packet: packetSetting, planGate: false, autoVerify: false, lessons: false, requireRepro: false };
    const summary = await dispatch(cfg, { role: 'build', task: 'change small', files: ['src/small.js'], chain: ['codex-cli'], noVerify: true, noReview: true });
    const prompt = fs.readFileSync(path.join(repo.dir, summary.runDir, 'codex-cli.prompt.md'), 'utf8');
    return prompt;
  };
  assert.match(await run(undefined), /# Packet: the code this task touches/);
  assert.doesNotMatch(await run(false), /# Packet: the code this task touches/);
});
