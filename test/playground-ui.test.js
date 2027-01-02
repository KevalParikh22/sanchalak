import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { isolateHome, tmpdir } from './helpers.js';

isolateHome();
const { createUiServer } = await import('../src/ui/server.js');

const iconsSrc = fs.readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
const componentsSrc = fs.readFileSync(new URL('../src/ui/components.js', import.meta.url), 'utf8');
const playgroundSrc = fs.readFileSync(new URL('../src/ui/pages/playground.js', import.meta.url), 'utf8');
const playgroundCss = fs.readFileSync(new URL('../src/ui/pages/playground.css', import.meta.url), 'utf8');

function loadPlaygroundVm({ width = 1440, providers, plays = [] } = {}) {
  const defaultProviders = providers || {
    'codex-cli': { enabled: true, type: 'cli', free: false },
    'claude-cli': { enabled: true, type: 'cli', free: false },
    'kilo-free': { enabled: true, type: 'api', free: true },
    'groq-free': { enabled: true, type: 'api', free: true },
    'gemini-free': { enabled: true, type: 'api', free: true },
    'openrouter-free': { enabled: true, type: 'api', free: true },
    'extra-paid': { enabled: true, type: 'api', free: false },
  };
  const statusProviders = Object.entries(defaultProviders).map(([name, p]) => ({
    name,
    enabled: p.enabled,
    ready: true,
    location: p.type === 'cli' ? 'local-agent' : 'cloud-api',
  }));
  const ctx = vm.createContext({
    URLSearchParams,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    JSON,
    RegExp,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
    window: { innerWidth: width },
    views: {},
    tab: 'playground',
    S: { status: { providers: statusProviders } },
    W: { providers: defaultProviders },
    ticker: (iso) => `<span data-since="${iso}">0:42</span>`,
    toast: () => {},
    api: async () => ({ plays }),
    render: () => {},
  });
  vm.runInContext(`${iconsSrc}\n${componentsSrc}\n${playgroundSrc}`, ctx);
  vm.runInContext(`playgroundData = ${JSON.stringify({ plays })};`, ctx);
  return ctx;
}

