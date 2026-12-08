let skSelected = null;
let skSearch = '';

const SKILL_SCOPE = {
  builtin: ['built in', 'Ships with Sanchalak. Switch it off, or add a skill with the same name to override it.'],
  global: ['your library', 'All your projects'],
  project: ['this project', 'Only this project'],
};

function shortSkillPath(p) {
  const raw = String(p || '');
  if (!raw) return '';
  const norm = raw.replace(/\\/g, '/');
  const root = typeof S !== 'undefined' && S?.root ? String(S.root).replace(/[\\/]+$/, '') : '';
  if (root) {
    const rootNorm = root.replace(/\\/g, '/');
    if (norm === rootNorm) return '.';
    if (norm.startsWith(rootNorm + '/')) return `./${norm.slice(rootNorm.length + 1)}`;
  }
  const home = typeof S !== 'undefined' && S?.env?.home ? String(S.env.home).replace(/[\\/]+$/, '') : '';
  if (home) {
    const homeNorm = home.replace(/\\/g, '/');
    if (norm === homeNorm) return '~';
    if (norm.startsWith(homeNorm + '/')) {
      return typeof tilde === 'function' && S.env.home === home ? tilde(raw) : `~${norm.slice(homeNorm.length)}`;
    }
  }
  const builtin = norm.match(/(?:^|\/)(defaults\/skills\/.+)$/);
  if (builtin) return builtin[1];
  if (/^(?:\/|[A-Za-z]:\/)/.test(norm)) {
    const parts = norm.split('/').filter(Boolean);
    return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : (parts.at(-1) || norm);
  }
  return raw;
}

function skillWhen(w = {}) {
  const parts = [
    w.roles && `roles <span class="mono">${esc(w.roles)}</span>`,
    w.files && `files <span class="mono">${esc(w.files)}</span>`,
    w.text && `task text <span class="mono">/${esc(w.text)}/</span>`,
  ].filter(Boolean);
  return parts.length ? `Tasks matching ${parts.join(' and ')}` : 'Every task';
}

function skillMatchesQuery(s, q = skSearch) {
  const needle = String(q || '').trim().toLowerCase();
  if (!needle) return true;
  return `${s.name || ''} ${s.description || ''} ${s.scope || ''}`.toLowerCase().includes(needle);
}

function renderSkillToggle(s) {
  return dsToggle(`sk-on-${s.name}`, !!s.on, '').replace('<input ', `<input data-skon="${esc(s.name)}" aria-label="Use ${esc(s.name)} in this project" `);
}

function renderSkillListItem(s, selectedName) {
  const isSelected = s.name === selectedName;
  const [, scopeWhy] = SKILL_SCOPE[s.scope] || [s.scope, ''];
  const visible = skillMatchesQuery(s);
  return `<div class="skills-item${isSelected ? ' skills-selected' : ''}${s.on ? '' : ' skills-off'}" data-skitem="${esc(s.name)}"${visible ? '' : ' hidden'}>
    <button type="button" class="skills-item-btn" data-skselect="${esc(s.name)}" aria-current="${isSelected ? 'true' : 'false'}">
      <div class="skills-item-head">
        <span class="skills-item-name">${esc(s.name)}</span>
        <span class="skills-item-chips" title="${esc(scopeWhy)}">${dsChip(s.scope)}${s.overrides ? dsChip('overrides') : ''}</span>
      </div>
      <div class="skills-item-desc note">${esc(s.description || 'No description')}</div>
    </button>
    <div class="skills-item-toggle">${renderSkillToggle(s)}</div>
  </div>`;
}

