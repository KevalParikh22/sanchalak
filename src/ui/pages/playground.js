let playgroundData = null, playgroundLoading = false, playOpen = null, playDet = null;
// the task and files live here, not only in the fields: picking a provider or role redraws the page
let pgProviders = [], pgRole = 'build', pgPicker = false, pgFilesOpen = false, pgTask = '', pgFiles = '';
function loadPlayground() {
  if (playgroundLoading) return;
  playgroundLoading = true;
  api('GET', '/api/playground').then((d) => { playgroundData = d; }, (e) => { playgroundData = { plays: [] }; toast(e.message); }).finally(() => { playgroundLoading = false; if (tab === 'playground') render(); });
}
function openPlay(id) {
  playOpen = id; playDet = null; render();
  if (!id) { loadPlayground(); return; }
  api('GET', `/api/playground/${encodeURIComponent(id)}`).then((d) => {
    if (playOpen !== id) return;
    playDet = d; if (tab === 'playground') render();
    // a play takes minutes: keep checking while this page shows it
    if (d.state !== 'done' && d.state !== 'failed') setTimeout(() => { if (playOpen === id && tab === 'playground') refreshPlay(id); }, 3000);
  }, (e) => { toast(e.message); playOpen = null; render(); });
}
function refreshPlay(id) {
  api('GET', `/api/playground/${encodeURIComponent(id)}`).then((d) => {
    if (playOpen !== id) return;
    playDet = d; if (tab === 'playground') render();
    if (d.state !== 'done' && d.state !== 'failed') setTimeout(() => { if (playOpen === id && tab === 'playground') refreshPlay(id); }, 3000);
  }, () => {});
}
Object.assign(views, {
  playground() {
    const back = '<button class="btn small" id="pg-back">← All playgrounds</button>';
    if (playOpen) {
      if (!playDet || playDet.id !== playOpen) return `<div class="head">${back}<h1>Playground</h1></div><div class="skel t" aria-busy="true"></div>`;
      const p = playDet;
      return `<div class="head">${back}<h1>${esc(p.task)}</h1><p class="sub"><span class="mono">${esc(p.id)}</span> · role <b>${esc(p.role)}</b></p></div><div class="pg-columns">${p.providers.map((x) => { const s = x.summary || {}; const tried = (s.attempts || []).filter((a) => !a.skipped); const secs = tried.reduce((n, a) => n + (a.seconds || 0), 0); const cost = tried.reduce((n, a) => n + (a.cost || 0), 0); return `<section class="card pg-result"><header class="prow-name">${kindIcon(x.provider)}<b>${esc(x.provider)}</b><span class="pill">${cost ? 'paid' : 'free'}</span></header><p><span class="pill ${x.state === 'done' ? 'ok' : x.state === 'failed' ? 'bad' : 'warn'}">${esc(x.state)}</span> ${secs ? `${Math.round(secs)}s` : '–'}</p><p><b>Result</b><br>${esc(s.outcome || x.error || 'Waiting for result…')}</p>${x.state === 'done' || x.state === 'failed' ? `<p><b>Diff</b><br>${esc(s.changed?.length ?? '–')} files${s.worktree?.branch ? ` · ${esc(s.worktree.branch)}` : ''}</p><p><b>Verify</b><br>${esc(s.verify?.status || '–')}</p><p><b>Cost</b> ${cost ? `$${cost.toFixed(4)}` : '–'}</p>${x.diff?.text ? `<details><summary class="note">View diff</summary><pre class="cmd">${esc(x.diff.text)}</pre></details>` : ''}` : ''}</section>`; }).join('')}</div><p class="note">${p.state === 'done' || p.state === 'failed' ? 'Comparison complete.' : 'Still running: results refresh every few seconds.'}</p>`;
    }
    const head = '<div class="head"><h1>Playground</h1><p class="sub">Run one task with several providers and compare the results.</p></div>';
    if (!playgroundData) { loadPlayground(); return `${head}<div class="skel t" aria-busy="true"></div>`; }
    const enabled = Object.keys(W.providers).filter((n) => W.providers[n].enabled);
    if (!pgProviders.length) pgProviders = enabled.slice(0, 2);
    const plays = playgroundData.plays || [];
    return `${head}<div class="card pg-setup"><div class="row pg-top"><div><label class="f">Providers</label><button class="btn" id="pg-picker">Choose providers ▾</button></div><div><label class="f">Role</label><div class="seg">${['build','fix','test','docs'].map((r) => `<button data-pg-role="${r}" class="${pgRole === r ? 'on' : ''}">${r}</button>`).join('')}</div></div></div><div class="chips">${pgProviders.map((n) => `<button class="chip" data-pg-remove="${esc(n)}">${kindIcon(n)} ${esc(n)} ×</button>`).join('')}</div>${pgPicker ? `<div class="pg-options">${enabled.map((n) => `<label class="chk"><input type="checkbox" data-pg-provider="${esc(n)}" ${pgProviders.includes(n) ? 'checked' : ''}><span>${kindIcon(n)} ${esc(n)} <span class="pill">${W.providers[n].free ? 'free' : 'paid'}</span></span></label>`).join('')}</div>` : ''}<div class="note">Choose 2–6 providers to compare.</div><div class="pg-history"><h2>Recent playgrounds</h2>${plays.length ? plays.map((p) => `<button class="pg-history-row" data-play="${esc(p.id)}"><b>${esc(p.task.slice(0, 90))}</b><span>${esc(p.providers.map((x) => x.provider).join(', '))}</span><span>${esc(p.startedAt ? ago(p.startedAt) : p.state)}</span></button>`).join('') : '<p class="note">No playground runs yet.</p>'}</div></div><div class="pg-composer"><label class="f" for="pg-task">Task</label><textarea id="pg-task" rows="3" placeholder="Describe the task for each provider…">${esc(pgTask)}</textarea><div class="row"><button class="btn small" id="pg-files-toggle">+ files</button>${pgFilesOpen ? '<input id="pg-files" placeholder="src/a.js, src/b.js" aria-label="Files" value="${esc(pgFiles)}">' : ''}<span class="spacer"></span><button class="btn primary" id="pg-start" ${pgProviders.length < 2 || pgProviders.length > 6 ? 'disabled' : ''}>Send</button></div></div>`;
  },
});
function bindPlayground() {
  const pg = $('#pg-start'); if (pg) pg.onclick = async () => { if (pgProviders.length < 2 || pgProviders.length > 6) return; try { const r = await api('POST', '/api/playground', { task: $('#pg-task').value, providers: pgProviders, role: pgRole, files: ($('#pg-files')?.value || '').split(',').map((x) => x.trim()).filter(Boolean) }); playgroundData = await api('GET', '/api/playground'); openPlay(r.id); toast('Playground started'); } catch (e) { toast(e.message); } };
  const pgPickBtn = $('#pg-picker'); if (pgPickBtn) pgPickBtn.onclick = () => { pgPicker = !pgPicker; render(); };
  document.querySelectorAll('[data-pg-provider]').forEach((c) => c.onchange = () => { pgProviders = c.checked ? [...pgProviders, c.dataset.pgProvider] : pgProviders.filter((n) => n !== c.dataset.pgProvider); render(); });
  document.querySelectorAll('[data-pg-remove]').forEach((b) => b.onclick = () => { pgProviders = pgProviders.filter((n) => n !== b.dataset.pgRemove); render(); });
  document.querySelectorAll('[data-pg-role]').forEach((b) => b.onclick = () => { pgRole = b.dataset.pgRole; render(); });
  const pft = $('#pg-files-toggle'); if (pft) pft.onclick = () => { pgFilesOpen = !pgFilesOpen; render(); };
  const pfi = $('#pg-files'); if (pfi) pfi.oninput = () => { pgFiles = pfi.value; };
  const pt = $('#pg-task'); if (pt) pt.oninput = () => { pgTask = pt.value; };
  if (pt) pt.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#pg-start')?.click(); } };
  document.querySelectorAll('[data-play]').forEach((b) => b.onclick = () => openPlay(b.dataset.play));
  const pgb = $('#pg-back'); if (pgb) pgb.onclick = () => openPlay(null);
}