test('playground UI routes require the token and create readable plays', async () => {
  const dir = tmpdir('sanchalak-ui-playground-');
  const spawned = [];
  const ui = createUiServer({ cwd: dir, token: 'tok', spawnFn: (...args) => { spawned.push(args); return { unref() {} }; } });
  const port = await ui.listen(0);
  const call = (method, route, body, token = 'tok') => fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json', 'x-sanchalak-token': token }, body: body === undefined ? undefined : JSON.stringify(body) });
  try {
    assert.equal((await call('GET', '/api/playground', undefined, 'bad')).status, 401);
    assert.equal((await call('POST', '/api/playground', { task: 'x', providers: ['codex-cli', 'claude-cli'] }, 'bad')).status, 401);
    assert.equal((await call('GET', '/api/playground/some-id', undefined, 'bad')).status, 401);
    assert.equal((await call('GET', '/api/playground')).status, 200);
    for (const body of [
      { task: '', providers: ['codex-cli', 'claude-cli'] },
      { task: '   ', providers: ['codex-cli', 'claude-cli'] },
      { task: 'task', providers: ['codex-cli'] },
      { task: 'task', providers: ['unknown', 'codex-cli'] },
      { task: 'task', providers: ['codex-cli', 'claude-cli', 'antigravity-cli', 'opencode', 'kimi-cli', 'grok-cli', 'kiro-cli'] },
    ]) {
      assert.equal((await call('POST', '/api/playground', body)).status, 400);
    }
    const created = await (await call('POST', '/api/playground', { task: 'compare this', providers: ['codex-cli', 'claude-cli'], role: 'build', files: ['src/a.js'] })).json();
    assert.ok(created.id);
    assert.equal(fs.existsSync(path.join(dir, '.sanchalak', 'plays', created.id, 'play.json')), true);
    assert.equal(spawned.length, 1);
    assert.deepEqual(spawned[0][1].slice(1), ['playground', '--id', created.id], 'only the play id on the command line: the task is read from its file');
    assert.equal((await call('POST', '/api/playground', { task: '--allow-dirty', providers: ['codex-cli', 'claude-cli'], role: 'review' })).status, 400, 'roles other than build, fix, test, docs are refused');
    const list = await (await call('GET', '/api/playground')).json();
    assert.ok(list.plays.some((p) => p.id === created.id));
    const detail = await (await call('GET', `/api/playground/${created.id}`)).json();
    assert.equal(detail.id, created.id);
    assert.equal(detail.task, 'compare this');
    assert.equal((await call('GET', '/api/playground/no-such-play')).status, 404);
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('playground top row renders title, dsChip providers with data-pg-remove, #pg-picker, and dsSegmented roles', () => {
  const ctx = loadPlaygroundVm();
  vm.runInContext(`pgProviders = ['codex-cli', 'kilo-free']; pgRole = 'fix'; pgPicker = true;`, ctx);
  const html = vm.runInContext('views.playground()', ctx);

  assert.match(html, /<h1>Playground<\/h1>/);
  assert.match(html, /class="ds-chip"[^>]*>[\s\S]*codex-cli[\s\S]*data-pg-remove="codex-cli"/);
  assert.match(html, /class="ds-chip"[^>]*>[\s\S]*kilo-free[\s\S]*data-pg-remove="kilo-free"/);
  assert.match(html, /id="pg-picker"[^>]*>\+ Add model<\/button>/);
  assert.match(html, /data-pg-provider="codex-cli" checked/);
  assert.match(html, /data-pg-provider="claude-cli"/);
  assert.match(html, /class="ds-segmented" role="group" aria-label="Role"/);
  for (const [val, label] of [['build', 'Build'], ['fix', 'Fix'], ['test', 'Test'], ['docs', 'Docs']]) {
    const pressed = val === 'fix' ? 'true' : 'false';
    assert.match(html, new RegExp(`class="ds-segment"[^>]*data-value="${val}"[^>]*data-pg-role="${val}"[^>]*aria-pressed="${pressed}">${label}<\\/button>`));
  }
});

test('playground columns render not-started, running, done, and failed states with diff details and escaping', () => {
  const ctx = loadPlaygroundVm();
  // Not started columns (from chosen providers)
  vm.runInContext(`pgProviders = ['codex-cli', 'kilo-free'];`, ctx);
  const notStarted = vm.runInContext('views.playground()', ctx);
  assert.equal((notStarted.match(/class="playground-col"/g) || []).length, 2);
  assert.match(notStarted, /<span class="mono playground-col-name">codex-cli<\/span>/);
  assert.match(notStarted, /<span class="mono playground-col-name">kilo-free<\/span><span class="ds-pill ds-ok">free<\/span>/);
  assert.match(notStarted, /Not started · waiting for task/);

  // Opened play with queued, running, done, failed
  vm.runInContext(`
    playOpen = 'play-1';
    playDet = {
      id: 'play-1',
      task: 'Compare <script>x</script>',
      role: 'build',
      state: 'running',
      providers: [
        { provider: 'codex-cli', state: 'queued' },
        { provider: 'kilo-free', state: 'running', step: 'Writing…', startedAt: '2026-12-06T00:00:00Z' },
        {
          provider: 'claude-cli',
          state: 'done',
          summary: {
            verify: { status: 'PASS' },
            changed: ['src/a.js', 'src/b.js'],
            worktree: { branch: 'sanchalak/play-1-claude' },
            attempts: [{ provider: 'claude-cli', seconds: 42, cost: 0.0123, tokens: { input: 1000, output: 250 } }],
          },
          diff: {
            files: 2,
            text: '2 files changed, +15 -3 (abc..def)\\n  M src/a.js  +10 -2\\n  A src/b.js  +5 -1\\n',
          },
        },
        {
          provider: 'groq-free',
          state: 'failed',
          error: 'bad "err" <tag>',
          summary: {
            verify: { status: 'FAIL' },
            changed: [],
            attempts: [{ provider: 'groq-free', seconds: 5 }],
          },
        },
      ],
    };
  `, ctx);
  const openHtml = vm.runInContext('views.playground()', ctx);

  assert.match(openHtml, /id="pg-back"[^>]*>← New comparison<\/button>/);
  assert.match(openHtml, /Compare &lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(openHtml, /<script>x<\/script>/);
  assert.match(openHtml, /Queued · waiting to start…/);
  assert.match(openHtml, /ds-dot ds-running ds-pulse/);
  assert.match(openHtml, /Writing… · <span data-since="2026-12-06T00:00:00Z">/);
  assert.match(openHtml, /class="ds-progress ds-running"/);
  assert.match(openHtml, /Completed · 42s/);
  assert.match(openHtml, /Verify: PASS/);
  assert.match(openHtml, /1,250/);
  assert.match(openHtml, /\$0\.0123/);
  assert.match(openHtml, /Files changed/);
  assert.match(openHtml, /src\/a\.js[\s\S]*\+10[\s\S]*−2/);
  assert.match(openHtml, /src\/b\.js[\s\S]*\+5[\s\S]*−1/);
  assert.match(openHtml, /2 files · 18 lines ·/);
  assert.match(openHtml, /data-copy="sanchalak diff sanchalak\/play-1-claude"[^>]*>View diff<\/button>/);
  assert.match(openHtml, /Failed · 5s/);
  assert.match(openHtml, /Verify: FAIL/);
  assert.match(openHtml, /bad &quot;err&quot; &lt;tag&gt;/);
});

test('playground composer has required ids, placeholder, files toggle, and enforces 2-6 provider bounds', () => {
  const ctx = loadPlaygroundVm();
  // 1 provider -> Run disabled with reason
  vm.runInContext(`pgInit = true; pgProviders = ['codex-cli']; pgTask = 'my task'; pgFilesOpen = true; pgFiles = 'a.js, "b".js';`, ctx);
  const oneHtml = vm.runInContext('views.playground()', ctx);
  assert.match(oneHtml, /id="pg-task"[^>]*placeholder="Describe the task… \(Enter to run, Shift\+Enter for a new line\)"[^>]*>my task<\/textarea>/);
  assert.match(oneHtml, /id="pg-files-toggle"[^>]*>\+ Files<\/button>/);
  assert.match(oneHtml, /id="pg-files"[^>]*value="a\.js, &quot;b&quot;\.js"/);
  assert.match(oneHtml, /id="pg-start" disabled>[\s\S]*Run<\/button>/);
  assert.match(oneHtml, /playground-hint[^>]*>Select at least 2 providers \(1 chosen\)/);

  // 7 providers -> Run disabled with reason
  vm.runInContext(`pgProviders = ['codex-cli','claude-cli','kilo-free','groq-free','gemini-free','openrouter-free','extra-paid'];`, ctx);
  const sevenHtml = vm.runInContext('views.playground()', ctx);
  assert.match(sevenHtml, /id="pg-start" disabled>/);
  assert.match(sevenHtml, /playground-hint[^>]*>Select at most 6 providers \(7 chosen\)/);

  // 2 providers -> Run enabled, no error hint
  vm.runInContext(`pgProviders = ['codex-cli', 'claude-cli'];`, ctx);
  const twoHtml = vm.runInContext('views.playground()', ctx);
  assert.match(twoHtml, /id="pg-start" >[\s\S]*Run<\/button>/);
  assert.doesNotMatch(twoHtml, /class="playground-hint"/);
});

test('playground redraw preserves typed task, files, focus, and caret position', () => {
  const ctx = loadPlaygroundVm();
  const selections = [];
  let focusedId = null;
  const mockInput = {
    id: 'pg-task',
    selectionStart: 4,
    selectionEnd: 7,
    focus() { focusedId = this.id; },
    setSelectionRange(start, end) { selections.push([start, end]); },
  };
  ctx.document = {
    activeElement: mockInput,
    getElementById(id) { return id === 'pg-task' ? mockInput : null; },
    addEventListener() {},
  };
  let rendered = 0;
  ctx.render = () => { rendered++; };
  vm.runInContext(`pgTask = 'keep me'; pgFiles = 'src/x.js'; pgRender();`, ctx);
  assert.equal(rendered, 1);
  assert.equal(focusedId, 'pg-task');
  assert.deepEqual(selections, [[4, 7]]);
  assert.equal(vm.runInContext('pgTask', ctx), 'keep me');
  assert.equal(vm.runInContext('pgFiles', ctx), 'src/x.js');
});

test('playground history rail collapses below 1200px by default and shows past play snippets, chips, and data-play', () => {
  const plays = [
    {
      id: 'p-1',
      task: 'A'.repeat(100),
      state: 'done',
      startedAt: new Date().toISOString(),
      providers: [{ provider: 'codex-cli' }, { provider: 'kilo-free' }],
    },
  ];
  const wideCtx = loadPlaygroundVm({ width: 1440, plays });
  const wideHtml = vm.runInContext('views.playground()', wideCtx);
  assert.match(wideHtml, /<div class="playground-shell">/);
  assert.match(wideHtml, /<aside class="playground-rail"/);
  assert.match(wideHtml, /data-play="p-1"/);
  assert.match(wideHtml, /A{80}…/);
  assert.match(wideHtml, /class="ds-chip"/);
  assert.match(wideHtml, /just now/);

  const narrowCtx = loadPlaygroundVm({ width: 375, plays });
  const narrowHtml = vm.runInContext('views.playground()', narrowCtx);
  assert.match(narrowHtml, /class="playground-shell is-rail-collapsed"/);
  assert.match(narrowHtml, /class="playground-rail is-collapsed"/);
  assert.match(narrowHtml, /id="playground-rail-toggle" aria-expanded="false"/);
});

test('playground.css uses only tokens and playground- prefixed classes with responsive column rules', () => {
  // No raw hex colors
  assert.doesNotMatch(playgroundCss, /#[0-9a-f]{3,8}\b/i);
  // Every CSS selector rule starts with .playground- (ignoring comments and @media)
  const stripped = playgroundCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media\s*\([^)]+\)\s*\{/g, '');
  for (const m of stripped.matchAll(/([^{}@]+)\{/g)) {
    const selectors = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    for (const sel of selectors) {
      assert.match(sel, /^\.playground-/, `selector "${sel}" must be prefixed with .playground-`);
    }
  }
  assert.match(playgroundCss, /grid-auto-columns:\s*minmax\(280px,\s*1fr\)/);
  assert.match(playgroundCss, /overflow-x:\s*auto/);
  assert.match(playgroundCss, /@media\s*\(max-width:\s*1199px\)/);
  assert.match(playgroundCss, /@media\s*\(max-width:\s*700px\)/);
});

test('playground Add model dropdown renders Models header, count, kind/free tags, checkmarks, and hidden checkbox', () => {
  const ctx = loadPlaygroundVm();
  vm.runInContext(`pgInit = true; pgProviders = ['codex-cli', 'kilo-free']; pgPicker = true;`, ctx);
  const html = vm.runInContext('views.playground()', ctx);

  assert.match(html, /class="playground-dropdown"[^>]*>[\s\S]*<div class="playground-dropdown-head">[\s\S]*Models[\s\S]*2 chosen/);
  // codex-cli: chosen, local-agent -> agent tag, checkmark present, visually hidden checkbox
  assert.match(html, /<label class="playground-dropdown-row is-chosen">[\s\S]*class="playground-dropdown-check" data-pg-provider="codex-cli" checked[\s\S]*class="kind local-agent"[\s\S]*class="mono playground-dropdown-name"[^>]*>codex-cli<\/span>[\s\S]*class="playground-dropdown-tags"[\s\S]*>agent<\/span>[\s\S]*class="playground-dropdown-tick"[^>]*><svg/);
  // kilo-free: chosen, free + API tags
  assert.match(html, /<label class="playground-dropdown-row is-chosen">[\s\S]*data-pg-provider="kilo-free" checked[\s\S]*class="playground-dropdown-tags"[^>]*>[\s\S]*>free<\/span>[\s\S]*>API<\/span>/);
  // claude-cli: not chosen, no checkmark svg inside tick slot
  assert.match(html, /<label class="playground-dropdown-row">[\s\S]*data-pg-provider="claude-cli"[\s\S]*class="playground-dropdown-tick"[^>]*><\/span>/);

  // Empty enabled providers
  const emptyCtx = loadPlaygroundVm({ providers: { 'off-one': { enabled: false, type: 'api', free: false } } });
  vm.runInContext(`pgInit = true; pgProviders = []; pgPicker = true;`, emptyCtx);
  const emptyHtml = vm.runInContext('views.playground()', emptyCtx);
  assert.match(emptyHtml, /0 chosen/);
  assert.match(emptyHtml, /No enabled providers\./);
});

test('playground.css styles .playground-dropdown as a 280x320 menu with 36px rows, single-line tags, hidden checkbox, and thin scrollbar', () => {
  assert.match(playgroundCss, /\.playground-dropdown\s*\{[^}]*width:\s*280px/);
  assert.match(playgroundCss, /\.playground-dropdown\s*\{[^}]*max-height:\s*320px/);
  assert.match(playgroundCss, /\.playground-dropdown-row\s*\{[^}]*(?:min-)?height:\s*36px/);
  assert.match(playgroundCss, /\.playground-dropdown-tags\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(playgroundCss, /\.playground-dropdown-tags\s*\{[^}]*margin-left:\s*auto/);
  assert.match(playgroundCss, /\.playground-dropdown-check\s*\{[^}]*position:\s*absolute/);
  assert.match(playgroundCss, /scrollbar-width:\s*thin/);
});

test('playground typed task text survives picking a model in the Add model menu', () => {
  const ctx = loadPlaygroundVm();
  const taskEl = { id: 'pg-task', value: 'Compare sorting algorithms', oninput: null, onkeydown: null };
  const checkbox = { checked: true, dataset: { pgProvider: 'claude-cli' }, onchange: null };
  ctx.document = {
    activeElement: checkbox,
    getElementById(id) { return id === 'pg-task' ? taskEl : null; },
    querySelector(sel) { return sel === '#pg-task' ? taskEl : null; },
    querySelectorAll(sel) { return sel === '[data-pg-provider]' ? [checkbox] : []; },
    addEventListener() {},
  };
  let lastHtml = '';
  ctx.render = () => { lastHtml = vm.runInContext('views.playground()', ctx); };

  vm.runInContext(`pgInit = true; pgProviders = ['codex-cli']; pgPicker = true; bindPlayground();`, ctx);
  // Simulate user typing into #pg-task, then picking claude-cli from the dropdown
  taskEl.oninput();
  checkbox.onchange();

  assert.deepEqual([...vm.runInContext('pgProviders', ctx)], ['codex-cli', 'claude-cli']);
  assert.equal(vm.runInContext('pgTask', ctx), 'Compare sorting algorithms');
  assert.match(lastHtml, /id="pg-task"[^>]*>Compare sorting algorithms<\/textarea>/);

  // Also test when #pg-task value was updated in DOM without oninput firing before picking a model
  taskEl.value = 'Unsynced DOM task text';
  checkbox.checked = false;
  checkbox.onchange();
  assert.deepEqual([...vm.runInContext('pgProviders', ctx)], ['codex-cli']);
  assert.equal(vm.runInContext('pgTask', ctx), 'Unsynced DOM task text');
  assert.match(lastHtml, /id="pg-task"[^>]*>Unsynced DOM task text<\/textarea>/);
});
