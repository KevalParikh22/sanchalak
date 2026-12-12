import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const icons = fs.readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
const components = fs.readFileSync(new URL('../src/ui/components.js', import.meta.url), 'utf8');
const providersJs = fs.readFileSync(new URL('../src/ui/pages/providers.js', import.meta.url), 'utf8');
const providersCss = fs.readFileSync(new URL('../src/ui/pages/providers.css', import.meta.url), 'utf8');

const BASE_PROVIDERS = {
  'codex-cli': { type: 'cli', preset: 'codex', enabled: true, model: 'gpt-5-codex' },
  'gemini-api': { type: 'openai', enabled: true, catalog: 'gemini', free: true, model: 'gemini-2.5-pro', apiKeyEnv: 'GEMINI_API_KEY', baseUrl: 'https://example.invalid/v1' },
  ollama: { type: 'openai', enabled: true, catalog: 'ollama', model: 'qwen3-coder' },
  'off-api': { type: 'openai', enabled: false, model: 'off-model' },
};

const BASE_STATUS = [
  { name: 'codex-cli', ready: true, location: 'local-agent', reason: 'Ready' },
  { name: 'gemini-api', ready: false, optional: true, location: 'cloud-api', reason: 'optional: add GEMINI_API_KEY to use it' },
  { name: 'ollama', ready: true, location: 'local-model', reason: 'Ready' },
  { name: 'off-api', ready: false, location: 'cloud-api', reason: 'not set' },
];

