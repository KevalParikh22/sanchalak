let playgroundData = null, playgroundLoading = false, playOpen = null, playDet = null;
// free by the Providers page's rule (config or catalogue) when it is loaded; tests load this file alone
const pgIsFree = (n) => (typeof providerIsFree === 'function' ? providerIsFree(n) : Boolean(W.providers?.[n]?.free));
// the task, files, providers, role and rail state live here: picking a provider or role redraws #main
let pgProviders = [], pgInit = false, pgRole = 'build', pgPicker = false, pgFilesOpen = false, pgTask = '', pgFiles = '';
let pgRailOpen = null;

const pgIsRailOpen = () => (pgRailOpen !== null ? pgRailOpen : (typeof window === 'undefined' || window.innerWidth >= 1200));
const PG_KIND_TAG = { 'local-agent': 'agent', 'cloud-api': 'API', 'local-model': 'local', manual: 'manual' };

function pgRender() {
  const doc = typeof document !== 'undefined' ? document : null;
  // Sync in-progress composer values from the DOM before redrawing so typed text survives model picks.
  const taskEl = doc?.getElementById?.('pg-task');
  if (taskEl && typeof taskEl.value === 'string') pgTask = taskEl.value;
  const filesEl = doc?.getElementById?.('pg-files');
  if (filesEl && typeof filesEl.value === 'string') pgFiles = filesEl.value;
  const active = doc ? doc.activeElement : null;
  const activeId = active && (active.id === 'pg-task' || active.id === 'pg-files' || active.id === 'pg-picker' || active.id === 'playground-rail-toggle') ? active.id : null;
  const activeProvider = active?.dataset?.pgProvider || null;
  const sel = active && (active.id === 'pg-task' || active.id === 'pg-files') && typeof active.selectionStart === 'number'
    ? [active.selectionStart, active.selectionEnd] : null;
  render();
  if (doc) {
    if (activeId) {
      const next = doc.getElementById?.(activeId);
      if (next) {
        next.focus({ preventScroll: true });
        if (sel && typeof next.setSelectionRange === 'function') {
          try { next.setSelectionRange(sel[0], sel[1]); } catch {}
        }
      }
    } else if (activeProvider) {
      const nextProv = [...(doc.querySelectorAll?.('[data-pg-provider]') || [])].find((el) => el.dataset?.pgProvider === activeProvider);
      nextProv?.focus?.({ preventScroll: true });
    }
  }
}

function loadPlayground() {
  if (playgroundLoading) return;
  playgroundLoading = true;
  api('GET', '/api/playground').then((d) => { playgroundData = d; }, (e) => { playgroundData = { plays: [] }; toast(e.message); }).finally(() => { playgroundLoading = false; if (tab === 'playground') pgRender(); });
}

// one refresh loop at a time: reopening a play (or another one) retires the loop already running
let playPoll = 0;
function openPlay(id) {
  const poll = ++playPoll;
  playOpen = id; playDet = null; pgPicker = false; pgRender();
  if (!id) { loadPlayground(); return; }
  api('GET', `/api/playground/${encodeURIComponent(id)}`).then((d) => {
    if (playOpen !== id) return;
    playDet = d; if (tab === 'playground') pgRender();
    // a play takes minutes: keep checking while this page shows it
    if (d.state !== 'done' && d.state !== 'failed') setTimeout(() => { if (playOpen === id && tab === 'playground') refreshPlay(id, poll); }, 3000);
  }, (e) => { toast(e.message); playOpen = null; pgRender(); });
}

function refreshPlay(id, poll) {
  if (poll !== playPoll) return;
  api('GET', `/api/playground/${encodeURIComponent(id)}`).then((d) => {
    if (playOpen !== id || poll !== playPoll) return;
    playDet = d; if (tab === 'playground') pgRender();
    if (d.state !== 'done' && d.state !== 'failed') setTimeout(() => { if (playOpen === id && tab === 'playground') refreshPlay(id, poll); }, 3000);
  }, () => {});
}