function renderSkillDetail(s) {
  if (!s) return '';
  const [scopeLabel, scopeWhy] = SKILL_SCOPE[s.scope] || [s.scope, ''];
  const fullFile = s.file || '';
  const fileText = shortSkillPath(fullFile);
  const actions = `<div class="skills-detail-acts">
    <button type="button" class="btn small primary" data-skedit="${esc(s.name)}">${s.scope === 'builtin' ? 'View' : 'Edit'}</button>
    ${s.scope === 'builtin' ? '' : (skRm === s.name
      ? `<span class="skills-rm-confirm"><span class="note">Delete this skill's folder?</span><button type="button" class="btn small danger" data-skrm="${esc(s.name)}|${esc(s.scope)}">Delete</button><button type="button" class="btn small ghost" id="sk-rm-cancel">Keep</button></span>`
      : `<button type="button" class="btn small ghost" data-skrmask="${esc(s.name)}">Delete…</button>`)}
  </div>`;
  const body = `<div class="skills-detail">
    <div class="skills-detail-chips">
      <span title="${esc(scopeWhy)}">${dsChip(s.scope)}</span>
      ${dsStatus(s.on ? 'ok' : 'neutral', s.on ? 'On' : 'Off')}
      ${s.overrides ? dsChip('overrides') : ''}
      <span class="note">${esc(scopeLabel)}</span>
    </div>
    <p class="skills-detail-desc">${esc(s.description || 'No description')}</p>
    <div class="skills-detail-meta">
      <div class="skills-meta-row"><span class="skills-meta-label">When it applies</span><span>${skillWhen(s.when)}</span></div>
      <div class="skills-meta-row"><span class="skills-meta-label">File</span><span class="mono skills-meta-file"${fullFile ? ` title="${esc(fullFile)}"` : ''}>${esc(fileText)}</span></div>
    </div>
    <div class="skills-detail-text-wrap">
      <div class="skills-meta-label">SKILL.md</div>
      <pre class="skills-detail-text mono">${esc(s.text || '')}</pre>
    </div>
  </div>`;
  return dsCard({ title: s.name, action: actions, body, cls: 'skills-detail-card' });
}

function renderGhResultsHtml() {
  if (!skGh?.found) return '';
  const have = new Set((skillsData?.skills || []).filter((x) => x.scope !== 'builtin').map((x) => x.name));
  if (!skGh.found.skills.length) {
    return `<p class="note">No <span class="mono">SKILL.md</span> folders in ${esc(skGh.found.repo)}${skGh.found.sub ? ` / <span class="mono">${esc(skGh.found.sub)}</span>` : ''}.</p>`;
  }
  return `<p class="note">${skGh.found.skills.length} skill${skGh.found.skills.length === 1 ? '' : 's'} in <b>${esc(skGh.found.repo)}</b>${skGh.found.sub ? ` / <span class="mono">${esc(skGh.found.sub)}</span>` : ''}. Pick the ones to add:</p>
    <div class="skills-gh-list">${skGh.found.skills.map((x) => `<label class="skills-gh-row${x.validName ? '' : ' skills-gh-bad'}"><input type="checkbox" data-skgh="${esc(x.path)}" ${skGh.pick.has(x.path) ? 'checked' : ''} ${x.validName ? '' : 'disabled'}>
      <span><b>${esc(x.name)}</b>${have.has(x.name) ? ' <span class="pill warn" title="Installing replaces your copy">replaces yours</span>' : ''}${x.license ? ` <span class="pill">${esc(x.license.length > 40 ? x.license.slice(0, 38) + '…' : x.license)}</span>` : ''}
        <span class="note skills-gh-desc" title="${esc(x.description)}">${esc(x.description || 'No description')}</span>
        <span class="note mono skills-gh-path">${esc(x.path || '(repository root)')}${x.otherFiles ? ` · ${Number(x.otherFiles)} other file${x.otherFiles === 1 ? '' : 's'}` : ''}${x.validName ? '' : ' · name not allowed (lowercase letters, digits and dashes)'}</span></span></label>`).join('')}</div>
    <div class="callout skills-gh-warn">${icon('warn')}<div>A skill tells your agents what to do, and any scripts in its folder can run on this machine when an agent uses it. Only add skills you have read, from people you trust, and check each one's licence.</div></div>`;
}

