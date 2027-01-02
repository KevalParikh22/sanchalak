import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const icons = fs.readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
const components = fs.readFileSync(new URL('../src/ui/components.js', import.meta.url), 'utf8');
const skillsJs = fs.readFileSync(new URL('../src/ui/pages/skills.js', import.meta.url), 'utf8');
const skillsCss = fs.readFileSync(new URL('../src/ui/pages/skills.css', import.meta.url), 'utf8');
const lessonsJs = fs.readFileSync(new URL('../src/ui/pages/lessons.js', import.meta.url), 'utf8');
const lessonsCss = fs.readFileSync(new URL('../src/ui/pages/lessons.css', import.meta.url), 'utf8');

function makeEl(extra = {}) {
  return {
    value: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    checked: false,
    disabled: false,
    focused: false,
    dataset: {},
    style: {},
    click() { return this.onclick?.(); },
    focus() { this.focused = true; },
    ...extra,
  };
}

function createSkillsHarness({ skillsData = null, apiImpl, root = '/repo', home = '/home/u' } = {}) {
  const toasts = [];
  const apiCalls = [];
  let renderCount = 0;
  let loadSkillsCount = 0;
  let drawerHtml = '';
  let drawerOnClose = null;
  let byId = new Map();
  let bySel = new Map();

  const state = {
    skillsData,
    skNew: false,
    skOpen: null,
    skRm: null,
    skDraft: {},
    skGh: null,
  };

  const ctx = vm.createContext({
    views: {},
    S: { root, env: { home } },
    Date,
    RegExp,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    setTimeout: () => 0,
    clearTimeout: () => {},
    get skillsData() { return state.skillsData; },
    set skillsData(v) { state.skillsData = v; },
    get skNew() { return state.skNew; },
    set skNew(v) { state.skNew = v; },
    get skOpen() { return state.skOpen; },
    set skOpen(v) { state.skOpen = v; },
    get skRm() { return state.skRm; },
    set skRm(v) { state.skRm = v; },
    skDraft: state.skDraft,
    get skGh() { return state.skGh; },
    set skGh(v) { state.skGh = v; },
    loadSkills: () => { loadSkillsCount++; },
    toast: (m) => { toasts.push(m); },
    render: () => { renderCount++; },
    openDrawer: (html, { onClose } = {}) => {
      if (drawerHtml) ctx.closeDrawer();
      drawerHtml = html;
      drawerOnClose = onClose || null;
    },
    closeDrawer: () => {
      if (!drawerHtml) return;
      drawerHtml = '';
      const fn = drawerOnClose;
      drawerOnClose = null;
      fn?.();
    },
    api: async (method, path, body) => {
      apiCalls.push({ method, path, body });
      if (apiImpl) return apiImpl(method, path, body);
      return state.skillsData;
    },
    skillsCall: async (path, body, done) => {
      apiCalls.push({ method: 'POST', path, body });
      if (apiImpl) {
        try {
          state.skillsData = await apiImpl('POST', path, body);
          ctx.render();
          toasts.push(done);
          return true;
        } catch (e) {
          toasts.push(e.message);
          return false;
        }
      }
      ctx.render();
      toasts.push(done);
      return true;
    },
    document: {
      getElementById: (id) => byId.get(id) || null,
      querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null),
      querySelectorAll: (sel) => bySel.get(sel) || [],
    },
  });

  vm.runInContext(`${icons}\n${components}\n${skillsJs}`, ctx);
  ctx.toast = (m) => { toasts.push(m); };
  ctx.api = async (method, path, body) => {
    apiCalls.push({ method, path, body });
    if (apiImpl) return apiImpl(method, path, body);
    return state.skillsData;
  };

  return {
    ctx,
    state,
    toasts,
    apiCalls,
    get renderCount() { return renderCount; },
    get loadSkillsCount() { return loadSkillsCount; },
    get drawerHtml() { return drawerHtml; },
    pressEsc() {
      if (drawerHtml) ctx.closeDrawer();
    },
    setDom({ ids = {}, sels = {} } = {}) {
      byId = new Map(Object.entries(ids));
      bySel = new Map(Object.entries(sels));
    },
    renderView: () => ctx.views.skills(),
    bind: () => ctx.bindSkills(),
  };
}