function pgChipHtml(name, removable = false) {
  const iconName = LOC_ICON[locOf(name)] || 'cloud';
  const html = dsChip(name, removable ? { remove: name, icon: iconName } : { icon: iconName });
  return removable ? html.replace('data-chip-remove=', `data-pg-remove="${esc(name)}" data-chip-remove=`) : html;
}

function pgRoleHtml() {
  const roles = [['build', 'Build'], ['fix', 'Fix'], ['test', 'Test'], ['docs', 'Docs']];
  return dsSegmented('Role', roles, pgRole).replace(/data-value="([^"]+)"/g, 'data-value="$1" data-pg-role="$1"');
}

function parsePlayDiff(diff) {
  const text = diff?.text || '';
  const head = text.match(/^(\d+) files? changed, \+(\d+) -(\d+)/m);
  const add = head ? Number(head[2]) : null;
  const del = head ? Number(head[3]) : null;
  const files = [];
  const fileMap = new Map();
  for (const line of text.split('\n')) {
    const m = line.match(/^\s{2}[AM]\s+(.+?)\s{2}\+(\d+)\s+-(\d+)\s*$/);
    if (m) {
      const entry = { path: m[1], add: Number(m[2]), del: Number(m[3]) };
      files.push(entry);
      fileMap.set(entry.path, entry);
    }
  }
  return {
    fileCount: head ? Number(head[1]) : (diff?.files ?? null),
    add,
    del,
    totalLines: add != null && del != null ? add + del : null,
    files,
    fileMap,
  };
}

