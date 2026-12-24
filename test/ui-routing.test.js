import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const icons = fs.readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
const components = fs.readFileSync(new URL('../src/ui/components.js', import.meta.url), 'utf8');
const routingJs = fs.readFileSync(new URL('../src/ui/pages/routing.js', import.meta.url), 'utf8');
const rolesJs = fs.readFileSync(new URL('../src/ui/pages/roles.js', import.meta.url), 'utf8');
const routingCss = fs.readFileSync(new URL('../src/ui/pages/routing.css', import.meta.url), 'utf8');

function makeElement(attrs = {}, { rect = { left: 0, top: 0, width: 100, height: 30, right: 100, bottom: 30 } } = {}) {
  const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  const el = {
    dataset: { ...attrs.dataset },
    value: attrs.value ?? '',
    hidden: !!attrs.hidden,
    open: !!attrs.open,
    disabled: !!attrs.disabled,
    focused: false,
    attributes: { ...attrs },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : force ? classes.add(c) : classes.delete(c)),
    },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k]; },
    getBoundingClientRect: () => rect,
    contains: (other) => other === el || (attrs.children || []).includes(other),
    focus() { this.focused = true; },
    scrollIntoView() {},
    querySelectorAll: () => [],
  };
  return el;
}

function createHarness({ dirty = false, routes = [], roles, providers, rPreview = null, rtLib = null, apiImpl } = {}) {
  const toasts = [];
  let markDirtyCount = 0;
  let renderCount = 0;
  let elementsById = new Map();
  let elementsBySelector = new Map();
  const savebar = makeElement();
  const savewhere = makeElement();
  const scopeEl = makeElement({ value: 'project' });
  const toastEl = makeElement();

  const state = {
    dirty,
    S: {
      roles: {
        build: { mode: 'write', label: 'Build', description: 'Build tasks' },
        review: { mode: 'read', label: 'Review', description: 'Code review' },
      },
      status: {
        providers: [
          { name: 'codex-cli', ready: true, location: 'local-agent', reason: 'Ready' },
          { name: 'antigravity-cli', ready: true, location: 'local-agent', reason: 'Ready' },
          { name: 'opencode', ready: false, reason: 'not installed', location: 'local-agent' },
          { name: 'gemini-api', ready: true, location: 'cloud-api', reason: 'Ready' },
        ],
      },
    },
    W: {
      providers: providers || {
        'codex-cli': { type: 'cli', enabled: true },
        'antigravity-cli': { type: 'cli', enabled: true },
        opencode: { type: 'cli', enabled: true },
        'gemini-api': { type: 'openai', enabled: false },
      },
      roles: roles || {
        build: ['codex-cli', 'antigravity-cli', 'opencode'],
        review: ['antigravity-cli'],
      },
      routes,
    },
    rPreview,
    rtLib,
  };

  const context = vm.createContext({
    views: {},
    ROUTING_GUIDE: 'https://example.invalid/routing',
    S: state.S,
    W: state.W,
    get dirty() { return state.dirty; },
    set dirty(v) { state.dirty = v; },
    get rPreview() { return state.rPreview; },
    set rPreview(v) { state.rPreview = v; },
    get rtLib() { return state.rtLib; },
    set rtLib(v) { state.rtLib = v; },
    rtLibOpen: null,
    rtLibKey: '',
    loadRtLib: () => {},
    render: () => { renderCount++; },
    api: apiImpl || (async () => ({})),
    setTimeout: () => 0,
    clearTimeout: () => {},
    document: {
      querySelector: (sel) => {
        if (!sel.startsWith('#')) return null;
        const id = sel.slice(1);
        if (id === 'savebar') return savebar;
        if (id === 'savewhere') return savewhere;
        if (id === 'scope') return scopeEl;
        if (id === 'toast') return toastEl;
        return elementsById.get(id) || null;
      },
      querySelectorAll: (sel) => elementsBySelector.get(sel) || [],
    },
  });

  vm.runInContext(`${icons}\n${components}\n${routingJs}\n${rolesJs}`, context);
  const origMarkDirty = context.markDirty;
  context.markDirty = () => { markDirtyCount++; origMarkDirty(); };
  const origToast = context.toast;
  context.toast = (m, ms) => { toasts.push(m); origToast(m, ms); };
  if (apiImpl) context.api = apiImpl;

  return {
    context,
    state,
    toasts,
    savebar,
    get markDirtyCount() { return markDirtyCount; },
    get renderCount() { return renderCount; },
    setElements({ byId = {}, bySelector = {} } = {}) {
      elementsById = new Map(Object.entries(byId));
      elementsBySelector = new Map(Object.entries(bySelector));
    },
    renderHtml: () => vm.runInContext('views.routing()', context),
    renderRolesHtml: () => vm.runInContext('views.roles()', context),
    bind: () => vm.runInContext('bindRouting(); bindRoutingPreview(); bindRoles();', context),
  };
}

