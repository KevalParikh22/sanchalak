let batchPlans = null, batchPlan = '', batchLoading = false, batchTasks = new Map(), batchProvider = '', batchConcurrency = 2;
function loadBatchPlans() { if (batchLoading || batchPlans) return; batchLoading = true; api('GET', '/api/plans').then((d) => { batchPlans = d.plans || []; if (!batchPlan) batchPlan = batchPlans[0]?.plan || ''; }, (e) => { batchPlans = []; toast(e.message); }).finally(() => { batchLoading = false; if (tab === 'batches') render(); }); }
function planBoards(runs) {
  const by = new Map();
  for (const r of runs) {
    if (!r.plan) continue;
    if (!by.has(r.plan)) by.set(r.plan, { plan: r.plan, at: r.startedAt, tasks: new Map() });
    const p = by.get(r.plan), k = r.task || r.id, t = p.tasks.get(k);
    if (t) t.tries++; else p.tasks.set(k, { ...r, tries: 1 });
    if (r.startedAt && (!p.at || r.startedAt > p.at)) p.at = r.startedAt;
  }
  const good = (t) => t.state === 'done' && t.validated !== false;
  return [...by.values()].map((p) => {
    const tasks = [...p.tasks.values()].sort((a, b) => String(a.task).localeCompare(String(b.task), undefined, { numeric: true }));
    const n = (f) => tasks.filter(f).length;
    const parts = [[n((t) => t.merged), 'merged', 'ok'], [n(good), 'done', 'ok'], [n((t) => t.state === 'running'), 'running', 'warn'], [n((t) => t.state === 'partial' || t.state === 'unverified' || t.state === 'out-of-scope'), 'partial', 'warn'], [n((t) => !t.merged && !good(t) && !['running', 'answered', 'partial', 'unverified', 'out-of-scope'].includes(t.state)), 'failed', 'bad']];
    const counts = parts.filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(' · ');
    return { ...p, tasks, parts: parts.map(([count, label, status]) => ({ n: count, label, status })), counts };
  }).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}
