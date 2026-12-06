let lsSelected = null;
let lsText = '';
let lsFiles = '';

function lessonKind(l) {
  return l.source === 'auto' ? (l.kind || 'auto') : (l.source || 'manual');
}

function lessonFiles(l) {
  if (Array.isArray(l.files) && l.files.length) return l.files.filter(Boolean);
  return (l.dirs || []).filter((d) => d && d !== '.');
}

function lessonKey(l) { return `lesson:${l.id}`; }
function ruleKey(r) { return `rule:${r.name}`; }

function renderLessonChipList(files) {
  if (!files.length) return '';
  return `<div class="lessons-file-chips">${files.map((f) => dsChip(f)).join('')}</div>`;
}

function renderLessonListItem(l, selectedKey) {
  const key = lessonKey(l);
  const active = key === selectedKey;
  const files = lessonFiles(l);
  const src = l.source === 'auto' && l.kind ? `${l.source} · ${l.kind}` : (l.source || 'manual');
  return `<button type="button" class="lessons-item${active ? ' lessons-selected' : ''}" data-lsselect="${esc(key)}" aria-current="${active ? 'true' : 'false'}">
    <div class="lessons-item-text">${esc(l.text)}</div>
    ${renderLessonChipList(files)}
    <div class="lessons-item-meta">
      <span class="pill">${esc(src)}</span>
      ${l.promoted ? '<span class="pill ok">rule</span>' : ''}
      ${l.resolvedAt ? '<span class="pill" title="The provider passed this kind of work here later">resolved</span>' : ''}
      <span class="note lessons-item-count">×${Number(l.count) || 1}</span>
    </div>
  </button>`;
}

function renderRuleListItem(r, selectedKey) {
  const key = ruleKey(r);
  const active = key === selectedKey;
  return `<button type="button" class="lessons-item${active ? ' lessons-selected' : ''}" data-lsselect="${esc(key)}" aria-current="${active ? 'true' : 'false'}">
    <div class="lessons-item-text"><b>${esc(r.name)}</b>${r.description ? ` — ${esc(r.description)}` : ''}</div>
    ${renderLessonChipList(r.paths || [])}
    <div class="lessons-item-meta">
      <span class="pill info">rule</span>
      ${!r.paths?.length ? '<span class="note">all files</span>' : ''}
    </div>
  </button>`;
}

function renderLessonDetail(item) {
  if (!item) {
    return dsCard({
      cls: 'lessons-detail-card',
      body: dsEmpty({
        icon: 'lessons',
        title: 'No lesson selected',
        text: 'Add a lesson or select one from the list to inspect its details and actions.',
      }),
    });
  }
  if (item.type === 'rule') {
    const r = item.value;
    const cmdHtml = typeof cmd === 'function' ? cmd('sanchalak rules new <name>') : `<pre class="cmd">${esc('sanchalak rules new <name>')}</pre>`;
    const body = `<div class="lessons-detail">
      <div class="lessons-detail-badges">
        <span class="pill info">rule</span>
        ${r.paths?.length ? '' : '<span class="note">Applies to all files</span>'}
      </div>
      ${r.description ? `<p class="lessons-detail-text">${esc(r.description)}</p>` : ''}
      ${r.paths?.length ? `<div class="lessons-detail-meta-row"><span class="lessons-meta-label">Files</span>${renderLessonChipList(r.paths)}</div>` : ''}
      ${r.body ? `<div class="lessons-detail-body-wrap"><span class="lessons-meta-label">Rule</span><pre class="lessons-rule-body mono">${esc(r.body)}</pre></div>` : ''}
      <p class="note lessons-rules-note">Rules live in <span class="mono">${esc(rulesData?.dir || '')}</span>. New rule: ${cmdHtml} Every controller gets them in its own format (<span class="mono">sanchalak rules sync</span>).</p>
    </div>`;
    return dsCard({ title: r.name, body, cls: 'lessons-detail-card' });
  }
  const l = item.value;
  const files = lessonFiles(l);
  const whenText = l.ts ? (typeof ago === 'function' ? (ago(l.ts) || l.ts) : l.ts) : '';
  const actions = `<div class="lessons-detail-acts">
    ${!l.promoted ? `<button type="button" class="btn small ${l.promote ? 'primary' : ''}" data-lspromote="${esc(l.id)}" title="Add it to AGENTS.md as a rule for every controller and worker">${l.promote ? 'Promote (seen 3+×)' : 'Promote'}</button>` : ''}
    <button type="button" class="btn small ghost" data-lsrm="${esc(l.id)}">Remove</button>
  </div>`;
  const body = `<div class="lessons-detail">
    <div class="lessons-detail-badges">
      <span class="pill">${esc(lessonKind(l))}</span>
      ${l.promoted ? dsStatus('ok', 'rule') : ''}
      ${l.resolvedAt ? '<span class="pill" title="The provider passed this kind of work here later">resolved</span>' : ''}
      <span class="note">Seen ×${Number(l.count) || 1}</span>
    </div>
    <p class="lessons-detail-text">${esc(l.text)}</p>
    <div class="lessons-detail-meta">
      <div class="lessons-detail-meta-row"><span class="lessons-meta-label">Source</span><span>${esc(l.source || 'manual')}${l.kind ? ` · ${esc(l.kind)}` : ''}</span></div>
      <div class="lessons-detail-meta-row"><span class="lessons-meta-label">Provider</span><span>${esc(l.provider || '–')}</span></div>
      <div class="lessons-detail-meta-row"><span class="lessons-meta-label">Files</span>${files.length ? renderLessonChipList(files) : '<span class="note">All files</span>'}</div>
      ${l.role ? `<div class="lessons-detail-meta-row"><span class="lessons-meta-label">Role</span><span class="mono">${esc(l.role)}</span></div>` : ''}
      ${whenText ? `<div class="lessons-detail-meta-row"><span class="lessons-meta-label">Last seen</span><span>${esc(whenText)}</span></div>` : ''}
    </div>
  </div>`;
  return dsCard({ title: 'Lesson', action: actions, body, cls: 'lessons-detail-card' });
}