function pgFormatDuration(secs) {
  if (!Number.isFinite(secs) || secs <= 0) return '–';
  const rounded = Math.round(secs);
  if (rounded < 60) return `${rounded}s`;
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

function pgVerifyPill(status) {
  if (!status) return dsStatus('neutral', 'Verify: –');
  if (status === 'PASS') return dsStatus('ok', 'Verify: PASS');
  if (status === 'FAIL') return dsStatus('bad', 'Verify: FAIL');
  return dsStatus('neutral', `Verify: ${status}`);
}

function pgColumn(name, item) {
  const isFree = pgIsFree(name);
  const header = `<header class="playground-col-head">${kindIcon(name)}<span class="mono playground-col-name">${esc(name)}</span>${isFree ? '<span class="ds-pill ds-ok">free</span>' : ''}</header>`;
  if (!item || item.state === 'queued') {
    const text = item?.state === 'queued' ? 'Queued · waiting to start…' : 'Not started · waiting for task';
    return `<section class="playground-col">${header}<div class="playground-col-body"><p class="playground-placeholder">${esc(text)}</p></div></section>`;
  }
  if (item.state === 'running') {
    const step = item.step || item.status || 'Writing…';
    const progress = Number.isFinite(Number(item.progress)) ? Number(item.progress) : 45;
    const statusLine = `<div class="playground-running"><span class="ds-dot ds-running ds-pulse" aria-hidden="true"></span><span>${esc(step)}${item.startedAt ? ` · ${ticker(item.startedAt)}` : ''}</span></div>`;
    return `<section class="playground-col">${header}<div class="playground-col-body">${statusLine}${dsProgress(progress, 100, 'running')}</div></section>`;
  }
  const s = item.summary || {};
  const tried = (s.attempts || []).filter((a) => !a.skipped);
  let secs = tried.reduce((n, a) => n + (a.seconds || 0), 0);
  if (!secs && item.startedAt && item.finishedAt) {
    secs = Math.max(0, (new Date(item.finishedAt) - new Date(item.startedAt)) / 1000);
  }
  const tokens = tried.reduce((n, a) => n + (a.tokens?.input || 0) + (a.tokens?.output || 0), 0);
  const hasCost = tried.some((a) => a.cost != null);
  const cost = tried.reduce((n, a) => n + (a.cost || 0), 0);
  const costText = hasCost ? (cost ? `$${cost.toFixed(4)}` : '$0') : (isFree ? '$0' : '–');
  const parsed = parsePlayDiff(item.diff);
  const changedPaths = Array.isArray(s.changed) && s.changed.length ? s.changed : parsed.files.map((f) => f.path);
  const filesList = changedPaths.map((p) => parsed.fileMap.get(p) || { path: p, add: null, del: null });
  const doneLabel = item.state === 'failed' ? `Failed · ${pgFormatDuration(secs)}` : `Completed · ${pgFormatDuration(secs)}`;
  const statusPill = dsStatus(item.state === 'done' ? 'ok' : 'bad', doneLabel);
  const verifyPill = pgVerifyPill(s.verify?.status);
  const filesBody = filesList.length
    ? `<ul class="playground-file-list">${filesList.map((f) => `<li class="playground-file-row"><span class="mono playground-file-path" title="${esc(f.path)}">${esc(f.path)}</span>${f.add != null && f.del != null ? `<span class="playground-file-counts"><span class="playground-diff-add">+${f.add}</span><span class="playground-diff-del">−${f.del}</span></span>` : ''}</li>`).join('')}</ul>`
    : '<p class="note">No files changed.</p>';
  const fileCount = Array.isArray(s.changed) ? s.changed.length : (parsed.fileCount ?? 0);
  const linePart = parsed.totalLines != null ? `${parsed.totalLines} ${parsed.totalLines === 1 ? 'line' : 'lines'}` : '– lines';
  const branch = s.worktree?.branch || '';
  const diffCmd = branch ? `sanchalak diff ${branch}` : '';
  const viewDiffEl = diffCmd
    ? `<button type="button" class="playground-diff-btn" data-copy="${esc(diffCmd)}" data-copied="Copied: ${esc(diffCmd)}" title="${esc(`Copy ${diffCmd}`)}">View diff</button>`
    : '<span class="note">View diff</span>';
  const diffPreview = item.diff?.text
    ? `<details class="playground-diff-details"><summary class="note">Show diff</summary><pre class="cmd">${esc(item.diff.text)}</pre></details>`
    : '';
  return `<section class="playground-col">${header}<div class="playground-col-body"><div class="playground-status-row">${statusPill}${verifyPill}</div>${item.error ? `<p class="note">${esc(item.error)}</p>` : ''}<div class="playground-metrics"><div><span class="playground-metric-label">Tokens</span><span class="playground-metric-value">${esc(tokens ? tokens.toLocaleString() : '–')}</span></div><div><span class="playground-metric-label">Cost</span><span class="playground-metric-value">${esc(costText)}</span></div></div><div class="playground-files-section"><div class="playground-files-title">Files changed</div>${filesBody}</div></div><footer class="playground-col-foot"><div class="playground-foot-summary"><span>${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${esc(linePart)} ·</span>${viewDiffEl}</div>${diffPreview}</footer></section>`;
}

function pgRail(plays) {
  const open = pgIsRailOpen();
  const items = plays.length
    ? plays.map((p) => {
      const task = p.task || '';
      const snippet = task.length > 80 ? `${task.slice(0, 80)}…` : task;
      const chips = (p.providers || []).map((x) => pgChipHtml(x.provider, false)).join('');
      const when = p.startedAt ? ago(p.startedAt) : (p.state || '');
      return `<button type="button" class="playground-rail-item${playOpen === p.id ? ' is-active' : ''}" data-play="${esc(p.id)}"><span class="playground-rail-task">${esc(snippet)}</span><span class="playground-rail-chips">${chips}</span><span class="playground-rail-when">${esc(when)}</span></button>`;
    }).join('')
    : '<p class="note">No playground runs yet.</p>';
  return `<aside class="playground-rail${open ? '' : ' is-collapsed'}" aria-label="Past plays"><div class="playground-rail-head"><span class="playground-rail-title">History</span><button type="button" class="btn icon small ghost" id="playground-rail-toggle" aria-expanded="${open ? 'true' : 'false'}" aria-label="${open ? 'Collapse history' : 'Expand history'}">${icon(open ? 'chev-right' : 'chev-left')}</button></div><div class="playground-rail-list">${items}</div></aside>`;
}

Object.assign(views, {
  playground() {
    const plays = playgroundData?.plays || [];
    const rail = pgRail(plays);
    if (playOpen) {
      const back = '<button type="button" class="btn small" id="pg-back">← New comparison</button>';
      if (!playDet || playDet.id !== playOpen) {
        return `<div class="playground-shell${pgIsRailOpen() ? '' : ' is-rail-collapsed'}"><div class="playground-main"><div class="playground-top"><div class="playground-top-left">${back}<h1>Playground</h1></div></div>${dsSkeleton(4)}</div>${rail}</div>`;
      }
      const p = playDet;
      const cols = p.providers.map((x) => pgColumn(x.provider, x)).join('');
      const note = p.state === 'done' || p.state === 'failed' ? 'Comparison complete.' : 'Still running: results refresh every few seconds.';
      return `<div class="playground-shell${pgIsRailOpen() ? '' : ' is-rail-collapsed'}"><div class="playground-main"><div class="playground-top"><div class="playground-top-left">${back}<div><h1>${esc(p.task)}</h1><p class="sub"><span class="mono">${esc(p.id)}</span> · role <b>${esc(p.role)}</b></p></div></div></div><div class="playground-workspace"><div class="playground-columns">${cols}</div><p class="note">${esc(note)}</p></div></div>${rail}</div>`;
    }
    if (!playgroundData) {
      loadPlayground();
      return `<div class="playground-shell${pgIsRailOpen() ? '' : ' is-rail-collapsed'}"><div class="playground-main"><div class="playground-top"><h1>Playground</h1></div>${dsSkeleton(4)}</div>${rail}</div>`;
    }
    const enabled = Object.keys(W.providers).filter((n) => W.providers[n].enabled);
    if (!pgInit) {
      pgInit = true;
      if (!pgProviders.length) pgProviders = enabled.slice(0, 2);
    }
    const chips = pgProviders.map((n) => pgChipHtml(n, true)).join('');
    const dropdownRow = (n) => {
      const chosen = pgProviders.includes(n);
      const freeTag = pgIsFree(n) ? '<span class="ds-pill ds-ok">free</span>' : '';
      const kindLabel = PG_KIND_TAG[locOf(n)];
      const kindTag = kindLabel ? `<span class="ds-pill ds-neutral">${esc(kindLabel)}</span>` : '';
      return `<label class="playground-dropdown-row${chosen ? ' is-chosen' : ''}"><input type="checkbox" class="playground-dropdown-check" data-pg-provider="${esc(n)}"${chosen ? ' checked' : ''}>${kindIcon(n)}<span class="mono playground-dropdown-name" title="${esc(n)}">${esc(n)}</span><span class="playground-dropdown-tags">${freeTag}${kindTag}</span><span class="playground-dropdown-tick" aria-hidden="true">${chosen ? icon('check') : ''}</span></label>`;
    };
    const dropdown = pgPicker
      ? `<div class="playground-dropdown" role="region" aria-label="Models"><div class="playground-dropdown-head"><span class="playground-dropdown-title">Models</span><span class="playground-dropdown-count">${pgProviders.length} chosen</span></div><div class="playground-dropdown-list">${enabled.length ? enabled.map(dropdownRow).join('') : '<p class="note playground-dropdown-empty">No enabled providers.</p>'}</div></div>`
      : '';
    const top = `<div class="playground-top"><h1>Playground</h1><div class="playground-top-right"><div class="playground-chips">${chips}</div><div class="playground-picker-wrap"><button type="button" class="btn small" id="pg-picker" aria-expanded="${pgPicker ? 'true' : 'false'}">+ Add model</button>${dropdown}</div>${pgRoleHtml()}</div></div>`;
    const colsHtml = pgProviders.length
      ? `<div class="playground-columns">${pgProviders.map((n) => pgColumn(n, null)).join('')}</div>`
      : dsEmpty({ icon: 'playground', title: 'No models chosen', text: 'Pick 2–6 providers above to compare them side by side.' });
    const countBad = pgProviders.length < 2 || pgProviders.length > 6;
    const hintText = pgProviders.length < 2
      ? `Select at least 2 providers (${pgProviders.length} chosen)`
      : pgProviders.length > 6
        ? `Select at most 6 providers (${pgProviders.length} chosen)`
        : '';
    const filesInput = pgFilesOpen
      ? `<input id="pg-files" class="playground-files-input" placeholder="src/a.js, src/b.js" aria-label="Files" value="${esc(pgFiles)}">`
      : '';
    const composer = `<div class="playground-composer"><textarea id="pg-task" rows="3" aria-label="Task" placeholder="Describe the task… (Enter to run, Shift+Enter for a new line)">${esc(pgTask)}</textarea><div class="playground-composer-bar"><button type="button" class="btn small" id="pg-files-toggle" aria-expanded="${pgFilesOpen ? 'true' : 'false'}">+ Files</button>${filesInput}<span class="spacer"></span>${hintText ? `<span class="playground-hint">${esc(hintText)}</span>` : ''}<button type="button" class="btn primary" id="pg-start" ${countBad ? 'disabled' : ''}>${icon('play')} Run</button></div></div>`;
    return `<div class="playground-shell${pgIsRailOpen() ? '' : ' is-rail-collapsed'}"><div class="playground-main">${top}<div class="playground-workspace">${colsHtml}</div>${composer}</div>${rail}</div>`;
  },
});

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (pgPicker && typeof tab !== 'undefined' && tab === 'playground' && !e.target.closest?.('.playground-picker-wrap')) {
      pgPicker = false;
      pgRender();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pgPicker && typeof tab !== 'undefined' && tab === 'playground') {
      pgPicker = false;
      pgRender();
    }
  });
}

