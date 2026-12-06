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
function runPage() {
  const back = '<button class="btn small" id="run-back">← All runs</button>';
  if (!runDet) { fetchRun(runOpen); return `<div class="head">${back}<h1>Run</h1></div><div class="skel-grid" aria-busy="true"><div class="skel b"></div><div class="skel b"></div><div class="skel b"></div></div><div class="skel t" style="margin-top:16px"></div>`; }
  const d = runDet;
  if (d.state === 'stopped') return `<div class="head">${back}<h1>${esc(d.role)}${d.task ? ` · ${esc(d.task)}` : ''}</h1>
    <p class="sub"><span class="mono">${esc(d.id)}</span> · <span class="pill">stopped</span>${d.startedAt ? ` · started ${esc(new Date(d.startedAt).toLocaleString())}` : ''}</p></div>
    <div class="card"><h2>This run never finished</h2><p>It left no result, and nothing in its folder has changed since ${esc(d.lastActivity ? new Date(d.lastActivity).toLocaleString() : 'it started')}, so its process was killed or crashed${d.step ? ` while on <b>${esc(d.step)}</b>` : ''}.</p>
      <p class="note">Nothing was merged. Run the task again if you still need it${d.task ? `: <span class="mono">sanchalak ${esc(d.role)} --plan ${esc(d.plan || 'docs/plan/<f>.md')} --task ${esc(d.task)}</span>` : ''}. Its folder is <span class="mono">.sanchalak/runs/${esc(d.id)}</span>.</p></div>
    ${(d.output || []).map((o) => `<div class="card"><h2>${esc(o.worker)}: last output</h2><pre class="cmd live-out" style="max-height:480px">${esc(o.text || '(nothing printed)')}</pre></div>`).join('')}`;
  if (d.state === 'running') return `<div class="head">${back}<h1>${esc(d.role)}${d.task ? ` · ${esc(d.task)}` : ''}</h1>
    <p class="sub"><span class="mono">${esc(d.id)}</span> · <span class="pill warn">running</span>${d.startedAt ? ` · started ${esc(new Date(d.startedAt).toLocaleString())}` : ''}</p></div>
    <div class="card"><h2>Now</h2><p><b>${esc(d.step || 'working')}</b> · ${ticker(d.since || d.startedAt)}${d.limitMs ? ` <span class="note">of ${Math.round(d.limitMs / 60000)} min</span>` : ''}</p>
      <p class="note">This page follows the run. The checks, attempts, report and diff appear here when it finishes.</p></div>
    ${(d.output || []).map((o) => `<div class="card"><h2>${esc(o.worker)}: output so far <span class="note">(updated ${ticker(o.at)} ago)</span></h2>
      <pre class="cmd live-out" style="max-height:480px">${esc(o.text || '(nothing printed yet)')}</pre></div>`).join('')
      || `<p class="note">${/is working/.test(d.step || '') ? 'This worker prints nothing until it finishes (API providers answer in one reply), or hasn\'t printed anything yet.' : ''}</p>`}`;
  const det = (title, body, open = false) => body ? `<details class="card" ${open ? 'open' : ''}><summary><b>${title}</b></summary><pre class="cmd" style="max-height:480px">${esc(body)}</pre></details>` : '';
  const next = d.branch && !d.merged ? [`sanchalak diff ${d.branch}`, `git merge --no-ff ${d.branch}`, `sanchalak worktree rm ${d.worktreeId}`, `sanchalak worktree rm ${d.worktreeId} --force`] : [];
  return `<div class="head">${back}<h1>${esc(d.role)}${d.task ? ` · ${esc(d.task)}` : ''}</h1>
    <p class="sub"><span class="mono">${esc(d.id)}</span>${d.plan ? ` · plan <span class="mono">${esc(d.plan)}</span>` : ''} · ${d.validated ? '<span class="pill ok">validated: every required check passed</span>' : '<span class="pill bad">not validated</span>'} · result <b>${esc(d.state)}</b></p></div>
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
    ${det('Report', d.report, true)}${det('Diff', d.diff)}`;
}

