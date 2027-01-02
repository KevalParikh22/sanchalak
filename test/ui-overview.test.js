import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const icons = fs.readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
const components = fs.readFileSync(new URL('../src/ui/components.js', import.meta.url), 'utf8');
const overviewJs = fs.readFileSync(new URL('../src/ui/pages/overview.js', import.meta.url), 'utf8');
const overviewCss = fs.readFileSync(new URL('../src/ui/pages/overview.css', import.meta.url), 'utf8');

function createOverviewVm(overrides = {}) {
  let quotaCalls = 0;
  let extrasCalls = 0;
  let runsCalls = 0;
  let localCalls = 0;
  const ctx = vm.createContext({
    views: {},
    S: {
      root: '/tmp/my-app',
      inRepo: true,
      hasProjectConfig: true,
      errors: [],
      cooldowns: {},
      presets: { claude: { installed: true } },
      secrets: [{ set: true }],
      controllers: { 'claude-code': { label: 'Claude Code' } },
      roles: {
        build: { label: 'Build' },
        fix: { label: 'Fix' },
      },
      status: {
        verify: 'npm test',
        repo: { branch: 'main', dirty: false },
        providers: [
          { name: 'codex-cli', enabled: true, ready: true, optional: false, reason: 'installed' },
          { name: 'openrouter', enabled: true, ready: false, optional: true, reason: 'optional' },
          { name: 'broken-cli', enabled: true, ready: false, optional: false, reason: 'not installed' },
        ],
      },
      ...overrides.S,
    },
    W: {
      controller: 'claude-code',
      settings: { requireCleanTree: false },
      providers: {
        'codex-cli': { enabled: true },
        openrouter: { enabled: true },
        'broken-cli': { enabled: true },
      },
      roles: {
        build: ['codex-cli', 'openrouter'],
        fix: ['broken-cli'],
      },
      ...overrides.W,
    },
    runsData: overrides.runsData !== undefined ? overrides.runsData : {
      runs: Array.from({ length: 10 }, (_, i) => ({
        id: `run-${i + 1}`,
        state: i === 6 ? 'running' : 'done',
        startedAt: new Date(Date.now() - (i + 1) * 120_000).toISOString(),
        role: 'build',
        task: `Task ${i + 1}`,
        winner: i === 6 ? null : 'codex-cli',
        seconds: i === 0 ? 102 : 30 + i,
        merged: i === 1,
        validated: i !== 2,
      })),
    },
    statsData: overrides.statsData !== undefined ? overrides.statsData : {
      quality: { days: 30, writeTasks: 12, firstTry: 9, firstTryRate: 75, gate: 'met' },
      failures: { days: 30, causes: [], attempts: [] },
      trend: [],
      daily: [
        { day: '2026-12-01', runs: 2, done: 1, writeTasks: 2, firstTry: 1, firstTryRate: 50, tokensSaved: 1000 },
        { day: '2026-12-02', runs: 4, done: 3, writeTasks: 4, firstTry: 3, firstTryRate: 75, tokensSaved: 2000 },
        { day: '2026-12-03', runs: 5, done: 4, writeTasks: 4, firstTry: 3, firstTryRate: 75, tokensSaved: 12000 },
      ],
    },
    guardData: overrides.guardData !== undefined ? overrides.guardData : {
      controller: 'claude-code',
      supported: true,
      on: true,
      lastVerify: { status: 'PASS' },
    },
    quotaData: overrides.quotaData !== undefined ? overrides.quotaData : {
      groq: {
        limits: [{ per: 'day', requests: { limit: 100, used: 80, left: 20 }, resetsInMs: 3600_000 }],
      },
      gemini: {
        limits: [{ per: 'day', requests: { limit: 50, used: 50, left: 0 }, resetsInMs: 1800_000 }],
      },
      openrouter: {
        limits: [{ per: 'day', requests: { limit: 200, used: 20, left: 180 }, resetsInMs: 7200_000 }],
      },
    },
    localInfo: overrides.localInfo !== undefined ? overrides.localInfo : [],
    loadRuns: () => { runsCalls++; },
    loadOverviewExtras: () => { extrasCalls++; },
    loadQuota: () => { quotaCalls++; },
    loadLocal: () => { localCalls++; },
    setInterval,
    clearInterval,
    setTimeout,
    ...overrides.extra,
  });
  vm.runInContext(`${icons}\n${components}\n${overviewJs}`, ctx);
  return {
    ctx,
    counts: () => ({ quotaCalls, extrasCalls, runsCalls, localCalls }),
    render: () => vm.runInContext('views.overview()', ctx),
    runPill: (r) => vm.runInContext(`runPill(${JSON.stringify(r)})`, ctx),
  };
}

