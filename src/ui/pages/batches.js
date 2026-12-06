let batchPlans = null, batchPlan = '', batchLoading = false;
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
    const counts = [[n((t) => t.state === 'running'), 'running', 'warn'], [n((t) => t.merged), 'merged', 'ok'], [n((t) => !t.merged && good(t)), 'done', 'ok'], [n((t) => !t.merged && t.state !== 'running' && t.state !== 'answered' && !good(t)), 'to check', 'bad']].filter(([c]) => c);
    return { ...p, tasks, counts };
  }).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}
Object.assign(views, {
  batches() {
    if (!batchPlans) loadBatchPlans();
    if (!runsData) { loadRuns(); return '<div class="head"><h1>Batches</h1></div><div class="skel-grid" aria-busy="true"><div class="skel b"></div><div class="skel b"></div><div class="skel b"></div></div>'; }
    const plans = planBoards(runsData.runs);
    const head = `<div class="head"><h1>Batches</h1><p class="sub">Run plan tasks in parallel and follow each result as it comes in.</p></div>`;
    const selectedPlan = batchPlans?.find((p) => p.plan === batchPlan) || batchPlans?.[0];
    const depHint = (d) => (d && !/^(none|-)$/i.test(d) ? `depends on ${esc(d)}` : 'no dependencies');
    const starter = `<div class="card"><h2>Run a batch</h2>${!batchPlans ? '<p class="note">Loading plans…</p>' : !batchPlans.length ? '<p class="note">No plans found in docs/plan/.</p>' : `<label class="f" for="batch-plan">Plan</label><select id="batch-plan">${batchPlans.map((p) => `<option value="${esc(p.plan)}" ${p === selectedPlan ? 'selected' : ''}>${esc(p.plan)}</option>`).join('')}</select>${selectedPlan.tasks.length ? `<div class="fields" style="margin-top:12px">${selectedPlan.tasks.map((t) => `<label class="chk"><input type="checkbox" data-btask="${esc(t.id)}" ${/^done\b/i.test(t.status) ? '' : 'checked'}><span><b class="mono">${esc(t.id)}</b> ${esc(t.title)} <span class="note">${depHint(t.dependsOn)}</span></span></label>`).join('')}</div>` : '<p class="note" style="margin-top:12px">No tasks found in this plan.</p>'}<div class="row" style="margin-top:12px;align-items:flex-end"><label class="f" style="margin:0">Provider <select id="batch-provider" style="margin-top:4px"><option value="">Role order</option>${Object.keys(W.providers).filter((n) => W.providers[n].enabled).map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label><label class="f" style="margin:0">Concurrency <select id="batch-concurrency" style="margin-top:4px">${[1, 2, 3, 4].map((n) => `<option ${n === 2 ? 'selected' : ''}>${n}</option>`).join('')}</select></label><button class="btn primary" id="batch-start">Run</button></div>`}</div><details class="card adv"><summary><b>What these mean</b></summary><p><b>done:</b> verify passed; review the diff, then Merge.</p><p><b>partial:</b> the worker stopped part-way or reported PARTIAL; check it, Retry with a note, or finish it yourself.</p><p><b>verify failed:</b> the change didn't pass the project's verify command.</p><p><b>to check:</b> not merged yet.</p><p><b>merged:</b> already in your branch, nothing to do.</p></details>`;
    if (!plans.length) return `${head}${starter}<div class="card empty">${icon('batches')}<h2>No plan tasks run yet</h2>
      <p class="note">Write a plan in <span class="mono">docs/plan/</span> with small tasks (files, acceptance, verify), then hand several out at once. Each runs in its own worktree.</p>
      ${cmd('sanchalak batch --plan docs/plan/<f>.md --tasks T1,T2')}</div>`;
    const card = (r) => `<div class="tcard ${r.state === 'running' ? 'live' : ''}">
      <div class="row"><b class="mono">${esc(r.task || '–')}</b><span class="note">${esc(r.role)}</span><span class="spacer"></span>${result(r)}</div>
      <div class="note">${r.state === 'running' ? '' : `${esc(r.winner || 'no worker')}${r.seconds ? ` · ${r.seconds}s` : ''}${r.tries > 1 ? ` · ${r.tries} runs` : ''}`}</div>
      <div class="row tc-foot">${r.state === 'running' && !r.startedAt ? '' : `<a href="#" data-run="${esc(r.id)}">Details</a>`}<span class="spacer"></span>${fixIt(r)}</div></div>`;
    return `${head}${starter}${plans.map((p) => `<div class="card"><div class="row" style="margin-bottom:10px"><h2 style="margin:0" class="mono">${esc(p.plan)}</h2><span class="spacer"></span>${p.counts.map(([n, l, c]) => `<span class="pill ${c}">${n} ${l}</span>`).join(' ')}</div>
      <div class="note" style="margin:-6px 0 10px">last activity ${esc(ago(p.at))}</div>
      <div class="board">${p.tasks.map(card).join('')}</div></div>`).join('')}
      <p class="note">Only runs from the last 50 in this project are shown. A task that never ran doesn't appear here.</p>`;
  },
});
function bindBatches() {
  const bp = $('#batch-plan'); if (bp) bp.onchange = () => { batchPlan = bp.value; render(); };
  const bs = $('#batch-start'); if (bs) bs.onclick = async () => { const tasks = [...document.querySelectorAll('[data-btask]:checked')].map((c) => c.dataset.btask); if (!tasks.length) return toast('Select at least one task'); bs.disabled = true; try { await api('POST', '/api/batch', { plan: $('#batch-plan').value, tasks, provider: $('#batch-provider').value || undefined, concurrency: Number($('#batch-concurrency').value) }); toast('Batch started'); loadRuns(); setTimeout(loadRuns, 1000); } catch (e) { toast(e.message); } finally { bs.disabled = false; } };
}