Object.assign(views, {
  runs() {
    if (runOpen) return runPage();
    if (!runsData) { loadRuns(); return '<div class="head"><h1>Runs</h1></div><div class="skel-grid" aria-busy="true"><div class="skel b"></div><div class="skel b"></div><div class="skel b"></div></div><div class="skel t" style="margin-top:16px"></div>'; }
    const { runs, usage, budget } = runsData;
    const money = (n) => (n == null ? '–' : n ? `$${n.toFixed(n < 0.01 ? 4 : 2)}` : '$0');
    const verify = (v, again) => !v ? '–' : `<span class="pill ${v === 'PASS' ? 'ok' : v === 'FAIL' ? 'bad' : ''}" ${again ? `title="${esc(`Run again ${new Date(again).toLocaleString()}`)}"` : ''}>${esc(v)}${again ? ' ↻' : ''}</span>`;
    const failed = runs.filter((r) => r.verify === 'FAIL' && r.branch).length; // only runs kept as a commit can be checked again
    return `<div class="head"><h1>Runs</h1><p class="sub">Work handed out in this project, newest first, refreshed every few seconds (<span class="mono">sanchalak runs</span> in the terminal).</p></div>
    <div class="grid">
      <div class="card stat"><div class="l">Runs (last ${usage.days} days, all projects)</div><div class="n">${usage.rows.reduce((t, r) => t + r.runs, 0)}</div></div>
      <div class="card stat"><div class="l" title="Estimated from characters (about 4 per token) kept out of each model's context. Not measured Claude usage.">Context kept out (estimate)</div><div class="n">${usage.savings?.total ? `~${usage.savings.total.toLocaleString()}` : '<span class="note" style="font-size:16px">none yet</span>'}</div><div class="note">${usage.savings?.total ? `controller ~${usage.savings.controller.toLocaleString()} · workers ~${usage.savings.workers.toLocaleString()}${usage.savings.freeRuns ? ` · ${usage.savings.freeRuns} task${usage.savings.freeRuns === 1 ? '' : 's'} moved to free models` : ''}` : 'compact diffs, trimmed reports and free-model picks'}</div></div>
      <div class="card stat"><div class="l">Known API cost today</div><div class="n">${money(usage.today)}</div><div class="note">${budget ? `daily budget ${money(budget)}` : 'no daily budget (Settings)'}</div></div>
    </div>
    <div class="card"><div class="row" style="margin-bottom:8px"><h2 style="margin:0">Recent runs</h2><span class="spacer"></span>${failed || recheckBusy ? `<button class="btn small" id="runs-recheck" ${recheckBusy ? 'disabled' : ''} title="For each run whose verify failed: check out the code it made and run its verify again (sanchalak runs recheck). Use it after fixing something outside the code, like a missing package.">${recheckBusy ? 'Running verify again… (this can take a while)' : `↻ Recheck failed runs (${failed})`}</button>` : ''}</div>${runs.length ? `<table><tr><th>When</th><th>Role · task</th><th>Result</th><th>Worker</th><th>Verify</th><th>Files</th><th>Time</th></tr>
      ${runs.map((r) => `<tr><td class="mono nowrap">${r.state === 'running' && !r.startedAt ? esc(r.id) : `<a href="#" data-run="${esc(r.id)}" title="Checks, attempts, report and diff">${esc(r.startedAt ? new Date(r.startedAt).toLocaleString() : r.id)}</a>`}</td>
        <td><b>${esc(r.role)}</b>${r.task ? ` · ${esc(r.task)}` : ''}${r.branch ? `<div class="note mono">${esc(r.branch)}</div>` : ''}</td>
        <td>${result(r)}</td>
        <td>${esc(r.winner || '–')}${r.why ? `<div class="note">${esc(r.why)}</div>` : ''}${r.attempts?.length > 1 ? `<div class="note">${r.attempts.map((a) => a.ok ? `${esc(a.provider)} ✓` : `<span title="${esc(a.reason + (a.next ? ' — next: ' + a.next : ''))}">${esc(a.provider)} ✗</span>`).join(' → ')}</div>` : ''}</td>
        <td>${verify(r.verify, r.rechecked)}</td><td>${r.changed ?? '–'}</td><td>${r.seconds != null ? `${r.seconds}s` : ''}</td></tr>
        ${r.warnings?.length || r.fixes?.length ? `<tr><td></td><td colspan="6">${(r.warnings || []).map((w) => `<div class="note">⚠ ${esc(w)}</div>`).join('')}${(r.fixes || []).map((f) => `<div class="note"><b>Fix:</b> ${esc(f)}</div>`).join('')}</td></tr>` : ''}`).join('')}
      </table>` : '<p class="note">No runs yet. They appear here when your controller hands out work (<span class="mono">sanchalak run …</span>).</p>'}</div>
    <div class="card"><h2>Usage by provider</h2><p class="note">Last ${usage.days} days, all projects. CLI agents run on your subscriptions, so they show runs and time; API providers also show tokens and, when a price is set, cost.</p>
      ${usage.rows.length ? `<table><tr><th>Provider</th><th>Runs</th><th>Succeeded</th><th>Tokens in / out</th><th>Cost</th><th>Time</th></tr>
      ${usage.rows.map((u) => `<tr><td>${esc(u.provider)}</td><td>${u.runs}</td><td>${u.ok}</td><td>${u.input || u.output ? `${u.input.toLocaleString()} / ${u.output.toLocaleString()}` : '–'}</td><td>${u.subscription ? '<span class="note">subscription</span>' : u.cost ? money(u.cost) : u.costKnown ? '$0' : '? (no price)'}</td><td>${Math.round(u.seconds / 60)} min</td></tr>`).join('')}</table>` : '<p class="note">Nothing recorded yet.</p>'}</div>`;
  },
});
function bindRuns() {
  document.querySelectorAll('[data-run]').forEach((a) => a.onclick = (e) => { e.preventDefault(); openRun(a.dataset.run); });
  const rb = $('#run-back'); if (rb) rb.onclick = () => { openRun(null); loadRuns(); };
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
