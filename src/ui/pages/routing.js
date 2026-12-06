let rtAddOpen = false;
let rtDrag = null;

const ROLE_ICONS = {
  build: 'terminal',
  fix: 'zap',
  test: 'flask',
  docs: 'file',
  review: 'diff',
  ask: 'help',
};

function renderRoleChip(role, name, index, total) {
  const st = statusOf(name);
  const dotStatus = st.cls || 'neutral';
  return `<div class="routing-chip" draggable="true" tabindex="0" role="listitem" data-role="${esc(role)}" data-index="${index}" data-provider="${esc(name)}" aria-label="${esc(name)} (${esc(st.label)}), ${index + 1} of ${total}. Press Alt+Left or Alt+Right to move.">
    <span class="routing-grip" aria-hidden="true">${icon('grip')}</span>
    ${kindIcon(name)}
    <span class="routing-chip-name ds-mono">${esc(name)}</span>
    ${dsDot(dotStatus, `${st.label}: ${st.why}`)}
    <button type="button" class="routing-mv" data-mv="${esc(role)}|${index}|-1" ${index === 0 ? 'disabled' : ''} aria-label="Move ${esc(name)} left">${icon('chev-left')}</button>
    <button type="button" class="routing-mv" data-mv="${esc(role)}|${index}|1" ${index === total - 1 ? 'disabled' : ''} aria-label="Move ${esc(name)} right">${icon('chev-right')}</button>
    <button type="button" class="ds-chip-remove routing-rm" data-rm="${esc(role)}|${index}" aria-label="Remove ${esc(name)}">${icon('x')}</button>
  </div>`;
}

function renderRoleRow(role, chain, provNames) {
  const meta = S.roles?.[role] || {};
  const label = meta.label || role;
  const isRead = meta.mode === 'read';
  const modeChip = `<span class="ds-chip routing-mode ${isRead ? 'is-read' : 'is-write'}">${isRead ? 'read-only' : 'edits files'}</span>`;
  const avail = provNames.filter((n) => !chain.includes(n));
  const chips = chain.map((n, i) => `${i ? `<span class="routing-arrow" aria-hidden="true">${icon('arrow-right')}</span>` : ''}${renderRoleChip(role, n, i, chain.length)}`).join('');
  const addChip = `<div class="routing-add">
    <select class="routing-addsel" data-addsel="${esc(role)}" aria-label="Add a provider to ${esc(label)}" ${avail.length ? '' : 'disabled'}>
      <option value="">${avail.length ? '+ Add' : 'All added'}</option>
      ${avail.map((n) => `<option value="${esc(n)}">${esc(n)}${W.providers?.[n]?.enabled ? '' : ' (off)'}</option>`).join('')}
    </select>
  </div>`;
  return `<div class="routing-role-row" data-role-row="${esc(role)}">
    <div class="routing-role-info">
      <span class="routing-role-title">${icon(ROLE_ICONS[role] || 'roles')}<span>${esc(label)}</span></span>
      ${modeChip}
    </div>
    <div class="routing-chain" role="list" aria-label="${esc(label)} worker chain" data-chain-role="${esc(role)}">
      ${chips || '<span class="note routing-empty-chain">No workers: the controller does this role itself.</span>'}
      ${addChip}
    </div>
  </div>`;
}

function renderRuleWhen(r) {
  const parts = [
    r.role && `role ${esc([].concat(r.role).map((x) => S.roles?.[x]?.label || x).join(', '))}`,
    r.files && `files matching <span class="mono">${esc([].concat(r.files).join(', '))}</span>`,
    r.text && `task text matching <span class="mono">/${esc(r.text)}/</span>`,
  ].filter(Boolean);
  return `${parts.join(' and ') || 'any task'}${r.from ? ` <span class="note">· ${esc(r.from)}</span>` : ''}`;
}

function renderRuleProviders(provider) {
  const list = [].concat(provider || []).filter(Boolean);
  return `<div class="routing-cell-chips">${list.map((p) => {
    const st = statusOf(p);
    return `<span class="ds-chip routing-prov-chip" title="${esc(st.why)}">${dsDot(st.cls || 'neutral', st.label)}<span class="ds-mono">${esc(p)}</span></span>`;
  }).join('')}</div>`;
}

function renderRuleRoles(role) {
  const list = [].concat(role || []).filter(Boolean);
  if (!list.length) return `<div class="routing-cell-chips">${dsChip('All roles')}</div>`;
  return `<div class="routing-cell-chips">${list.map((x) => dsChip(S.roles?.[x]?.label || x)).join('')}</div>`;
}

