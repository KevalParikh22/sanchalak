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
});