function createLessonsHarness({ lessonsData = null, rulesData = null, apiImpl } = {}) {
  const toasts = [];
  const apiCalls = [];
  let renderCount = 0;
  let loadLessonsCount = 0;
  let byId = new Map();
  let bySel = new Map();

  const state = { lessonsData, rulesData };

  const ctx = vm.createContext({
    views: {},
    S: { env: { home: '/home/u' } },
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    setTimeout: () => 0,
    clearTimeout: () => {},
    get lessonsData() { return state.lessonsData; },
    set lessonsData(v) { state.lessonsData = v; },
    get rulesData() { return state.rulesData; },
    set rulesData(v) { state.rulesData = v; },
    loadLessons: () => { loadLessonsCount++; },
    toast: (m) => { toasts.push(m); },
    render: () => { renderCount++; },
    api: async (method, path, body) => {
      apiCalls.push({ method, path, body });
      if (apiImpl) return apiImpl(method, path, body);
      return state.lessonsData;
    },
    document: {
      querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null),
      querySelectorAll: (sel) => bySel.get(sel) || [],
    },
  });

  vm.runInContext(`${icons}\n${components}\n${lessonsJs}`, ctx);
  ctx.toast = (m) => { toasts.push(m); };
  ctx.api = async (method, path, body) => {
    apiCalls.push({ method, path, body });
    if (apiImpl) return apiImpl(method, path, body);
    return state.lessonsData;
  };

  return {
    ctx,
    state,
    toasts,
    apiCalls,
    get renderCount() { return renderCount; },
    get loadLessonsCount() { return loadLessonsCount; },
    setDom({ ids = {}, sels = {} } = {}) {
      byId = new Map(Object.entries(ids));
      bySel = new Map(Object.entries(sels));
    },
    renderView: () => ctx.views.lessons(),
    bind: () => ctx.bindLessons(),
  };
}

test('Skills page renders skeleton when loading and dsEmpty with New skill action when library is empty', () => {
  const h = createSkillsHarness();
  const loadingHtml = h.renderView();
  assert.equal(h.loadSkillsCount, 1);
  assert.match(loadingHtml, /ds-skeleton/);
  assert.match(loadingHtml, /id="sk-new-open"/);
  assert.match(loadingHtml, /id="sk-gh-open"/);
  assert.match(loadingHtml, /id="sk-sync"/);

  h.state.skillsData = { skills: [], dirs: { global: '/home/u/.config/sanchalak/skills', project: '/repo/.sanchalak/skills' } };
  const emptyHtml = h.renderView();
  assert.match(emptyHtml, /class="ds-empty"/);
  assert.match(emptyHtml, /No skills yet/);
  assert.match(emptyHtml, /data-sknew="1"[^>]*>New skill<\/button>/);

  // Clicking empty action opens the New skill drawer
  const newBtn = makeEl();
  h.setDom({ sels: { '[data-sknew]': [newBtn] } });
  h.bind();
  newBtn.click();
  assert.equal(h.state.skNew, true);
  assert.match(h.drawerHtml, /id="sk-new-drawer"/);
  h.pressEsc();
  assert.equal(h.drawerHtml, '');
  assert.equal(h.state.skNew, false);
});