Object.assign(views, {
  routing() {
    const routes = Array.isArray(W.routes) ? W.routes : [];
    const provNames = Object.keys(W.providers || {});
    loadRtLib();
    const roleOpts = (sel = '') => `<option value="">any role</option>${Object.keys(S.roles || {}).map((r) => `<option value="${esc(r)}" ${sel === r ? 'selected' : ''}>${esc(S.roles[r].label)}</option>`).join('')}`;
    const head = `<div class="head"><h1>Routing</h1><span class="spacer"></span>${dirty ? dsStatus('warn', 'unsaved') : ''}<p class="sub">Each role tries its workers left to right and moves on when one is rate-limited or fails.</p></div>`;

    const chainsCard = dsCard({
      title: 'Role chains',
      cls: 'routing-chains-card',
      body: `<div class="routing-roles">${Object.entries(W.roles || {}).map(([r, chain]) => renderRoleRow(r, Array.isArray(chain) ? chain : [], provNames)).join('')}</div>`,
    });

    const ruleRows = routes.map((r, i) => ({
      when: renderRuleWhen(r),
      to: renderRuleProviders(r.provider),
      roles: renderRuleRoles(r.role),
      actions: `<span class="routing-row-acts">
        <button type="button" class="btn icon ghost small" data-rtmv="${i}|-1" ${i ? '' : 'disabled'} aria-label="Move rule ${i + 1} up">${icon('up')}</button>
        <button type="button" class="btn icon ghost small" data-rtmv="${i}|1" ${i < routes.length - 1 ? '' : 'disabled'} aria-label="Move rule ${i + 1} down">${icon('down')}</button>
        <button type="button" class="btn icon ghost small" data-rtrm="${i}" aria-label="Remove rule ${i + 1}">${icon('x')}</button>
      </span>`,
    }));

    const rulesTable = `<div class="routing-rules-table">${dsTable({
      cols: [
        { key: 'when', label: 'When' },
        { key: 'to', label: 'Send first to', width: '26%' },
        { key: 'roles', label: 'Applies to', width: '18%' },
        { key: 'actions', label: '', align: 'right', width: '104px' },
      ],
      rows: ruleRows,
      empty: 'No rules yet. Without them the smart selector orders each chain.',
    })}</div>`;

    const enabledProvs = provNames.filter((n) => W.providers?.[n]?.enabled);
    const addForm = `<div class="routing-panel" id="rt-add-panel" ${rtAddOpen ? '' : 'hidden'}>
      <div class="routing-panel-head"><h3>Add rule</h3><a class="note" href="${ROUTING_GUIDE}" target="_blank" rel="noopener">${icon('guide')} Routing guide</a></div>
      <div class="routing-form-grid">
        <div><label class="f" for="rt-role">Role</label><select id="rt-role">${roleOpts()}</select></div>
        <div><label class="f" for="rt-files">Files (glob)</label><input type="text" id="rt-files" placeholder="src/frontend/**"></div>
        <div><label class="f" for="rt-text">Task text (regex)</label><input type="text" id="rt-text" placeholder="migration|schema"></div>
        <div><label class="f" for="rt-prov">Provider</label><select id="rt-prov">${enabledProvs.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></div>
      </div>
      <div class="row routing-panel-foot">
        <button type="button" class="btn primary small" id="rt-add">${icon('plus')} Add rule</button>
        <span class="note">Fill in at least one condition. <span class="mono">**</span> spans folders and <span class="mono">*.sql</span> matches anywhere. Task text is case-insensitive regex.</span>
      </div>
    </div>`;

    const libPanel = `<details class="more routing-libd" id="rt-libd" ${rtLibOpen ? 'open' : ''} ${rtLibOpen ? '' : 'hidden'}>
      <summary>${icon('list')} Rule library: ${rtLib ? rtLib.length : ''} ready-made rules</summary>
      ${rtLib ? `<div class="row routing-lib-bar"><button type="button" class="btn small primary" id="rt-starter" ${rtLib.filter((t) => t.starter && !t.added && !t.missing).length ? '' : 'disabled'}>${icon('plus')} Add starter set</button><span class="note">★ rules: security, database, infrastructure, small edits, docs.</span></div>
      <div class="lib">${rtLib.map((t) => `<div class="item"><div class="row"><b>${t.starter ? '★ ' : ''}${esc(t.label)}</b><span class="spacer"></span>
        ${t.added ? '<span class="pill ok">added</span>' : t.missing ? `<span class="note">${esc(t.missing)}</span>` : `<button type="button" class="btn small" data-rtlib="${esc(t.id)}">${icon('plus')} Add</button>`}
        <button type="button" class="btn small ghost" data-rtedit="${esc(t.id)}" title="Copy into the form above to change it first">Customize</button></div>
        <span class="note">${esc(t.why)}</span>
        <span class="note">${renderRuleWhen(t.route)} → <b>${esc([].concat(t.route.provider).join(', ') || t.want)}</b></span></div>`).join('')}</div>` : '<p class="note">Loading…</p>'}
    </details>`;

    const rulesCard = dsCard({
      title: 'Rules',
      action: `<div class="routing-card-acts">
        <a class="routing-lib-link" href="#rt-libd" id="rt-lib-toggle" role="button" aria-expanded="${rtLibOpen ? 'true' : 'false'}">${icon('list')} Rule library</a>
        <button type="button" class="btn small" id="rt-add-toggle" aria-expanded="${rtAddOpen ? 'true' : 'false'}">${icon('plus')} Add rule</button>
      </div>`,
      body: `${rulesTable}${addForm}${libPanel}`,
    });

    const pvHow = { plan: 'Set by the plan', route: 'Matched routing rule', selector: 'Ordered by smart selector', role: "Role's chain" };
    const pvResult = rPreview ? `<div class="routing-pv-result">
      <div class="routing-pv-callout">
        <strong>${esc(pvHow[rPreview.how] || rPreview.how)}</strong>
        ${rPreview.note ? `<span class="routing-pv-note">${esc(rPreview.note)}</span>` : ''}
      </div>
      <div class="routing-pv-chain" role="list" aria-label="Resulting worker chain">
        ${(rPreview.chain || []).map((c, i) => `${i ? `<span class="routing-arrow" aria-hidden="true">${icon('arrow-right')}</span>` : ''}<span class="ds-chip routing-pv-chip${c.skip ? ' is-skipped' : ''}" role="listitem" title="${esc(c.skip || 'ready')}">${dsDot(c.skip ? 'neutral' : 'ok', c.skip || 'ready')}<span class="ds-mono">${esc(c.name)}</span></span>`).join('')}
      </div>
    </div>` : '';

    const previewCard = dsCard({
      title: 'Describe a task to see who gets it',
      body: `<div class="routing-pv-form">
        <div><label class="f" for="pv-role">Role</label><select id="pv-role">${Object.keys(S.roles || {}).map((r) => `<option value="${esc(r)}" ${rPreview?.input?.role === r ? 'selected' : ''}>${esc(S.roles[r].label)}</option>`).join('')}</select></div>
        <div><label class="f" for="pv-task">Task</label><input type="text" id="pv-task" placeholder="e.g. add a date picker to the booking form" value="${esc(rPreview?.input?.task || '')}"></div>
        <div><label class="f" for="pv-files">Files</label><input type="text" id="pv-files" placeholder="src/frontend/Booking.tsx" value="${esc(rPreview?.input?.files || '')}"></div>
        <div class="routing-pv-actions"><button type="button" class="btn primary small" id="pv-go">Preview</button></div>
      </div>${pvResult}`,
    });

    return `${head}${chainsCard}<div class="routing-split"><div class="routing-left">${rulesCard}</div><div class="routing-right">${previewCard}</div></div>`;
  },
});

