// Shared state: the open page (in the address), the sidebar, loaded data and its loaders.
const TOKEN = new URLSearchParams(location.hash.slice(1)).get('t') || '';
// the open page lives in the address (#t=…&p=roles), so a reload or a shared link opens the same page
// old addresses land on the page that replaced them
const PAGE_REDIRECT = { quota: { page: 'providers', pFilter: 'free' }, free: { page: 'providers', pFilter: 'free' } };
let pendingPFilter = null;
function pageFromHash() {
  const p = new URLSearchParams(location.hash.slice(1)).get('p');
  const r = PAGE_REDIRECT[p];
  if (r) { pendingPFilter = r.pFilter || null; if (typeof pFilter !== 'undefined' && r.pFilter) pFilter = r.pFilter; return r.page; }
  pendingPFilter = null;
  return TABS.some(([k]) => k === p) ? p : 'overview';
}
function go(page) {
  togglePanel(false);
  const r = PAGE_REDIRECT[page];
  const dest = r ? r.page : page;
  if (r?.pFilter) { pendingPFilter = r.pFilter; if (typeof pFilter !== 'undefined') pFilter = r.pFilter; }
  if (dest === tab && !runOpen && !r) return render();
  tab = dest;
  const h = new URLSearchParams(location.hash.slice(1)); h.set('p', dest); h.delete('run'); runOpen = null; runDet = null;
  history.pushState(null, '', `#${h}`);
  if (dest === 'providers') loadAccounts(true);
  if (dest === 'playground') { playOpen = null; playDet = null; loadPlayground(); }
  render(); setNav(false);
  scrollTo(0, 0); $('#main').focus({ preventScroll: true }); // a new page starts at its top, and keyboard and screen-reader users land in it
}
addEventListener('popstate', () => { tab = pageFromHash(); const r = new URLSearchParams(location.hash.slice(1)).get('run'); if (r !== runOpen) { runOpen = r; runDet = null; } if (S) render(); });
// The sidebar, by group. A new page is one [id, label] line here, an icon in ICONS and a function in views;
// the command palette and the address (#p=<id>) pick it up from this list.
const NAV = [
  ['Work', [['overview', 'Overview'], ['runs', 'Runs'], ['batches', 'Batches'], ['playground', 'Playground']]],
  ['Workers', [['providers', 'Providers'], ['routing', 'Routing']]],
  ['Knowledge', [['skills', 'Skills'], ['lessons', 'Lessons']]],
  ['Settings', [['settings', 'Settings']]],
];
const MORE_PAGES = [['roles', 'Roles'], ['keys', 'API keys'], ['setup', 'Setup']];
const TABS = [...NAV.flatMap(([, items]) => items), ...MORE_PAGES];
// small counts or labels beside a nav item; a function so it reflects the latest data on each render
const NAV_BADGE = {
  runs: () => { const n = runsData?.runs?.filter((r) => r.state === 'running').length; return n ? [`${n} live`, 'warn'] : null; },
  batches: () => { const n = runsData?.runs?.filter((r) => r.state === 'running' && r.plan).length; return n ? [`${n} live`, 'warn'] : null; },
};
let S = null, W = null, tab = pageFromHash(), dirty = false, freeModels = null, runsData = null, gOpen = null, gFilter = { q: '', cat: 'all' };
let rPreview = null; // routing preview result
let runOpen = new URLSearchParams(location.hash.slice(1)).get('run'), runDet = null; // the run page (#p=runs&run=<id>)
let ctrlPick = null; // controller picked in Settings but not applied yet (a project action, not part of Save)
let rtLib = null, rtLibKey = '', rtLibOpen = null; // rule library, resolved against the current (unsaved) providers
const ROUTING_GUIDE = 'https://github.com/KevalParikh22/sanchalak/blob/main/docs/ROUTING.md';
function loadRtLib() {
  const key = JSON.stringify([Object.keys(W.providers).filter((n) => W.providers[n].enabled), (W.routes || []).map((r) => r.from)]);
  if (key === rtLibKey) return; rtLibKey = key;
  api('POST', '/api/route-templates', { providers: W.providers, routes: W.routes || [] }).then((d) => { rtLib = d.templates; if (tab === 'routing') render(); }, () => {});
}
let localInfo = null, localAt = 0; // local model servers, refreshed at most every 30s
function loadLocal() { if (Date.now() - localAt < 30000) return; localAt = Date.now(); api('GET', '/api/local').then((d) => { localInfo = d.local; if (tab === 'providers' || tab === 'setup') render(); }, () => {}); }
let pAll = false, pAdd = false; const pOpen = new Set(); // providers page: show disabled, gallery open, expanded rows
const provModels = {};
let accountsData = null, accountsAt = 0, accountToRemove = null; // CLI accounts, loaded from the global config
function loadAccounts(force = false) {
  // with accounts off the server has no /api/accounts: ask nothing, so there is no error to show
  if (!S?.accountKinds?.length) return;
  if (!force && accountsData && Date.now() - accountsAt < 30_000) return;
  accountsAt = Date.now();
  api('GET', '/api/accounts').then((d) => { accountsData = d; if (tab === 'providers') render(); }, (e) => {
    // the feature was switched off while the page was open: the 404 is not something to tell the user about
    if (e.message === 'not available') { accountsData = { providers: {} }; if (tab === 'providers') render(); return; }
    toast(e.message);
  });
}
const GUIDE = (id) => `https://github.com/KevalParikh22/sanchalak/blob/main/docs/providers/${id}.md`;
// page renderers: each file in pages/ adds its own
const views = {};
let lessonsData = null, rulesData = null, statsData = null, guardData = null; // V3: same actions as the CLI and MCP
// Skills page: the library, which skill's editor is open, unsaved edits, and a delete waiting for its confirm
let skillsData = null, skNew = false, skOpen = null, skRm = null; const skDraft = {};
let skGh = null; // the From GitHub panel: { url, busy: 'find'|'install'|null, found, pick: Set of skill paths, scope }
function loadSkills() { api('GET', '/api/skills').then((d) => { skillsData = d; if (tab === 'skills') render(); }, (e) => { toast(e.message); skillsData = { skills: [], dirs: { global: '', project: '' } }; if (tab === 'skills') render(); }); }
const syncNote = (r) => { if (!r) return ''; const n = r.added.length + r.updated.length + r.removed.length; return n ? ` · agents' copies: ${r.added.length} added, ${r.updated.length} updated, ${r.removed.length} removed` : ''; };
async function skillsCall(path, body, done) { try { skillsData = await api('POST', path, body); render(); toast(done + syncNote(skillsData.sync), 4000); return true; } catch (e) { toast(e.message, 5000); return false; } }
function loadLessons() { Promise.all([api('GET', '/api/lessons'), api('GET', '/api/rules')]).then(([l, r]) => { lessonsData = l; rulesData = r; if (tab === 'lessons') render(); }, (e) => toast(e.message)); }
function loadOverviewExtras() { Promise.all([api('GET', '/api/stats'), api('GET', '/api/guard')]).then(([st, g]) => { statsData = st; guardData = g; if (tab === 'overview') render(); }, () => { statsData = statsData || {}; guardData = guardData || {}; }); }
let runsAt = 0;
const RUN_PAGES = ['runs', 'overview', 'batches'];
// a background refresh redraws only when the data changed, so nothing on the page moves while you read it
function loadRuns() { runsAt = Date.now(); api('GET', '/api/runs').then((d) => { const same = JSON.stringify(d) === JSON.stringify(runsData); runsData = d; if (!same && RUN_PAGES.includes(tab) && !runOpen) render(); }, (e) => toast(e.message)); }
// keep the Runs page current while it is open (runs started from the terminal show up on their own):
// every 2s while a run is going, so its step stays current; every 5s otherwise; at once when you come back to the tab
const runsShown = () => RUN_PAGES.includes(tab) && !runOpen && document.visibilityState === 'visible';
// the open run page too: every 2s while it runs, every 5s after (a recheck from the terminal or cron changes it)
let runAt = 0;
const runShown = () => tab === 'runs' && runOpen && document.visibilityState === 'visible';
setInterval(() => {
  if (runsShown() && (runsData?.runs?.some((r) => r.state === 'running') || Date.now() - runsAt >= 5000)) loadRuns();
  if (runShown() && runDet && (runDet.state === 'running' || Date.now() - runAt >= 5000)) fetchRun(runOpen, { quiet: true });
}, 2000);
document.addEventListener('visibilitychange', () => { if (runsShown()) loadRuns(); if (runShown()) fetchRun(runOpen, { quiet: true }); });
let recheckBusy = null; // which runs are being checked again: [] = every failed one
async function recheck(ids = []) {
  recheckBusy = ids; render();
  try {
    const { rows } = await api('POST', '/api/recheck', { ids });
    const pass = rows.filter((r) => r.after === 'PASS').length, fail = rows.filter((r) => r.after === 'FAIL').length, skip = rows.filter((r) => r.skipped).length;
    toast(rows.length ? `Verify run again: ${pass} pass, ${fail} still fail${skip ? `, ${skip} skipped (${rows.find((r) => r.skipped).skipped})` : ''}` : 'No run with a failed verify to check again', 6000);
  } catch (e) { toast(e.message); }
  recheckBusy = null;
  if (runOpen) { runDet = null; fetchRun(runOpen); }
  loadRuns();
}
const elapsed = (iso) => { const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// a running step's timer: ticks every second in place, so the page itself only redraws when the run's data changes
const ticker = (iso) => `<span data-since="${esc(iso)}">${elapsed(iso)}</span>`;
setInterval(() => document.querySelectorAll('[data-since]').forEach((el) => { el.textContent = elapsed(el.dataset.since); }), 1000);
function openRun(id) {
  runOpen = id; runDet = null;
  const h = new URLSearchParams(location.hash.slice(1)); if (id) { h.set('run', id); h.set('p', 'runs'); tab = 'runs'; } else h.delete('run');
  history.pushState(null, '', `#${h}`);
  render();
}
let runFetching = null;
// quiet: a background refresh. It redraws only when something changed, and a failed one leaves the page as it is.
function fetchRun(id, { quiet = false } = {}) {
  if (runFetching === id) return;
  runFetching = id; runAt = Date.now();
  api('GET', `/api/run?id=${encodeURIComponent(id)}`).then((d) => {
    runFetching = null;
    if (runOpen !== id || (quiet && JSON.stringify(d) === JSON.stringify(runDet))) return;
    runDet = d; if (tab === 'runs') render();
  }, (e) => { runFetching = null; if (quiet) return; toast(e.message); runOpen = null; render(); });
}