test('Skills list-and-detail keeps selection across refreshes, preserves search focus, and escapes values', async () => {
  const sampleSkills = [
    {
      name: 'alpha-skill',
      scope: 'global',
      on: true,
      description: 'First <script>alert(1)</script> skill',
      when: { roles: 'build, fix', files: '**/*.js', text: 'auth|login' },
      file: '/home/u/.config/sanchalak/skills/alpha-skill/SKILL.md',
      text: '---\nname: alpha-skill\n---\nBody <b>raw</b>',
    },
    {
      name: 'beta-builtin',
      scope: 'builtin',
      on: false,
      overrides: false,
      description: 'Built-in guide',
      when: {},
      file: '/app/defaults/skills/beta-builtin/SKILL.md',
      text: 'Builtin content',
    },
    {
      name: 'gamma-proj',
      scope: 'project',
      on: true,
      overrides: true,
      description: 'Project conventions',
      when: {},
      file: '/repo/.sanchalak/skills/gamma-proj/SKILL.md',
      text: 'Project body',
    },
  ];
  const h = createSkillsHarness({
    skillsData: { skills: sampleSkills, dirs: { global: '/g', project: '/p' } },
    apiImpl: async (_m, path, body) => {
      if (path === '/api/skills/toggle') {
        return {
          skills: sampleSkills.map((s) => (s.name === body.name ? { ...s, on: body.on } : s)),
          dirs: { global: '/g', project: '/p' },
        };
      }
      return { skills: sampleSkills, dirs: { global: '/g', project: '/p' } };
    },
  });

  const html = h.renderView();
  assert.match(html, /class="skills-split"/);
  assert.match(html, /id="sk-search"/);
  assert.match(html, /id="sk-new-open"/);
  assert.match(html, /id="sk-gh-open"/);
  assert.match(html, /id="sk-sync"/);
  // Scope chips, dsToggle keeping data-skon, one-line description, escaped HTML
  assert.match(html, /class="ds-chip">global<\/span>/);
  assert.match(html, /class="ds-chip">project<\/span>/);
  assert.match(html, /class="ds-toggle"><input data-skon="alpha-skill"/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<b>raw<\/b>/);
  assert.match(html, /&lt;b&gt;raw&lt;\/b&gt;/);
  // First skill selected by default in detail pane
  assert.match(html, /Tasks matching roles <span class="mono">build, fix<\/span> and files <span class="mono">\*\*\/\*\.js<\/span> and task text <span class="mono">\/auth\|login\/<\/span>/);

  // Select gamma-proj and verify selection persists across re-render
  const selBtn = makeEl({ dataset: { skselect: 'gamma-proj' } });
  const toggleEl = makeEl({ dataset: { skon: 'gamma-proj' }, checked: false });
  h.setDom({ sels: { '[data-skselect]': [selBtn], '[data-skon]': [toggleEl] } });
  h.bind();
  selBtn.click();
  const afterSelect = h.renderView();
  assert.match(afterSelect, /data-skselect="gamma-proj" aria-current="true"/);
  assert.match(afterSelect, /data-skedit="gamma-proj"/);
  assert.match(afterSelect, /Project body/);

  await toggleEl.onchange();
  assert.equal(h.apiCalls.at(-1).path, '/api/skills/toggle');
  const afterToggle = h.renderView();
  assert.match(afterToggle, /data-skselect="gamma-proj" aria-current="true"/);

  // Search filters rows in place without calling render() (keeps focus and caret)
  const rendersBeforeSearch = h.renderCount;
  const searchInput = makeEl({ value: 'builtin' });
  const itemA = makeEl({ dataset: { skitem: 'alpha-skill' } });
  const itemB = makeEl({ dataset: { skitem: 'beta-builtin' } });
  const emptySearch = makeEl({ hidden: true });
  h.setDom({
    ids: { 'sk-search': searchInput, 'sk-search-empty': emptySearch },
    sels: { '[data-skitem]': [itemA, itemB] },
  });
  h.bind();
  searchInput.oninput();
  assert.equal(h.renderCount, rendersBeforeSearch);
  assert.equal(itemA.hidden, true);
  assert.equal(itemB.hidden, false);
  assert.equal(emptySearch.hidden, true);

  searchInput.value = 'nope-not-found';
  searchInput.oninput();
  assert.equal(itemA.hidden, true);
  assert.equal(itemB.hidden, true);
  assert.equal(emptySearch.hidden, false);
  assert.match(emptySearch.textContent, /nope-not-found/);
});

