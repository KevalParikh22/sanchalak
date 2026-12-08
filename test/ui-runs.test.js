import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8');
const js = read('pages/runs.js'), css = read('pages/runs.css');

test('Runs: a filterable table, and the run opens in a drawer instead of a page', () => {
  for (const name of ['dsTable', 'dsSegmented', 'openDrawer', 'runPill', 'syncRunDrawer']) assert.ok(js.includes(name), name);
  assert.ok(!/function runPage\b/.test(js), 'the old run page is gone');
  for (const id of ['#mw-import', '#mw-copy', '#run-recheck', '#runs-recheck']) assert.ok(js.includes(id.slice(1)), id);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![-\w])/i, 'only tokens, no raw colours');
});

test('Runs: with the drawer open, Role, Cost and Plan hide and Result stays (section 9)', () => {
  const rule = css.match(/\.runs-narrow[^{]*\{\s*display:\s*none/)[0];
  for (const n of [2, 6, 7]) assert.ok(rule.includes(`nth-child(${n})`), `column ${n}`);
  assert.ok(!rule.includes('nth-child(4)'), 'Result (column 4) is never hidden with the drawer open');
});

test('Runs: the state filters pick the right runs', () => {
  const ctx = { esc: (s) => String(s) };
  vm.createContext(ctx);
  vm.runInContext(`${js.slice(js.indexOf('const runsFilter'), js.indexOf('Object.assign(views'))}; this.f = runsFilter; this.list = runsShownList;`, ctx);
  const runs = [{ id: 'a', state: 'done', merged: true, task: 'Alpha' }, { id: 'b', state: 'done', task: 'Beta' }, { id: 'c', state: 'partial' }, { id: 'd', state: 'running' }, { id: 'e', state: 'stopped' }];
  const ids = (state, q = '') => { ctx.f.state = state; ctx.f.q = q; return ctx.list(runs).map((r) => r.id).join(''); };
  assert.equal(ids('all'), 'abcde');
  assert.equal(ids('review'), 'bc');
  assert.equal(ids('running'), 'd');
  assert.equal(ids('done'), 'ab');
  assert.equal(ids('failed'), 'e');
  assert.equal(ids('all', 'beta'), 'b');
});

function drawerHtml(det, { busy = null } = {}) {
  const icons = read('icons.js');
  const components = read('components.js');
  const overview = read('pages/overview.js');
  const ctx = {
    views: {},
    runOpen: det.id,
    runDet: det,
    recheckBusy: busy,
    tab: 'runs',
    runsData: null,
    ticker: (s) => `<span>${s}</span>`,
    fetchRun: () => {},
    document: { querySelector: () => null, querySelectorAll: () => [] },
    setInterval: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(`${icons}\n${components}\n${overview.slice(0, overview.indexOf('function ensureOverviewQuota'))}\n${js}`, ctx);
  return ctx.runDrawerParts();
}

test('Runs drawer: reads timeline -> changes -> verify, with checks, next, report and diff collapsed', () => {
  const parts = drawerHtml({
    id: '20261206-1-fix-F2',
    role: 'fix',
    task: 'F2',
    plan: 'docs/plan/ui-review-fixes.md',
    startedAt: new Date().toISOString(),
    state: 'done',
    validated: true,
    canRecheck: true,
    changed: ['src/ui/pages/runs.js', 'src/ui/pages/runs.css'],
    warnings: ['slow response from worker'],
    attempts: [
      { provider: 'codex-cli', model: 'o4-mini', ok: false, reason: 'timeout', next: 'Check codex log', seconds: 45 },
      { provider: 'kilo', model: 'kilo-1', ok: false, reason: 'cancelled', next: 'Should not show', seconds: 12 },
      { provider: 'gemini-cli', model: 'gemini-2.5-pro', ok: true, reason: 'ok', next: 'Ignored on ok', seconds: 18 },
    ],
    gates: [
      { id: 'worker', label: 'A worker finished', status: 'pass', required: true, evidence: 'gemini-cli' },
      { id: 'verify', label: 'Verify passes', status: 'pass', required: true, evidence: '`npm test` PASS', seconds: 2.1, log: 'verify.log' },
    ],
    logs: { verify: 'all tests passed' },
    branch: 'sanchalak/F2',
    worktreeId: 'F2',
    merged: false,
    report: 'All done',
    diff: 'diff --git a/x b/x',
  });
  const body = parts.body;

  // Section order: timeline -> changes -> verify -> collapsed All checks (N) -> collapsed Next commands / Report / Diff
  const iTimeline = body.indexOf('Timeline');
  const iWarnings = body.indexOf('slow response from worker');
  const iChanges = body.indexOf('src/ui/pages/runs.js');
  const iVerify = body.indexOf('`npm test` PASS');
  const iChecks = body.indexOf('All checks (2)');
  const iNext = body.indexOf('sanchalak diff sanchalak/F2');
  const iReport = body.indexOf('All done');
  const iDiff = body.indexOf('diff --git a/x b/x');
  assert.ok(iTimeline >= 0, 'has Timeline');
  assert.ok(iTimeline < iWarnings && iWarnings < iChanges && iChanges < iVerify && iVerify < iChecks, 'timeline -> warnings -> changes -> verify -> checks');
  assert.ok(iChecks < iNext && iNext < iReport && iReport < iDiff, 'next commands, report, diff at the end');

  // Timeline is a vertical list (not a table) with check / warn / refresh icons, and "what to do" only on failed attempts
  const timelineCard = body.slice(iTimeline, iChanges);
  assert.doesNotMatch(timelineCard, /<table\b/, 'timeline is a list, not a table');
  assert.match(timelineCard, /Check codex log/);
  assert.doesNotMatch(timelineCard, /Should not show/);
  assert.doesNotMatch(timelineCard, /Ignored on ok/);
  assert.match(timelineCard, /<svg[^>]*>[\s\S]*M20 6 9 17l-5-5/); // check icon
  assert.match(timelineCard, /<svg[^>]*>[\s\S]*m21\.73 18-8-14/); // warn icon
  assert.match(timelineCard, /<svg[^>]*>[\s\S]*M21 3v5h-5/); // refresh icon

  // Verify log, All checks (2), Next commands, Report, Diff are all collapsed <details> (no open attribute)
  assert.match(body, /<details(?![^>]*\bopen\b)[^>]*>\s*<summary[^>]*><b>All checks \(2\)<\/b><\/summary>/);
  assert.match(body, /<details(?![^>]*\bopen\b)[^>]*>\s*<summary[^>]*>log: <span class="mono">verify\.log<\/span><\/summary>/);
  assert.match(body, /<details(?![^>]*\bopen\b)[^>]*>\s*<summary[^>]*><b>Next commands<\/b><\/summary>/);
  assert.match(body, /<details(?![^>]*\bopen\b)[^>]*>\s*<summary[^>]*><b>Report<\/b><\/summary>/);
  assert.match(body, /<details(?![^>]*\bopen\b)[^>]*>\s*<summary[^>]*><b>Diff<\/b><\/summary>/);

  // Preserves required action IDs
  for (const id of ['run-recheck']) assert.ok(body.includes(`id="${id}"`), id);
});

test('Runs drawer: escapes user/run data and handles handed-over attempts and waiting/merged edge cases', () => {
  const parts = drawerHtml({
    id: '20261206-2-fix-F2',
    role: 'fix',
    task: 'F2',
    plan: '<script>alert(1)</script>',
    state: 'waiting',
    validated: false,
    changed: ['a<b>.js'],
    warnings: ['<img onerror=1>'],
    attempts: [
      { provider: 'worker<1>', model: 'm<2>', ok: false, handedOver: true, reason: 'idle <x>', next: 'ignored on handover', seconds: 9 },
      { provider: 'worker<2>', model: 'm<3>', ok: false, reason: 'fail <y>', next: 'Fix <z>', seconds: 5 },
    ],
    gates: [{ id: 'verify', label: 'Verify passes', status: 'fail', required: true, evidence: '<bad-ev>', log: 'v<1>.log' }],
    logs: { verify: '<log>' },
    waiting: { chars: 42, prompt: 'prompt<x>.md', importedAs: null },
    merged: true,
    mergedInto: 'main<1>',
  });
  assert.doesNotMatch(parts.body, /<script>|<img |<bad-ev>|<log>|<b>\.js/);
  assert.match(parts.body, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(parts.body, /Fix &lt;z&gt;/);
  assert.doesNotMatch(parts.body, /ignored on handover/);
  for (const id of ['mw-copy', 'mw-answer', 'mw-import']) assert.ok(parts.body.includes(`id="${id}"`), id);
});

test('Runs at 375 px: status tabs scroll sideways, below 600 px keeps only Task and Result, and checks evidence wraps', () => {
  assert.match(css, /\.runs-filters\s+\.ds-segmented\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(css, /@media\s*\(\s*max-width:\s*(?:599|600)px\s*\)[\s\S]*nth-child\(8\)/, 'hides When (col 8) below 600 px');
  const smallBlock = css.slice(css.search(/@media\s*\(\s*max-width:\s*(?:599|600)px\s*\)/));
  for (const n of [2, 3, 5, 6, 7, 8]) assert.ok(smallBlock.includes(`nth-child(${n})`), `column ${n} hidden below 600 px`);
  assert.ok(!smallBlock.includes('nth-child(1)') && !smallBlock.includes('nth-child(4)'), 'Task (1) and Result (4) stay visible');
  assert.match(css, /\.runs-checks-table[\s\S]*overflow-wrap:\s*anywhere/);
  assert.match(smallBlock, /\.runs-saved-menu\s*\{[^}]*left:\s*0;\s*right:\s*0/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![-\w])/i, 'only tokens, no raw colours');
  for (const m of css.matchAll(/\.([a-z][a-z0-9-]*)/g)) {
    const cls = m[1];
    assert.ok(cls.startsWith('runs-') || cls.startsWith('ds-') || ['card', 'cmd', 'pill', 'is-ok', 'is-bad', 'is-stopped'].includes(cls), `runs.css class .${cls} must start with runs- or ds-`);
  }
});

function createFakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
}

function makeEl(extra = {}) {
  return {
    value: '',
    textContent: '',
    innerHTML: '',
    dataset: {},
    focused: false,
    click() { return this.onclick?.({ stopPropagation() {}, preventDefault() {} }); },
    focus() { this.focused = true; },
    ...extra,
  };
}

function createRunsHarness({ storage = createFakeStorage(), runs = [{ id: 'r1', role: 'build', winner: 'codex-cli', state: 'done', task: 'Alpha' }] } = {}) {
  const toasts = [];
  const docListeners = {};
  let byId = new Map();
  let bySel = new Map();
  let renderCount = 0;

  const icons = read('icons.js');
  const components = read('components.js');
  const overview = read('pages/overview.js');

  const ctx = vm.createContext({
    views: {},
    tab: 'runs',
    runOpen: null,
    runDet: null,
    recheckBusy: null,
    runsData: { runs, usage: { days: 7, rows: [], today: 0 }, budget: null },
    localStorage: storage,
    ticker: (s) => `<span>${s}</span>`,
    ago: () => '1m ago',
    baseName: (p) => String(p || '').split('/').pop(),
    runPill: () => '<span class="pill">done</span>',
    fetchRun: () => {},
    loadRuns: () => {},
    openRun: () => {},
    recheck: () => {},
    toast: (m) => { toasts.push(m); },
    render: () => { renderCount++; },
    setInterval: () => 0,
    document: {
      querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null),
      querySelectorAll: (sel) => bySel.get(sel) || [],
      addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
    },
  });
  vm.runInContext(`${icons}\n${components}\n${overview.slice(0, overview.indexOf('function ensureOverviewQuota'))}\n${js}\nthis.runsFilter = runsFilter;`, ctx);
  ctx.toast = (m) => { toasts.push(m); };
  return {
    ctx,
    storage,
    toasts,
    get renderCount() { return renderCount; },
    setDom({ ids = {}, sels = {} } = {}) {
      byId = new Map(Object.entries(ids));
      bySel = new Map(Object.entries(sels));
    },
    emitDoc(type, event) {
      for (const fn of docListeners[type] || []) fn(event);
    },
    renderView: () => ctx.views.runs(),
    bind: () => ctx.bindRuns(),
  };
}

test('Runs saved filters: save, apply, replace by name, remove, 20 limit, validation, and corrupted storage', () => {
  const storage = createFakeStorage();
  const h1 = createRunsHarness({ storage });

  // Missing storage reads as empty
  assert.deepEqual(JSON.parse(JSON.stringify(h1.ctx.loadSavedRunFilters())), []);

  // Corrupted / non-array / malformed entries read safely
  for (const bad of ['{broken json', '{}', '123', '"str"', 'null', 'true']) {
    storage.setItem('sanchalak-run-filters', bad);
    assert.deepEqual(JSON.parse(JSON.stringify(h1.ctx.loadSavedRunFilters())), [], `bad value: ${bad}`);
  }
  storage.setItem('sanchalak-run-filters', JSON.stringify([
    null,
    'nope',
    { name: '', filter: { state: 'done' } },
    { name: '   ', filter: { state: 'done' } },
    { name: 42, filter: { state: 'done' } },
    { name: 'no-filter', filter: null },
    { name: 'arr-filter', filter: [] },
    {
      name: 'checked-entry',
      filter: { state: 'bogus', role: 123, worker: 'codex', plan: null, q: 'auth', extra: 'drop-me' },
    },
  ]));
  assert.deepEqual(JSON.parse(JSON.stringify(h1.ctx.loadSavedRunFilters())), [
    { name: 'checked-entry', filter: { state: 'all', role: '', worker: 'codex', plan: '', q: 'auth' } },
  ]);

  // Empty or whitespace names refused
  storage.setItem('sanchalak-run-filters', '[]');
  assert.equal(h1.ctx.saveRunFilter('', { state: 'failed' }), false);
  assert.equal(h1.ctx.saveRunFilter('   ', { state: 'failed' }), false);
  assert.deepEqual(JSON.parse(JSON.stringify(h1.ctx.loadSavedRunFilters())), []);

  // Save current filters and verify persistence across reload (new vm context with same storage)
  Object.assign(h1.ctx.runsFilter, { state: 'failed', role: 'build', worker: 'codex-cli', plan: 'docs/plan/p.md', q: 'timeout' });
  assert.equal(h1.ctx.saveRunFilter('  Broken builds  '), true);

  const h2 = createRunsHarness({ storage });
  const reloaded = JSON.parse(JSON.stringify(h2.ctx.loadSavedRunFilters()));
  assert.deepEqual(reloaded, [
    { name: 'Broken builds', filter: { state: 'failed', role: 'build', worker: 'codex-cli', plan: 'docs/plan/p.md', q: 'timeout' } },
  ]);

  // Apply sets runsFilter (including resetting keys back to defaults for another saved filter)
  assert.equal(h2.ctx.saveRunFilter('Just running', { state: 'running' }), true);
  h2.ctx.applyRunFilter(h2.ctx.loadSavedRunFilters()[0].filter);
  assert.deepEqual(JSON.parse(JSON.stringify(h2.ctx.runsFilter)), { state: 'failed', role: 'build', worker: 'codex-cli', plan: 'docs/plan/p.md', q: 'timeout' });
  h2.ctx.applyRunFilter(h2.ctx.loadSavedRunFilters()[1].filter);
  assert.deepEqual(JSON.parse(JSON.stringify(h2.ctx.runsFilter)), { state: 'running', role: '', worker: '', plan: '', q: '' });

  // Same name replaces instead of duplicating
  assert.equal(h2.ctx.saveRunFilter('Broken builds', { state: 'done', q: 'fixed' }), true);
  const afterReplace = JSON.parse(JSON.stringify(h2.ctx.loadSavedRunFilters()));
  assert.equal(afterReplace.length, 2);
  assert.deepEqual(afterReplace[0], { name: 'Broken builds', filter: { state: 'done', role: '', worker: '', plan: '', q: 'fixed' } });

  // Remove deletes the matching filter
  h2.ctx.removeRunFilter('Broken builds');
  assert.deepEqual(JSON.parse(JSON.stringify(h2.ctx.loadSavedRunFilters())).map((x) => x.name), ['Just running']);

  // Enforces max 20 limit on save and on load
  storage.setItem('sanchalak-run-filters', '[]');
  for (let i = 1; i <= 25; i++) {
    assert.equal(h2.ctx.saveRunFilter(`Set ${i}`, { state: 'done', q: String(i) }), true);
  }
  const capped = JSON.parse(JSON.stringify(h2.ctx.loadSavedRunFilters()));
  assert.equal(capped.length, 20);
  assert.equal(capped[0].name, 'Set 6');
  assert.equal(capped[19].name, 'Set 25');

  // Replacing existing name at limit 20 preserves count 20
  assert.equal(h2.ctx.saveRunFilter('Set 10', { state: 'failed', q: 'updated' }), true);
  const replacedAtCap = JSON.parse(JSON.stringify(h2.ctx.loadSavedRunFilters()));
  assert.equal(replacedAtCap.length, 20);
  assert.equal(replacedAtCap.find((x) => x.name === 'Set 10').filter.q, 'updated');
});

test('Runs saved filters menu: built-ins, inline save, Esc, outside click, escaping, and keyboard nav', () => {
  assert.doesNotMatch(js, /\b(?:window\.)?prompt\s*\(\s*['"`]/, 'uses inline input, never window.prompt');
  const storage = createFakeStorage();
  const h = createRunsHarness({ storage });
  h.ctx.saveRunFilter('My <xss> filter', { state: 'done', role: 'fix', worker: '', plan: '', q: 'abc' });

  // Closed state: button in title row with bookmark icon, menu hidden
  const closedHtml = h.renderView();
  assert.match(closedHtml, /<div class="head runs-head">[\s\S]*id="runs-saved-btn"[\s\S]*aria-expanded="false"[\s\S]*Saved filters/);
  assert.match(closedHtml, /M17 3a2 2 0 0 1 2 2v15/, 'renders bookmark icon');
  assert.doesNotMatch(closedHtml, /id="runs-saved-menu"/);

  // Open via button click
  const savedBtn = makeEl();
  h.setDom({ ids: { 'runs-saved-btn': savedBtn } });
  h.bind();
  savedBtn.click();

  const openHtml = h.renderView();
  assert.match(openHtml, /id="runs-saved-menu"/);
  assert.match(openHtml, /aria-expanded="true"/);

  // Built-ins always on top and not removable, Failed this week has no-date note, saved item has remove button, escaped name, and Save current filters… at bottom
  const iReview = openHtml.indexOf('Needs review');
  const iFailedWeek = openHtml.indexOf('Failed this week');
  const iSaved = openHtml.indexOf('My &lt;xss&gt; filter');
  const iSaveOpen = openHtml.indexOf('Save current filters…');
  assert.ok(iReview >= 0 && iFailedWeek > iReview && iSaved > iFailedWeek && iSaveOpen > iSaved, 'order: built-ins -> saved -> Save current filters…');
  assert.doesNotMatch(openHtml, /<xss>/);
  assert.match(openHtml, /Failed this week[\s\S]*no date filter/);
  const builtinSection = openHtml.slice(iReview, iSaved);
  assert.doesNotMatch(builtinSection, /data-runs-rm-filter/, 'built-ins have no remove button');
  assert.match(openHtml, /data-runs-rm-filter="My &lt;xss&gt; filter"/);

  // Apply built-in "Needs review"
  const builtin0 = makeEl({ dataset: { runsBuiltin: '0' } });
  const builtin1 = makeEl({ dataset: { runsBuiltin: '1' } });
  h.setDom({ sels: { '[data-runs-builtin]': [builtin0, builtin1] } });
  h.bind();
  builtin0.click();
  assert.equal(h.ctx.runsFilter.state, 'review');

  // Reopen and apply "Failed this week"
  savedBtn.click();
  h.bind();
  builtin1.click();
  assert.equal(h.ctx.runsFilter.state, 'failed');

  // Reopen, click "Save current filters…" -> renders inline form (no browser prompt)
  savedBtn.click();
  const saveOpenBtn = makeEl();
  h.setDom({ ids: { 'runs-save-open': saveOpenBtn } });
  h.bind();
  saveOpenBtn.click();

  const formHtml = h.renderView();
  assert.match(formHtml, /id="runs-save-form"/);
  assert.match(formHtml, /id="runs-save-name"/);
  assert.match(formHtml, /id="runs-save-submit"/);

  // Empty name refused via inline submit
  const saveInput = makeEl({ value: '   ' });
  const saveForm = makeEl();
  const saveSubmit = makeEl();
  h.setDom({ ids: { 'runs-save-name': saveInput, 'runs-save-form': saveForm, 'runs-save-submit': saveSubmit } });
  h.bind();
  saveSubmit.click();
  assert.equal(h.toasts.at(-1), 'Enter a filter name');
  assert.equal(saveInput.focused, true);
  assert.equal(h.ctx.loadSavedRunFilters().length, 1);

  // Valid name saves current filters via Enter in inline input
  saveInput.value = 'Failed runs';
  saveInput.oninput();
  saveInput.onkeydown({ key: 'Enter', preventDefault() {} });
  const savedAfter = JSON.parse(JSON.stringify(h.ctx.loadSavedRunFilters()));
  assert.equal(savedAfter.length, 2);
  assert.equal(savedAfter[1].name, 'Failed runs');
  assert.equal(savedAfter[1].filter.state, 'failed');

  // Keyboard navigation inside menu: ArrowDown, ArrowUp, Home, End, ArrowRight -> remove button, ArrowLeft -> item
  const item0 = makeEl({ dataset: { runsBuiltin: '0' }, closest: () => null });
  const rmBtn = makeEl({ dataset: { runsRmFilter: 'Failed runs' } });
  const rowEl = { querySelector: (sel) => (sel === '.runs-saved-rm' ? rmBtn : item1) };
  const item1 = makeEl({ dataset: { runsApply: 'Failed runs' }, closest: () => rowEl });
  rmBtn.closest = () => rowEl;
  const menuEl = makeEl();
  h.setDom({
    ids: { 'runs-saved-btn': savedBtn, 'runs-saved-menu': menuEl },
    sels: { '#runs-saved-menu [role="menuitem"]': [item0, item1] },
  });
  h.bind();

  menuEl.onkeydown({ key: 'ArrowDown', target: item0, preventDefault() {} });
  assert.equal(item1.focused, true);
  item0.focused = false;
  menuEl.onkeydown({ key: 'ArrowUp', target: item1, preventDefault() {} });
  assert.equal(item0.focused, true);
  item1.focused = false;
  menuEl.onkeydown({ key: 'End', target: item0, preventDefault() {} });
  assert.equal(item1.focused, true);
  item0.focused = false;
  menuEl.onkeydown({ key: 'Home', target: item1, preventDefault() {} });
  assert.equal(item0.focused, true);
  menuEl.onkeydown({ key: 'ArrowRight', target: item1, preventDefault() {} });
  assert.equal(rmBtn.focused, true);
  item1.focused = false;
  menuEl.onkeydown({ key: 'ArrowLeft', target: rmBtn, preventDefault() {} });
  assert.equal(item1.focused, true);

  // Removing via remove button deletes from storage and keeps menu open
  const rmTarget = makeEl({ dataset: { runsRmFilter: 'Failed runs' } });
  h.setDom({ sels: { '[data-runs-rm-filter]': [rmTarget] } });
  h.bind();
  rmTarget.click();
  assert.deepEqual(JSON.parse(JSON.stringify(h.ctx.loadSavedRunFilters())).map((x) => x.name), ['My <xss> filter']);
  assert.match(h.renderView(), /id="runs-saved-menu"/);

  // Escape closes menu and returns focus to button
  savedBtn.focused = false;
  let stopped = false;
  h.emitDoc('keydown', { key: 'Escape', preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.doesNotMatch(h.renderView(), /id="runs-saved-menu"/);
  h.setDom({ ids: { 'runs-saved-btn': savedBtn } });
  h.bind();
  assert.equal(savedBtn.focused, true);

  // Reopen via ArrowDown on trigger button, then click inside does not close, click outside closes
  savedBtn.onkeydown({ key: 'ArrowDown', preventDefault() {} });
  assert.match(h.renderView(), /id="runs-saved-menu"/);
  h.emitDoc('click', { target: { closest: (sel) => (sel === '.runs-saved-wrap' ? {} : null) } });
  assert.match(h.renderView(), /id="runs-saved-menu"/);
  h.emitDoc('click', { target: { closest: () => null } });
  assert.doesNotMatch(h.renderView(), /id="runs-saved-menu"/);
});