test('routing view renders header, role chains, rules table, and preview card; roles view delegates to routing', () => {
  const hClean = createHarness({
    dirty: false,
    routes: [
      { files: ['*.sql'], provider: 'codex-cli', from: 'database' },
      { role: 'review', text: 'auth', provider: ['antigravity-cli', 'codex-cli'] },
    ],
    rPreview: {
      how: 'route',
      note: 'route 1: files *.sql',
      input: { role: 'build', task: 'add index', files: 'db/001.sql' },
      chain: [{ name: 'codex-cli', skip: null }, { name: 'antigravity-cli', skip: 'cooling down' }],
    },
  });

  const cleanHtml = hClean.renderHtml();
  assert.match(cleanHtml, /<h1>Routing<\/h1>/);
  assert.match(cleanHtml, /Each role tries its workers left to right and moves on when one is rate-limited or fails\./);
  assert.doesNotMatch(cleanHtml, /ds-pill ds-warn[\s\S]*unsaved/);
  assert.equal(hClean.renderRolesHtml(), cleanHtml);

  // Role chains card: mode chips, role labels, provider chips, visually hidden data-mv, data-rm, dashed + Add
  assert.match(cleanHtml, /Role chains/);
  assert.match(cleanHtml, /edits files/);
  assert.match(cleanHtml, /read-only/);
  assert.match(cleanHtml, /class="routing-chip" draggable="true" tabindex="0" role="listitem" data-role="build" data-index="0"/);
  assert.match(cleanHtml, /class="routing-grip"/);
  assert.match(cleanHtml, /class="kind local-agent"/);
  assert.match(cleanHtml, /class="routing-chip-name ds-mono">codex-cli<\/span>/);
  assert.match(cleanHtml, /class="ds-dot ds-ok"/);
  assert.match(cleanHtml, /data-mv="build\|0\|-1" disabled/);
  assert.match(cleanHtml, /data-mv="build\|0\|1"/);
  assert.match(cleanHtml, /data-rm="build\|0"/);
  assert.match(cleanHtml, /data-addsel="build"/);
  // Only providers not yet in build chain appear in build's add menu
  const buildAddMatch = cleanHtml.match(/data-addsel="build"[\s\S]*?<\/select>/)[0];
  assert.doesNotMatch(buildAddMatch, /value="codex-cli"/);
  assert.match(buildAddMatch, /value="gemini-api"/);

  // Rules card: dsTable, collapsed add form & rule library, required IDs/data attributes
  assert.match(cleanHtml, /class="ds-table"/);
  assert.match(cleanHtml, /<th>When<\/th>|scope="col"[^>]*>When</);
  assert.match(cleanHtml, /Send first to/);
  assert.match(cleanHtml, /Applies to/);
  assert.match(cleanHtml, /files matching <span class="mono">\*\.sql<\/span>/);
  assert.match(cleanHtml, /All roles/);
  assert.match(cleanHtml, /data-rtmv="0\|-1"/);
  assert.match(cleanHtml, /data-rtrm="0"/);
  assert.match(cleanHtml, /id="rt-lib-toggle"[^>]*>[\s\S]*Rule library/);
  assert.match(cleanHtml, /id="rt-add-toggle"[^>]*>[\s\S]*Add rule/);
  assert.match(cleanHtml, /id="rt-add-panel" hidden/);
  assert.match(cleanHtml, /id="rt-libd"[^>]*hidden/);
  for (const id of ['rt-role', 'rt-files', 'rt-text', 'rt-prov', 'rt-add', 'pv-role', 'pv-task', 'pv-files', 'pv-go']) {
    assert.match(cleanHtml, new RegExp(`id="${id}"`), `contains #${id}`);
  }

  // Preview card
  assert.match(cleanHtml, /Describe a task to see who gets it/);
  assert.match(cleanHtml, /routing-pv-callout/);
  assert.match(cleanHtml, /Matched routing rule/);
  assert.match(cleanHtml, /routing-pv-chip/);

  // Unsaved pill appears when dirty is true
  const hDirty = createHarness({ dirty: true });
  assert.match(hDirty.renderHtml(), /ds-pill ds-warn[\s\S]*unsaved/);
});

