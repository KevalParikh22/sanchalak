const result = (r) => (r.merged ? '<span class="pill ok">merged</span>' : {
  running: `<span class="pill warn">running</span>${r.step ? `<div class="note">${esc(r.step)} · ${ticker(r.since)}${r.limitMs ? ` of ${Math.round(r.limitMs / 60000)} min` : ''}</div>` : ''}`,
  done: r.validated === false ? '<span class="pill warn" title="A required check did not pass">not validated</span>' : '<span class="pill ok" title="Every required check passed">done</span>',
  partial: `<span class="pill warn" title="${esc(r.status || 'the worker did only part of the task')}">partial</span>`,
  'verify-failed': '<span class="pill bad" title="The worker finished, but verify fails">verify failed</span>',
  'out-of-scope': `<span class="pill warn" title="${esc('Changed files the task does not list: ' + (r.outside || []).join(', '))}">out of scope</span>`,
  unverified: '<span class="pill warn" title="The worker wrote code, but no verify ran, so nothing proves it works. Set a verify command (sanchalak init --verify)">unverified</span>',
  waiting: '<span class="pill warn" title="Waiting for your answer from a web chat: open the run to copy the prompt and paste the answer">waiting for you</span>',
  stopped: `<span class="pill" title="${esc(`No result: the run was killed or crashed${r.lastActivity ? `; last activity ${new Date(r.lastActivity).toLocaleString()}` : ''}`)}">stopped</span>`,
  answered: '<span class="pill" title="Your answer was imported as a new run">answered</span>',
}[r.state] || '<span class="pill bad">failed</span>');
const GATE_PILL = { pass: 'ok', fail: 'bad', missing: 'bad', waived: 'warn', off: 'warn', skipped: '', unknown: 'warn', waiting: 'warn' };
// the run drawer: title, a line under it, and the sections the run page used to show
function runDrawerParts() {
  if (!runDet || runDet.id !== runOpen) { fetchRun(runOpen); return { title: 'Run', sub: `<span class="mono">${esc(runOpen)}</span>`, body: dsSkeleton(8) }; }
  const d = runDet, title = `${d.role}${d.task ? ` · ${d.task}` : ''}`;
  const sub = `<span class="mono">${esc(d.id)}</span> ${runPill(d)}${d.startedAt ? ` <span class="note">${esc(ago(d.startedAt))}</span>` : ''}`;
  if (d.state === 'stopped') return { title, sub, body: `<div class="card"><h2>This run never finished</h2><p>It left no result, and nothing in its folder has changed since ${esc(d.lastActivity ? new Date(d.lastActivity).toLocaleString() : 'it started')}, so its process was killed or crashed${d.step ? ` while on <b>${esc(d.step)}</b>` : ''}.</p>
      <p class="note">Nothing was merged. Run the task again if you still need it${d.task ? `: <span class="mono">sanchalak ${esc(d.role)} --plan ${esc(d.plan || 'docs/plan/<f>.md')} --task ${esc(d.task)}</span>` : ''}. Its folder is <span class="mono">.sanchalak/runs/${esc(d.id)}</span>.</p></div>
    ${(d.output || []).map((o) => `<div class="card"><h2>${esc(o.worker)}: last output</h2><pre class="cmd live-out" style="max-height:480px">${esc(o.text || '(nothing printed)')}</pre></div>`).join('')}` };
  if (d.state === 'running') return { title, sub, body: `<div class="card"><h2>Now</h2><p><b>${esc(d.step || 'working')}</b> · ${ticker(d.since || d.startedAt)}${d.limitMs ? ` <span class="note">of ${Math.round(d.limitMs / 60000)} min</span>` : ''}</p>
      <p class="note">This page follows the run. The checks, attempts, report and diff appear here when it finishes.</p></div>
    ${(d.output || []).map((o) => `<div class="card"><h2>${esc(o.worker)}: output so far <span class="note">(updated ${ticker(o.at)} ago)</span></h2>
      <pre class="cmd live-out" style="max-height:480px">${esc(o.text || '(nothing printed yet)')}</pre></div>`).join('')
      || `<p class="note">${/is working/.test(d.step || '') ? 'This worker prints nothing until it finishes (API providers answer in one reply), or hasn\'t printed anything yet.' : ''}</p>`}` };
  const det = (title, body, open = false) => body ? `<details class="card" ${open ? 'open' : ''}><summary><b>${esc(title)}</b></summary><pre class="cmd" style="max-height:480px">${esc(body)}</pre></details>` : '';
  const next = d.branch && !d.merged ? [`sanchalak diff ${d.branch}`, `git merge --no-ff ${d.branch}`, `sanchalak worktree rm ${d.worktreeId}`, `sanchalak worktree rm ${d.worktreeId} --force`] : [];
  const gates = d.gates || [], attempts = d.attempts || [], warnings = d.warnings || [], changed = d.changed || [];
  const attemptRow = (a) => {
    const isStopped = Boolean(a.handedOver) || a.reason === 'cancelled' || a.reason === 'stopped';
    const isWaiting = !a.ok && !a.skipped && /^waiting/.test(a.reason || '');
    const isFailed = !a.ok && !a.skipped && !isStopped && !isWaiting;
    const tlIcon = a.ok ? 'check' : isStopped ? 'refresh' : 'warn';
    const tlCls = a.ok ? 'is-ok' : isStopped ? 'is-stopped' : 'is-bad';
    const statusHtml = a.ok ? 'ok'
      : a.reason === 'cancelled' ? '<span class="pill" title="Another attempt passed first, so this one was stopped">stopped</span><div class="note">another attempt won</div>'
      : isStopped ? `${esc(a.handedOver ? 'handed over' : 'stopped')}${a.reason && a.reason !== 'stopped' ? ` · ${esc(a.reason)}` : ''}`
      : `${esc(a.skipped ? 'skipped' : isWaiting ? 'waiting' : 'failed')}${a.reason ? ` · ${esc(a.reason)}` : ''}`;
    const tok = a.tokens ? ` · ${(Number(a.tokens.input) || 0).toLocaleString()} / ${(Number(a.tokens.output) || 0).toLocaleString()} tok` : '';
    return `<li class="runs-tl-item">
      <span class="runs-tl-icon ${tlCls}">${icon(tlIcon)}</span>
      <div class="runs-tl-main">
        <div class="runs-tl-row">
          <span class="mono runs-tl-worker">${esc(a.provider)}</span>
          <span class="note runs-tl-meta">${a.model ? `<span class="mono">${esc(a.model)}</span> · ` : ''}${statusHtml}${tok}</span>
          <span class="note mono runs-tl-time">${a.seconds != null ? `${esc(a.seconds)}s` : ''}</span>
        </div>
        ${isFailed && a.next ? `<div class="note runs-tl-next">${esc(a.next)}</div>` : ''}
      </div>
    </li>`;
  };
  const vg = gates.find((g) => g.id === 'verify');
  const recheckBtn = d.canRecheck ? `<button class="btn small" id="run-recheck" ${recheckBusy ? 'disabled' : ''} title="Check out this run's commit again and run its verify command (sanchalak runs recheck ${esc(d.id)})">${recheckBusy ? 'Running verify…' : '↻ Run verify again'}</button>` : '';
  return { title, sub, body: `<p class="note">${d.plan ? `plan <span class="mono">${esc(d.plan)}</span> · ` : ''}${d.validated ? '<span class="pill ok">validated: every required check passed</span>' : '<span class="pill bad">not validated</span>'}</p>
    <div class="card"><h2>Timeline</h2>${attempts.length ? `<ul class="runs-timeline">${attempts.map(attemptRow).join('')}</ul>` : '<p class="note">No attempts recorded.</p>'}
      ${warnings.length ? `<ul class="runs-warnings">${warnings.map((w) => `<li class="note">⚠ ${esc(w)}</li>`).join('')}</ul>` : ''}</div>
    ${changed.length ? `<div class="card"><h2>Changes</h2><div class="mono runs-changes">${changed.map((f) => `<div>${esc(f)}</div>`).join('')}</div></div>` : ''}
    ${vg || recheckBtn ? `<div class="card runs-verify"><div class="row"><h2 style="margin:0">Verify</h2><span class="spacer"></span>${recheckBtn}</div>
      ${vg ? `<div class="runs-verify-row"><span class="pill ${GATE_PILL[vg.status] ?? ''}">${esc(vg.status)}</span><span class="runs-verify-ev">${esc(vg.evidence || '')}${vg.seconds != null ? ` <span class="note">(${esc(vg.seconds)}s)</span>` : ''}</span></div>
      ${vg.log && d.logs?.[vg.id] ? `<details class="runs-log"><summary class="note">log: <span class="mono">${esc(vg.log)}</span></summary><pre class="cmd">${esc(d.logs[vg.id])}</pre></details>` : ''}` : ''}</div>` : ''}
    <details class="card runs-checks"><summary><b>All checks (${gates.length})</b></summary>
      <p class="note" style="margin-top:8px">A run counts as done only when every required check passes (or was waived on purpose). Info rows don't decide it.</p>
      <table class="runs-checks-table"><tr><th>Check</th><th>Result</th><th>Evidence</th></tr>${gates.map((g) => `<tr><td>${esc(g.label)}${g.required ? '' : ' <span class="note">(info)</span>'}</td>
        <td><span class="pill ${GATE_PILL[g.status] ?? ''}">${esc(g.status)}</span></td>
        <td class="runs-check-ev">${esc(g.evidence || '')}${g.seconds != null ? ` <span class="note">(${esc(g.seconds)}s)</span>` : ''}${g.log && d.logs?.[g.id] ? `<details><summary class="note">log: <span class="mono">${esc(g.log)}</span></summary><pre class="cmd">${esc(d.logs[g.id])}</pre></details>` : ''}</td></tr>`).join('')}</table></details>
    ${d.waiting && !d.waiting.importedAs ? `<div class="card"><h2>Waiting for your answer</h2><p class="note">Paste this prompt (${esc(d.waiting.chars)} characters) into any web chat (DeepSeek, Kimi, Qwen, Gemini, ChatGPT…), then paste its whole answer below. sanchalak applies and checks it like any worker's; it never opens the chat itself.</p>
      <div class="row"><button class="btn small" id="mw-copy">${icon('copy')} Copy prompt</button><span class="note mono">${esc(d.waiting.prompt)}</span></div>
      <textarea id="mw-answer" rows="10" style="width:100%;margin-top:8px;font-family:var(--mono);font-size:12.5px" placeholder="Paste the chat's answer here"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="mw-import">Import the answer</button><span class="note">Same as <span class="mono">sanchalak import ${esc(d.id)} answer.md</span></span></div></div>` : d.waiting?.importedAs ? `<div class="card"><h2>Answered</h2><p class="note">Your answer was imported as <a href="#" data-run="${esc(d.waiting.importedAs)}">run ${esc(d.waiting.importedAs)}</a>.</p></div>` : ''}
    ${d.merged ? `<div class="card"><h2>Merged</h2><p class="note">Merged into <span class="mono">${esc(d.mergedInto || 'the current branch')}</span>: nothing left to merge or remove.</p></div>` : ''}
    ${next.length ? `<details class="card"><summary><b>Next commands</b></summary><p class="note" style="margin-top:8px">Review the diff, then merge it, or discard the branch. Run these in the project.</p>${cmd(next[0])}${cmd(next[1])}${cmd(next[2])}<p class="note">Discard instead:</p>${cmd(next[3])}</details>` : ''}
    ${det('Report', d.report)}${det('Diff', d.diff)}` };
}