test('Skills edit, new, and GitHub drawers open via openDrawer, validate, act, and close on Esc', async () => {
  const skills = [
    { name: 'my-skill', scope: 'project', on: true, description: 'Mine', when: {}, file: '/p/my-skill/SKILL.md', text: '---\nname: my-skill\n---\nold' },
    { name: 'builtin-skill', scope: 'builtin', on: true, description: 'Built in', when: {}, file: '/b/SKILL.md', text: 'readonly body' },
  ];
  const h = createSkillsHarness({
    skillsData: { skills, dirs: { global: '/g', project: '/p' } },
    apiImpl: async (_m, path, body) => {
      if (path === '/api/skills/save') return { skills: skills.map((s) => (s.name === body.name ? { ...s, text: body.text } : s)), dirs: { global: '/g', project: '/p' } };
      if (path === '/api/skills/new') return { skills: [...skills, { name: body.name, scope: body.scope, on: true, description: body.description, when: {}, file: `/g/${body.name}/SKILL.md`, text: 'new body' }], dirs: { global: '/g', project: '/p' } };
      if (path === '/api/skills/remove') return { skills: skills.filter((s) => s.name !== body.name), dirs: { global: '/g', project: '/p' } };
      if (path === '/api/skills/github') return { repo: 'org/repo', sub: '', skills: [{ path: 'a', name: 'skill-a', description: 'Desc <x>', license: 'MIT', validName: true, otherFiles: 0 }] };
      if (path === '/api/skills/github/install') return { skills: [...skills, { name: 'skill-a', scope: body.scope, on: true, description: 'Desc', when: {}, file: '/g/skill-a/SKILL.md', text: 'installed' }], added: ['skill-a'], dirs: { global: '/g', project: '/p' } };
      return { skills, dirs: { global: '/g', project: '/p' } };
    },
  });

  // Edit drawer opens with sk-text-my-skill and data-sksave, closes on Esc
  const editBtn = makeEl({ dataset: { skedit: 'my-skill' } });
  const builtinEditBtn = makeEl({ dataset: { skedit: 'builtin-skill' } });
  h.setDom({ sels: { '[data-skedit]': [editBtn, builtinEditBtn] } });
  h.bind();
  editBtn.click();
  assert.equal(h.state.skOpen, 'my-skill');
  assert.match(h.drawerHtml, /id="sk-edit-drawer"/);
  assert.match(h.drawerHtml, /id="sk-text-my-skill"/);
  assert.match(h.drawerHtml, /data-sksave="my-skill"/);

  const ta = makeEl({ id: 'sk-text-my-skill', value: '---\nname: my-skill\n---\nupdated' });
  const saveBtn = makeEl({ dataset: { sksave: 'my-skill' } });
  h.setDom({ ids: { 'sk-text-my-skill': ta }, sels: { 'textarea[id^="sk-text-"]': [ta], '[data-sksave]': [saveBtn] } });
  h.bind();
  ta.oninput();
  assert.equal(h.state.skDraft['my-skill'], ta.value);
  await saveBtn.click();
  assert.equal(h.state.skDraft['my-skill'], undefined);
  assert.equal(h.apiCalls.at(-1).path, '/api/skills/save');
  h.pressEsc();
  assert.equal(h.drawerHtml, '');
  assert.equal(h.state.skOpen, null);

  // Builtin opens read-only without save button
  h.setDom({ sels: { '[data-skedit]': [builtinEditBtn] } });
  h.bind();
  builtinEditBtn.click();
  assert.match(h.drawerHtml, /readonly/);
  assert.doesNotMatch(h.drawerHtml, /data-sksave/);
  h.pressEsc();

  // New skill drawer validates name and regex, creates and switches to edit drawer
  const newOpen = makeEl();
  h.setDom({ ids: { 'sk-new-open': newOpen } });
  h.bind();
  newOpen.click();
  assert.match(h.drawerHtml, /id="sk-new-drawer"/);
  assert.match(h.drawerHtml, /id="sk-name"/);

  const skName = makeEl({ value: 'Bad Name!' });
  const skScope = makeEl({ value: 'global' });
  const skDesc = makeEl({ value: 'desc' });
  const skRoles = makeEl({ value: '' });
  const skFiles = makeEl({ value: '' });
  const skText = makeEl({ value: '[bad' });
  const skCreate = makeEl();
  h.setDom({
    ids: { 'sk-name': skName, 'sk-scope': skScope, 'sk-desc': skDesc, 'sk-roles': skRoles, 'sk-files': skFiles, 'sk-text': skText, 'sk-create': skCreate },
  });
  h.bind();
  await skCreate.click();
  assert.match(h.toasts.at(-1), /lowercase letters/);
  assert.equal(skName.focused, true);

  skName.value = 'valid-skill';
  await skCreate.click();
  assert.match(h.toasts.at(-1), /not a valid regex/);

  skText.value = 'schema';
  await skCreate.click();
  assert.equal(h.apiCalls.at(-1).path, '/api/skills/new');
  assert.equal(h.state.skNew, false);
  assert.equal(h.state.skOpen, 'valid-skill');
  assert.match(h.drawerHtml, /id="sk-text-valid-skill"/);
  h.pressEsc();

  // From GitHub drawer validates URL, finds, installs, closes on Esc
  const ghOpen = makeEl();
  h.setDom({ ids: { 'sk-gh-open': ghOpen } });
  h.bind();
  ghOpen.click();
  assert.match(h.drawerHtml, /id="sk-gh-drawer"/);

  const ghUrl = makeEl({ value: 'http://not-github.com/a/b' });
  const ghFind = makeEl();
  const ghResults = makeEl();
  const ghActions = makeEl();
  h.setDom({ ids: { 'sk-gh-url': ghUrl, 'sk-gh-find': ghFind, 'sk-gh-results': ghResults, 'sk-gh-actions': ghActions } });
  h.bind();
  ghUrl.oninput();
  await ghFind.click();
  assert.match(h.toasts.at(-1), /Paste a GitHub link/);

  ghUrl.value = 'https://github.com/org/repo';
  ghUrl.oninput();
  await ghFind.click();
  assert.equal(h.apiCalls.at(-1).path, '/api/skills/github');
  assert.match(ghResults.innerHTML, /data-skgh="a"/);
  assert.match(ghResults.innerHTML, /Desc &lt;x&gt;/);
  assert.match(ghActions.innerHTML, /id="sk-gh-install"/);

  const ghInstall = makeEl();
  h.setDom({ ids: { 'sk-gh-install': ghInstall, 'sk-gh-results': ghResults, 'sk-gh-actions': ghActions } });
  h.bind();
  await ghInstall.click();
  assert.equal(h.apiCalls.at(-1).path, '/api/skills/github/install');
  assert.equal(h.drawerHtml, '');
  assert.equal(h.state.skGh, null);

  // Delete confirm flow: select my-skill, data-skrmask -> #sk-rm-cancel / data-skrm
  const selMy = makeEl({ dataset: { skselect: 'my-skill' } });
  const rmAsk = makeEl({ dataset: { skrmask: 'my-skill' } });
  h.setDom({ sels: { '[data-skselect]': [selMy], '[data-skrmask]': [rmAsk] } });
  h.bind();
  selMy.click();
  rmAsk.click();
  assert.equal(h.state.skRm, 'my-skill');
  const confirmHtml = h.renderView();
  assert.match(confirmHtml, /data-skrm="my-skill\|project"/);
  assert.match(confirmHtml, /id="sk-rm-cancel"/);

  const rmCancel = makeEl();
  h.setDom({ ids: { 'sk-rm-cancel': rmCancel } });
  h.bind();
  rmCancel.click();
  assert.equal(h.state.skRm, null);

  const rmConfirm = makeEl({ dataset: { skrm: 'my-skill|project' } });
  h.setDom({ sels: { '[data-skrm]': [rmConfirm] } });
  h.bind();
  await rmConfirm.click();
  assert.equal(h.apiCalls.at(-1).path, '/api/skills/remove');
  assert.equal(h.state.skRm, null);
});

