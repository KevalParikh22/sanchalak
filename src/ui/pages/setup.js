function renderSetupContent() {
    const p = S.presets, sec = Object.fromEntries(S.secrets.map((x) => [x.name, x.set]));
    // red only for what sanchalak needs (git, Node); optional things (an agent you don't use, a project not set up yet) stay neutral
    const pill = (ok, yes, no, level = 'bad') => ok ? `<span class="pill ok">${yes}</span>` : `<span class="pill ${level}">${no}</span>`;
    const found = Object.values(p).filter((v) => v.installed);
    const freeKeys = ['OPENROUTER_API_KEY', 'OPENCODE_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'CEREBRAS_API_KEY'].filter((n) => sec[n]).length;
    const step = (c, what) => `<div class="cmdrow"><div>${what}</div>${cmd(c)}</div>`;
    const agentCard = ([k, v]) => { const label = esc(v.label.replace(/ \(as a worker\)$/, '')), alt = /\(or: /.test(v.install) ? v.install.split(/\(or: /)[1].replace(/\)$/, '') : '';
      return `<div class="agent"><div class="row"><b>${label}</b>${v.beta ? '<span class="pill" title="Newer agent: works, less tested">beta</span>' : ''}<span class="spacer"></span>${v.installed ? `<span class="st ok">${icon('ok')}installed</span>` : '<span class="st">not installed</span>'}</div>
        ${k === S.controllerPreset ? '<span class="note">Your controller, so off as a worker (it would spend the quota sanchalak saves).</span>' : ''}
        ${v.installed ? '' : `<span class="note">Install</span>${cmd(v.install.split(/\s+\(or: /)[0])}${alt ? `<span class="note">or: <span class="mono">${esc(alt)}</span></span>` : ''}`}
        ${v.login ? `<span class="note">Sign in</span>${cmd(v.login.split(/\s+\(/)[0])}${/\s\(/.test(v.login) ? `<span class="note">${esc(v.login.slice(v.login.search(/\s\(/)).trim().replace(/^\(|\)$/g, ''))}</span>` : ''}` : ''}</div>`; };
    return `<div class="head"><h1>Setup</h1><p class="sub">What this machine has, what to run next, and how to connect your coding agents and editors (<a href="https://github.com/KevalParikh22/sanchalak/blob/main/docs/GUIDE.md" target="_blank" rel="noopener">full guide</a>).</p></div>
    <div class="card"><h2>This system</h2><table><tr><th>Check</th><th>Status</th><th>How to fix</th></tr>
      <tr><td>Node.js 20+</td><td>${pill(+S.env.node.slice(1).split('.')[0] >= 20, esc(S.env.node), esc(S.env.node) + ' (too old)')}</td><td class="note">${+S.env.node.slice(1).split('.')[0] >= 20 ? '' : 'Install Node 20 or newer (e.g. <span class="mono">nvm install 22</span>)'}</td></tr>
      <tr><td>git</td><td>${pill(S.env.git, 'installed', 'missing')}</td><td class="note">Needed for worktrees, checks and rollback</td></tr>
      <tr><td>sanchalak ${esc(S.version)}</td><td>${pill(S.env.conductorOnPath, 'on PATH', 'not on PATH')}</td><td class="note">${S.env.conductorOnPath ? '' : 'Add <span class="mono">$(npm prefix -g)/bin</span> to PATH'}</td></tr>
      <tr><td>This project</td><td>${pill(S.hasProjectConfig, 'set up', 'not set up yet', '')}</td><td class="mono">${S.hasProjectConfig ? '' : 'sanchalak init'}</td></tr>
      <tr><td>Coding agents</td><td>${found.length ? `<span class="pill ok">${found.length} found</span>` : '<span class="pill">none found</span>'}</td><td class="note">${found.length ? found.map((v) => esc(v.label.replace(/ \(as a worker\)$/, ''))).join(', ') : 'Optional: free API providers work without one'}</td></tr>
      <tr><td>Local models</td><td>${(() => { loadLocal(); const run = (localInfo || []).filter((l) => l.running); return !localInfo ? '<span class="pill">checking…</span>' : run.length ? `<span class="pill ok">${run.map((l) => esc(l.label)).join(', ')}</span>` : '<span class="pill">none running</span>'; })()}</td><td class="note">${(localInfo || []).find((l) => l.next)?.next ? esc((localInfo || []).find((l) => l.next).next) : 'Optional: <a href="https://ollama.com/download" target="_blank" rel="noopener">Ollama</a>, then <span class="mono">ollama pull qwen3-coder</span>'}</td></tr>
      <tr><td>Free API keys</td><td>${freeKeys ? `<span class="pill ok">${freeKeys} set</span>` : '<span class="pill">none yet</span>'}</td><td class="note">kilo-free works without a key</td></tr>
    </table></div>
    <div class="card"><h2>What to do next</h2>
      ${step('sanchalak setup', '<b>Once per machine.</b> Finds your agents and keys, adds a free provider and tests it.')}
      ${step('cd my-project\nsanchalak init', '<b>In each project.</b> Writes AGENTS.md, your controller\'s commands and its MCP entry, and detects the Verify command. Pick another controller with <span class="mono">--controller</span>.')}
      ${step('sanchalak demo', '<b>See it work</b> on a throwaway project: two tasks handed out in parallel, merged and tested (about 2 minutes).')}
      ${step('sanchalak doctor --live', '<b>Check everything.</b> <span class="mono">--live</span> sends one tiny prompt to each enabled provider.')}
      ${step('sanchalak ui', '<b>Open this page</b> again later.')}
      <p class="note" style="margin-bottom:0">Update with <span class="mono">npm install -g sanchalak</span>; remove with <span class="mono">npm uninstall -g sanchalak</span>. Settings and keys stay in <span class="mono">${esc(tilde(S.paths.global.replace(/[^/\\]+$/, '')))}</span>.</p></div>
    <div class="card"><h2>Coding agents</h2><p class="note" style="margin-top:-4px">${found.length} of ${Object.keys(p).length} installed. Agents edit files and run tests themselves, each under its own permission rules. After installing one, run <span class="mono">sanchalak setup</span> or switch it on in <a href="#" data-goto="providers">Providers</a>.</p>
      <div class="agents">${Object.entries(p).map(agentCard).join('')}</div></div>
    <div class="card"><h2>MCP and editors</h2><p class="note" style="margin-top:-4px">sanchalak's MCP server lets your controller call <span class="mono">sanchalak_run</span> and the other tools directly. <span class="mono">sanchalak init</span> registers it for the controller you chose (Claude Code, OpenCode); the server command is:</p>
      ${cmd('sanchalak mcp')}
      <div class="cmdrow"><div><b>Codex</b> <span class="note">reads MCP servers from its own config: register once for all projects</span></div>${cmd('codex mcp add sanchalak -- sanchalak mcp')}</div>
      <div class="cmdrow"><div><b>Antigravity</b> <span class="note">the same, with agy</span></div>${cmd('agy mcp add sanchalak sanchalak mcp')}</div>
      <div class="cmdrow"><div><b>VS Code</b> <span class="note">writes <span class="mono">.vscode/mcp.json</span> (also done when the project already has a .vscode folder)</span></div>${cmd('sanchalak init --vscode')}</div></div>`;
}
Object.assign(views, {
  setup() { settingsTab = 'setup'; tab = 'settings'; const h = new URLSearchParams(location.hash.slice(1)); h.set('p', 'settings'); h.set('tab', 'setup'); history.replaceState(null, '', `#${h}`); document.querySelectorAll('#nav [data-tab]').forEach((b) => { const active = b.dataset.tab === 'settings'; b.classList.toggle('active', active); if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); return views.settings(); },
});