function createHarness({ providers = BASE_PROVIDERS, status = BASE_STATUS, quota, agents, accounts, presets, api } = {}) {
  const calls = [];
  let renderCount = 0;
  const state = {
    providers,
    quota,
    accounts,
  };
  const context = vm.createContext({
    views: {},
    S: {
      roles: { build: { label: 'Build' }, review: { label: 'Review' } },
      status: { providers: status },
      catalog: [
        { id: 'gemini', label: 'Gemini', category: 'frontier', free: 'Free tier' },
        { id: 'ollama', label: 'Ollama', category: 'local' },
      ],
      presets: presets || { codex: { label: 'Codex', takesModel: true, permissions: { write: 'Build', read: 'Review', readOnlyEnforced: true } } },
      accountKinds: ['codex'],
      builtinProviders: ['codex-cli'],
    },
    W: {
      providers: state.providers,
      roles: { build: ['codex-cli', 'gemini-api'], review: ['gemini-api'] },
      settings: { timeoutSec: 1200, apiTimeoutSec: 300 },
    },
    tab: 'providers',
    gFilter: { q: '', cat: 'all' },
    gOpen: null,
    pAdd: false,
    freeModels: null,
    provModels: {},
    localInfo: null,
    loadLocal: () => {},
    loadAccounts: () => {},
    render: () => { renderCount++; },
    markDirty: () => {},
    toast: () => {},
    api: api || (async (method, path, body) => { calls.push({ method, path, body }); return {}; }),
    GUIDE: (id) => `https://example.invalid/${id}`,
    openDrawer: () => {},
    closeDrawer: () => {},
    Date,
    setTimeout: () => 0,
    clearTimeout: () => {},
    document: {
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  });

  vm.runInContext(`${icons}\n${components}\n${providersJs}`, context);
  // the real page gets these from state.js and quota.js, which load after this page's script
  context.quotaData = quota;
  context.agentData = agents;
  context.accountsData = accounts;
  context.__apiCalls = calls;

  return {
    context,
    calls,
    get renderCount() { return renderCount; },
    html: () => vm.runInContext('views.providers()', context),
    drawer: (name) => vm.runInContext(`providerDrawerHtml(${JSON.stringify(name)})`, context),
    stats: (stats, name = 'gemini-api') => vm.runInContext(`providerStatsHtml(${JSON.stringify(stats)}, ${JSON.stringify(name)})`, context),
    set: (code) => vm.runInContext(code, context),
    get: (code) => vm.runInContext(code, context),
  };
}

test('providers view renders the header, search, segmented filter, add button and an equal-height card grid', () => {
  const h = createHarness();
  const html = h.html();

  assert.match(providersJs, /dsToggle\(/);
  assert.match(providersJs, /dsSegmented\('prov-filter'/);
  assert.match(providersJs, /openDrawer\(providerDrawerHtml\(n\)/);
  assert.match(html, /<h1>Providers<\/h1>/);
  assert.match(html, /id="padd"/);
  assert.match(html, /Add provider/);
  assert.match(html, /id="p-q"[^>]*placeholder="Search providers…"/);
  assert.match(html, /class="ds-segmented"/);
  for (const value of ['all', 'agents', 'apis', 'free', 'local']) {
    assert.match(html, new RegExp(`data-seg="prov-filter" data-value="${value}"`), value);
  }
  assert.match(html, /class="providers-grid"/);
  assert.match(html, /class="providers-card/, 'cards');
  assert.match(html, /data-pcard="codex-cli"/);
  assert.match(html, /data-popen="codex-cli"/);
  assert.match(html, /class="providers-card is-off" data-pcard="off-api"/, 'disabled providers stay visible under All');
  assert.match(html, /class="kind local-agent"/);
  assert.match(html, /class="kind cloud-api"/);
  assert.match(html, /class="kind local-model"/);
  assert.doesNotMatch(html, /data-pall/, 'the old Enabled/All toggle is gone');
  assert.doesNotMatch(html, /prow|plist/, 'the old list rows are gone');
});

test('provider add is a three-step dialog with catalog controls, setup fields, test actions and persistent drafts', () => {
  const h = createHarness();
  h.set("pAdd = true; gOpen = 'gemini'; gStep = 2; S.catalog[0].fields = ['region']; S.catalog[0].apiKeyEnv = 'GEMINI_KEY'; S.catalog[0].keyUrl = 'https://example.invalid/key'; gKeyDraft = 'draft-key'; gFieldDraft.region = 'west'");
  let html = h.html();
  assert.match(html, /<dialog id="g-dlg"/);
  assert.match(html, /1 Pick · 2 Set up · 3 Test/);
  assert.match(html, /id="g-key"[^>]*value="draft-key"/);
  assert.match(html, /data-gfield="region" value="west"/);
  assert.match(html, /data-gback/);
  h.set("gStep = 1"); html = h.html();
  for (const selector of ['id="g-q"', 'data-gcat="all"', 'data-gadd="gemini"', 'data-gclose']) assert.ok(html.includes(selector), selector);
  assert.match(html, /providers-add-grid/);
  h.set('gStep = 3'); html = h.html();
  assert.match(html, /Test again/);
  assert.match(html, /data-gdone/);
  assert.match(html, /data-gsettings/);
  assert.doesNotMatch(providersCss, /#[0-9a-f]{3,8}\b/i);
});

test('cards keep data-en toggles, escape values, link a missing key to API keys and dim disabled providers', () => {
  const providers = {
    ...BASE_PROVIDERS,
    'gemini-api': { ...BASE_PROVIDERS['gemini-api'], model: 'gemini<&"x' },
  };
  const h = createHarness({ providers });
  const html = h.html();

  assert.match(html, /class="ds-toggle"/);
  assert.match(html, /<input data-en="codex-cli" type="checkbox" role="switch"/);
  assert.match(html, /data-en="off-api"/);
  assert.match(html, /title="gemini&lt;&amp;&quot;x"/, 'model is escaped in the title');
  assert.match(html, /gemini&lt;&amp;&quot;x/);
  assert.match(html, /data-goto="keys">Add key/);
  assert.match(html, /class="providers-card is-off"/);
  assert.match(html, /Providers<\/h1>/);
});

test('quota comes from quotaData, with percent on the right and Unlimited local for local models', () => {
  const quota = {
    'gemini-api': { limits: [{ per: 'day', requests: { limit: 500, used: 420, left: 80 } }] },
  };
  const h = createHarness({ quota });
  const html = h.html();

  assert.match(html, /420 of 500 requests today/);
  assert.match(html, /class="providers-quota-pct">84%/);
  assert.match(html, /class="ds-progress ds-warn"/, '80% or more is a warning');
  assert.match(html, /Unlimited local/);
  assert.match(html, /No daily limit/);
});

test('search and the segmented filter combine by name and model without dropping disabled providers from All', () => {
  const h = createHarness();
  h.set('pFilter = "agents"');
  assert.equal(h.get('pMatch("codex-cli")'), true);
  assert.equal(h.get('pMatch("gemini-api")'), false);
  h.set('pFilter = "apis"');
  assert.equal(h.get('pMatch("gemini-api")'), true);
  assert.equal(h.get('pMatch("ollama")'), false);
  h.set('pFilter = "all"; pQuery = "qwen"');
  assert.equal(h.get('pMatch("ollama")'), true);
  assert.equal(h.get('pMatch("codex-cli")'), false);
  h.set('pQuery = "off-model"');
  assert.equal(h.get('pMatch("off-api")'), true);
  assert.equal(h.get('pMatch("codex-cli")'), false);
});

test('the drawer is built with dsDrawer and keeps every settings control from the old expanded row', () => {
  const h = createHarness();
  const html = h.drawer('gemini-api');

  assert.match(providersJs, /openDrawer\(providerDrawerHtml\(n\)/);
  assert.match(html, /class="ds-drawer"/);
  assert.match(html, /id="provider-drawer-title">gemini-api</);
  assert.match(html, /id="provider-stats"/);
  assert.match(html, /class="ds-skeleton"/);
  assert.match(html, /data-pf="gemini-api\|model"/);
  assert.match(html, /data-pf="gemini-api\|fallbackModels"/);
  assert.match(html, /data-pf="gemini-api\|timeoutMin"/);
  assert.match(html, /data-pf="gemini-api\|baseUrl"/);
  assert.match(html, /data-pf="gemini-api\|apiKeyEnv"/);
  assert.match(html, /data-lm="gemini-api"/);
  assert.match(html, /Load models/);
  assert.match(html, /data-test="gemini-api"/);
  assert.match(html, /id="test-gemini-api"/);
  assert.match(html, /data-del="gemini-api"/, 'non-built-in providers can be removed');

  const builtin = h.drawer('codex-cli');
  assert.doesNotMatch(builtin, /data-del="codex-cli"/);
  assert.match(builtin, /data-pf="codex-cli\|model"/);
});

test('the drawer lists every free-limit window with used/limit, left, reset time and pills', () => {
  const quota = {
    'gemini-api': {
      trains: false,
      bonus: '<b>x</b>',
      limits: [
        { per: 'minute', scope: 'model', requests: { limit: 10, used: 1, left: 9 }, resetsInMs: 30000 },
        { per: 'day', requests: { limit: 500, used: 300, left: 200 }, tokens: { limit: 1e6, used: 950000, left: 50000 }, resetsInMs: 5 * 3600e3, reported: { requestsLeft: 140 } },
        { per: 'month', tokens: { limit: 100, used: 0, left: 100 }, resetsInMs: 0 },
      ],
    },
  };
  const h = createHarness({ quota });
  const html = h.drawer('gemini-api');

  assert.match(html, /<h3>Free limits<\/h3>/);
  assert.equal((html.match(/class="providers-limit"/g) || []).length, 4, 'one row per window and unit');
  assert.match(html, /per minute[\s\S]*per model[\s\S]*1 \/ 10[\s\S]*9 left[\s\S]*resets in 1m/);
  assert.match(html, /140 left <span class="pill info"[^>]*>reported</, 'the provider\'s reported count wins');
  assert.match(html, /300 \/ 500<\/span><\/div>\s*<div class="ds-progress ds-warn"[^>]*aria-valuenow="360"/, 'share comes from the reported 140 left: 72% is warn');
  assert.match(html, /950k \/ 1M<\/span><\/div>\s*<div class="ds-progress ds-bad"/, '95% used is bad');
  assert.match(html, /1 \/ 10<\/span><\/div>\s*<div class="ds-progress ds-neutral"/);
  assert.match(html, /resets in 5h/);
  assert.match(html, /per month[\s\S]*nothing used/);
  assert.match(html, /bonus: &lt;b&gt;x&lt;\/b&gt;/, 'bonus is escaped');
  assert.doesNotMatch(h.drawer('codex-cli'), /Free limits/, 'no section without known limits');
});

test('the drawer shows account controls for CLIs that support several logins', () => {
  const accounts = {
    providers: {
      'codex-cli': [{ label: 'default', state: 'ready', enabled: true, reason: '' }],
    },
  };
  const h = createHarness({ accounts });
  const html = h.drawer('codex-cli');

  assert.match(html, /Accounts/);
  assert.match(html, /data-account-add="codex-cli"/);
  assert.match(html, /data-account-check="codex-cli\|default"/);
  assert.match(html, /data-account-on="codex-cli\|default"/);
});

test('provider stats show the success rate, one bar per recent attempt, median, roles and errors', () => {
  const h = createHarness();
  const html = h.stats({
    successRate: 90,
    medianSeconds: 12,
    recent: [{ ok: true, seconds: 10 }, { ok: false, seconds: 14 }],
    roles: ['review'],
    errors: [{ reason: 'rate limited', at: new Date().toISOString() }],
  });

  assert.match(html, /90%/);
  assert.match(html, /12s/);
  assert.match(html, /class="providers-run is-ok"/);
  assert.match(html, /class="providers-run is-bad"/);
  assert.match(html, /Review #1/);
  assert.match(html, /rate limited/);
  assert.match(html, /Last 2 attempts/);
});

test('provider stats fall back to muted No runs yet and No errors when there is no history', () => {
  const h = createHarness();
  const html = h.stats({ successRate: null, medianSeconds: null, recent: [], roles: [], errors: [] });

  assert.match(html, /No runs yet/);
  assert.match(html, /providers-noruns/);
  assert.match(html, /No errors/);
  assert.match(html, /—/);
});

test('drawer stats load from /api/provider-stats on open and use dsSkeleton while loading', () => {
  const h = createHarness();
  assert.match(providersJs, /\/api\/provider-stats\?name=\$\{encodeURIComponent\(n\)\}/);
  assert.match(providersJs, /refreshProviderStats\(n\)/);
  assert.match(h.drawer('gemini-api'), /class="ds-skeleton"/);
});

test('providers.css uses a 3/2/1 responsive card grid and two columns while the drawer is open', () => {
  assert.match(providersCss, /\.providers-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(providersCss, /@media\s*\(min-width:\s*700px\)\s*\{[^}]*\.providers-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2/);
  assert.match(providersCss, /@media\s*\(min-width:\s*1200px\)\s*\{[^}]*\.providers-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3/);
  assert.match(providersCss, /\.app\.drawer-open\s+\.providers-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2/);
  assert.match(providersCss, /\.providers-card\s*\{[^}]*height:\s*100%/);
  assert.match(providersCss, /\.providers-card\.is-off\s*\{[^}]*opacity/);
});

test('providers.css colours come only from tokens (no raw hex)', () => {
  assert.doesNotMatch(providersCss, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(providersCss, /\b(?:rgb|hsl)a?\s*\(/i);
  assert.match(providersCss, /var\(--ok\)/);
  assert.match(providersCss, /var\(--bad\)/);
});

test('Free filter shows the free catalogue in four groups with On links, add actions and load button', () => {
  const h = createHarness();
  h.set('pFilter = "free"');
  h.set(`freeData = [
    { id: 'gemini', name: 'gemini-api', label: 'Gemini', category: 'frontier', enabled: true, key: 'set', limits: [{ requests: 500, per: 'day' }], trains: false, bonus: '', add: null },
    { id: 'groq', label: 'Groq', category: 'fast', enabled: false, key: 'needed', limits: [{ requests: 1000, per: 'day' }], trains: false, bonus: '', add: 'sanchalak add groq' },
    { id: 'ollama', label: 'Ollama', category: 'local', enabled: false, key: 'not needed', limits: [], free: 'Unlimited local', trains: false, bonus: '', add: 'sanchalak add ollama' },
    { id: 'mistral-dir', label: 'Mistral', category: 'directory', enabled: false, key: 'sign up', limits: [], free: 'Free tier', trains: undefined, bonus: '', add: null, signup: 'https://example.invalid/mistral' }
  ]`);
  const html = h.html();
  assert.match(html, /Free providers you can add/);
  assert.match(html, /data-loadfree="1"/);
  assert.match(html, /Load free models/);
  assert.match(html, /<h3 class="sec">In use <span class="note">1<\/span><\/h3>/);
  assert.match(html, /<h3 class="sec">Ready to add <span class="note">1<\/span><\/h3>/);
  assert.match(html, /<h3 class="sec">Run on this machine <span class="note">1<\/span><\/h3>/);
  assert.match(html, /<h3 class="sec">More free providers \(sign up first\) <span class="note">1<\/span><\/h3>/);
  assert.match(html, /In use[\s\S]*500 requests per day[\s\S]*no training on prompts[\s\S]*data-popen="gemini-api">On<\/a>/);
  assert.doesNotMatch(html, /In use[\s\S]*data-copy="sanchalak add gemini"/);
  assert.match(html, /Ready to add[\s\S]*sanchalak add groq/);
  assert.match(html, /Run on this machine[\s\S]*Ollama/);
  assert.match(html, /More free providers \(sign up first\)[\s\S]*Mistral[\s\S]*Sign up/);

  h.set('freeData = []');
  assert.match(h.html(), /No free providers found/);
  h.set('freeData = null');
  assert.match(h.html(), /class="ds-skeleton"/);
});

test('loadQuota stores agents from /api/quota in agentData and falls back to {} on error', async () => {
  const quotaJs = fs.readFileSync(new URL('../src/ui/pages/quota.js', import.meta.url), 'utf8');
  let renders = 0;
  const ctx = vm.createContext({
    tab: 'providers',
    render: () => { renders++; },
    toast: () => {},
    api: async (_method, path) => path === '/api/quota'
      ? { quota: { groq: { limits: [] } }, agents: { 'codex-cli': { runs5h: 2, runsWeek: 7, lastLimited: null } } }
      : { rows: [{ id: 'groq' }] },
  });
  vm.runInContext(quotaJs, ctx);
  vm.runInContext('loadQuota()', ctx);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(agentData)', ctx)), { 'codex-cli': { runs5h: 2, runsWeek: 7, lastLimited: null } });
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(quotaData)', ctx)), { groq: { limits: [] } });
  assert.equal(renders, 1);

  const errCtx = vm.createContext({
    tab: 'providers',
    render: () => {},
    toast: () => {},
    api: async () => { throw new Error('offline'); },
  });
  vm.runInContext(quotaJs, errCtx);
  vm.runInContext('loadQuota()', errCtx);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(agentData)', errCtx)), {});
});

test('coding agent cards show run counts and rate-limit warnings instead of No daily limit', () => {
  const h = createHarness({
    agents: {
      'codex-cli': { runs5h: 3, runsWeek: 14, lastLimited: { at: new Date().toISOString(), resetsInMs: 15 * 60_000 } },
    },
  });
  const html = h.html();
  assert.match(html, /3 runs in 5 h · 14 this week/);
  assert.match(html, /class="providers-rate-limited">Rate-limited · resets in 15m</);
  const codexCard = html.match(/data-pcard="codex-cli"[\s\S]*?<\/article>/)[0];
  assert.doesNotMatch(codexCard, /No daily limit/);

  const idle = createHarness({
    agents: { 'codex-cli': { runs5h: 0, runsWeek: 0, lastLimited: null } },
  }).html().match(/data-pcard="codex-cli"[\s\S]*?<\/article>/)[0];
  assert.match(idle, /No runs yet/);
  assert.doesNotMatch(idle, /Rate-limited/);

  const coolingOnly = createHarness({
    status: [
      { name: 'codex-cli', ready: false, cooling: { until: new Date(Date.now() + 2 * 3600_000).toISOString(), reason: '429' }, location: 'local-agent', reason: 'cooling' },
      ...BASE_STATUS.slice(1),
    ],
    agents: {},
  }).html().match(/data-pcard="codex-cli"[\s\S]*?<\/article>/)[0];
  assert.match(coolingOnly, /No runs yet/);
  assert.match(coolingOnly, /Rate-limited · resets in 2h/);

  const noReset = createHarness({
    agents: { 'codex-cli': { runs5h: 1, runsWeek: 1, lastLimited: { at: new Date().toISOString() } } },
  }).html().match(/data-pcard="codex-cli"[\s\S]*?<\/article>/)[0];
  assert.match(noReset, /1 runs in 5 h · 1 this week/);
  assert.match(noReset, /Rate-limited recently/); // no known reset: never 'resets in now'
  assert.doesNotMatch(noReset, /resets in now/);
  assert.match(providersCss, /\.providers-rate-limited\s*\{[^}]*var\(--warn\)/);
});

test('CLI provider drawer shows the agent usage note plus install (when missing) and sign-in commands', () => {
  const missingCli = createHarness({
    presets: {
      codex: {
        label: 'Codex CLI',
        installed: false,
        install: 'curl -fsSL https://example.invalid/install.sh | bash   (or: npm install -g @openai/codex)',
        login: 'codex login   (or: printenv OPENAI_API_KEY | codex login --with-api-key)',
        takesModel: true,
        permissions: { write: 'Build', read: 'Review', readOnlyEnforced: true },
      },
    },
  });
  const missingHtml = missingCli.drawer('codex-cli');
  assert.match(missingHtml, /Plan limits aren't published; sanchalak counts its own use and moves on when an agent is rate-limited\./);
  assert.match(missingHtml, /Install<\/span><pre class="cmd">curl -fsSL https:\/\/example\.invalid\/install\.sh \| bash<button[^>]*data-copy="curl -fsSL https:\/\/example\.invalid\/install\.sh \| bash"/);
  assert.match(missingHtml, /or: <span class="mono">npm install -g @openai\/codex<\/span>/);
  assert.match(missingHtml, /Sign in<\/span><pre class="cmd">codex login<button[^>]*data-copy="codex login"/);
  assert.match(missingHtml, /or: printenv OPENAI_API_KEY \| codex login --with-api-key/);

  const installedCli = createHarness({
    presets: {
      codex: {
        label: 'Codex CLI',
        installed: true,
        install: 'npm install -g @openai/codex',
        login: 'codex login',
        takesModel: true,
        permissions: { write: 'Build', read: 'Review', readOnlyEnforced: true },
      },
    },
  });
  const installedHtml = installedCli.drawer('codex-cli');
  assert.doesNotMatch(installedHtml, /Install<\/span>/);
  assert.doesNotMatch(installedHtml, /npm install -g @openai\/codex/);
  assert.match(installedHtml, /Sign in<\/span><pre class="cmd">codex login/);

  const emptyPresetHtml = createHarness({ presets: {} }).drawer('codex-cli');
  assert.match(emptyPresetHtml, /Plan limits aren't published/);
  assert.doesNotMatch(emptyPresetHtml, /Install<\/span>/);
  assert.doesNotMatch(emptyPresetHtml, /Sign in<\/span>/);

  const apiDrawer = missingCli.drawer('gemini-api');
  assert.doesNotMatch(apiDrawer, /Install and sign in/);
  assert.doesNotMatch(apiDrawer, /Plan limits aren&#39;t published/);
});

test('redirect map sends quota and free to providers with Free filter and views has no quota/free', () => {
  const stateJs = fs.readFileSync(new URL('../src/ui/state.js', import.meta.url), 'utf8');
  assert.match(stateJs, /const PAGE_REDIRECT = \{[\s\S]*?quota:\s*\{ page: 'providers', pFilter: 'free' \}/);
  assert.match(stateJs, /free:\s*\{ page: 'providers', pFilter: 'free' \}/);
  assert.match(stateJs, /const r = PAGE_REDIRECT\[p\]/);

  // pageFromHash resolves old addresses to providers and records the free filter
  const ctx = vm.createContext({
    location: { hash: '#p=quota' },
    URLSearchParams,
    TABS: [['providers', 'Providers']],
    PAGE_REDIRECT: { quota: { page: 'providers', pFilter: 'free' }, free: { page: 'providers', pFilter: 'free' } },
    pFilter: 'all',
    pendingPFilter: null,
  });
  vm.runInContext(`let pendingPFilter = null; let pFilter = 'all'; ${stateJs.match(/function pageFromHash\(\) \{[\s\S]*?\n\}/)[0]}`, ctx);
  assert.equal(vm.runInContext('pageFromHash()', ctx), 'providers');
  assert.equal(vm.runInContext('pendingPFilter', ctx), 'free');
  ctx.location.hash = '#p=free';
  assert.equal(vm.runInContext('pageFromHash()', ctx), 'providers');
  assert.equal(vm.runInContext('pendingPFilter', ctx), 'free');

  const quotaJs = fs.readFileSync(new URL('../src/ui/pages/quota.js', import.meta.url), 'utf8');
  assert.doesNotMatch(quotaJs, /Object\.assign\(views,\s*\{[\s\S]*?\bquota\s*\(/);
  assert.doesNotMatch(quotaJs, /Object\.assign\(views,\s*\{[\s\S]*?\bfree\s*\(/);
  assert.match(quotaJs, /function loadQuota\(\)/);
  assert.match(quotaJs, /function bindFree\(\)/);
});

test('Add provider step 1 keeps the custom provider form (any OpenAI-compatible endpoint or CLI agent)', () => {
  const js = fs.readFileSync(new URL('../src/ui/pages/providers.js', import.meta.url), 'utf8');
  for (const id of ['np-name', 'np-type', 'np-base', 'np-key', 'np-model', 'np-add']) assert.ok(js.includes(`id="${id}"`), id);
});
