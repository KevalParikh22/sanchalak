Object.assign(views, {
  skills() {
    const head = `<div class="head"><h1>Skills</h1><span class="spacer"></span><button class="btn" id="sk-gh-open">${icon('ext')} From GitHub</button><button class="btn primary" id="sk-new-open">${icon('plus')} New skill</button>
      <p class="sub">One skill library for your controller and every worker. Skills that are on are copied into <span class="mono">.claude/skills</span> and <span class="mono">.agents/skills</span> for agents, and API workers get the text of the ones that match their task.</p></div>`;
    if (!skillsData) { loadSkills(); return head + '<div class="skel t" aria-busy="true"></div>'; }
    const SCOPE = { builtin: ['built in', 'Ships with Sanchalak. Switch it off, or add a skill with the same name to override it.'], global: ['your library', 'All your projects'], project: ['this project', 'Only this project'] };
    const when = (w) => {
      const c = [w.roles && `roles <span class="mono">${esc(w.roles)}</span>`, w.files && `files <span class="mono">${esc(w.files)}</span>`, w.text && `task text <span class="mono">/${esc(w.text)}/</span>`].filter(Boolean);
      return c.length ? `Tasks matching ${c.join(' and ')}` : 'Every task';
    };
    const form = skNew ? `<div class="card"><h2>New skill</h2>
      <div class="fields">
        <div><label class="f" for="sk-name">Name</label><input id="sk-name" placeholder="php-conventions" autocomplete="off" spellcheck="false"></div>
        <div><label class="f" for="sk-scope">Save to</label><select id="sk-scope"><option value="global">Your library (all projects)</option><option value="project">This project only</option></select></div>
        <div style="grid-column:1/-1"><label class="f" for="sk-desc">What it covers and when to use it</label><input id="sk-desc" placeholder="Our PHP conventions: PSR-12, typed properties, no static helpers"></div>
        <div><label class="f" for="sk-roles">Only for roles <span class="note">(optional)</span></label><input id="sk-roles" placeholder="build, fix"></div>
        <div><label class="f" for="sk-files">Only for files <span class="note">(optional)</span></label><input id="sk-files" placeholder="**/*.php"></div>
        <div><label class="f" for="sk-text">Only when the task says <span class="note">(optional regex)</span></label><input id="sk-text" placeholder="migration|schema"></div>
      </div>
      <p class="note">Leave all three "only" fields empty to give it to every task. You write the instructions next.</p>
      <div class="row"><button class="btn primary" id="sk-create">Create and edit</button><button class="btn ghost" id="sk-new-cancel">Cancel</button></div></div>` : '';
    const have = new Set(skillsData.skills.filter((x) => x.scope !== 'builtin').map((x) => x.name));
    const gh = !skGh ? '' : `<div class="card"><h2>Install skills from GitHub</h2>
      <p class="note" style="margin-top:-4px">Paste a repository, or a link to one folder in it. Sanchalak downloads a copy, lists the skills it holds, and adds the ones you pick.</p>
      <div class="row"><input id="sk-gh-url" type="text" inputmode="url" placeholder="https://github.com/anthropics/skills" value="${esc(skGh.url)}" style="flex:1;min-width:220px" aria-label="GitHub link" spellcheck="false" autocomplete="off">
        <button class="btn" id="sk-gh-find" ${skGh.busy ? 'disabled' : ''}>${skGh.busy === 'find' ? 'Looking…' : 'Find skills'}</button><button class="btn ghost" id="sk-gh-cancel">Cancel</button></div>
      ${skGh.found ? (skGh.found.skills.length ? `<p class="note" style="margin:12px 0 6px">${skGh.found.skills.length} skill${skGh.found.skills.length === 1 ? '' : 's'} in <b>${esc(skGh.found.repo)}</b>${skGh.found.sub ? ` / <span class="mono">${esc(skGh.found.sub)}</span>` : ''}. Pick the ones to add:</p>
        <div class="ghlist">${skGh.found.skills.map((x) => `<label class="ghrow ${x.validName ? '' : 'bad'}"><input type="checkbox" data-skgh="${esc(x.path)}" ${skGh.pick.has(x.path) ? 'checked' : ''} ${x.validName ? '' : 'disabled'}>
          <span><b>${esc(x.name)}</b>${have.has(x.name) ? ' <span class="pill warn" title="Installing replaces your copy">replaces yours</span>' : ''}${x.license ? ` <span class="pill">${esc(x.license.length > 40 ? x.license.slice(0, 38) + '…' : x.license)}</span>` : ''}
            <span class="note ghdesc" title="${esc(x.description)}">${esc(x.description || 'No description')}</span>
            <span class="note mono" style="display:block">${esc(x.path || '(repository root)')}${x.otherFiles ? ` · ${x.otherFiles} other file${x.otherFiles === 1 ? '' : 's'}` : ''}${x.validName ? '' : ' · name not allowed (lowercase letters, digits and dashes)'}</span></span></label>`).join('')}</div>
        <div class="callout" style="margin:12px 0">${icon('warn')}<div>A skill tells your agents what to do, and any scripts in its folder can run on this machine when an agent uses it. Only add skills you have read, from people you trust, and check each one's licence.</div></div>
        <div class="row"><label class="f" for="sk-gh-scope" style="margin:0">Add to</label><select id="sk-gh-scope" style="max-width:260px"><option value="global" ${skGh.scope === 'project' ? '' : 'selected'}>Your library (all projects)</option><option value="project" ${skGh.scope === 'project' ? 'selected' : ''}>This project only</option></select>
          <button class="btn primary" id="sk-gh-install" ${skGh.pick.size && !skGh.busy ? '' : 'disabled'}>${skGh.busy === 'install' ? 'Installing…' : `Install ${skGh.pick.size || ''} skill${skGh.pick.size === 1 ? '' : 's'}`}</button>
          ${skGh.found.skills.length > 1 ? `<button class="btn ghost small" id="sk-gh-all">${skGh.pick.size === skGh.found.skills.filter((x) => x.validName).length ? 'Select none' : 'Select all'}</button>` : ''}</div>`
        : `<p class="note" style="margin-top:12px">No <span class="mono">SKILL.md</span> folders in ${esc(skGh.found.repo)}${skGh.found.sub ? ` / ${esc(skGh.found.sub)}` : ''}.</p>`) : ''}</div>`;
    const list = skillsData.skills;
    const row = (s) => { const [scope, scopeWhy] = SCOPE[s.scope] || [s.scope, '']; const open = skOpen === s.name;
      return `<div class="skill ${s.on ? '' : 'off'}">
        <div class="skill-main">
          <label class="switch" title="${s.on ? 'On' : 'Off'} for this project"><input type="checkbox" data-skon="${esc(s.name)}" ${s.on ? 'checked' : ''} aria-label="Use ${esc(s.name)} in this project"><span></span></label>
          <div class="skill-txt"><div class="row" style="gap:8px"><b>${esc(s.name)}</b><span class="pill" title="${esc(scopeWhy)}">${scope}</span>${s.overrides ? '<span class="pill info" title="A skill with the same name exists in a wider library; this one wins">overrides</span>' : ''}</div>
            <div class="note">${esc(s.description || 'No description')}</div>
            <div class="note">${when(s.when)}</div></div>
          <button class="btn small ghost" data-skedit="${esc(s.name)}" aria-expanded="${open}">${s.scope === 'builtin' ? 'View' : 'Edit'}</button>
        </div>
        ${open ? `<div class="skill-edit">
          <textarea id="sk-text-${esc(s.name)}" rows="16" spellcheck="false" ${s.scope === 'builtin' ? 'readonly' : ''} aria-label="SKILL.md of ${esc(s.name)}">${esc(skDraft[s.name] ?? s.text)}</textarea>
          <div class="row">${s.scope === 'builtin' ? `<span class="note">Built in, so read-only. To change it, create a skill named <span class="mono">${esc(s.name)}</span> in your library: yours overrides this one.</span>`
            : `<button class="btn primary small" data-sksave="${esc(s.name)}">Save</button><span class="note mono">${esc(tilde(s.file))}</span><span class="spacer"></span>
               ${skRm === s.name ? `<span class="note">Delete this skill's folder?</span><button class="btn small danger" data-skrm="${esc(s.name)}|${esc(s.scope)}">Delete</button><button class="btn small ghost" id="sk-rm-cancel">Keep</button>` : `<button class="btn small ghost" data-skrmask="${esc(s.name)}">Delete…</button>`}`}</div></div>` : ''}
      </div>`; };
    const on = list.filter((s) => s.on).length;
    return `${head}${gh}${form}
      <div class="card"><div class="row" style="margin-bottom:6px"><h2 style="margin:0">Library</h2><span class="note">${on} of ${list.length} on in this project</span><span class="spacer"></span>
        <button class="btn small" id="sk-sync" title="Copy the skills that are on into .claude/skills and .agents/skills, and remove copies of ones that are off">↻ Sync to agents</button></div>
        ${list.length ? list.map(row).join('') : `<div class="empty">${icon('skills')}<h2>No skills yet</h2><p class="note">A skill is a SKILL.md with instructions your workers follow: conventions, steps, examples. Create one, or add a folder with <span class="mono">sanchalak skills add &lt;folder&gt;</span>.</p></div>`}</div>
      <p class="note">Libraries: yours in <span class="mono">${esc(tilde(skillsData.dirs.global))}</span>, this project's in <span class="mono">${esc(tilde(skillsData.dirs.project))}</span>. The same from the terminal: <span class="mono">sanchalak skills</span>.</p>`;
  },
});
function bindSkills() {
  // Skills
  const gho = $('#sk-gh-open'); if (gho) gho.onclick = () => { skGh = skGh || { url: '', busy: null, found: null, pick: new Set(), scope: 'global' }; skNew = false; render(); $('#sk-gh-url').focus(); };
  const ghc = $('#sk-gh-cancel'); if (ghc) ghc.onclick = () => { skGh = null; render(); };
  const ghu = $('#sk-gh-url'); if (ghu) { ghu.oninput = () => { skGh.url = ghu.value; }; ghu.onkeydown = (e) => { if (e.key === 'Enter') $('#sk-gh-find').click(); }; }
  const ghs = $('#sk-gh-scope'); if (ghs) ghs.onchange = () => { skGh.scope = ghs.value; };
  const ghf = $('#sk-gh-find'); if (ghf) ghf.onclick = async () => {
    const url = skGh.url.trim(); if (!/^https:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/i.test(url)) { toast('Paste a GitHub link, like https://github.com/anthropics/skills'); ghu.focus(); return; }
    skGh.busy = 'find'; skGh.found = null; render();
    try { const f = await api('POST', '/api/skills/github', { url }); skGh.found = f; skGh.pick = new Set(f.skills.filter((x) => x.validName).length === 1 ? f.skills.filter((x) => x.validName).map((x) => x.path) : []); }
    catch (e) { toast(e.message, 6000); }
    skGh.busy = null; render();
  };
  document.querySelectorAll('[data-skgh]').forEach((c) => c.onchange = () => { if (c.checked) skGh.pick.add(c.dataset.skgh); else skGh.pick.delete(c.dataset.skgh); render(); });
  const gha = $('#sk-gh-all'); if (gha) gha.onclick = () => { const ok = skGh.found.skills.filter((x) => x.validName).map((x) => x.path); skGh.pick = new Set(skGh.pick.size === ok.length ? [] : ok); render(); };
  const ghi = $('#sk-gh-install'); if (ghi) ghi.onclick = async () => {
    skGh.busy = 'install'; render();
    try { const r = await api('POST', '/api/skills/github/install', { url: skGh.url.trim(), paths: [...skGh.pick], scope: skGh.scope }); skillsData = r; skGh = null; render(); toast(`Installed ${r.added.join(', ')}`, 5000); }
    catch (e) { skGh.busy = null; render(); toast(e.message, 6000); }
  };
  const sko = $('#sk-new-open'); if (sko) sko.onclick = () => { skNew = true; skGh = null; render(); $('#sk-name').focus(); };
  const skc = $('#sk-new-cancel'); if (skc) skc.onclick = () => { skNew = false; render(); };
  const skn = $('#sk-create'); if (skn) skn.onclick = async () => {
    const name = $('#sk-name').value.trim(), v = (id) => $(id).value.trim();
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) { toast('Use lowercase letters, digits and dashes for the name (e.g. php-conventions)'); $('#sk-name').focus(); return; }
    const text = v('#sk-text'); if (text) { try { new RegExp(text); } catch { toast('"Only when the task says" is not a valid regex'); return; } }
    const ok = await skillsCall('/api/skills/new', { name, scope: $('#sk-scope').value, description: v('#sk-desc'), roles: v('#sk-roles'), files: v('#sk-files'), text }, `Created ${name}`);
    if (ok) { skNew = false; skOpen = name; render(); document.getElementById(`sk-text-${name}`)?.focus(); }
  };
  document.querySelectorAll('[data-skon]').forEach((c) => c.onchange = () => skillsCall('/api/skills/toggle', { name: c.dataset.skon, on: c.checked }, `${c.dataset.skon} ${c.checked ? 'on' : 'off'} for this project`));
  document.querySelectorAll('[data-skedit]').forEach((b) => b.onclick = () => { skOpen = skOpen === b.dataset.skedit ? null : b.dataset.skedit; skRm = null; render(); });
  document.querySelectorAll('textarea[id^="sk-text-"]').forEach((t) => t.oninput = () => { skDraft[t.id.slice(8)] = t.value; });
  document.querySelectorAll('[data-sksave]').forEach((b) => b.onclick = async () => { const n = b.dataset.sksave; if (await skillsCall('/api/skills/save', { name: n, text: skDraft[n] ?? $(`#sk-text-${n}`).value }, `Saved ${n}`)) delete skDraft[n]; });
  document.querySelectorAll('[data-skrmask]').forEach((b) => b.onclick = () => { skRm = b.dataset.skrmask; render(); });
  const skx = $('#sk-rm-cancel'); if (skx) skx.onclick = () => { skRm = null; render(); };
  document.querySelectorAll('[data-skrm]').forEach((b) => b.onclick = async () => { const [name, scope] = b.dataset.skrm.split('|'); if (await skillsCall('/api/skills/remove', { name, scope }, `Deleted ${name}`)) { skRm = null; skOpen = null; delete skDraft[name]; render(); } });
  const sks = $('#sk-sync'); if (sks) sks.onclick = () => skillsCall('/api/skills/sync', {}, 'Synced');
}