// filters live here, so the 2-5 s refresh keeps them (render keeps the caret)
const runsFilter = { state: 'all', role: '', worker: '', plan: '', q: '' };
const RUN_STATES = { review: (r) => (r.state === 'done' && !r.merged) || ['partial', 'verify-failed', 'out-of-scope', 'unverified', 'waiting'].includes(r.state), running: (r) => r.state === 'running', done: (r) => r.state === 'done', failed: (r) => ['failed', 'verify-failed', 'stopped'].includes(r.state) };
const RUN_FILTERS_KEY = 'sanchalak-run-filters';
const RUN_FILTER_KEYS = ['state', 'role', 'worker', 'plan', 'q'];
const RUN_FILTER_LIMIT = 20;
const RUN_BUILTIN_FILTERS = [
  { name: 'Needs review', filter: { state: 'review', role: '', worker: '', plan: '', q: '' } },
  { name: 'Failed this week', note: 'state: failed · no date filter', filter: { state: 'failed', role: '', worker: '', plan: '', q: '' } },
];
let runsSavedOpen = false, runsSavePromptOpen = false, runsSaveName = '', runsSavedFocus = null;
function normalizeRunFilter(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = { state: 'all', role: '', worker: '', plan: '', q: '' };
  for (const k of RUN_FILTER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(src, k) || typeof src[k] !== 'string') continue;
    if (k === 'state') out.state = src.state === 'all' || Object.prototype.hasOwnProperty.call(RUN_STATES, src.state) ? src.state : 'all';
    else out[k] = src[k];
  }
  return out;
}
function loadSavedRunFilters() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(RUN_FILTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      if (typeof item.name !== 'string') continue;
      const name = item.name.trim();
      if (!name) continue;
      if (!item.filter || typeof item.filter !== 'object' || Array.isArray(item.filter)) continue;
      out.push({ name, filter: normalizeRunFilter(item.filter) });
      if (out.length >= RUN_FILTER_LIMIT) break;
    }
    return out;
  } catch {
    return [];
  }
}
function writeSavedRunFilters(list) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(RUN_FILTERS_KEY, JSON.stringify(list.slice(0, RUN_FILTER_LIMIT)));
  } catch {}
}
function saveRunFilter(name, filter = runsFilter) {
  const clean = String(name ?? '').trim();
  if (!clean) return false;
  const entry = { name: clean, filter: normalizeRunFilter(filter) };
  const list = loadSavedRunFilters();
  const idx = list.findIndex((x) => x.name === clean);
  const next = idx >= 0 ? list.map((x, i) => (i === idx ? entry : x)) : [...list, entry].slice(-RUN_FILTER_LIMIT);
  writeSavedRunFilters(next);
  return true;
}
function applyRunFilter(filter) {
  Object.assign(runsFilter, normalizeRunFilter(filter));
}
function removeRunFilter(name) {
  const next = loadSavedRunFilters().filter((x) => x.name !== name);
  writeSavedRunFilters(next);
  return next;
}
function runsSavedMenuHtml() {
  const saved = runsSavedOpen ? loadSavedRunFilters() : [];
  const builtinItem = (b, i) => `<div class="runs-saved-row" role="none"><button type="button" class="runs-saved-item" role="menuitem" data-runs-builtin="${i}"><span class="runs-saved-name">${esc(b.name)}</span>${b.note ? `<span class="note runs-saved-note">${esc(b.note)}</span>` : ''}</button></div>`;
  const savedItem = (x) => `<div class="runs-saved-row" role="none"><button type="button" class="runs-saved-item" role="menuitem" data-runs-apply="${esc(x.name)}"><span class="runs-saved-name">${esc(x.name)}</span></button><button type="button" class="btn icon small ghost runs-saved-rm" data-runs-rm-filter="${esc(x.name)}" aria-label="Remove ${esc(x.name)}" title="Remove ${esc(x.name)}">${icon('x')}</button></div>`;
  const saveRow = runsSavePromptOpen
    ? `<form class="runs-saved-form" id="runs-save-form"><input type="text" id="runs-save-name" class="runs-saved-input" value="${esc(runsSaveName)}" placeholder="Filter name…" aria-label="Filter name" maxlength="80"><button type="submit" class="btn small primary" id="runs-save-submit">Save</button></form>`
    : `<div class="runs-saved-row" role="none"><button type="button" class="runs-saved-item runs-saved-add" id="runs-save-open" role="menuitem">${icon('plus')}<span>Save current filters…</span></button></div>`;
  const menu = runsSavedOpen
    ? `<div class="runs-saved-menu" id="runs-saved-menu" role="menu" aria-label="Saved filters">${RUN_BUILTIN_FILTERS.map(builtinItem).join('')}${saved.length ? `<div class="runs-saved-sep" role="separator"></div>${saved.map(savedItem).join('')}` : ''}<div class="runs-saved-sep" role="separator"></div>${saveRow}</div>`
    : '';
  return `<div class="runs-saved-wrap"><button type="button" class="btn small" id="runs-saved-btn" aria-haspopup="menu" aria-expanded="${runsSavedOpen ? 'true' : 'false'}" aria-controls="runs-saved-menu">${icon('bookmark')}<span>Saved filters</span></button>${menu}</div>`;
}
const runSecs = (s) => (s == null ? '–' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
function runsShownList(runs) {
  const f = runsFilter, q = f.q.trim().toLowerCase();
  return runs.filter((r) => (f.state === 'all' || RUN_STATES[f.state](r)) && (!f.role || r.role === f.role) && (!f.worker || r.winner === f.worker)
    && (!f.plan || r.plan === f.plan) && (!q || String(r.id).toLowerCase().includes(q) || String(r.task || '').toLowerCase().includes(q)));
}
Object.assign(views, {
  runs() {
    if (!runsData) { loadRuns(); return `<div class="head"><h1>Runs</h1></div>${dsSkeleton(8)}`; }
    const { runs, usage, budget, controller } = runsData;
    const ctrlTok = controller?.tokens ? (controller.tokens.input || 0) + (controller.tokens.output || 0) + (controller.tokens.cacheRead || 0) + (controller.tokens.cacheWrite || 0) : 0;
    const money = (n) => (n == null ? '–' : n ? `$${n.toFixed(n < 0.01 ? 4 : 2)}` : '$0');
    const failed = runs.filter((r) => r.verify === 'FAIL' && r.branch).length; // only runs kept as a commit can be checked again
    const opts = (key, label, vals) => `<select class="runs-select" data-runs-filter="${key}" aria-label="${label}"><option value="">${label}: all</option>${[...new Set(vals.filter(Boolean))].sort().map((v) => `<option value="${esc(v)}" ${runsFilter[key] === v ? 'selected' : ''}>${esc(key === 'plan' ? baseName(v) : v)}</option>`).join('')}</select>`;
    const shown = runsShownList(runs);
    const table = dsTable({
      cols: [{ key: 'task', label: 'Task' }, { key: 'role', label: 'Role', width: '90px' }, { key: 'worker', label: 'Worker', width: '140px', mono: true }, { key: 'result', label: 'Result', width: '130px' },
        { key: 'dur', label: 'Duration', width: '96px', mono: true }, { key: 'cost', label: 'Cost', width: '76px', mono: true }, { key: 'plan', label: 'Plan', width: '130px', mono: true }, { key: 'when', label: 'When', width: '112px', align: 'right' }],
      rows: shown.map((r) => ({
        _cls: r.id === runOpen ? 'is-selected' : '', _attrs: { 'data-run': r.id },
        task: `<a href="#" class="runs-task" data-run="${esc(r.id)}" title="${esc(r.id)}">${esc(r.task || r.role)}</a>${r.title ? `<div class="note runs-hint">${esc(r.title)}</div>` : ''}`,
        role: esc(r.role), worker: esc(r.winner || (r.state === 'running' ? '…' : '–')), result: runPill(r),
        dur: r.state === 'running' ? (r.since ? ticker(r.since) : '…') : runSecs(r.seconds), cost: money(r.cost), plan: r.plan ? esc(baseName(r.plan)) : '–',
        when: r.startedAt ? esc(ago(r.startedAt)) : '–',
      })),
      empty: runs.length ? 'No runs match these filters.' : dsEmpty({ icon: 'runs', title: 'No runs yet', text: 'They appear here when your controller hands out work, or when you start one from the Playground.', action: { label: 'Open the Playground', attrs: { 'data-goto': 'playground' } } }),
    });
    return `<div class="head runs-head"><h1>Runs</h1><span class="ds-chip">${runs.length} total</span><span class="spacer"></span>${runsSavedMenuHtml()}${failed || recheckBusy ? `<button class="btn small" id="runs-recheck" ${recheckBusy ? 'disabled' : ''} title="For each run whose verify failed: check out the code it made and run its verify again (sanchalak runs recheck)">${recheckBusy ? 'Running verify…' : `↻ Check ${failed} failed again`}</button>` : ''}</div>
    <div class="runs-filters">${dsSegmented('runs-state', [['all', 'All'], ['review', 'Needs review'], ['running', 'Running'], ['done', 'Done'], ['failed', 'Failed']], runsFilter.state)}
      ${opts('role', 'Role', runs.map((r) => r.role))}${opts('worker', 'Worker', runs.map((r) => r.winner))}${opts('plan', 'Plan', runs.map((r) => r.plan))}
      <input type="search" id="runs-q" class="runs-q" placeholder="Filter by id or task…" aria-label="Filter runs by id or task" value="${esc(runsFilter.q)}"></div>
    <div class="runs-table${runOpen ? ' runs-narrow' : ''}">${table}</div>
    <details class="card runs-usage"><summary><b>Usage and cost</b> <span class="note">last ${usage.days} days, all projects</span></summary>
    <div class="grid">
      <div class="card stat"><div class="l">Runs (last ${usage.days} days, all projects)</div><div class="n">${usage.rows.reduce((t, r) => t + r.runs, 0)}</div></div>
      <div class="card stat"><div class="l" title="Estimated from characters (about 4 per token) kept out of each model's context. Not measured Claude usage.">Context kept out (estimate)</div><div class="n">${usage.savings?.total ? `~${usage.savings.total.toLocaleString()}` : '<span class="note" style="font-size:16px">none yet</span>'}</div><div class="note">${usage.savings?.total ? `controller ~${usage.savings.controller.toLocaleString()} · workers ~${usage.savings.workers.toLocaleString()}${usage.savings.freeRuns ? ` · ${usage.savings.freeRuns} task${usage.savings.freeRuns === 1 ? '' : 's'} moved to free models` : ''}` : 'compact diffs, trimmed reports and free-model picks'}</div></div>
      <div class="card stat"><div class="l">Known API cost today</div><div class="n">${money(usage.today)}</div><div class="note">${budget ? `daily budget ${money(budget)}` : 'no daily budget (Settings)'}</div></div>
      ${controller?.turns ? `<div class="card stat"><div class="l">Controller (Claude, ${usage.days}d)</div><div class="n">${ctrlTok.toLocaleString()}</div><div class="note">${controller.turns} turns · cache read ${(controller.tokens.cacheRead || 0).toLocaleString()} · ${money(controller.cost)}</div></div>` : ''}
    </div>
    <div class="card"><h2>Usage by provider</h2><p class="note">Last ${usage.days} days, all projects. CLI agents run on your subscriptions, so they show runs and time; API providers also show tokens and, when a price is set, cost.</p>
      ${usage.rows.length ? `<table><tr><th>Provider</th><th>Runs</th><th>Succeeded</th><th>Tokens in / out</th><th>Cost</th><th>Time</th></tr>
      ${usage.rows.map((u) => `<tr><td>${esc(u.provider)}</td><td>${u.runs}</td><td>${u.ok}</td><td>${u.input || u.output ? `${u.input.toLocaleString()} / ${u.output.toLocaleString()}` : '–'}</td><td>${u.subscription ? '<span class="note">subscription</span>' : u.cost ? money(u.cost) : u.costKnown ? '$0' : '? (no price)'}</td><td>${Math.round(u.seconds / 60)} min</td></tr>`).join('')}</table>` : '<p class="note">Nothing recorded yet.</p>'}</div></details>`;
  },
});
// the open run shows in the drawer beside the table; a refresh updates its body without moving focus
function syncRunDrawer() {
  const open = $('#drawer-host #run-drawer');
  if (tab !== 'runs' || !runOpen) { if (open) closeDrawer(); return; }
  const parts = runDrawerParts();
  if (!open) { openDrawer(dsDrawer({ id: 'run-drawer', ...parts }), { onClose: () => { if (runOpen) openRun(null); } }); return; }
  open.querySelector('#run-drawer-title').textContent = parts.title;
  open.querySelector('.ds-drawer-sub').innerHTML = parts.sub;
  const body = open.querySelector('.ds-drawer-body');
  if (body.dataset.html !== parts.body) { body.innerHTML = parts.body; body.dataset.html = parts.body; }
}
function closeRunsSavedMenu({ focusBtn = false } = {}) {
  if (!runsSavedOpen) return;
  runsSavedOpen = false;
  runsSavePromptOpen = false;
  runsSaveName = '';
  runsSavedFocus = focusBtn ? 'btn' : null;
  if (typeof tab === 'undefined' || tab === 'runs') render();
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', (e) => {
    if (!runsSavedOpen || e.target?.closest?.('.runs-saved-wrap')) return;
    closeRunsSavedMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !runsSavedOpen) return;
    if (typeof tab !== 'undefined' && tab !== 'runs') return;
    e.preventDefault?.();
    e.stopImmediatePropagation?.();
    closeRunsSavedMenu({ focusBtn: true });
  });
}
function bindRuns() {
  syncRunDrawer();
  document.querySelectorAll('[data-run]').forEach((a) => a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openRun(a.dataset.run); });
  document.querySelectorAll('[data-seg="runs-state"]').forEach((b) => b.onclick = () => { runsFilter.state = b.dataset.value; render(); });
  document.querySelectorAll('[data-runs-filter]').forEach((sel) => sel.onchange = () => { runsFilter[sel.dataset.runsFilter] = sel.value; render(); });
  const q = $('#runs-q');
  if (q) {
    q.oninput = () => { runsFilter.q = q.value; render(); };
  }
  const savedBtn = $('#runs-saved-btn');
  if (savedBtn) {
    savedBtn.onclick = (e) => {
      e?.stopPropagation?.();
      runsSavedOpen = !runsSavedOpen;
      runsSavePromptOpen = false;
      runsSaveName = '';
      runsSavedFocus = runsSavedOpen ? 'first' : 'btn';
      render();
    };
    savedBtn.onkeydown = (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault?.();
        if (!runsSavedOpen) {
          runsSavedOpen = true;
          runsSavePromptOpen = false;
          runsSaveName = '';
          runsSavedFocus = e.key === 'ArrowUp' ? 'last' : 'first';
          render();
        } else {
          const items = [...document.querySelectorAll('#runs-saved-menu [role="menuitem"]')];
          (e.key === 'ArrowUp' ? items.at(-1) : items[0])?.focus?.();
        }
      } else if (e.key === 'Escape' && runsSavedOpen) {
        e.preventDefault?.();
        e.stopPropagation?.();
        closeRunsSavedMenu({ focusBtn: true });
      }
    };
  }
  document.querySelectorAll('[data-runs-builtin]').forEach((b) => b.onclick = () => {
    const entry = RUN_BUILTIN_FILTERS[Number(b.dataset.runsBuiltin)];
    if (!entry) return;
    applyRunFilter(entry.filter);
    closeRunsSavedMenu({ focusBtn: true });
  });
  document.querySelectorAll('[data-runs-apply]').forEach((b) => b.onclick = () => {
    const entry = loadSavedRunFilters().find((x) => x.name === b.dataset.runsApply);
    if (!entry) return;
    applyRunFilter(entry.filter);
    closeRunsSavedMenu({ focusBtn: true });
  });
  document.querySelectorAll('[data-runs-rm-filter]').forEach((b) => b.onclick = (e) => {
    e?.stopPropagation?.();
    removeRunFilter(b.dataset.runsRmFilter);
    runsSavedFocus = 'first';
    render();
  });
  const saveOpen = $('#runs-save-open');
  if (saveOpen) saveOpen.onclick = (e) => {
    e?.stopPropagation?.();
    runsSavePromptOpen = true;
    runsSaveName = '';
    runsSavedFocus = 'input';
    render();
  };
  const saveInput = $('#runs-save-name');
  const saveForm = $('#runs-save-form');
  const saveSubmit = $('#runs-save-submit');
  const submitSave = () => {
    const val = (saveInput?.value ?? runsSaveName).trim();
    if (!val) {
      if (typeof toast === 'function') toast('Enter a filter name');
      saveInput?.focus?.();
      return;
    }
    saveRunFilter(val, runsFilter);
    runsSavePromptOpen = false;
    runsSaveName = '';
    runsSavedFocus = 'first';
    if (typeof toast === 'function') toast(`Saved "${val}"`);
    render();
  };
  if (saveInput) {
    saveInput.oninput = () => { runsSaveName = saveInput.value; };
    saveInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault?.(); submitSave(); } };
  }
  if (saveForm) saveForm.onsubmit = (e) => { e?.preventDefault?.(); submitSave(); };
  if (saveSubmit) saveSubmit.onclick = (e) => { e?.preventDefault?.(); submitSave(); };
  const savedMenu = $('#runs-saved-menu');
  if (savedMenu) {
    savedMenu.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault?.();
        e.stopPropagation?.();
        closeRunsSavedMenu({ focusBtn: true });
        return;
      }
      if (saveInput && e.target === saveInput) return;
      const items = [...document.querySelectorAll('#runs-saved-menu [role="menuitem"]')];
      if (!items.length) return;
      const idx = items.indexOf(e.target);
      if (e.key === 'ArrowDown') { e.preventDefault?.(); items[(idx + 1 + items.length) % items.length]?.focus?.(); }
      else if (e.key === 'ArrowUp') { e.preventDefault?.(); items[(idx - 1 + items.length) % items.length]?.focus?.(); }
      else if (e.key === 'Home') { e.preventDefault?.(); items[0]?.focus?.(); }
      else if (e.key === 'End') { e.preventDefault?.(); items.at(-1)?.focus?.(); }
      else if (e.key === 'ArrowRight') {
        const rm = e.target?.closest?.('.runs-saved-row')?.querySelector?.('.runs-saved-rm');
        if (rm) { e.preventDefault?.(); rm.focus?.(); }
      } else if (e.key === 'ArrowLeft') {
        const item = e.target?.closest?.('.runs-saved-row')?.querySelector?.('[role="menuitem"]');
        if (item && e.target !== item) { e.preventDefault?.(); item.focus?.(); }
      }
    };
  }
  if (runsSavedFocus === 'btn') { runsSavedFocus = null; savedBtn?.focus?.(); }
  else if (runsSavedFocus === 'input') { runsSavedFocus = null; saveInput?.focus?.(); }
  else if (runsSavedFocus === 'first') { runsSavedFocus = null; document.querySelectorAll('#runs-saved-menu [role="menuitem"]')[0]?.focus?.(); }
  else if (runsSavedFocus === 'last') { runsSavedFocus = null; [...document.querySelectorAll('#runs-saved-menu [role="menuitem"]')].at(-1)?.focus?.(); }
  const rr = $('#runs-recheck'); if (rr) rr.onclick = () => recheck();
  const r1 = $('#run-recheck'); if (r1) r1.onclick = () => recheck([runDet.id]);
  const mc = $('#mw-copy'); if (mc) mc.onclick = () => navigator.clipboard?.writeText(runDet?.waiting?.promptText || '').then(() => toast('Prompt copied: paste it into the web chat'), () => toast('Copy failed: open the prompt file'));
  const mi = $('#mw-import'); if (mi) mi.onclick = async () => {
    const text = $('#mw-answer').value.trim();
    if (!text) { toast('Paste the answer first'); return; }
    mi.disabled = true; mi.textContent = 'Checking the answer…';
    try { const r = await api('POST', '/api/import', { run: runDet.id, text }); toast(`Imported as run ${r.run}: ${r.outcome || 'done'}`); openRun(r.run); } catch (e) { toast(e.message); mi.disabled = false; mi.textContent = 'Import the answer'; }
  };
}
