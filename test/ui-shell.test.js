import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { isolateHome, tmpdir, uiScript } from './helpers.js';

isolateHome();
const { createUiServer } = await import('../src/ui/server.js');

test('UI serves its stylesheet and script from a fixed list, nothing else from disk', async () => {
  const ui = createUiServer({ cwd: tmpdir('sanchalak-ui-shell-'), token: 'tok' });
  const port = await ui.listen(0);
  const get = (p, h = {}) => fetch(`http://127.0.0.1:${port}${p}`, { headers: h });
  try {
    const css = await get('/app.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.equal(await css.text(), fs.readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8'));
    assert.match((await get('/app.js')).headers.get('content-type'), /javascript/);
    for (const p of ['/server.js', '/../server.js', '/%2e%2e/server.js', '/app.css/x', '/constructor', '/__proto__']) assert.equal((await get(p)).status, 404, p);
    const page = await (await get('/')).text();
    assert.match(page, /<link rel="stylesheet" href="app.css">/);
    assert.match(page, /<script src="app.js"><\/script>/);
    for (const m of page.matchAll(/<script src="([^"]+)"><\/script>/g)) { // every script the page loads is served as written
      const r = await get('/' + m[1]);
      assert.match(r.headers.get('content-type'), /javascript/, m[1]);
      assert.equal(await r.text(), fs.readFileSync(new URL('../src/ui/' + m[1], import.meta.url), 'utf8'), m[1]);
    }
    for (const p of ['/pages/../server.js', '/pages/%2e%2e/server.js', '/pages/', '/pages/x.js', '/index.html/x']) assert.equal((await get(p)).status, 404, p);
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('UI quota and free endpoints return the same data as the CLI commands, behind the token', async () => {
  const ui = createUiServer({ cwd: tmpdir('sanchalak-ui-quota-'), token: 'tok' });
  const port = await ui.listen(0);
  const call = (p, token = 'tok') => fetch(`http://127.0.0.1:${port}${p}`, { headers: { 'x-sanchalak-token': token } });
  try {
    assert.equal((await call('/api/quota', 'wrong')).status, 401);
    const q = await (await call('/api/quota')).json();
    assert.equal(typeof q.quota, 'object');
    const f = await (await call('/api/free')).json();
    assert.ok(Array.isArray(f.rows) && f.rows.length > 0, 'the catalog has free providers');
    for (const r of f.rows) assert.ok(r.id && r.label && Array.isArray(r.limits), JSON.stringify(r));
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('UI navigation has nine sidebar pages and keeps the remaining page addresses working', () => {
  const js = uiScript();
  const nav = js.match(/const NAV = (\[[\s\S]*?\n\]);/)[1];
  assert.deepEqual([...nav.matchAll(/\['(Work|Workers|Knowledge|Settings)'/g)].map((m) => m[1]), ['Work', 'Workers', 'Knowledge', 'Settings']);
  const ids = [...nav.matchAll(/\['([a-z]+)', '[^']+'\]/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['overview', 'runs', 'batches', 'playground', 'providers', 'routing', 'skills', 'lessons', 'settings']);
  const more = js.match(/const MORE_PAGES = (\[[^;]+\]);/)[1];
  const moreIds = [...more.matchAll(/\['([a-z]+)', '[^']+'\]/g)].map((m) => m[1]);
  assert.deepEqual(moreIds, ['roles', 'keys', 'setup']);
  const allIds = [...ids, ...moreIds];
  const views = js.slice(js.indexOf('const views = {'));
  const icons = js.slice(js.indexOf('const ICONS = {'), js.indexOf('const icon ='));
  for (const id of allIds) {
    assert.match(views, new RegExp(`\\n  ${id}\\(\\) \\{`), `view for ${id}`);
    assert.match(icons, new RegExp(`[\\s,]${id}: '`), `icon for ${id}`);
  }
  // old addresses redirect to Providers with the Free tab selected
  assert.match(js, /const PAGE_REDIRECT = \{[\s\S]*?quota:\s*\{ page: 'providers', pFilter: 'free' \}/);
  assert.match(js, /free:\s*\{ page: 'providers', pFilter: 'free' \}/);
  assert.doesNotMatch(views, /\n  quota\(\) \{/);
  assert.doesNotMatch(views, /\n  free\(\) \{/);
  assert.match(js, /\(e\.ctrlKey \|\| e\.metaKey\) && e\.key\.toLowerCase\(\) === 'k'/);
  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('href="shell.css"') > html.indexOf('href="components.css"'));
  for (const id of ['scope', 'bell', 'theme', 'cmdk']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /id="savebar"[\s\S]*?id="scope"/);
  assert.match(html, /id="search"/);
  assert.match(js, /localStorage\.setItem\('sanchalak-side'/);
  assert.match(js, /overview: \['Run task', 'play'/);
  assert.match(js, /runs: \['Run task', 'play'/);
  assert.match(js, /batches: \['New batch', 'plus'/);
  assert.doesNotMatch(js, /providers: \['Add provider'/, 'Providers has Add provider in its own header, not twice');
});

test('UI preferences read renamed keys with legacy fallback and write only to the new keys', () => {
  const js = uiScript();
  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.match(js, /localStorage\.getItem\('sanchalak-theme'\)\s*\|\|\s*localStorage\.getItem\('conductor-theme'\)/);
  assert.match(html, /localStorage\.getItem\('sanchalak-theme'\)\s*\|\|\s*localStorage\.getItem\('conductor-theme'\)/);
  assert.match(js, /localStorage\.setItem\('sanchalak-theme'/);
  assert.match(js, /localStorage\.getItem\('sanchalak-scope'\)\s*\|\|\s*localStorage\.getItem\('conductor-scope'\)/);
  assert.match(js, /localStorage\.setItem\('sanchalak-scope'/);
  assert.equal((js.match(/localStorage\.setItem\('conductor-(?:theme|scope)'/g) || []).length, 0);
});

test('shell.css positions #npanel beside the sidebar footer and below 960px across the bottom', () => {
  const shellCss = fs.readFileSync(new URL('../src/ui/shell.css', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  // #npanel is a sibling after .app in index.html, so collapsed rule must use the sibling combinator
  assert.match(html, /<\/div>\s*[\s\S]*?<div id="npanel"/);
  assert.match(shellCss, /#npanel\s*\{[^}]*position:\s*fixed[^}]*top:\s*unset/s);
  assert.match(shellCss, /#npanel\s*\{[^}]*bottom:\s*(?:var\(--s4\)|16px)/s);
  assert.match(shellCss, /#npanel\s*\{[^}]*left:\s*calc\(var\(--side-w\)\s*\+\s*(?:var\(--s2\)|8px)\)/s);
  assert.match(shellCss, /\.app\.side-collapsed\s*~\s*#npanel\s*\{[^}]*left:\s*calc\(var\(--side-w-collapsed\)\s*\+\s*(?:var\(--s2\)|8px)\)/s);
  const mobileBlock = shellCss.match(/@media\s*\(max-width:\s*960px\)\s*\{([\s\S]*?\n\})/);
  assert.ok(mobileBlock, 'expected @media (max-width: 960px) block in shell.css');
  assert.match(mobileBlock[1], /#npanel[^}]*top:\s*unset/);
  assert.match(mobileBlock[1], /#npanel[^}]*right:\s*(?:var\(--s2\)|8px)/);
  assert.match(mobileBlock[1], /#npanel[^}]*bottom:\s*(?:var\(--s2\)|8px)/);
  assert.match(mobileBlock[1], /#npanel[^}]*left:\s*(?:var\(--s2\)|8px)/);
});

test('shell.css opts select into customizable base-select with tokenized picker and option styles', () => {
  const shellCss = fs.readFileSync(new URL('../src/ui/shell.css', import.meta.url), 'utf8');
  const supportsBlock = shellCss.match(/@supports\s*\(appearance:\s*base-select\)\s*\{([\s\S]*?\n\})/);
  assert.ok(supportsBlock, 'expected @supports (appearance: base-select) block in shell.css');
  const css = supportsBlock[1];
  assert.match(css, /select,\s*[\r\n\s]*select::picker\(select\)\s*\{[^}]*appearance:\s*base-select/);
  assert.match(css, /select::picker\(select\)\s*\{[^}]*background:\s*var\(--panel\)/);
  assert.match(css, /select::picker\(select\)\s*\{[^}]*border:\s*1px solid var\(--line\)/);
  assert.match(css, /select::picker\(select\)\s*\{[^}]*border-radius:\s*var\(--r-sm\)/);
  assert.match(css, /select::picker\(select\)\s*\{[^}]*box-shadow:\s*var\(--shadow-pop\)/);
  assert.match(css, /select::picker\(select\)\s*\{[^}]*padding:\s*var\(--s2\)/);
  assert.match(css, /select option\s*\{[^}]*(?:min-)?height:\s*32px/);
  assert.match(css, /select option:hover[^{]*\{[^}]*background:\s*var\(--panel-2\)/);
  assert.match(css, /select option:checked\s*\{[^}]*color:\s*var\(--text\)/);
  assert.match(css, /select option::checkmark\s*\{[^}]*color:\s*var\(--brand\)/);
});

test('Setup renders This system with Coding agents link to Providers and omits the coding agents card list', () => {
  const icons = fs.readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
  const components = fs.readFileSync(new URL('../src/ui/components.js', import.meta.url), 'utf8');
  const setupJs = fs.readFileSync(new URL('../src/ui/pages/setup.js', import.meta.url), 'utf8');
  assert.doesNotMatch(setupJs, /\bagentCard\b/);

  const ctx = vm.createContext({
    views: {},
    localInfo: [{ id: 'ollama', label: 'Ollama', running: true }],
    loadLocal: () => {},
    S: {
      version: '0.13.0',
      controllerPreset: 'claude',
      hasProjectConfig: true,
      paths: { global: '/home/u/.config/sanchalak/config.json' },
      env: { node: 'v22.0.0', git: true, conductorOnPath: true, home: '/home/u' },
      secrets: [{ name: 'GEMINI_API_KEY', set: true }],
      presets: {
        claude: { label: 'Claude Code (as a worker)', installed: true, install: 'npm i -g @anthropic-ai/claude-code', login: 'claude /login', beta: false },
        codex: { label: 'Codex CLI', installed: false, install: 'npm i -g @openai/codex (or: brew install codex)', login: 'codex login', beta: true },
      },
    },
  });
  vm.runInContext(`${icons}\n${components}\n${setupJs}`, ctx);

  const html = ctx.renderSetupContent();
  assert.doesNotMatch(html, /<h2>Coding agents<\/h2>/);
  assert.doesNotMatch(html, /class="agents"/);
  assert.doesNotMatch(html, /class="agent"/);
  assert.doesNotMatch(html, /Your controller, so off as a worker/);
  assert.match(html, /<h2>This system<\/h2>/);
  assert.match(html, /<h2>What to do next<\/h2>/);
  assert.match(html, /<h2>MCP and editors<\/h2>/);
  assert.match(html, /<tr><td>Coding agents<\/td><td><span class="pill ok">1 found<\/span><\/td><td class="note"><a href="#" data-goto="providers">Manage in Providers<\/a><\/td><\/tr>/);

  // Also when 0 agents are installed
  ctx.S.presets.claude.installed = false;
  const noneHtml = ctx.renderSetupContent();
  assert.match(noneHtml, /<tr><td>Coding agents<\/td><td><span class="pill">none found<\/span><\/td><td class="note"><a href="#" data-goto="providers">Manage in Providers<\/a><\/td><\/tr>/);
});
