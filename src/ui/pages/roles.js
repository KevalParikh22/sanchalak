Object.assign(views, {
  roles() {
    const names = Object.keys(W.providers), nRules = (W.routes || []).length;
    return `<div class="head"><h1>Roles</h1><p class="sub">Each role tries its providers top to bottom, moving on when one is rate-limited, fails or isn't installed; if all fail, the controller does the task.</p></div>
    <div class="callout">${icon('info')}<div>Reorder with ↑ ↓, remove with ×, add from the menu under each role, then <b>Save</b>.
      ${nRules ? `${nRules} routing rule${nRules === 1 ? '' : 's'} can put another provider first for matching tasks:` : 'To send one kind of task (SQL, docs, security) to a particular provider first, use'} <a href="#" data-goto="routing">Routing rules</a>.</div></div>
    <div class="roles">${Object.entries(W.roles).map(([r, chain]) => `<div class="card"><div class="row"><h2 style="margin:0">${esc(S.roles[r]?.label || r)}</h2>${S.roles[r]?.mode === 'read' ? '<span class="pill">read-only</span>' : '<span class="pill warn">edits files</span>'}</div>
      <div class="note">${esc(S.roles[r]?.description || '')}</div>
      <div class="chain">${chain.map((n, i) => `<div class="link"><span class="idx">${i + 1}</span><span class="nm">${kindIcon(n)}<b>${esc(n)}</b>${statusTag(n)}</span>
        <span class="row" style="gap:2px"><button class="btn icon ghost small" data-mv="${r}|${i}|-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(n)} up">${icon('up')}</button><button class="btn icon ghost small" data-mv="${r}|${i}|1" ${i === chain.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(n)} down">${icon('down')}</button><button class="btn icon ghost small" data-rm="${r}|${i}" aria-label="Remove ${esc(n)}">${icon('x')}</button></span></div>`).join('') || '<div class="note">No providers: the controller does this role itself.</div>'}</div>
      <select data-addsel="${r}" style="max-width:240px" aria-label="Add a provider to ${esc(S.roles[r]?.label || r)}"><option value="">+ add provider…</option>${names.filter((n) => !chain.includes(n)).map((n) => `<option>${esc(n)}</option>`).join('')}</select></div>`).join('')}</div>`;
  },
});
function bindRoles() {
  document.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => { const [r, i, d] = b.dataset.mv.split('|'); const c = W.roles[r]; const j = +i + +d; [c[i], c[j]] = [c[j], c[i]]; markDirty(); render(); });
  document.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { const [r, i] = b.dataset.rm.split('|'); W.roles[r].splice(+i, 1); markDirty(); render(); });
  document.querySelectorAll('[data-addsel]').forEach((s) => s.onchange = () => { if (s.value) { W.roles[s.dataset.addsel].push(s.value); markDirty(); render(); } });
}