function moveRoleWorker(role, from, to, { focus = false, focusMv = null } = {}) {
  const chain = W.roles?.[role];
  if (!Array.isArray(chain) || from < 0 || from >= chain.length || to < 0 || to >= chain.length || from === to) return;
  const [item] = chain.splice(from, 1);
  chain.splice(to, 0, item);
  markDirty();
  render();
  if (focus) {
    [...document.querySelectorAll('.routing-chip')].find((el) => el.dataset.role === role && Number(el.dataset.index) === to)?.focus();
  } else if (focusMv != null) {
    [...document.querySelectorAll('.routing-mv')].find((b) => b.dataset.mv === `${role}|${to}|${focusMv}`)?.focus();
  }
}

function routingDropTarget(chainEl, clientX, clientY) {
  const chips = [...chainEl.querySelectorAll('.routing-chip')];
  if (!chips.length) return { index: 0, chip: null, side: null };
  for (let i = 0; i < chips.length; i++) {
    const rect = chips[i].getBoundingClientRect();
    if (clientY >= rect.top && clientY <= rect.bottom && clientX >= rect.left && clientX <= rect.right) {
      const before = clientX < rect.left + rect.width / 2;
      return { index: before ? i : i + 1, chip: chips[i], side: before ? 'before' : 'after' };
    }
  }
  let bestRowTop = null;
  let bestDy = Infinity;
  for (const el of chips) {
    const rect = el.getBoundingClientRect();
    const dy = Math.abs(clientY - (rect.top + rect.height / 2));
    if (dy < bestDy) { bestDy = dy; bestRowTop = rect.top; }
  }
  const rowChips = chips.map((el, i) => ({ el, i, rect: el.getBoundingClientRect() })).filter(({ rect }) => Math.abs(rect.top - bestRowTop) < 12);
  for (const { el, i, rect } of rowChips) {
    if (clientX < rect.left + rect.width / 2) return { index: i, chip: el, side: 'before' };
  }
  const last = rowChips[rowChips.length - 1];
  return last ? { index: last.i + 1, chip: last.el, side: 'after' } : { index: chips.length, chip: null, side: null };
}

