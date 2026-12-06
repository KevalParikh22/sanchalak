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
  const det = (title, body, open = false) => body ? `<details class="card" ${open ? 'open' : ''}><summary><b>${title}</b></summary><pre class="cmd" style="max-height:480px">${esc(body)}</pre></details>` : '';
  const next = d.branch && !d.merged ? [`sanchalak diff ${d.branch}`, `git merge --no-ff ${d.branch}`, `sanchalak worktree rm ${d.worktreeId}`, `sanchalak worktree rm ${d.worktreeId} --force`] : [];
  return { title, sub, body: `<p class="note">${d.plan ? `plan <span class="mono">${esc(d.plan)}</span> · ` : ''}${d.validated ? '<span class="pill ok">validated: every required check passed</span>' : '<span class="pill bad">not validated</span>'}</p>
    <div class="card"><div class="row"><h2 style="margin:0">Checks</h2><span class="spacer"></span>${d.canRecheck ? `<button class="btn small" id="run-recheck" ${recheckBusy ? 'disabled' : ''} title="Check out this run's commit again and run its verify command (sanchalak runs recheck ${esc(d.id)})">${recheckBusy ? 'Running verify…' : '↻ Run verify again'}</button>` : ''}</div>
      <p class="note">A run counts as done only when every required check passes (or was waived on purpose). Info rows don't decide it.</p>
      <table><tr><th>Check</th><th>Result</th><th>Evidence</th></tr>${d.gates.map((g) => `<tr><td>${esc(g.label)}${g.required ? '' : ' <span class="note">(info)</span>'}</td>
        <td><span class="pill ${GATE_PILL[g.status] ?? ''}">${esc(g.status)}</span></td>
        <td>${esc(g.evidence || '')}${g.seconds != null ? ` <span class="note">(${g.seconds}s)</span>` : ''}${g.log && d.logs[g.id] ? `<details><summary class="note">log: <span class="mono">${esc(g.log)}</span></summary><pre class="cmd">${esc(d.logs[g.id])}</pre></details>` : ''}</td></tr>`).join('')}</table></div>
    <div class="card"><h2>Attempts</h2><table><tr><th>Worker</th><th>Result</th><th>Time</th><th>Tokens in / out</th><th>What to do</th></tr>${d.attempts.map((a) => `<tr>
      <td><b>${esc(a.provider)}</b>${a.model ? `<div class="note mono">${esc(a.model)}</div>` : ''}</td>
      <td>${a.ok ? '<span class="pill ok">ok</span>' : a.reason === 'cancelled' ? '<span class="pill" title="Another attempt passed first, so this one was stopped">stopped</span><div class="note">another attempt won</div>' :`<span class="pill ${a.skipped ? '' : /^waiting/.test(a.reason) ? 'warn' : 'bad'}">${esc(a.skipped ? 'skipped' : /^waiting/.test(a.reason) ? 'waiting' : 'failed')}</span><div class="note">${esc(a.reason)}</div>`}</td>
      <td>${a.seconds != null ? `${a.seconds}s` : ''}</td><td>${a.tokens ? `${(a.tokens.input || 0).toLocaleString()} / ${(a.tokens.output || 0).toLocaleString()}` : '–'}</td>
      <td class="note">${esc(a.next || '')}</td></tr>`).join('')}</table>
      ${d.warnings.length ? d.warnings.map((w) => `<div class="note">⚠ ${esc(w)}</div>`).join('') : ''}</div>
    ${d.waiting && !d.waiting.importedAs ? `<div class="card"><h2>Waiting for your answer</h2><p class="note">Paste this prompt (${d.waiting.chars} characters) into any web chat (DeepSeek, Kimi, Qwen, Gemini, ChatGPT…), then paste its whole answer below. sanchalak applies and checks it like any worker's; it never opens the chat itself.</p>
      <div class="row"><button class="btn small" id="mw-copy">${icon('copy')} Copy prompt</button><span class="note mono">${esc(d.waiting.prompt)}</span></div>
      <textarea id="mw-answer" rows="10" style="width:100%;margin-top:8px;font-family:var(--mono);font-size:12.5px" placeholder="Paste the chat's answer here"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="mw-import">Import the answer</button><span class="note">Same as <span class="mono">sanchalak import ${esc(d.id)} answer.md</span></span></div></div>` : d.waiting?.importedAs ? `<div class="card"><h2>Answered</h2><p class="note">Your answer was imported as <a href="#" data-run="${esc(d.waiting.importedAs)}">run ${esc(d.waiting.importedAs)}</a>.</p></div>` : ''}
    ${d.merged ? `<div class="card"><h2>Merged</h2><p class="note">Merged into <span class="mono">${esc(d.mergedInto || 'the current branch')}</span>: nothing left to merge or remove.</p></div>` : ''}
    ${next.length ? `<div class="card"><h2>Next</h2><p class="note">Review the diff, then merge it, or discard the branch. Run these in the project.</p>${cmd(next[0])}${cmd(next[1])}${cmd(next[2])}<p class="note">Discard instead:</p>${cmd(next[3])}</div>` : ''}
    ${d.changed.length ? `<div class="card"><h2>Files changed</h2><div class="mono">${d.changed.map(esc).join('<br>')}</div></div>` : ''}
    ${det('Report', d.report, true)}${det('Diff', d.diff)}` };
}