test('routing view escapes dynamic values in roles, providers, and routes', () => {
  const h = createHarness({
    providers: { '<script>x</script>': { type: 'openai', enabled: true } },
    roles: { build: ['<script>x</script>'] },
    routes: [{ files: '<img src=x onerror=1>', text: '<b>bad</b>', provider: '<script>x</script>' }],
  });
  const html = h.renderHtml();
  assert.doesNotMatch(html, /<script>x<\/script>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=1&gt;/);
});

test('keyboard Alt+Left / Alt+Right and data-mv/data-rm/data-addsel edit W.roles and call markDirty', () => {
  const h = createHarness();
  const chips = [
    makeElement({ dataset: { role: 'build', index: '0' } }),
    makeElement({ dataset: { role: 'build', index: '1' } }),
    makeElement({ dataset: { role: 'build', index: '2' } }),
  ];
  const mvBtn = makeElement({ dataset: { mv: 'build|1|-1' } });
  const mvOutOfBounds = makeElement({ dataset: { mv: 'build|0|-1' } });
  const rmBtn = makeElement({ dataset: { rm: 'build|2' } });
  const addSel = makeElement({ dataset: { addsel: 'review' }, value: 'codex-cli' });
  const dupSel = makeElement({ dataset: { addsel: 'review' }, value: 'antigravity-cli' });

  h.setElements({
    bySelector: {
      '.routing-chip': chips,
      '[data-mv]': [mvBtn, mvOutOfBounds],
      '.routing-mv': [mvBtn, mvOutOfBounds],
      '[data-rm]': [rmBtn],
      '[data-addsel]': [addSel, dupSel],
      '.routing-chain': [],
      '[data-rtlib]': [],
      '[data-rtedit]': [],
      '[data-rtrm]': [],
      '[data-rtmv]': [],
    },
  });
  h.bind();

  // Alt+Left at index 0 is a no-op (boundary)
  let prevented = false;
  chips[0].onkeydown({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, key: 'ArrowLeft', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(h.state.W.roles.build, ['codex-cli', 'antigravity-cli', 'opencode']);
  assert.equal(h.markDirtyCount, 0);

  // Alt+Right on chip 0 moves it to index 1 and restores focus to index 1
  chips[0].onkeydown({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, key: 'ArrowRight', preventDefault: () => {} });
  assert.deepEqual(h.state.W.roles.build, ['antigravity-cli', 'codex-cli', 'opencode']);
  assert.equal(h.markDirtyCount, 1);
  assert.equal(chips[1].focused, true);

  // Alt+Left on chip 1 moves it back
  chips[1].onkeydown({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, key: 'ArrowLeft', preventDefault: () => {} });
  assert.deepEqual(h.state.W.roles.build, ['codex-cli', 'antigravity-cli', 'opencode']);
  assert.equal(h.markDirtyCount, 2);

  // data-mv button click
  mvBtn.onclick();
  assert.deepEqual(h.state.W.roles.build, ['antigravity-cli', 'codex-cli', 'opencode']);
  assert.equal(h.markDirtyCount, 3);

  // out-of-bounds data-mv is ignored
  mvOutOfBounds.onclick();
  assert.equal(h.markDirtyCount, 3);

  // data-rm button click
  rmBtn.onclick();
  assert.deepEqual(h.state.W.roles.build, ['antigravity-cli', 'codex-cli']);
  assert.equal(h.markDirtyCount, 4);

  // data-addsel adds new provider, ignores duplicate
  addSel.onchange();
  assert.deepEqual(h.state.W.roles.review, ['antigravity-cli', 'codex-cli']);
  assert.equal(h.markDirtyCount, 5);
  dupSel.onchange();
  assert.equal(h.markDirtyCount, 5);
});

test('HTML5 drag and drop reorders within a row, shows insertion bar, and ignores cross-row drops', () => {
  const h = createHarness();
  const buildChips = [
    makeElement({ dataset: { role: 'build', index: '0' } }, { rect: { left: 0, right: 100, top: 10, bottom: 40, width: 100, height: 30 } }),
    makeElement({ dataset: { role: 'build', index: '1' } }, { rect: { left: 110, right: 210, top: 10, bottom: 40, width: 100, height: 30 } }),
    makeElement({ dataset: { role: 'build', index: '2' } }, { rect: { left: 220, right: 320, top: 10, bottom: 40, width: 100, height: 30 } }),
  ];
  const reviewChips = [
    makeElement({ dataset: { role: 'review', index: '0' } }, { rect: { left: 0, right: 100, top: 60, bottom: 90, width: 100, height: 30 } }),
  ];
  const buildChain = makeElement({ dataset: { chainRole: 'build' } });
  buildChain.querySelectorAll = (sel) => (sel === '.routing-chip' ? buildChips : []);
  const reviewChain = makeElement({ dataset: { chainRole: 'review' } });
  reviewChain.querySelectorAll = (sel) => (sel === '.routing-chip' ? reviewChips : []);

  h.setElements({
    bySelector: {
      '.routing-chip': [...buildChips, ...reviewChips],
      '.routing-chip.is-drop-before, .routing-chip.is-drop-after': [...buildChips, ...reviewChips],
      '.routing-chain': [buildChain, reviewChain],
      '[data-mv]': [],
      '[data-rm]': [],
      '[data-addsel]': [],
      '[data-rtlib]': [],
      '[data-rtedit]': [],
      '[data-rtrm]': [],
      '[data-rtmv]': [],
    },
  });
  h.bind();

  // Start dragging build[0] ('codex-cli')
  const dt = { effectAllowed: '', dropEffect: '', data: {}, setData(k, v) { this.data[k] = v; } };
  buildChips[0].ondragstart({ dataTransfer: dt });
  assert.equal(buildChips[0].classList.contains('is-dragging'), true);
  assert.equal(dt.data['text/plain'], 'build|0');

  // Dragging over a different row (review) must NOT accept or mutate
  let reviewPrevented = false;
  reviewChain.ondragover({ clientX: 20, clientY: 75, preventDefault: () => { reviewPrevented = true; } });
  assert.equal(reviewPrevented, false);
  reviewChain.ondrop({ clientX: 20, clientY: 75, preventDefault: () => {} });
  assert.equal(h.markDirtyCount, 0);

  // Dragover right half of build[2] shows insertion bar after build[2]
  let prevented = false;
  buildChain.ondragover({ clientX: 300, clientY: 25, dataTransfer: dt, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(buildChips[2].classList.contains('is-drop-after'), true);

  // Drop at right half of build[2] moves codex-cli to end
  buildChain.ondrop({ clientX: 300, clientY: 25, preventDefault: () => {} });
  assert.deepEqual(h.state.W.roles.build, ['antigravity-cli', 'opencode', 'codex-cli']);
  assert.equal(h.markDirtyCount, 1);
  assert.equal(buildChips[2].classList.contains('is-drop-after'), false);
});

test('add rule form, rule library, rule actions, and preview work as before', async () => {
  const apiCalls = [];
  const h = createHarness({
    routes: [{ files: '*.sql', provider: 'codex-cli' }],
    rtLib: [
      { id: 'security', label: 'Security', starter: true, added: false, missing: null, why: 'Auth', route: { text: 'login', provider: 'antigravity-cli', from: 'security' } },
    ],
    apiImpl: async (method, path, body) => {
      apiCalls.push({ method, path, body });
      if (path === '/api/route-templates') return { routes: [...body.routes, { text: 'login', provider: 'antigravity-cli', from: 'security' }], added: ['security'], skipped: [] };
      if (path === '/api/route-preview') return { how: 'route', note: 'route 1', chain: [{ name: 'codex-cli' }] };
      return {};
    },
  });

  const addPanel = makeElement({ hidden: true });
  const addToggle = makeElement();
  const libDetails = makeElement({ hidden: true, open: false });
  const libToggle = makeElement();
  const rtRole = makeElement({ value: '' });
  const rtFiles = makeElement({ value: '' });
  const rtText = makeElement({ value: '' });
  const rtProv = makeElement({ value: 'codex-cli' });
  const rtAdd = makeElement();
  const rtStarter = makeElement();
  const libAddBtn = makeElement({ dataset: { rtlib: 'security' } });
  const libEditBtn = makeElement({ dataset: { rtedit: 'security' } });
  const pvRole = makeElement({ value: 'build' });
  const pvTask = makeElement({ value: 'fix sql query' });
  const pvFiles = makeElement({ value: 'db/a.sql' });
  const pvGo = makeElement();
  const rtRm = makeElement({ dataset: { rtrm: '0' } });
  const rtMv = makeElement({ dataset: { rtmv: '1|-1' } });

  h.setElements({
    byId: {
      'rt-add-panel': addPanel,
      'rt-add-toggle': addToggle,
      'rt-libd': libDetails,
      'rt-lib-toggle': libToggle,
      'rt-role': rtRole,
      'rt-files': rtFiles,
      'rt-text': rtText,
      'rt-prov': rtProv,
      'rt-add': rtAdd,
      'rt-starter': rtStarter,
      'pv-role': pvRole,
      'pv-task': pvTask,
      'pv-files': pvFiles,
      'pv-go': pvGo,
    },
    bySelector: {
      '.routing-chip': [],
      '.routing-chain': [],
      '[data-mv]': [],
      '[data-rm]': [],
      '[data-addsel]': [],
      '[data-rtlib]': [libAddBtn],
      '[data-rtedit]': [libEditBtn],
      '[data-rtrm]': [rtRm],
      '[data-rtmv]': [rtMv],
    },
  });
  h.bind();

  // Toggling Add rule and Rule library reveals panels
  addToggle.onclick();
  assert.equal(addPanel.hidden, false);
  libToggle.onclick({ preventDefault: () => {} });
  assert.equal(libDetails.hidden, false);
  assert.equal(libDetails.open, true);

  // Validation on empty rule and invalid regex
  rtAdd.onclick();
  assert.equal(h.toasts.at(-1), 'Fill in a role, files or text to match on');
  rtText.value = '[unclosed';
  rtAdd.onclick();
  assert.equal(h.toasts.at(-1), 'Task text is not a valid regex');

  // Valid rule adds to W.routes and marks dirty
  rtText.value = 'checkout';
  rtAdd.onclick();
  assert.equal(h.state.W.routes.length, 2);
  assert.deepEqual({ ...h.state.W.routes[1] }, { text: 'checkout', provider: 'codex-cli' });
  assert.equal(h.markDirtyCount, 1);

  // Moving a rule up via data-rtmv swaps rules
  rtMv.onclick();
  assert.equal(h.state.W.routes[0].text, 'checkout');
  assert.equal(h.state.W.routes[1].files, '*.sql');

  // Customize opens form and copies template values
  addPanel.hidden = true;
  libEditBtn.onclick();
  assert.equal(addPanel.hidden, false);
  assert.equal(rtText.value, 'login');
  assert.equal(rtProv.value, 'antigravity-cli');

  // Starter set / addLib calls API and marks dirty
  await rtStarter.onclick();
  assert.equal(apiCalls.at(-1).path, '/api/route-templates');
  assert.equal(h.state.W.routes.length, 3);

  // Preview calls /api/route-preview and sets rPreview
  await pvGo.onclick();
  assert.equal(apiCalls.at(-1).path, '/api/route-preview');
  assert.equal(h.state.rPreview.how, 'route');

  // Removing a rule updates W.routes
  rtRm.onclick();
  assert.equal(h.state.W.routes.length, 2);
});

test('routing.css has no raw hex colours, uses routing- prefix, and defines responsive breakpoints', () => {
  assert.equal(/#[\da-f]{3,8}\b/i.test(routingCss), false, 'routing.css must not contain raw hex colours');
  assert.match(routingCss, /@media\s*\(max-width:\s*1099px\)/);
  assert.match(routingCss, /@media\s*\(max-width:\s*760px\)/);
  assert.match(routingCss, /\.routing-split\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*2fr\)\s*minmax\(0,\s*1fr\)/);
});