test('Lessons list-and-detail renders empty state, list items, selection, add, promote, remove, and escaping', async () => {
  const h = createLessonsHarness();
  const loadingHtml = h.renderView();
  assert.equal(h.loadLessonsCount, 1);
  assert.match(loadingHtml, /ds-skeleton/);

  h.state.lessonsData = { lessons: [] };
  h.state.rulesData = { rules: [], dir: '.claude/rules' };
  const emptyHtml = h.renderView();
  assert.match(emptyHtml, /id="ls-text"/);
  assert.match(emptyHtml, /id="ls-files"/);
  assert.match(emptyHtml, /id="ls-add"/);
  assert.match(emptyHtml, /class="ds-empty"/);

  const sampleLessons = [
    { id: 'aaa111', text: 'Use <b>UTC</b> dates', files: ['src/lib/'], dirs: ['src/lib'], source: 'manual', kind: null, provider: null, count: 3, promote: true, promoted: false },
    { id: 'bbb222', text: 'Run npm test', files: [], dirs: ['.'], source: 'auto', kind: 'verify', provider: 'codex-cli', count: 1, promote: false, promoted: false },
  ];
  const sampleRules = [
    { name: 'api-errors', description: 'Return JSON <errors>', paths: ['src/api/**'], body: '- Always return JSON' },
  ];
  h.state.lessonsData = { lessons: sampleLessons };
  h.state.rulesData = { rules: sampleRules, dir: '.claude/rules' };

  const html = h.renderView();
  assert.match(html, /class="lessons-split"/);
  assert.match(html, /lessons-file-chips"><span class="ds-chip">src\/lib\/<\/span>/);
  assert.match(html, /×3/);
  assert.match(html, /auto · verify/);
  assert.match(html, /data-lspromote="aaa111"[^>]*>Promote \(seen 3\+×\)<\/button>/);
  assert.match(html, /data-lsrm="aaa111"/);
  assert.doesNotMatch(html, /<b>UTC<\/b>/);
  assert.match(html, /&lt;b&gt;UTC&lt;\/b&gt;/);
  // dirs: ['.'] should not render a "." chip
  assert.doesNotMatch(html, /class="ds-chip">\.<\/span>/);

  // Selecting rule updates detail pane and persists across render()
  const ruleBtn = makeEl({ dataset: { lsselect: 'rule:api-errors' } });
  h.setDom({ sels: { '[data-lsselect]': [ruleBtn] } });
  h.bind();
  ruleBtn.click();
  const ruleHtml = h.renderView();
  assert.match(ruleHtml, /data-lsselect="rule:api-errors" aria-current="true"/);
  assert.match(ruleHtml, /Return JSON &lt;errors&gt;/);
  assert.match(ruleHtml, /Always return JSON/);

  // Typing in ls-text / ls-files keeps state without calling render()
  const rendersBeforeType = h.renderCount;
  const lsTextEl = makeEl({ value: 'Keep queries parameterized' });
  const lsFilesEl = makeEl({ value: 'src/db/, , test/db/' });
  const lsAddBtn = makeEl();
  h.setDom({ ids: { 'ls-text': lsTextEl, 'ls-files': lsFilesEl, 'ls-add': lsAddBtn } });
  h.apiCalls.length = 0;
  h.bind();
  lsTextEl.oninput();
  lsFilesEl.oninput();
  assert.equal(h.renderCount, rendersBeforeType);

  const hAdd = createLessonsHarness({
    lessonsData: { lessons: sampleLessons },
    rulesData: { rules: sampleRules, dir: '.claude/rules' },
    apiImpl: async (_m, path, body) => {
      if (path === '/api/lessons/add') return { lessons: [{ id: 'ccc333', text: body.text, files: body.files, dirs: body.files, source: 'manual', count: 1 }, ...sampleLessons] };
      if (path === '/api/lessons/promote') return { lessons: sampleLessons.map((l) => (l.id === body.id ? { ...l, promoted: true, promote: false } : l)), bullet: '- Use UTC dates.' };
      if (path === '/api/lessons/remove') return { lessons: sampleLessons.filter((l) => l.id !== body.id) };
      return { lessons: sampleLessons };
    },
  });
  const addText = makeEl({ value: 'Keep queries parameterized' });
  const addFiles = makeEl({ value: 'src/db/, , test/db/' });
  const addBtn = makeEl();
  hAdd.setDom({ ids: { 'ls-text': addText, 'ls-files': addFiles, 'ls-add': addBtn } });
  hAdd.bind();
  await addBtn.click();
  assert.deepEqual(JSON.parse(JSON.stringify(hAdd.apiCalls.at(-1).body)), { text: 'Keep queries parameterized', files: ['src/db/', 'test/db/'] });
  const afterAddHtml = hAdd.renderView();
  assert.match(afterAddHtml, /data-lsselect="lesson:ccc333" aria-current="true"/);

  const promoteBtn = makeEl({ dataset: { lspromote: 'aaa111' } });
  const rmBtn = makeEl({ dataset: { lsrm: 'aaa111' } });
  hAdd.setDom({ sels: { '[data-lspromote]': [promoteBtn], '[data-lsrm]': [rmBtn] } });
  hAdd.bind();
  await promoteBtn.click();
  assert.equal(hAdd.apiCalls.at(-1).path, '/api/lessons/promote');
  await rmBtn.click();
  assert.equal(hAdd.apiCalls.at(-1).path, '/api/lessons/remove');
});

test('Skills page and edit drawer hide full paths in visible text and keep them in title attributes', () => {
  const stripHtml = (s) => s.replace(/<[^>]*>/g, '');
  const skills = [
    {
      name: 'proj-skill',
      scope: 'project',
      on: true,
      description: 'Project skill',
      when: {},
      file: '/var/www/app/.sanchalak/skills/proj-skill/SKILL.md',
      text: 'Project skill body',
    },
    {
      name: 'global-skill',
      scope: 'global',
      on: true,
      description: 'Global skill',
      when: {},
      file: '/home/u/.config/sanchalak/skills/global-skill/SKILL.md',
      text: 'Global skill body',
    },
    {
      name: 'karpathy-guidelines',
      scope: 'builtin',
      on: true,
      description: 'Builtin skill',
      when: {},
      file: '/var/www/conductor-ai/defaults/skills/karpathy-guidelines/SKILL.md',
      text: 'Builtin skill body',
    },
  ];
  const h = createSkillsHarness({
    root: '/var/www/app',
    home: '/home/u',
    skillsData: {
      skills,
      dirs: {
        global: '/home/u/.config/sanchalak/skills',
        project: '/var/www/app/.sanchalak/skills',
      },
    },
  });

  // 1. Project skill selected: Libraries line and File row use ./ and ~, full path in title only
  const htmlProj = h.renderView();
  assert.match(htmlProj, /Libraries: yours in <span class="mono" title="\/home\/u\/\.config\/sanchalak\/skills">~\/\.config\/sanchalak\/skills<\/span>, this project's in <span class="mono" title="\/var\/www\/app\/\.sanchalak\/skills">\.\/\.sanchalak\/skills<\/span>/);
  assert.match(htmlProj, /<span class="mono skills-meta-file" title="\/var\/www\/app\/\.sanchalak\/skills\/proj-skill\/SKILL\.md">\.\/\.sanchalak\/skills\/proj-skill\/SKILL\.md<\/span>/);
  assert.doesNotMatch(stripHtml(htmlProj), /\/var\/|\/home\//);

  // Edit drawer subtitle for project skill
  h.ctx.openSkillEditDrawer('proj-skill');
  assert.match(h.drawerHtml, /<span class="mono" title="\/var\/www\/app\/\.sanchalak\/skills\/proj-skill\/SKILL\.md">\.\/\.sanchalak\/skills\/proj-skill\/SKILL\.md<\/span>/);
  assert.doesNotMatch(stripHtml(h.drawerHtml), /\/var\/|\/home\//);
  h.pressEsc();

  // 2. Global skill selected
  const selGlobal = makeEl({ dataset: { skselect: 'global-skill' } });
  const selBuiltin = makeEl({ dataset: { skselect: 'karpathy-guidelines' } });
  h.setDom({ sels: { '[data-skselect]': [selGlobal, selBuiltin] } });
  h.bind();
  selGlobal.click();
  const htmlGlobal = h.renderView();
  assert.match(htmlGlobal, /<span class="mono skills-meta-file" title="\/home\/u\/\.config\/sanchalak\/skills\/global-skill\/SKILL\.md">~\/\.config\/sanchalak\/skills\/global-skill\/SKILL\.md<\/span>/);
  assert.doesNotMatch(stripHtml(htmlGlobal), /\/var\/|\/home\//);

  h.ctx.openSkillEditDrawer('global-skill');
  assert.match(h.drawerHtml, /<span class="mono" title="\/home\/u\/\.config\/sanchalak\/skills\/global-skill\/SKILL\.md">~\/\.config\/sanchalak\/skills\/global-skill\/SKILL\.md<\/span>/);
  assert.doesNotMatch(stripHtml(h.drawerHtml), /\/var\/|\/home\//);
  h.pressEsc();

  // 3. Builtin skill outside root and home
  selBuiltin.click();
  const htmlBuiltin = h.renderView();
  assert.match(htmlBuiltin, /<span class="mono skills-meta-file" title="\/var\/www\/conductor-ai\/defaults\/skills\/karpathy-guidelines\/SKILL\.md">defaults\/skills\/karpathy-guidelines\/SKILL\.md<\/span>/);
  assert.doesNotMatch(stripHtml(htmlBuiltin), /\/var\/|\/home\//);

  h.ctx.openSkillEditDrawer('karpathy-guidelines');
  assert.match(h.drawerHtml, /<span class="mono" title="\/var\/www\/conductor-ai\/defaults\/skills\/karpathy-guidelines\/SKILL\.md">defaults\/skills\/karpathy-guidelines\/SKILL\.md<\/span>/);
  assert.doesNotMatch(stripHtml(h.drawerHtml), /\/var\/|\/home\//);
  h.pressEsc();

  // 4. Project inside home uses ./ (not ~/) while sibling path in home uses ~/
  const hInsideHome = createSkillsHarness({
    root: '/home/u/work/proj',
    home: '/home/u',
    skillsData: {
      skills: [
        {
          name: 'sib',
          scope: 'global',
          on: true,
          description: 'Sibling',
          when: {},
          file: '/home/u/work/proj2/.sanchalak/skills/sib/SKILL.md',
          text: 'sib',
        },
      ],
      dirs: {
        global: '/home/u/.config/sanchalak/skills',
        project: '/home/u/work/proj/.sanchalak/skills',
      },
    },
  });
  const htmlInside = hInsideHome.renderView();
  assert.match(htmlInside, /title="\/home\/u\/work\/proj\/\.sanchalak\/skills">\.\/\.sanchalak\/skills<\/span>/);
  assert.match(htmlInside, /title="\/home\/u\/work\/proj2\/\.sanchalak\/skills\/sib\/SKILL\.md">~\/work\/proj2\/\.sanchalak\/skills\/sib\/SKILL\.md<\/span>/);
  assert.doesNotMatch(stripHtml(htmlInside), /\/var\/|\/home\//);
});

test('Skills and Lessons scripts and stylesheets follow page isolation, token, and responsive rules', () => {
  for (const [name, src] of [['skills.js', skillsJs], ['lessons.js', lessonsJs]]) {
    assert.equal(/^\s*(?:import|export)\b/m.test(src), false, `${name} must be a classic script without import/export`);
  }
  for (const [name, css, prefix] of [['skills.css', skillsCss, 'skills-'], ['lessons.css', lessonsCss, 'lessons-']]) {
    assert.equal(/#[\da-f]{3,8}\b/i.test(css), false, `${name} must not contain raw hex colours`);
    assert.match(css, /@media\s*\(max-width:\s*999px\)/, `${name} stacks below 1000px`);
    for (const m of css.matchAll(/\.([a-z][a-z0-9-]*)/g)) {
      const cls = m[1];
      assert.ok(cls.startsWith(prefix) || cls.startsWith('ds-'), `${name} class .${cls} must start with ${prefix} or ds-`);
    }
  }
});
