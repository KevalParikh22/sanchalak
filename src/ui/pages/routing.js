Object.assign(views, {
  routing() {
    const routes = W.routes || [];
    loadRtLib();
    const roleOpts = (sel = '') => `<option value="">any role</option>${Object.keys(S.roles).map((r) => `<option value="${r}" ${sel === r ? 'selected' : ''}>${esc(S.roles[r].label)}</option>`).join('')}`;
    const when = (r) => [r.role && `<span class="pill">${esc(S.roles[r.role]?.label || r.role)}</span>`, r.files && `files <span class="mono">${esc([].concat(r.files).join(', '))}</span>`, r.text && `text <span class="mono">/${esc(r.text)}/</span>`].filter(Boolean).join(' + ');
    return `<div class="head"><h1>Routing rules</h1><span class="spacer"></span><a class="btn small ghost" href="${ROUTING_GUIDE}" target="_blank" rel="noopener">${icon('guide')} Routing guide</a>
      <p class="sub">Advanced: send tasks that match a file pattern, task text or role to the providers you pick, ahead of the role's own chain.</p></div>
    <div class="card"><h2>How it works</h2><div class="explain" style="margin-top:0"><ol>
        <li>A rule matches a task by its <b>files</b> (a glob like <span class="mono">*.sql</span>), its <b>text</b> (a regex like <span class="mono">login|payment</span>) or its <b>role</b>. Every condition you fill in must hold.</li>
        <li>When a task matches, the rule's providers run <b>first</b>. The role's chain stays behind them, so a rate limit or failure still falls back.</li>
        <li>Rules are checked top to bottom and the <b>first match wins</b>: keep risky rules (security, database) at the top. A plan task's <span class="mono">provider:</span> line beats every rule; tasks no rule matches go to the smart selector.</li>
        <li>Global rules and this project's rules both apply, this project's first.</li>
      </ol><span class="note">Not sure where to start? Add the starter set from the rule library below, then try a task in Preview.</span></div></div>
    <div class="card"><h2>Your rules</h2>
      ${routes.length ? `<table><tr><th>#</th><th>When</th><th>Goes to</th><th></th></tr>${routes.map((r, i) => `<tr><td class="note">${i + 1}</td><td>${when(r) || 'any task'}${r.from ? ` <span class="note">· ${esc(r.from)}</span>` : ''}</td><td><b>${esc([].concat(r.provider).join(', '))}</b></td><td style="text-align:right;white-space:nowrap"><button class="btn icon ghost small" data-rtmv="${i}|-1" ${i ? '' : 'disabled'} aria-label="Move up">${icon('up')}</button><button class="btn icon ghost small" data-rtrm="${i}" aria-label="Remove">${icon('x')}</button></td></tr>`).join('')}</table>` : '<p class="note">No rules yet. Without them the smart selector orders each chain.</p>'}
      <details class="more" id="rt-libd" style="margin-top:14px" ${(rtLibOpen ?? !routes.length) ? 'open' : ''}><summary>${icon('list')} Rule library: ${rtLib ? rtLib.length : ''} ready-made rules</summary>
        ${rtLib ? `<div class="row" style="margin-bottom:8px"><button class="btn small primary" id="rt-starter" ${rtLib.filter((t) => t.starter && !t.added && !t.missing).length ? '' : 'disabled'}>${icon('plus')} Add starter set</button><span class="note">★ rules: security, database, infrastructure, small edits, docs. Providers are filled in from the ones you have on.</span></div>
        <div class="lib">${rtLib.map((t) => `<div class="item"><div class="row"><b>${t.starter ? '★ ' : ''}${esc(t.label)}</b><span class="spacer"></span>
          ${t.added ? '<span class="pill ok">added</span>' : t.missing ? `<span class="note">${esc(t.missing)}</span>` : `<button class="btn small" data-rtlib="${esc(t.id)}">${icon('plus')} Add</button>`}
          <button class="btn small ghost" data-rtedit="${esc(t.id)}" title="Copy into the form below to change it first">Customize</button></div>
          <span class="note">${esc(t.why)}</span>
          <span class="note">${when(t.route) || 'any task'} → <b>${esc([].concat(t.route.provider).join(', ') || t.want)}</b></span></div>`).join('')}</div>` : '<p class="note">Loading…</p>'}
      </details></div>
    <div class="card"><h2>Write your own rule</h2>
      <div class="fields" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));margin-top:0"><div><label class="f" for="rt-role">Role</label><select id="rt-role">${roleOpts()}</select></div>
        <div><label class="f" for="rt-files">Files (glob)</label><input type="text" id="rt-files" placeholder="src/frontend/**"></div>
        <div><label class="f" for="rt-text">Task text (regex)</label><input type="text" id="rt-text" placeholder="migration|schema"></div>
        <div><label class="f" for="rt-prov">Provider</label><select id="rt-prov">${Object.keys(W.providers).filter((n) => W.providers[n].enabled).map((n) => `<option>${esc(n)}</option>`).join('')}</select></div></div>
      <div class="row" style="margin-top:12px"><button class="btn small" id="rt-add">${icon('plus')} Add rule</button><span class="note">Fill in at least one condition. <b>Files</b>: comma-separated globs, <span class="mono">**</span> spans folders and <span class="mono">*.sql</span> matches in any folder. <b>Task text</b>: a regex on the task description, case ignored. The new rule goes to the bottom; move it up with ↑. Save to keep it.</span></div></div>
    <div class="card"><h2>${icon('test')} Preview: which providers would take a task?</h2>
        <div class="fields" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));margin-top:0"><div><label class="f" for="pv-role">Role</label><select id="pv-role">${Object.keys(S.roles).map((r) => `<option value="${r}" ${rPreview?.input?.role === r ? 'selected' : ''}>${esc(S.roles[r].label)}</option>`).join('')}</select></div>
          <div style="grid-column:span 2"><label class="f" for="pv-task">Task</label><input type="text" id="pv-task" placeholder="e.g. add a date picker to the booking form" value="${esc(rPreview?.input?.task || '')}"></div>
          <div><label class="f" for="pv-files">Files</label><input type="text" id="pv-files" placeholder="src/frontend/Booking.tsx" value="${esc(rPreview?.input?.files || '')}"></div></div>
        <div class="row" style="margin-top:10px"><button class="btn small" id="pv-go">Preview</button>${rPreview ? `<span class="note">${esc({ plan: 'set by the plan', route: 'routing rule', selector: 'smart selector', role: "role's chain" }[rPreview.how] || rPreview.how)}${rPreview.note ? `: ${esc(rPreview.note)}` : ''}</span>` : ''}</div>
        ${rPreview ? `<div class="chainline" style="margin-top:10px">${rPreview.chain.map((c, i) => `${i ? '<span class="arrow">→</span>' : ''}<span class="pill" title="${esc(c.skip || 'ready')}"><span class="dot ${c.skip ? '' : 'ok'}"></span>${esc(c.name)}</span>`).join('')}</div>` : ''}</div>`;
  },
});
function bindRouting() {
  const ra = $('#rt-add'); if (ra) ra.onclick = () => {
    const r = { role: $('#rt-role').value, files: $('#rt-files').value.trim(), text: $('#rt-text').value.trim(), provider: $('#rt-prov').value };
    if (!r.role && !r.files && !r.text) return toast('Fill in a role, files or text to match on');
    if (!r.provider) return toast('Enable a provider first');
    if (r.text) { try { new RegExp(r.text); } catch { return toast('Task text is not a valid regex'); } }
    for (const k of ['role', 'files', 'text']) if (!r[k]) delete r[k];
    (W.routes ||= []).push(r); markDirty(); render(); toast('Rule added. Save to keep it');
  };
  const addLib = async (ids) => {
    try { const d = await api('POST', '/api/route-templates', { providers: W.providers, routes: W.routes || [], add: ids });
      W.routes = d.routes; markDirty(); rtLibKey = ''; render();
      toast(d.added.length ? `Added ${d.added.length} rule${d.added.length > 1 ? 's' : ''}. Save to keep ${d.added.length > 1 ? 'them' : 'it'}` : d.skipped.map((x) => `${x.id}: ${x.why}`).join('; ') || 'Nothing to add');
    } catch (e) { toast(e.message); } };
  const ld = $('#rt-libd'); if (ld) ld.ontoggle = () => { rtLibOpen = ld.open; };
  const rs = $('#rt-starter'); if (rs) rs.onclick = () => addLib(rtLib.filter((t) => t.starter).map((t) => t.id));
  document.querySelectorAll('[data-rtlib]').forEach((b) => b.onclick = () => addLib([b.dataset.rtlib]));
  document.querySelectorAll('[data-rtedit]').forEach((b) => b.onclick = () => {
    const r = rtLib.find((t) => t.id === b.dataset.rtedit).route;
    $('#rt-role').value = r.role || ''; $('#rt-files').value = [].concat(r.files || []).join(', '); $('#rt-text').value = r.text || '';
    const p = [].concat(r.provider)[0]; if (p) $('#rt-prov').value = p;
    $('#rt-files').scrollIntoView({ block: 'center' }); toast('Copied into the form: change it, then Add rule');
  });
  document.querySelectorAll('[data-rtrm]').forEach((b) => b.onclick = () => { W.routes.splice(+b.dataset.rtrm, 1); markDirty(); render(); });
  document.querySelectorAll('[data-rtmv]').forEach((b) => b.onclick = () => { const [i, d] = b.dataset.rtmv.split('|').map(Number); const a = W.routes; [a[i], a[i + d]] = [a[i + d], a[i]]; markDirty(); render(); });
}
function bindRoutingPreview() {
  const pv = $('#pv-go'); if (pv) pv.onclick = async () => {
    const input = { role: $('#pv-role').value, task: $('#pv-task').value, files: $('#pv-files').value };
    try { rPreview = { ...(await api('POST', '/api/route-preview', { ...input, routes: W.routes || [], roles: W.roles })), input }; render(); } catch (e) { toast(e.message); }
  };
}