function batchAction(r) {
  const btn = (text, label) => `<button class="btn small ghost" data-copy="${esc(text)}" data-copied="Copied: ${esc(text)}" title="${esc(text)}">${label}</button>`;
  if (r.merged) return '<span class="batches-merged">✓ merged</span>';
  if (r.state === 'running') return `<a href="#" data-run="${esc(r.id)}">View</a>`;
  if (r.state === 'done' && r.validated !== false && r.branch) return btn(`git merge --no-ff ${r.branch}`, 'Merge');
  if (['partial', 'verify-failed', 'out-of-scope', 'unverified', 'failed'].includes(r.state) && r.task) return btn(`sanchalak retry ${r.task} --note "…"`, 'Retry with note');
  return '';
}
Object.assign(views, {
  batches() {
    if (!batchPlans) loadBatchPlans();
    if (!runsData) { loadRuns(); return '<div class="head"><h1>Batches</h1></div><div class="skel-grid" aria-busy="true"><div class="skel b"></div><div class="skel b"></div><div class="skel b"></div></div>'; }
    const plans = planBoards(runsData.runs);
    const head = '<div class="head"><h1>Batches</h1><p class="sub">Run several tasks from a plan file in parallel, each in its own git worktree, and follow them.</p></div>';
    const selectedPlan = batchPlans?.find((p) => p.plan === batchPlan) || batchPlans?.[0];
    if (selectedPlan && !batchTasks.has(selectedPlan.plan)) batchTasks.set(selectedPlan.plan, selectedPlan.tasks.filter((t) => !/^done\b/i.test(t.status)).map((t) => t.id));
    const selected = new Set(batchTasks.get(selectedPlan?.plan) || []), taskCount = selected.size;
    const helpText = 'done: verify passed; review the diff, then Merge. partial: the worker stopped part-way or reported PARTIAL; check it, Retry with a note, or finish it yourself. verify failed: the change did not pass the project verify command. to check: not merged yet. merged: already in your branch, nothing to do.';
    const starter = `<section class="card batches-starter"><div class="batches-plan-head"><label class="f" for="batch-plan">Plan file<select id="batch-plan" ${!batchPlans?.length ? 'disabled' : ''}>${(batchPlans || []).map((p) => `<option value="${esc(p.plan)}" ${p === selectedPlan ? 'selected' : ''}>${esc(p.plan)} · ${p.tasks.length} tasks</option>`).join('')}</select></label><b class="note">${selectedPlan ? `${selectedPlan.tasks.length} tasks parsed` : ''}</b></div>${!batchPlans ? '<p class="note">Loading plans…</p>' : !batchPlans.length ? '<p class="note">No plans found in docs/plan/.</p>' : `<div class="batches-task-list">${selectedPlan.tasks.map((t) => { const done = /^done\b/i.test(t.status); return `<label class="batches-task ${done ? 'is-done' : ''}"><input type="checkbox" data-btask="${esc(t.id)}" ${selected.has(t.id) ? 'checked' : ''}><span class="mono">${esc(t.id)}</span><span class="batches-task-title">${esc(t.title)}</span>${t.dependsOn && !/^(none|-)$/i.test(t.dependsOn) ? `<span class="note">after ${esc(t.dependsOn)}</span>` : ''}<span class="batches-role">${esc(t.role || 'build')}</span>${done ? '<span class="note">done</span>' : ''}</label>`; }).join('')}</div><div class="batches-controls"><label class="f">Worker<select id="batch-provider"><option value="" ${!batchProvider ? 'selected' : ''}>Role order (recommended)</option>${Object.keys(W.providers).filter((n) => W.providers[n].enabled).map((n) => `<option value="${esc(n)}" ${batchProvider === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label><div class="f"><span>Parallel runs</span><div class="batches-stepper"><button type="button" class="btn small" data-bstep="-1" aria-label="Decrease parallel runs" ${batchConcurrency <= 1 ? 'disabled' : ''}>−</button><input id="batch-concurrency" type="number" aria-label="Parallel runs" min="1" max="4" value="${batchConcurrency}"><button type="button" class="btn small" data-bstep="1" aria-label="Increase parallel runs" ${batchConcurrency >= 4 ? 'disabled' : ''}>+</button></div></div><div class="batches-help"><button type="button" class="btn small ghost" id="batch-help">What do the results mean?</button><div class="batches-popover" id="batch-legend" hidden>${helpText}</div></div><button class="btn primary" id="batch-start" ${taskCount ? '' : 'disabled'}>Run ${taskCount} tasks</button></div>`}</section>`;
    const boardCard = (r) => `<div class="batches-tile ${r.merged ? 'is-merged' : ''}" data-run="${esc(r.id)}" role="link" tabindex="0"><span class="batches-tile-title"><span class="mono">${esc(r.task || '–')}</span> · ${esc(batchPlans?.find((x) => x.plan === r.plan)?.tasks.find((t) => t.id === r.task)?.title || r.role)}</span><span class="batches-tile-meta mono">${esc(r.winner || 'no worker')}${r.seconds ? ` · ${esc(r.seconds)}s` : ''}</span><span class="batches-tile-action">${r.merged ? '<span class="batches-merged">✓ merged</span>' : `${result(r)}${batchAction(r) ? `<span class="batches-action" data-action>${batchAction(r)}</span>` : ''}`}</span></div>`;
    const boards = plans.map((p) => `<section class="card batches-board"><div class="batches-board-head"><div><h2 class="mono">${esc(p.plan)}</h2><div class="note">${esc(p.counts || '0 tasks')} · started ${esc(ago(p.at))}</div></div>${dsSegBar(p.parts)}</div><div class="batches-grid">${p.tasks.map(boardCard).join('')}</div></section>`).join('');
    return `${head}${starter}${boards || `<div class="card empty">${icon('batches')}<h2>No plan tasks run yet</h2><p class="note">Write a plan in <span class="mono">docs/plan/</span> with small tasks, then hand several out at once. Each runs in its own worktree.</p>${cmd('sanchalak batch --plan docs/plan/<f>.md --tasks T1,T2')}</div>`}`;
  },
});
function bindBatches() {
  document.querySelectorAll('.batches-action').forEach((a) => a.onclick = (e) => e.stopPropagation());
  document.querySelectorAll('.batches-tile[data-run]').forEach((tile) => tile.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRun(tile.dataset.run); } });
  const bp = $('#batch-plan'); if (bp) bp.onchange = () => { batchPlan = bp.value; render(); };
  document.querySelectorAll('[data-btask]').forEach((c) => c.onchange = () => { const plan = $('#batch-plan')?.value; const next = new Set(batchTasks.get(plan) || []); c.checked ? next.add(c.dataset.btask) : next.delete(c.dataset.btask); batchTasks.set(plan, [...next]); const button = $('#batch-start'); if (button) { button.textContent = `Run ${next.size} tasks`; button.disabled = !next.size; } });
  const provider = $('#batch-provider'); if (provider) provider.onchange = () => { batchProvider = provider.value; };
  const concurrency = $('#batch-concurrency'); if (concurrency) concurrency.onchange = () => { const n = Number(concurrency.value); if (Number.isInteger(n) && n >= 1 && n <= 4) batchConcurrency = n; else concurrency.value = batchConcurrency; };
  document.querySelectorAll('[data-bstep]').forEach((b) => b.onclick = () => { batchConcurrency = Math.max(1, Math.min(4, batchConcurrency + Number(b.dataset.bstep))); render(); $('#batch-concurrency')?.focus(); });
  const help = $('#batch-help'); if (help) help.onclick = () => { const pop = $('#batch-legend'); pop.hidden = !pop.hidden; };
  const bs = $('#batch-start'); if (bs) bs.onclick = async () => { const tasks = [...document.querySelectorAll('[data-btask]:checked')].map((c) => c.dataset.btask); if (!tasks.length) return toast('Select at least one task'); bs.disabled = true; try { await api('POST', '/api/batch', { plan: $('#batch-plan').value, tasks, provider: $('#batch-provider').value || undefined, concurrency: Number($('#batch-concurrency').value) }); toast('Batch started'); loadRuns(); setTimeout(loadRuns, 1000); } catch (e) { toast(e.message); } finally { bs.disabled = false; } };
}