test('icons.js, components.js and pages/overview.js load in node:vm without a DOM', () => {
  const ctx = vm.createContext({});
  vm.runInContext(`${icons}\n${components}\n${overviewJs}`, ctx);
  assert.equal(typeof ctx.runPill, 'function');
  assert.equal(typeof ctx.issues, 'function');
  assert.equal(typeof ctx.firstRun, 'function');
  assert.equal(typeof ctx.fixIt, 'function');
  assert.equal(typeof ctx.bindOverview, 'function');
});

test('runPill maps every run state to the expected dsStatus pill and escapes custom states', () => {
  const ctx = vm.createContext({});
  vm.runInContext(`${icons}\n${components}\n${overviewJs}`, ctx);
  const call = (r) => vm.runInContext(`runPill(${JSON.stringify(r)})`, ctx);

  assert.match(call({ state: 'running' }), /ds-pill ds-running.*ds-pulse.*>running<\/span>$/);
  assert.match(call({ state: 'done', merged: true, validated: false }), /ds-pill ds-ok.*>merged<\/span>$/);
  assert.match(call({ state: 'done', validated: false }), /ds-pill ds-warn.*>to check<\/span>$/);
  assert.match(call({ state: 'done', validated: true }), /ds-pill ds-ok.*>done<\/span>$/);
  assert.match(call({ state: 'done' }), /ds-pill ds-ok.*>done<\/span>$/);
  assert.match(call({ state: 'partial' }), /ds-pill ds-warn.*>partial<\/span>$/);
  assert.match(call({ state: 'verify-failed' }), /ds-pill ds-bad.*>verify failed<\/span>$/);
  assert.match(call({ state: 'failed' }), /ds-pill ds-bad.*>failed<\/span>$/);
  assert.match(call({ state: 'out-of-scope' }), /ds-pill ds-warn.*>out of scope<\/span>$/);
  assert.match(call({ state: 'unverified' }), /ds-pill ds-warn.*>unverified<\/span>$/);
  assert.match(call({ state: 'stopped' }), /ds-pill ds-neutral.*>stopped<\/span>$/);
  assert.match(call({ state: '<script>' }), /ds-pill ds-neutral.*>&lt;script&gt;<\/span>$/);
  assert.match(call({}), /ds-pill ds-neutral.*>neutral<\/span>$/);
});

