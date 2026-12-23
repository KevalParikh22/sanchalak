// AgentRouter stopped serving its configured model ("无可用渠道": no channel for it) and every call ended at exit 1.
// A gateway saying the model is gone is now 'model not available', and the provider's next model is tried.
import './isolate.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, fakeBins } from './helpers.js';

const { dispatch, clearCooldowns } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');

fakeBins({ 'cli-model-gone': `const m=args[args.indexOf('-m')+1];
  if(m==='m1'){process.stdout.write(JSON.stringify({type:'error',message:'unexpected status 503 Service Unavailable: 当前分组 core 下对于模型 m1 无可用渠道'})+'\\n');process.exit(1);}
  fs.writeFileSync(args[args.indexOf('-o')+1],'## RESULT: DONE\\nThe answer is OK, nothing else to add here.');` });

test('a gateway that no longer serves the model: the next model is tried', async () => {
  clearCooldowns();
  const { dir } = makeRepo();
  const cfg = loadConfig(dir);
  cfg.providers = { gw: { type: 'cli', preset: 'codex', enabled: true, bin: 'cli-model-gone', model: 'm1', fallbackModels: ['m2'] } };
  const s = await dispatch(cfg, { role: 'ask', task: 'q', chain: ['gw'] });
  assert.deepEqual(s.attempts.map((a) => [a.model, a.reason || 'ok']), [['m1', 'model not available'], ['m2', 'ok']]);
  assert.equal(s.winner, 'gw');
});