function renderGhActionsHtml() {
  if (!skGh) return '';
  if (!skGh.found?.skills?.length) return '<div class="row"><button type="button" class="btn ghost" id="sk-gh-cancel">Cancel</button></div>';
  const validCount = skGh.found.skills.filter((x) => x.validName).length;
  return `<div class="skills-gh-actions">
    <div class="row"><label class="f" for="sk-gh-scope" style="margin:0">Add to</label><select id="sk-gh-scope"><option value="global" ${skGh.scope === 'project' ? '' : 'selected'}>Your library (all projects)</option><option value="project" ${skGh.scope === 'project' ? 'selected' : ''}>This project only</option></select></div>
    <div class="row">
      <button type="button" class="btn primary" id="sk-gh-install" ${skGh.pick.size && !skGh.busy ? '' : 'disabled'}>${skGh.busy === 'install' ? 'Installing…' : `Install ${skGh.pick.size || ''} skill${skGh.pick.size === 1 ? '' : 's'}`}</button>
      ${skGh.found.skills.length > 1 ? `<button type="button" class="btn ghost small" id="sk-gh-all">${skGh.pick.size === validCount ? 'Select none' : 'Select all'}</button>` : ''}
      <button type="button" class="btn ghost" id="sk-gh-cancel">Cancel</button>
    </div>
  </div>`;
}

function syncSkillGhDrawer() {
  const res = $('#sk-gh-results');
  const acts = $('#sk-gh-actions');
  const findBtn = $('#sk-gh-find');
  if (!res || !acts) return;
  if (findBtn) {
    findBtn.disabled = !!skGh?.busy;
    findBtn.textContent = skGh?.busy === 'find' ? 'Looking…' : 'Find skills';
  }
  res.innerHTML = renderGhResultsHtml();
  acts.innerHTML = renderGhActionsHtml();
  bindSkillsDrawer();
}

function openSkillEditDrawer(name) {
  const s = skillsData?.skills?.find((x) => x.name === name);
  if (!s) return;
  skOpen = name;
  skNew = false;
  skGh = null;
  const fullFile = s.file || '';
  const fileText = shortSkillPath(fullFile);
  const body = `<div class="skills-drawer-form">
    <textarea class="skills-editor" id="sk-text-${esc(s.name)}" rows="18" spellcheck="false" ${s.scope === 'builtin' ? 'readonly' : ''} aria-label="SKILL.md of ${esc(s.name)}">${esc(skDraft[s.name] ?? s.text)}</textarea>
    ${s.scope === 'builtin' ? `<p class="note">Built in, so read-only. To change it, create a skill named <span class="mono">${esc(s.name)}</span> in your library: yours overrides this one.</p>` : ''}
  </div>`;
  const actions = s.scope === 'builtin'
    ? '<div class="row"><button type="button" class="btn" data-drawer-close>Close</button></div>'
    : `<div class="row"><button type="button" class="btn primary" data-sksave="${esc(s.name)}">Save</button><button type="button" class="btn ghost" data-drawer-close>Close</button></div>`;
  openDrawer(dsDrawer({
    id: 'sk-edit-drawer',
    title: s.scope === 'builtin' ? s.name : `Edit ${s.name}`,
    sub: `<span class="mono"${fullFile ? ` title="${esc(fullFile)}"` : ''}>${esc(fileText)}</span>`,
    body,
    actions,
  }), { onClose: () => { skOpen = null; } });
  bindSkillsDrawer();
}

function openSkillNewDrawer() {
  skNew = true;
  skGh = null;
  skOpen = null;
  const body = `<div class="skills-drawer-form">
    <div><label class="f" for="sk-name">Name</label><input id="sk-name" placeholder="php-conventions" autocomplete="off" spellcheck="false"></div>
    <div><label class="f" for="sk-scope">Save to</label><select id="sk-scope"><option value="global">Your library (all projects)</option><option value="project">This project only</option></select></div>
    <div><label class="f" for="sk-desc">What it covers and when to use it</label><input id="sk-desc" placeholder="Our PHP conventions: PSR-12, typed properties, no static helpers"></div>
    <div><label class="f" for="sk-roles">Only for roles <span class="note">(optional)</span></label><input id="sk-roles" placeholder="build, fix"></div>
    <div><label class="f" for="sk-files">Only for files <span class="note">(optional)</span></label><input id="sk-files" placeholder="**/*.php"></div>
    <div><label class="f" for="sk-text">Only when the task says <span class="note">(optional regex)</span></label><input id="sk-text" placeholder="migration|schema"></div>
    <p class="note">Leave all three "only" fields empty to give it to every task. You write the instructions next.</p>
  </div>`;
  const actions = '<div class="row"><button type="button" class="btn primary" id="sk-create">Create and edit</button><button type="button" class="btn ghost" id="sk-new-cancel">Cancel</button></div>';
  openDrawer(dsDrawer({ id: 'sk-new-drawer', title: 'New skill', body, actions }), { onClose: () => { skNew = false; } });
  bindSkillsDrawer();
  $('#sk-name')?.focus();
}

