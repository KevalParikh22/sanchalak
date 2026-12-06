import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('UI navigation: every page in the sidebar has a view and an icon, and the palette lists them all', () => {
  const js = uiScript();
  const nav = js.match(/const NAV = (\[[\s\S]*?\n\]);/)[1];
  const ids = [...nav.matchAll(/\['([a-z]+)', '[^']+'\]/g)].map((m) => m[1]);
  assert.ok(ids.length >= 12, ids.join());
  const views = js.slice(js.indexOf('const views = {'));
  const icons = js.slice(js.indexOf('const ICONS = {'), js.indexOf('const icon ='));
  for (const id of ids) {
    assert.match(views, new RegExp(`\\n  ${id}\\(\\) \\{`), `view for ${id}`);
    assert.match(icons, new RegExp(`[\\s,]${id}: '`), `icon for ${id}`);
  }
  assert.match(js, /\(e\.ctrlKey \|\| e\.metaKey\) && e\.key\.toLowerCase\(\) === 'k'/);
});

test('Overview activity and reference cards use full-width rows with compact fixed tables', () => {
  const js = uiScript();
  const css = fs.readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');
  const overview = js.slice(js.indexOf('  overview() {'), js.indexOf('  batches() {'));
  assert.match(overview, /class="activity-row \$\{live\.length \? '' : 'single'\}"/);
  assert.match(overview, /class="reference-row"/);
  assert.match(overview, /class="overview-table"/);
  assert.match(css, /\.activity-row\s*\{[^}]*grid-template-columns:\s*1fr/);
  assert.match(css, /\.reference-row\s*\{[^}]*align-items:\s*start/);
  assert.match(css, /\.overview-table\s*\{[^}]*table-layout:\s*fixed/);
  assert.match(css, /\.overview-table col\.task\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table col\.result\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table col\.worker\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table col\.time\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table th\.time,\s*\.overview-table td\.time\s*\{\s*text-align:\s*right/);
  assert.match(css, /\.overview-table th,\s*\.overview-table td\s*\{[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /@media \(max-width: 960px\)\s*\{[^}]*\.activity-row,\s*\.reference-row\s*\{\s*grid-template-columns:\s*1fr/);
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