Object.assign(views, {
  lessons() {
    const head = '<div class="head"><h1>Lessons &amp; rules</h1><p class="sub">What earlier work here taught and the project\'s rules, the same as <span class="mono">sanchalak lessons</span> and <span class="mono">sanchalak rules</span>.</p></div>';
    if (!lessonsData || !rulesData) {
      loadLessons();
      return head + dsSkeleton(4);
    }
    const ls = lessonsData.lessons || [];
    const rules = rulesData.rules || [];
    const items = [
      ...ls.map((l) => ({ key: lessonKey(l), type: 'lesson', value: l })),
      ...rules.map((r) => ({ key: ruleKey(r), type: 'rule', value: r })),
    ];
    const selected = items.find((it) => it.key === lsSelected) || items[0] || null;
    lsSelected = selected ? selected.key : null;

    const addForm = `<div class="lessons-add">
      <div class="lessons-add-fields">
        <input id="ls-text" placeholder="e.g. Use the existing date helpers in src/lib" value="${esc(lsText)}" aria-label="Lesson text">
        <input id="ls-files" placeholder="files or folders (optional)" value="${esc(lsFiles)}" aria-label="Files or folders">
        <button type="button" class="btn primary" id="ls-add">${icon('plus')} Add</button>
      </div>
      <p class="note lessons-add-note">Matching lessons go into later workers' prompts. A provider with 2+ unresolved failures on one kind of work moves to the back until it passes that work here again.</p>
    </div>`;

    const listBody = items.length
      ? `${ls.length ? `<div class="lessons-section-label">Lessons (${ls.length})</div><div class="lessons-list" role="list" aria-label="Lessons">${ls.map((l) => renderLessonListItem(l, lsSelected)).join('')}</div>` : ''}
         ${rules.length ? `<div class="lessons-section-label">Rules (${rules.length})</div><div class="lessons-list" role="list" aria-label="Rules">${rules.map((r) => renderRuleListItem(r, lsSelected)).join('')}</div>` : ''}`
      : dsEmpty({
        icon: 'lessons',
        title: 'No lessons or rules yet',
        text: 'sanchalak records lessons from failed checks and from your notes on retries, or you can add one above.',
      });

    const leftPane = dsCard({
      cls: 'lessons-list-card',
      body: `${addForm}<div class="lessons-list-wrap">${listBody}</div>`,
    });
    const rightPane = `<div class="lessons-detail-pane">${renderLessonDetail(selected)}</div>`;
    return `${head}<div class="lessons-split">${leftPane}${rightPane}</div>`;
  },
});

function bindLessons() {
  const lt = $('#ls-text');
  if (lt) lt.oninput = () => { lsText = lt.value; };
  const lf = $('#ls-files');
  if (lf) lf.oninput = () => { lsFiles = lf.value; };
  const la = $('#ls-add');
  if (la) la.onclick = async () => {
    try {
      const text = ($('#ls-text')?.value ?? lsText).trim();
      const files = ($('#ls-files')?.value ?? lsFiles).split(',').map((x) => x.trim()).filter(Boolean);
      lessonsData = await api('POST', '/api/lessons/add', { text, files });
      lsText = '';
      lsFiles = '';
      if (lessonsData?.lessons?.length) lsSelected = lessonKey(lessonsData.lessons[0]);
      render();
      toast('Lesson added');
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll('[data-lsselect]').forEach((b) => {
    b.onclick = () => { lsSelected = b.dataset.lsselect; render(); };
  });
  document.querySelectorAll('[data-lsrm]').forEach((b) => b.onclick = async () => {
    try {
      lessonsData = await api('POST', '/api/lessons/remove', { id: b.dataset.lsrm });
      render();
      toast('Removed');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-lspromote]').forEach((b) => b.onclick = async () => {
    try {
      const r = await api('POST', '/api/lessons/promote', { id: b.dataset.lspromote });
      lessonsData = r;
      render();
      toast(`Added to AGENTS.md: ${r.bullet}`);
    } catch (e) { toast(e.message); }
  });
}