function openSkillGhDrawer() {
  skGh = skGh || { url: '', busy: null, found: null, pick: new Set(), scope: 'global' };
  skNew = false;
  skOpen = null;
  const body = `<div class="skills-drawer-form">
    <p class="note">Paste a repository, or a link to one folder in it. Sanchalak downloads a copy, lists the skills it holds, and adds the ones you pick.</p>
    <div class="skills-gh-url-row"><input id="sk-gh-url" type="text" inputmode="url" placeholder="https://github.com/anthropics/skills" value="${esc(skGh.url)}" aria-label="GitHub link" spellcheck="false" autocomplete="off">
      <button type="button" class="btn" id="sk-gh-find" ${skGh.busy ? 'disabled' : ''}>${skGh.busy === 'find' ? 'Looking…' : 'Find skills'}</button></div>
    <div id="sk-gh-results">${renderGhResultsHtml()}</div>
  </div>`;
  const actions = `<div id="sk-gh-actions">${renderGhActionsHtml()}</div>`;
  openDrawer(dsDrawer({ id: 'sk-gh-drawer', title: 'Install skills from GitHub', body, actions }), { onClose: () => { skGh = null; } });
  bindSkillsDrawer();
  $('#sk-gh-url')?.focus();
}

function bindSkillsDrawer() {
  const ghc = $('#sk-gh-cancel');
  if (ghc) ghc.onclick = () => { skGh = null; closeDrawer(); };
  const ghu = $('#sk-gh-url');
  if (ghu) {
    ghu.oninput = () => { if (skGh) skGh.url = ghu.value; };
    ghu.onkeydown = (e) => { if (e.key === 'Enter') $('#sk-gh-find')?.click(); };
  }
  const ghs = $('#sk-gh-scope');
  if (ghs) ghs.onchange = () => { if (skGh) skGh.scope = ghs.value; };
  const ghf = $('#sk-gh-find');
  if (ghf) ghf.onclick = async () => {
    const url = (skGh?.url || $('#sk-gh-url')?.value || '').trim();
    if (!/^https:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/i.test(url)) {
      toast('Paste a GitHub link, like https://github.com/anthropics/skills');
      $('#sk-gh-url')?.focus();
      return;
    }
    skGh.url = url;
    skGh.busy = 'find';
    skGh.found = null;
    syncSkillGhDrawer();
    try {
      const f = await api('POST', '/api/skills/github', { url });
      skGh.found = f;
      const valid = f.skills.filter((x) => x.validName);
      skGh.pick = new Set(valid.length === 1 ? [valid[0].path] : []);
    } catch (e) {
      toast(e.message, 6000);
    }
    if (skGh) {
      skGh.busy = null;
      syncSkillGhDrawer();
    }
  };
  document.querySelectorAll('[data-skgh]').forEach((c) => {
    c.onchange = () => {
      if (!skGh) return;
      if (c.checked) skGh.pick.add(c.dataset.skgh);
      else skGh.pick.delete(c.dataset.skgh);
      syncSkillGhDrawer();
    };
  });
  const gha = $('#sk-gh-all');
  if (gha) gha.onclick = () => {
    if (!skGh?.found) return;
    const ok = skGh.found.skills.filter((x) => x.validName).map((x) => x.path);
    skGh.pick = new Set(skGh.pick.size === ok.length ? [] : ok);
    syncSkillGhDrawer();
  };
  const ghi = $('#sk-gh-install');
  if (ghi) ghi.onclick = async () => {
    if (!skGh) return;
    skGh.busy = 'install';
    syncSkillGhDrawer();
    try {
      const r = await api('POST', '/api/skills/github/install', { url: skGh.url.trim(), paths: [...skGh.pick], scope: skGh.scope });
      skillsData = r;
      if (r.added?.length) skSelected = r.added[0];
      skGh = null;
      closeDrawer();
      render();
      toast(`Installed ${r.added.join(', ')}`, 5000);
    } catch (e) {
      if (skGh) {
        skGh.busy = null;
        syncSkillGhDrawer();
      }
      toast(e.message, 6000);
    }
  };

  const skc = $('#sk-new-cancel');
  if (skc) skc.onclick = () => { skNew = false; closeDrawer(); };
  const skn = $('#sk-create');
  if (skn) skn.onclick = async () => {
    const name = ($('#sk-name')?.value || '').trim();
    const v = (id) => ($(id)?.value || '').trim();
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) {
      toast('Use lowercase letters, digits and dashes for the name (e.g. php-conventions)');
      $('#sk-name')?.focus();
      return;
    }
    const text = v('#sk-text');
    if (text) {
      try { new RegExp(text); }
      catch { toast('"Only when the task says" is not a valid regex'); $('#sk-text')?.focus(); return; }
    }
    const ok = await skillsCall('/api/skills/new', { name, scope: $('#sk-scope')?.value || 'global', description: v('#sk-desc'), roles: v('#sk-roles'), files: v('#sk-files'), text }, `Created ${name}`);
    if (ok) {
      skNew = false;
      skSelected = name;
      closeDrawer();
      render();
      openSkillEditDrawer(name);
      document.getElementById(`sk-text-${name}`)?.focus();
    }
  };

  document.querySelectorAll('textarea[id^="sk-text-"]').forEach((t) => {
    t.oninput = () => { skDraft[t.id.slice(8)] = t.value; };
  });
  document.querySelectorAll('[data-sksave]').forEach((b) => {
    b.onclick = async () => {
      const n = b.dataset.sksave;
      const el = document.getElementById(`sk-text-${n}`);
      const text = skDraft[n] ?? el?.value ?? '';
      if (await skillsCall('/api/skills/save', { name: n, text }, `Saved ${n}`)) delete skDraft[n];
    };
  });
}