test('Overview source uses dsStat four times, dsTable for activity, and runPill', () => {
  assert.equal((overviewJs.match(/\bdsStat\s*\(/g) || []).length, 4);
  assert.match(overviewJs, /\bdsTable\s*\(/);
  assert.match(overviewJs, /\brunPill\s*\(/);
});

test('Overview renders 4 stat cards with sparklines, newest 8 activity rows with running first, and two bottom cards', () => {
  const { render } = createOverviewVm();
  const html = render();

  assert.equal((html.match(/class="ds-stat"/g) || []).length, 4);
  assert.match(html, /Runs today[\s\S]*?<svg class="ds-spark[\s\S]*?<div class="ds-stat-value">5<\/div>[\s\S]*?<div class="ds-stat-sub">\(4 passed\)<\/div>/);
  assert.match(html, /Workers ready[\s\S]*?<div class="ds-stat-value">1 of 2<\/div>[\s\S]*?<div class="ds-stat-sub">ready to take work<\/div>/);
  assert.match(html, /Tokens kept out of your controller[\s\S]*?<svg class="ds-spark[\s\S]*?<div class="ds-stat-value">15k<\/div>[\s\S]*?<div class="ds-stat-sub">this week<\/div>/);
  assert.match(html, /First-try pass rate[\s\S]*?<svg class="ds-spark[\s\S]*?<div class="ds-stat-value">75%<\/div>/);

  assert.match(html, /<h2>Activity<\/h2><a href="#" data-goto="runs">View all runs<\/a>/);
  assert.equal((html.match(/class="overview-run-row"/g) || []).length, 8);
  const runIds = [...html.matchAll(/data-run="(run-\d+)"/g)].map((m) => m[1]);
  assert.deepEqual(runIds, ['run-7', 'run-1', 'run-2', 'run-3', 'run-4', 'run-5', 'run-6', 'run-8']);
  assert.match(html, /1m 42s/);
  assert.match(html, /<span class="ds-pill ds-ok"><span class="ds-dot" aria-hidden="true"><\/span>merged<\/span>/);
  assert.match(html, /<span class="ds-pill ds-warn"><span class="ds-dot" aria-hidden="true"><\/span>to check<\/span>/);

  assert.match(html, /<h3>Worker chain<\/h3><button[^>]*data-goto="routing">Configure<\/button>/);
  assert.match(html, /overview-chain-arrow/);
  assert.match(html, /ds-chip ds-mono/);
  assert.match(html, /<h3>Free quota today<\/h3><span class="overview-quota-reset">Resets in 30m<\/span>/);
  assert.match(html, /80 \/ 100 req[\s\S]*?ds-progress ds-warn/);
  assert.match(html, /50 \/ 50 req[\s\S]*?ds-progress ds-bad/);
  assert.match(html, /20 \/ 200 req[\s\S]*?ds-progress ds-ok/);

  assert.doesNotMatch(html, /Quick actions/);
  assert.doesNotMatch(html, /Who does what/);
  assert.doesNotMatch(html, /<div class="l">Controller<\/div>/);
  assert.doesNotMatch(html, /<div class="l">Branch<\/div>/);
  assert.match(html, /<details class="overview-more"><summary>Controller, push guard and quality<\/summary>/);
});

test('Overview attention bar is hidden when all is well and shows worst dot and +N more when issues exist', () => {
  const clean = createOverviewVm({
    S: {
      root: '/tmp/my-app',
      inRepo: true,
      hasProjectConfig: true,
      errors: [],
      cooldowns: {},
      presets: {},
      secrets: [],
      controllers: { 'claude-code': { label: 'Claude Code' } },
      roles: { build: { label: 'Build' } },
      status: {
        verify: 'npm test',
        repo: { branch: 'main', dirty: false },
        providers: [{ name: 'codex-cli', enabled: true, ready: true, optional: false }],
      },
    },
    runsData: { runs: [{ id: 'r1', state: 'done', startedAt: new Date().toISOString(), role: 'build', task: 'T1', seconds: 10 }] },
  });
  const cleanHtml = clean.render();
  assert.doesNotMatch(cleanHtml, /overview-att/);
  assert.doesNotMatch(cleanHtml, /All set\./);

  const troubled = createOverviewVm({
    S: {
      root: '/tmp/my-app',
      inRepo: true,
      hasProjectConfig: true,
      errors: ['bad config'],
      cooldowns: {},
      presets: {},
      secrets: [],
      controllers: { 'claude-code': { label: 'Claude Code' } },
      roles: { build: { label: 'Build' } },
      status: {
        verify: '',
        repo: { branch: 'main', dirty: false },
        providers: [{ name: 'codex-cli', enabled: true, ready: false, optional: false, reason: 'missing' }],
      },
    },
  });
  const collapsedHtml = troubled.render();
  assert.match(collapsedHtml, /class="overview-att"/);
  assert.match(collapsedHtml, /overview-att-bar"><span class="ds-dot ds-bad"/);
  assert.match(collapsedHtml, /Config problems: bad config/);
  assert.match(collapsedHtml, /id="overview-att-more"[^>]*>\+2 more<\/button>/);
  assert.doesNotMatch(collapsedHtml, /overview-att-list/);

  vm.runInContext('overviewIssuesOpen = true;', troubled.ctx);
  const expandedHtml = troubled.render();
  assert.match(expandedHtml, /class="overview-att-list"/);
  assert.match(expandedHtml, /No verify command/);
});

test('Overview shows skeletons while statsData is loading, firstRun when runsData is empty, and loads quota when missing', () => {
  const loadingStats = createOverviewVm({ statsData: null, quotaData: null });
  const loadingHtml = loadingStats.render();
  assert.equal((loadingHtml.match(/class="ds-stat"><div class="ds-skeleton"/g) || []).length, 4);
  assert.equal(loadingStats.counts().quotaCalls, 1);

  const noRuns = createOverviewVm({
    runsData: { runs: [] },
    quotaData: {},
  });
  const noRunsHtml = noRuns.render();
  assert.match(noRunsHtml, /Your first run in four steps/);
  assert.equal((noRunsHtml.match(/class="ds-stat"/g) || []).length, 0);
  assert.match(noRunsHtml, /class="ds-empty"[\s\S]*?No runs yet[\s\S]*?data-goto="playground"/);
  assert.match(noRunsHtml, /No free quotas tracked/);
});

test('overview.css uses no raw hex colours and includes responsive grid breakpoints', () => {
  assert.doesNotMatch(overviewCss, /#[\da-f]{3,8}\b/i);
  assert.match(overviewCss, /@media\s*\(max-width:\s*1099px\)/);
  assert.match(overviewCss, /@media\s*\(max-width:\s*899px\)/);
  assert.match(overviewCss, /@media\s*\(max-width:\s*599px\)/);
  assert.match(overviewCss, /align-items:\s*stretch/);
  assert.match(overviewCss, /height:\s*100%/);
});