function clearRoutingDropMarks() {
  document.querySelectorAll('.routing-chip.is-drop-before, .routing-chip.is-drop-after').forEach((el) => {
    el.classList.remove('is-drop-before', 'is-drop-after');
  });
}

function bindRouting() {
  document.querySelectorAll('[data-mv]').forEach((b) => {
    b.onclick = () => {
      const [r, iStr, dStr] = b.dataset.mv.split('|');
      const from = Number(iStr), d = Number(dStr);
      moveRoleWorker(r, from, from + d, { focusMv: d });
    };
  });
  document.querySelectorAll('[data-rm]').forEach((b) => {
    b.onclick = () => {
      const [r, iStr] = b.dataset.rm.split('|');
      const idx = Number(iStr);
      const chain = W.roles?.[r];
      if (!Array.isArray(chain) || idx < 0 || idx >= chain.length) return;
      chain.splice(idx, 1);
      markDirty();
      render();
    };
  });
  document.querySelectorAll('[data-addsel]').forEach((s) => {
    s.onchange = () => {
      const r = s.dataset.addsel;
      const chain = W.roles?.[r];
      if (!s.value || !Array.isArray(chain) || chain.includes(s.value)) return;
      chain.push(s.value);
      markDirty();
      render();
    };
  });

  document.querySelectorAll('.routing-chip').forEach((chip) => {
    chip.ondragstart = (e) => {
      rtDrag = { role: chip.dataset.role, from: Number(chip.dataset.index) };
      chip.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', `${rtDrag.role}|${rtDrag.from}`);
      }
    };
    chip.ondragend = () => {
      rtDrag = null;
      chip.classList.remove('is-dragging');
      clearRoutingDropMarks();
    };
    chip.onkeydown = (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      const from = Number(chip.dataset.index);
      moveRoleWorker(chip.dataset.role, from, from + dir, { focus: true });
    };
  });

  document.querySelectorAll('.routing-chain').forEach((chainEl) => {
    const role = chainEl.dataset.chainRole;
    chainEl.ondragover = (e) => {
      if (!rtDrag || rtDrag.role !== role) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      clearRoutingDropMarks();
      const target = routingDropTarget(chainEl, e.clientX, e.clientY);
      if (target.chip && target.side) target.chip.classList.add(`is-drop-${target.side}`);
    };
    chainEl.ondragleave = (e) => {
      if (!e.relatedTarget || !chainEl.contains(e.relatedTarget)) clearRoutingDropMarks();
    };
    chainEl.ondrop = (e) => {
      if (!rtDrag || rtDrag.role !== role) return;
      e.preventDefault();
      const target = routingDropTarget(chainEl, e.clientX, e.clientY);
      const { from } = rtDrag;
      rtDrag = null;
      clearRoutingDropMarks();
      const to = target.index > from ? target.index - 1 : target.index;
      moveRoleWorker(role, from, to);
    };
  });

  const addToggle = $('#rt-add-toggle');
  if (addToggle) addToggle.onclick = () => {
    rtAddOpen = !rtAddOpen;
    const panel = $('#rt-add-panel');
    if (panel) panel.hidden = !rtAddOpen;
    addToggle.setAttribute('aria-expanded', String(rtAddOpen));
    if (rtAddOpen) $('#rt-files')?.focus();
  };

  const libToggle = $('#rt-lib-toggle');
  if (libToggle) libToggle.onclick = (e) => {
    e.preventDefault();
    rtLibOpen = !rtLibOpen;
    const ld = $('#rt-libd');
    if (ld) {
      ld.hidden = !rtLibOpen;
      ld.open = !!rtLibOpen;
      if (rtLibOpen) ld.scrollIntoView?.({ block: 'nearest' });
    }
    libToggle.setAttribute('aria-expanded', String(!!rtLibOpen));
  };

  const ra = $('#rt-add');
  if (ra) ra.onclick = () => {
    const r = { role: $('#rt-role').value, files: $('#rt-files').value.trim(), text: $('#rt-text').value.trim(), provider: $('#rt-prov').value };
    if (!r.role && !r.files && !r.text) return toast('Fill in a role, files or text to match on');
    if (!r.provider) return toast('Enable a provider first');
    if (r.text) { try { new RegExp(r.text); } catch { return toast('Task text is not a valid regex'); } }
    for (const k of ['role', 'files', 'text']) if (!r[k]) delete r[k];
    (W.routes ||= []).push(r);
    rtAddOpen = false;
    markDirty();
    render();
    toast('Rule added. Save to keep it');
  };

  const addLib = async (ids) => {
    try {
      const d = await api('POST', '/api/route-templates', { providers: W.providers, routes: W.routes || [], add: ids });
      W.routes = d.routes;
      markDirty();
      rtLibKey = '';
      render();
      toast(d.added.length ? `Added ${d.added.length} rule${d.added.length > 1 ? 's' : ''}. Save to keep ${d.added.length > 1 ? 'them' : 'it'}` : d.skipped.map((x) => `${x.id}: ${x.why}`).join('; ') || 'Nothing to add');
    } catch (e) { toast(e.message); }
  };

  const ld = $('#rt-libd');
  if (ld) ld.ontoggle = () => {
    rtLibOpen = ld.open;
    if (!ld.open) ld.hidden = true;
    $('#rt-lib-toggle')?.setAttribute('aria-expanded', String(ld.open));
  };
  const rs = $('#rt-starter');
  if (rs) rs.onclick = () => addLib(rtLib.filter((t) => t.starter).map((t) => t.id));
  document.querySelectorAll('[data-rtlib]').forEach((b) => b.onclick = () => addLib([b.dataset.rtlib]));
  document.querySelectorAll('[data-rtedit]').forEach((b) => b.onclick = () => {
    const r = rtLib.find((t) => t.id === b.dataset.rtedit)?.route;
    if (!r) return;
    rtAddOpen = true;
    const panel = $('#rt-add-panel');
    if (panel) panel.hidden = false;
    $('#rt-add-toggle')?.setAttribute('aria-expanded', 'true');
    $('#rt-role').value = r.role || '';
    $('#rt-files').value = [].concat(r.files || []).join(', ');
    $('#rt-text').value = r.text || '';
    const p = [].concat(r.provider)[0];
    if (p) $('#rt-prov').value = p;
    $('#rt-files')?.scrollIntoView?.({ block: 'center' });
    toast('Copied into the form: change it, then Add rule');
  });
  document.querySelectorAll('[data-rtrm]').forEach((b) => b.onclick = () => {
    const idx = Number(b.dataset.rtrm);
    if (!Array.isArray(W.routes) || idx < 0 || idx >= W.routes.length) return;
    W.routes.splice(idx, 1);
    markDirty();
    render();
  });
  document.querySelectorAll('[data-rtmv]').forEach((b) => b.onclick = () => {
    const [i, d] = b.dataset.rtmv.split('|').map(Number);
    const a = W.routes;
    if (!Array.isArray(a) || i < 0 || i >= a.length || i + d < 0 || i + d >= a.length) return;
    [a[i], a[i + d]] = [a[i + d], a[i]];
    markDirty();
    render();
  });
}

function bindRoutingPreview() {
  const pv = $('#pv-go');
  if (pv) pv.onclick = async () => {
    const input = { role: $('#pv-role').value, task: $('#pv-task').value, files: $('#pv-files').value };
    try {
      rPreview = { ...(await api('POST', '/api/route-preview', { ...input, routes: W.routes || [], roles: W.roles })), input };
      render();
    } catch (e) { toast(e.message); }
  };
}