Object.assign(views, {
  skills() {
    const head = `<div class="head"><h1>Skills</h1><span class="spacer"></span><div class="skills-head-acts"><button type="button" class="btn" id="sk-sync" title="Copy the skills that are on into .claude/skills and .agents/skills, and remove copies of ones that are off">${icon('refresh')} Sync</button><button type="button" class="btn" id="sk-gh-open">${icon('ext')} From GitHub</button><button type="button" class="btn primary" id="sk-new-open">${icon('plus')} New skill</button></div>
      <p class="sub">One skill library for your controller and every worker. Skills that are on are copied into <span class="mono">.claude/skills</span> and <span class="mono">.agents/skills</span> for agents, and API workers get the text of the ones that match their task.</p></div>`;
    if (!skillsData) { loadSkills(); return head + dsSkeleton(4); }
    const list = skillsData.skills || [];
    const rawGlobalDir = skillsData.dirs?.global || '';
    const rawProjectDir = skillsData.dirs?.project || '';
    const globalDir = shortSkillPath(rawGlobalDir);
    const projectDir = shortSkillPath(rawProjectDir);
    const dirsNote = `<p class="note skills-dirs">Libraries: yours in <span class="mono"${rawGlobalDir ? ` title="${esc(rawGlobalDir)}"` : ''}>${esc(globalDir)}</span>, this project's in <span class="mono"${rawProjectDir ? ` title="${esc(rawProjectDir)}"` : ''}>${esc(projectDir)}</span>. The same from the terminal: <span class="mono">sanchalak skills</span>.</p>`;
    if (!list.length) {
      skSelected = null;
      const empty = dsEmpty({
        icon: 'skills',
        title: 'No skills yet',
        text: 'A skill is a SKILL.md with instructions your workers follow: conventions, steps, examples. Create one, or add a folder with sanchalak skills add <folder>.',
        action: { label: 'New skill', attrs: { 'data-sknew': '1' } },
      });
      return `${head}${dsCard({ body: empty, cls: 'skills-empty-card' })}${dirsNote}`;
    }
    const visible = list.filter((s) => skillMatchesQuery(s));
    const selected = list.find((s) => s.name === skSelected) || visible[0] || list[0];
    skSelected = selected.name;
    const onCount = list.filter((s) => s.on).length;
    const listCard = dsCard({
      cls: 'skills-list-card',
      body: `<div class="skills-list-top">
        <input type="search" id="sk-search" class="skills-search" placeholder="Search skills…" value="${esc(skSearch)}" aria-label="Search skills" autocomplete="off">
        <span class="note skills-count" id="sk-count">${onCount} of ${list.length} on</span>
      </div>
      <div class="skills-list" role="list" aria-label="Skills">
        ${list.map((s) => renderSkillListItem(s, selected.name)).join('')}
      </div>
      <p class="note skills-search-empty" id="sk-search-empty"${visible.length ? ' hidden' : ''}>No skills match "${esc(skSearch)}".</p>`,
    });
    return `${head}<div class="skills-split">${listCard}<div class="skills-detail-pane">${renderSkillDetail(selected)}</div></div>${dirsNote}`;
  },
});

