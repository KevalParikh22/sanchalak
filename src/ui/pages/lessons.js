Object.assign(views, {
  lessons() {
    if (!lessonsData || !rulesData) { loadLessons(); return '<div class="head"><h1>Lessons &amp; rules</h1></div><div class="skel-grid" aria-busy="true"><div class="skel b"></div><div class="skel b"></div><div class="skel b"></div></div><div class="skel t" style="margin-top:16px"></div>'; }
    const ls = lessonsData.lessons;
    const kind = (l) => l.source === 'auto' ? l.kind : l.source;
    return `<div class="head"><h1>Lessons &amp; rules</h1><p class="sub">What earlier work here taught and the project's rules, the same as <span class="mono">sanchalak lessons</span> and <span class="mono">sanchalak rules</span>.</p></div>
    <div class="card"><h2>Add a lesson</h2><div class="row"><input id="ls-text" placeholder="e.g. Use the existing date helpers in src/lib" style="flex:1"><input id="ls-files" placeholder="files or folders (optional)" style="width:220px"><button class="btn primary" id="ls-add">${icon('plus')} Add</button></div>
      <p class="note">Matching lessons go into later workers' prompts. A provider with 2+ unresolved failures on one kind of work moves to the back until it passes that work here again.</p></div>
    <div class="card"><h2>Lessons</h2>${ls.length ? `<table><tr><th>Lesson</th><th>Kind</th><th>Provider</th><th>Seen</th><th></th></tr>${ls.map((l) => `<tr>
        <td>${esc(l.text)}${l.dirs?.length && l.dirs[0] !== '.' ? `<div class="note mono">${l.dirs.map(esc).join(', ')}</div>` : ''}</td>
        <td><span class="pill">${esc(kind(l))}</span>${l.promoted ? ' <span class="pill ok">rule</span>' : ''}${l.resolvedAt ? ' <span class="pill" title="The provider passed this kind of work here later">resolved</span>' : ''}</td>
        <td>${esc(l.provider || '–')}</td><td>×${l.count || 1}</td>
        <td class="row" style="gap:4px">${!l.promoted ? `<button class="btn small ${l.promote ? 'primary' : ''}" data-lspromote="${esc(l.id)}" title="Add it to AGENTS.md as a rule for every controller and worker">${l.promote ? 'Promote (seen 3+×)' : 'Promote'}</button>` : ''}<button class="btn small ghost" data-lsrm="${esc(l.id)}">Remove</button></td></tr>`).join('')}</table>` : '<p class="note">No lessons yet. sanchalak records them from failed checks and from your notes on retries.</p>'}</div>
    <div class="card"><h2>Rules</h2>${rulesData.rules.length ? `<table><tr><th>Rule</th><th>Covers</th><th>Files</th></tr>${rulesData.rules.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.description)}</td><td class="mono">${r.paths.length ? r.paths.map(esc).join(', ') : 'all files'}</td></tr>`).join('')}</table>` : '<p class="note">No project rules yet.</p>'}
      <p class="note">Rules live in <span class="mono">${esc(rulesData.dir)}</span>. New rule: ${cmd('sanchalak rules new <name>')} Every controller gets them in its own format (<span class="mono">sanchalak rules sync</span>).</p></div>`;
  },
});
function bindLessons() {
  const la = $('#ls-add'); if (la) la.onclick = async () => { try { lessonsData = await api('POST', '/api/lessons/add', { text: $('#ls-text').value.trim(), files: $('#ls-files').value.split(',').map((x) => x.trim()).filter(Boolean) }); render(); toast('Lesson added'); } catch (e) { toast(e.message); } };
  document.querySelectorAll('[data-lsrm]').forEach((b) => b.onclick = async () => { try { lessonsData = await api('POST', '/api/lessons/remove', { id: b.dataset.lsrm }); render(); toast('Removed'); } catch (e) { toast(e.message); } });
  document.querySelectorAll('[data-lspromote]').forEach((b) => b.onclick = async () => { try { const r = await api('POST', '/api/lessons/promote', { id: b.dataset.lspromote }); lessonsData = r; render(); toast(`Added to AGENTS.md: ${r.bullet}`); } catch (e) { toast(e.message); } });
}