function bindPlayground() {
  const pg = $('#pg-start');
  if (pg) pg.onclick = async () => {
    if (pgProviders.length < 2 || pgProviders.length > 6) return;
    const task = $('#pg-task')?.value ?? pgTask;
    const filesVal = $('#pg-files')?.value ?? pgFiles;
    try {
      const r = await api('POST', '/api/playground', {
        task,
        providers: pgProviders,
        role: pgRole,
        files: filesVal.split(',').map((x) => x.trim()).filter(Boolean),
      });
      playgroundData = await api('GET', '/api/playground');
      openPlay(r.id);
      toast('Playground started');
    } catch (e) { toast(e.message); }
  };
  const pgPickBtn = $('#pg-picker'); if (pgPickBtn) pgPickBtn.onclick = (e) => { e.stopPropagation?.(); pgPicker = !pgPicker; pgRender(); };
  document.querySelectorAll('[data-pg-provider]').forEach((c) => c.onchange = () => { pgProviders = c.checked ? [...new Set([...pgProviders, c.dataset.pgProvider])] : pgProviders.filter((n) => n !== c.dataset.pgProvider); pgRender(); });
  document.querySelectorAll('[data-pg-remove]').forEach((b) => b.onclick = () => { pgProviders = pgProviders.filter((n) => n !== b.dataset.pgRemove); pgRender(); });
  document.querySelectorAll('[data-pg-role]').forEach((b) => b.onclick = () => { pgRole = b.dataset.pgRole; pgRender(); });
  const pft = $('#pg-files-toggle'); if (pft) pft.onclick = () => { pgFilesOpen = !pgFilesOpen; pgRender(); };
  const pfi = $('#pg-files'); if (pfi) pfi.oninput = () => { pgFiles = pfi.value; };
  const pt = $('#pg-task'); if (pt) pt.oninput = () => { pgTask = pt.value; };
  if (pt) pt.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#pg-start')?.click(); } };
  document.querySelectorAll('[data-play]').forEach((b) => b.onclick = () => openPlay(b.dataset.play));
  const pgb = $('#pg-back'); if (pgb) pgb.onclick = () => openPlay(null);
  const pgr = $('#playground-rail-toggle'); if (pgr) pgr.onclick = () => { pgRailOpen = !pgIsRailOpen(); pgRender(); };
}