function bindSkills() {
  const gho = $('#sk-gh-open');
  if (gho) gho.onclick = () => openSkillGhDrawer();
  const sko = $('#sk-new-open');
  if (sko) sko.onclick = () => openSkillNewDrawer();
  document.querySelectorAll('[data-sknew]').forEach((b) => { b.onclick = () => openSkillNewDrawer(); });
  const sks = $('#sk-sync');
  if (sks) sks.onclick = () => skillsCall('/api/skills/sync', {}, 'Synced');

  const sq = $('#sk-search');
  if (sq) sq.oninput = () => {
    skSearch = sq.value;
    let shown = 0;
    document.querySelectorAll('[data-skitem]').forEach((el) => {
      const s = skillsData?.skills?.find((x) => x.name === el.dataset.skitem);
      const ok = s ? skillMatchesQuery(s, skSearch) : true;
      el.hidden = !ok;
      if (ok) shown++;
    });
    const empty = $('#sk-search-empty');
    if (empty) {
      empty.textContent = `No skills match "${skSearch}".`;
      empty.hidden = shown > 0;
    }
  };

  document.querySelectorAll('[data-skselect]').forEach((b) => {
    b.onclick = () => { skSelected = b.dataset.skselect; skRm = null; render(); };
  });
  document.querySelectorAll('[data-skon]').forEach((c) => {
    c.onchange = () => skillsCall('/api/skills/toggle', { name: c.dataset.skon, on: c.checked }, `${c.dataset.skon} ${c.checked ? 'on' : 'off'} for this project`);
  });
  document.querySelectorAll('[data-skedit]').forEach((b) => {
    b.onclick = () => openSkillEditDrawer(b.dataset.skedit);
  });
  document.querySelectorAll('[data-skrmask]').forEach((b) => {
    b.onclick = () => { skRm = b.dataset.skrmask; render(); };
  });
  const skx = $('#sk-rm-cancel');
  if (skx) skx.onclick = () => { skRm = null; render(); };
  document.querySelectorAll('[data-skrm]').forEach((b) => {
    b.onclick = async () => {
      const [name, scope] = b.dataset.skrm.split('|');
      if (await skillsCall('/api/skills/remove', { name, scope }, `Deleted ${name}`)) {
        skRm = null;
        if (skSelected === name) skSelected = null;
        if (skOpen === name) { skOpen = null; closeDrawer(); }
        delete skDraft[name];
        render();
      }
    };
  });

  bindSkillsDrawer();
}