// filters live here, so the 2-5 s refresh keeps them (render keeps the caret)
const runsFilter = { state: 'all', role: '', worker: '', plan: '', q: '' };
const RUN_STATES = { review: (r) => (r.state === 'done' && !r.merged) || ['partial', 'verify-failed', 'out-of-scope', 'unverified', 'waiting'].includes(r.state), running: (r) => r.state === 'running', done: (r) => r.state === 'done', failed: (r) => ['failed', 'verify-failed', 'stopped'].includes(r.state) };
const runSecs = (s) => (s == null ? '–' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
function runsShownList(runs) {
  const f = runsFilter, q = f.q.trim().toLowerCase();
  return runs.filter((r) => (f.state === 'all' || RUN_STATES[f.state](r)) && (!f.role || r.role === f.role) && (!f.worker || r.winner === f.worker)
    && (!f.plan || r.plan === f.plan) && (!q || String(r.id).toLowerCase().includes(q) || String(r.task || '').toLowerCase().includes(q)));
}
Object.assign(views, {
  runs() {
    if (!runsData) { loadRuns(); return `<div class="head"><h1>Runs</h1></div>${dsSkeleton(8)}`; }
    const { runs, usage, budget } = runsData;
    const money = (n) => (n == null ? '–' : n ? `$${n.toFixed(n < 0.01 ? 4 : 2)}` : '$0');
    const failed = runs.filter((r) => r.verify === 'FAIL' && r.branch).length; // only runs kept as a commit can be checked again
    const opts = (key, label, vals) => `<select class="runs-select" data-runs-filter="${key}" aria-label="${label}"><option value="">${label}: all</option>${[...new Set(vals.filter(Boolean))].sort().map((v) => `<option value="${esc(v)}" ${runsFilter[key] === v ? 'selected' : ''}>${esc(key === 'plan' ? baseName(v) : v)}</option>`).join('')}</select>`;
    const shown = runsShownList(runs);
    const table = dsTable({
      cols: [{ key: 'task', label: 'Task' }, { key: 'role', label: 'Role', width: '90px' }, { key: 'worker', label: 'Worker', width: '140px', mono: true }, { key: 'result', label: 'Result', width: '130px' },
        { key: 'dur', label: 'Duration', width: '96px', mono: true }, { key: 'cost', label: 'Cost', width: '76px', mono: true }, { key: 'plan', label: 'Plan', width: '130px', mono: true }, { key: 'when', label: 'When', width: '112px', align: 'right' }],
      rows: shown.map((r) => ({
        _cls: r.id === runOpen ? 'is-selected' : '', _attrs: { 'data-run': r.id },
        task: `<a href="#" class="runs-task" data-run="${esc(r.id)}" title="${esc(r.id)}">${esc(r.task || r.role)}</a>${r.warnings?.length || r.fixes?.length ? `<div class="note runs-hint">${esc((r.warnings || [])[0] || `Fix: ${r.fixes[0]}`)}</div>` : ''}`,
        role: esc(r.role), worker: esc(r.winner || (r.state === 'running' ? '…' : '–')), result: runPill(r),
        dur: r.state === 'running' ? (r.since ? ticker(r.since) : '…') : runSecs(r.seconds), cost: money(r.cost), plan: r.plan ? esc(baseName(r.plan)) : '–',
        when: r.startedAt ? esc(ago(r.startedAt)) : '–',
      })),
      empty: runs.length ? 'No runs match these filters.' : dsEmpty({ icon: 'runs', title: 'No runs yet', text: 'They appear here when your controller hands out work, or when you start one from the Playground.', action: { label: 'Open the Playground', attrs: { 'data-goto': 'playground' } } }),
    });
    return `<div class="head runs-head"><h1>Runs</h1><span class="ds-chip">${runs.length} total</span><span class="spacer"></span>${failed || recheckBusy ? `<button class="btn small" id="runs-recheck" ${recheckBusy ? 'disabled' : ''} title="For each run whose verify failed: check out the code it made and run its verify again (sanchalak runs recheck)">${recheckBusy ? 'Running verify…' : `↻ Check ${failed} failed again`}</button>` : ''}</div>
    <div class="runs-filters">${dsSegmented('runs-state', [['all', 'All'], ['review', 'Needs review'], ['running', 'Running'], ['done', 'Done'], ['failed', 'Failed']], runsFilter.state)}
      ${opts('role', 'Role', runs.map((r) => r.role))}${opts('worker', 'Worker', runs.map((r) => r.winner))}${opts('plan', 'Plan', runs.map((r) => r.plan))}
      <input type="search" id="runs-q" class="runs-q" placeholder="Filter by id or task…" aria-label="Filter runs by id or task" value="${esc(runsFilter.q)}"></div>
    <div class="runs-table${runOpen ? ' runs-narrow' : ''}">${table}</div>
    <details class="card runs-usage"><summary><b>Usage and cost</b> <span class="note">last ${usage.days} days, all projects</span></summary>
    <div class="grid">
      <div class="card stat"><div class="l">Runs (last ${usage.days} days, all projects)</div><div class="n">${usage.rows.reduce((t, r) => t + r.runs, 0)}</div></div>
      <div class="card stat"><div class="l" title="Estimated from characters (about 4 per token) kept out of each model's context. Not measured Claude usage.">Context kept out (estimate)</div><div class="n">${usage.savings?.total ? `~${usage.savings.total.toLocaleString()}` : '<span class="note" style="font-size:16px">none yet</span>'}</div><div class="note">${usage.savings?.total ? `controller ~${usage.savings.controller.toLocaleString()} · workers ~${usage.savings.workers.toLocaleString()}${usage.savings.freeRuns ? ` · ${usage.savings.freeRuns} task${usage.savings.freeRuns === 1 ? '' : 's'} moved to free models` : ''}` : 'compact diffs, trimmed reports and free-model picks'}</div></div>
      <div class="card stat"><div class="l">Known API cost today</div><div class="n">${money(usage.today)}</div><div class="note">${budget ? `daily budget ${money(budget)}` : 'no daily budget (Settings)'}</div></div>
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
function bindRuns() {
  syncRunDrawer();
  document.querySelectorAll('[data-run]').forEach((a) => a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openRun(a.dataset.run); });
  document.querySelectorAll('[data-seg="runs-state"]').forEach((b) => b.onclick = () => { runsFilter.state = b.dataset.value; render(); });
  document.querySelectorAll('[data-runs-filter]').forEach((sel) => sel.onchange = () => { runsFilter[sel.dataset.runsFilter] = sel.value; render(); });
  const q = $('#runs-q');
  if (q) {
    q.oninput = () => { runsFilter.q = q.value; render(); };
  }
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
