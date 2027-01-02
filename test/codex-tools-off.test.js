// A Codex worker runs with its shell and file tools only: the user's Codex plugins and MCP servers are switched off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolateHome, makeRepo, fakeBins, tmpdir } from './helpers.js';

isolateHome();
const { codexToolsOffArgs } = await import('../src/providers.js');
const { dispatch, clearCooldowns } = await import('../src/core.js');
const { loadConfig } = await import('../src/config.js');

const CONFIG = `model = "x"
[plugins."browser@openai-bundled"]
enabled = true

[plugins.docs]
enabled = true

[mcp_servers.node_repl]
command = "node_repl"

[mcp_servers.node_repl.env]
A = "1"

[mcp_servers."my-server"]   # a comment
command = "x"

[projects."/home/me/p"]
trust_level = "trusted"
`;

test('every plugin and MCP server in the Codex config is switched off, and nothing else', () => {
  const home = tmpdir('codex-home-');
  fs.writeFileSync(path.join(home, 'config.toml'), CONFIG);
  assert.deepEqual(codexToolsOffArgs(home), [
    '-c', 'plugins."browser@openai-bundled".enabled=false',
    '-c', 'plugins.docs.enabled=false',
    '-c', 'mcp_servers.node_repl.enabled=false',
    '-c', 'mcp_servers."my-server".enabled=false',
  ]);
  assert.deepEqual(codexToolsOffArgs(path.join(home, 'missing')), []);
});

test('a Codex worker is started with the tools of the Codex home it uses switched off', async () => {
  const home = tmpdir('codex-home-');
  fs.writeFileSync(path.join(home, 'config.toml'), CONFIG);
  const before = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    fakeBins({ codex: `const out=args[args.indexOf('-o')+1];fs.writeFileSync(out,'## RESULT: DONE\\nargs: '+args.join(' '));` });
    clearCooldowns();
    const { dir } = makeRepo();
    const cfg = loadConfig(dir);
    cfg.providers['codex-cli'].enabled = true;
    const s = await dispatch(cfg, { role: 'ask', task: 'what?', chain: ['codex-cli'] });
    const report = fs.readFileSync(`${dir}/${s.report}`, 'utf8');
    assert.match(report, /-c plugins\."browser@openai-bundled"\.enabled=false/);
    assert.match(report, /-c mcp_servers\.node_repl\.enabled=false/);
  } finally {
    if (before === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = before;
  }
});
