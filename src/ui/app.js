// The shell and router: theme, save, notifications, nav, palette, render, bind, start.

try { const t = localStorage.getItem('sanchalak-theme') || localStorage.getItem('conductor-theme'); if (t) document.documentElement.dataset.theme = t; } catch {}
const curTheme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const themeIcon = () => { $('#theme').innerHTML = icon(curTheme() === 'dark' ? 'sun' : 'moon'); };
themeIcon(); bellIcon();
$('#theme').onclick = () => {
  const next = curTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next; themeIcon();
  try { localStorage.setItem('sanchalak-theme', next); } catch {}
};

$('#save').onclick = () => {
  const ch = changedPaths(W, S.effective), g = $('#scope').value === 'global';
  $('#cf-body').innerHTML = `<p>${ch.length ? `<b>${ch.length} change${ch.length === 1 ? '' : 's'}</b>` : 'Your changes'} will be saved to <b>${g ? 'global config' : 'this project'}</b>.</p>
    <p class="note">${g ? 'Applies to every project on this machine, except where a project sets its own value.' : `Applies only to <b>${esc(baseName(S.root))}</b> and overrides global here.`} Change it with <b>Save to</b> beside the save buttons.</p>
    ${ch.length ? `<p class="note mono" style="max-height:120px;overflow:auto">${ch.slice(0, 12).map(esc).join('<br>')}${ch.length > 12 ? '<br>…' : ''}</p>` : ''}
    <p class="note mono">${esc(tilde(g ? S.paths.global : S.paths.project))}</p>`;
  $('#cf-save').textContent = g ? 'Save globally' : 'Save to this project';
  $('#confirm').showModal(); $('#cf-save').focus();
};
$('#cf-cancel').onclick = () => $('#confirm').close();
$('#cf-save').onclick = async () => {
  const scope = $('#scope').value; $('#confirm').close();
  try {
    const r = await api('PUT', '/api/config', { scope, effective: W }); load(r);
    if (scope === 'global' && r.shadowed?.length) toast(`Saved globally. This project overrides: ${r.shadowed.join(', ')}`, 7000);
    else toast(scope === 'global' ? 'Saved globally' : 'Saved to this project');
  } catch (e) { toast('Not saved: ' + e.message); }
};
$('#brand').onclick = (e) => { e.preventDefault(); go('overview'); };

// notifications: config notices (retired providers, a removed controller) and the newest CHANGELOG entries
let whatsNew = null;
function bellIcon() { $('#bell').innerHTML = icon('bell') + (S?.notices?.length ? '<span class="bdot" aria-hidden="true"></span>' : ''); $('#bell').title = S?.notices?.length ? `Notifications (${S.notices.length})` : 'Notifications'; }
function renderPanel() {
  const n = S?.notices || [], secs = whatsNew?.sections || [];
  $('#npanel').innerHTML = `${n.length ? `<h3>Needs attention</h3>${n.map((x) => `<div class="notice">${esc(x)}</div>`).join('')}` : ''}
    ${secs.length ? `<h3>What's new</h3>${secs.map((s) => `<div class="ver">${esc(s.heading)}</div><ul>${s.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}` : ''}
    ${!n.length && !secs.length ? `<p class="note">${whatsNew ? 'No notifications yet.' : 'Loading…'}</p>` : ''}`;
}
function togglePanel(open) {
  const p = $('#npanel'); p.hidden = !open; $('#bell').setAttribute('aria-expanded', String(open));
  if (!open) return;
  renderPanel();
  if (!whatsNew) api('GET', '/api/whatsnew').then((d) => { whatsNew = d; renderPanel(); }, () => { whatsNew = { sections: [] }; renderPanel(); });
}
$('#bell').onclick = (e) => { e.stopPropagation(); togglePanel($('#npanel').hidden); };
document.addEventListener('click', (e) => { if (!$('#npanel').hidden && !$('#npanel').contains(e.target)) togglePanel(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#npanel').hidden) { togglePanel(false); $('#bell').focus(); } });
$('#discard').onclick = () => load(S);
$('#scope').onchange = () => { if (dirty) markDirty(); try { localStorage.setItem('sanchalak-scope', $('#scope').value); } catch {} };

function renderNav() {
  const badge = (k) => { const b = NAV_BADGE[k]?.(); return b ? `<span class="nav-badge ${b[1]}">${esc(b[0])}</span>` : ''; };
  $('#nav').innerHTML = NAV.map(([g, items]) => `<div class="nav-group" role="group" aria-label="${esc(g)}"><div class="nav-label" aria-hidden="true">${esc(g)}</div>
    ${items.map(([k, l]) => `<button data-tab="${k}" aria-label="${esc(l)}" title="${esc(l)}" class="${k === tab ? 'active' : ''}"${k === tab ? ' aria-current="page"' : ''}>${icon(k)}<span>${esc(l)}</span>${badge(k)}</button>`).join('')}</div>`).join('');
  $('#nav').querySelectorAll('button').forEach((b) => b.onclick = () => go(b.dataset.tab));
  const project = baseName(S?.root), branch = S?.status?.repo?.branch;
  $('#side-project').innerHTML = `${icon('folder')}<span class="side-project-name" title="${esc(S?.root || '')}">${esc(project)}${branch ? ` · ${esc(branch)}` : ''}</span>`;
}
const PRIMARY_ACTIONS = {
  overview: ['Run task', 'play', () => go('playground')], runs: ['Run task', 'play', () => go('playground')],
  batches: ['New batch', 'plus', () => { const el = $('#batch-plan'); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus(); } }],
  // providers: its page header has Add provider; a second copy in the top bar is noise
};
function renderPrimaryAction() {
  const a = PRIMARY_ACTIONS[tab];
  $('#primary-action').innerHTML = a ? `<button class="btn primary top-action">${icon(a[1])}<span>${esc(a[0])}</span></button>` : '';
  $('#primary-action button')?.addEventListener('click', a[2]);
}
$('#search').innerHTML = `${icon('search')}<span>Search pages, runs and actions…</span>${dsKbd(['/'])}`;
$('#search').onclick = openPalette;
$('#collapse').innerHTML = icon('sidebar');
function setCollapsed(on) {
  $('.app').classList.toggle('side-collapsed', on);
  $('#collapse').setAttribute('aria-pressed', String(on));
  $('#collapse').title = on ? 'Expand sidebar' : 'Collapse sidebar';
  $('#collapse').setAttribute('aria-label', $('#collapse').title);
  try { localStorage.setItem('sanchalak-side', on ? '1' : '0'); } catch {}
}
try { setCollapsed(localStorage.getItem('sanchalak-side') === '1'); } catch { setCollapsed(false); }
$('#collapse').onclick = () => setCollapsed(!$('.app').classList.contains('side-collapsed'));
// narrow windows: the sidebar is a drawer
function setNav(open) { $('.app').classList.toggle('nav-open', open); $('#scrim').hidden = !open; $('#menu').setAttribute('aria-expanded', String(open)); }
$('#menu').onclick = () => setNav(true);
$('#scrim').onclick = () => setNav(false);

// command palette (Ctrl/Cmd+K): every page in NAV and MORE_PAGES, plus these actions
const DOCS = 'https://github.com/KevalParikh22/sanchalak/blob/main/docs/GUIDE.md';
const ACTIONS = [
  ['Run a task', 'play', () => go('playground')],
  ['New batch', 'plus', () => { go('batches'); requestAnimationFrame(() => { const el = $('#batch-plan'); if (el) { el.focus(); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }); }],
  ['Add provider', 'plus', () => { go('providers'); requestAnimationFrame(() => $('#padd')?.click()); }],
  ['Switch light / dark theme', 'sun', () => $('#theme').click()],
  ['Show notifications', 'bell', () => togglePanel(true)],
  ['Check failed runs again', 'runs', () => { go('runs'); recheck(); }],
  ['Open the user guide', 'guide', () => open(DOCS, '_blank', 'noopener')],
];
let palSel = 0, palList = [];
function palItems(q) {
  const query = q.trim().toLowerCase();
  const pages = TABS.map(([k, l]) => ({ label: l, id: k, icon: k, section: 'Pages', shortcut: PAGE_KEYS[k], run: () => go(k) }));
  const actions = ACTIONS.map(([label, i, run]) => ({ label, icon: i, section: 'Actions', run }));
  const matchingRuns = query.length < 2 ? [] : (runsData?.runs || []).filter((r) => String(r.id).toLowerCase().startsWith(query) || String(r.task || '').toLowerCase().includes(query)).slice(0, 5).map((r) => ({ label: `${r.id} · ${String(r.task || '').slice(0, 60)}`, icon: 'runs', section: 'Runs', run: () => openRun(r.id) }));
  const matched = (x) => !query || x.label.toLowerCase().includes(query);
  const filteredPages = pages.filter(matched), filteredActions = actions.filter(matched);
  return [...matchingRuns, ...filteredActions, ...filteredPages];
}
const PAGE_KEYS = { overview: 'o', runs: 'r', batches: 'b', playground: 'y', providers: 'p', routing: 't', skills: 'k', lessons: 'l', settings: 's' };
function palRender() {
  palList = palItems($('#pal-q').value); palSel = Math.min(palSel, Math.max(0, palList.length - 1));
  const sections = ['Runs', 'Actions', 'Pages'];
  $('#pal-list').innerHTML = palList.length ? sections.map((section) => { const rows = palList.map((x, i) => ({ x, i })).filter(({ x }) => x.section === section); return rows.length ? `<li class="pal-heading" aria-hidden="true">${section}</li>${rows.map(({ x, i }) => `<li role="option" id="pal-${i}" data-i="${i}" class="${i === palSel ? 'on' : ''}" aria-selected="${i === palSel}">${icon(x.icon)}<span>${esc(x.label)}</span>${x.shortcut ? `<span class="pal-key">${dsKbd(['G', x.shortcut])}</span>` : ''}</li>`).join('')}` : ''; }).join('')
    : '<li class="none">Nothing matches. Try a page name such as "runs" or "keys".</li>';
  $('#pal-q').setAttribute('aria-activedescendant', palList.length ? `pal-${palSel}` : '');
  $('#pal-list .on')?.scrollIntoView({ block: 'nearest' });
}
function palRun(i) { const x = palList[i]; if (!x) return; $('#palette').close(); x.run(); }
function openPalette() { const d = $('#palette'); if (d.open) return; $('#pal-q').value = ''; palSel = 0; palRender(); d.showModal(); $('#pal-q').focus(); }
$('#pal-search-icon').innerHTML = icon('search');
$('#pal-q').oninput = () => { palSel = 0; palRender(); };
$('#pal-q').onkeydown = (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (palList.length) { palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palList.length) % palList.length; palRender(); } }
  else if (e.key === 'Enter') { e.preventDefault(); palRun(palSel); }
  else if (e.key === 'Escape') { e.preventDefault(); $('#palette').close(); } // a search field would only clear itself
};
$('#pal-list').onclick = (e) => { const li = e.target.closest('[data-i]'); if (li) palRun(+li.dataset.i); };
$('#palette').onclick = (e) => { if (e.target === $('#palette')) $('#palette').close(); }; // a click on the backdrop
$('#cmdk').onclick = openPalette;
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#cmdk kbd').textContent = '⌘K';
let gTimer;
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  else if (!e.ctrlKey && !e.metaKey && e.key === '/' && !typing && !document.querySelector('dialog[open]')) { e.preventDefault(); openPalette(); }
  else if (!typing && !document.querySelector('dialog[open]') && !e.ctrlKey && !e.metaKey) {
    if (gTimer) { const key = e.key.toLowerCase(); clearTimeout(gTimer); gTimer = null; const page = Object.keys(PAGE_KEYS).find((k) => PAGE_KEYS[k] === key); if (page) { e.preventDefault(); go(page); return; } }
    if (e.key.toLowerCase() === 'g') gTimer = setTimeout(() => { gTimer = null; }, 1000);
  }
  if (e.key === 'Escape' && $('.app').classList.contains('nav-open')) setNav(false);
});
let drawerReturn = null, drawerClose = null;
function openDrawer(html, { onClose } = {}) {
  closeDrawer(); drawerReturn = document.activeElement; drawerClose = onClose;
  $('#drawer-host').innerHTML = `<div class="drawer-scrim" data-drawer-scrim></div>${html}`;
  $('.app').classList.add('drawer-open');
  const drawer = $('#drawer-host .ds-drawer');
  if (drawer) { drawer.tabIndex = -1; (drawer.querySelector('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') || drawer).focus(); }
}
function closeDrawer() {
  const host = $('#drawer-host'); if (!host.firstElementChild) return;
  host.innerHTML = ''; $('.app').classList.remove('drawer-open'); const done = drawerClose, focus = drawerReturn; drawerClose = drawerReturn = null;
  done?.(); focus?.focus();
}
$('#drawer-host').addEventListener('click', (e) => { if (e.target.closest('[data-drawer-close]') || e.target.matches('[data-drawer-scrim]')) closeDrawer(); });
document.addEventListener('keydown', (e) => {
  const drawer = $('#drawer-host .ds-drawer'); if (!drawer) return;
  if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); }
  else if (e.key === 'Tab') { const els = [...drawer.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]; if (!els.length) { e.preventDefault(); drawer.focus(); } else if (!drawer.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? els.at(-1) : els[0]).focus(); } else if (e.shiftKey && document.activeElement === els[0]) { e.preventDefault(); els.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === els.at(-1)) { e.preventDefault(); els[0].focus(); } }
});
function render() {
  renderNav();
  renderPrimaryAction();
  // a redraw (a live refresh) keeps the sections you opened open
  const page = `${tab}|${runOpen || ''}`, same = page === render.page; render.page = page; // only within the same page
  const was = new Map(same ? [...document.querySelectorAll('#main details > summary')].map((x) => [x.textContent, x.parentElement.open]) : []);
  // a redraw (live refresh, a filter) keeps the caret in the text field you were typing in
  const ae = document.activeElement, keep = ae?.id && $('#main').contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) ? [ae.id, ae.selectionStart, ae.selectionEnd] : null;
  $('#main').innerHTML = views[tab]();
  if (was.size) document.querySelectorAll('#main details > summary').forEach((x) => { if (was.has(x.textContent)) x.parentElement.open = was.get(x.textContent); });
  // live output follows its end, unless you scrolled up in it to read
  document.querySelectorAll('#main .live-out').forEach((el, i) => { const k = `${page}|${i}`, w = render.tail?.[k]; el.scrollTop = w === undefined || w.atEnd ? el.scrollHeight : w.top;
    el.onscroll = () => { (render.tail ||= {})[k] = { atEnd: el.scrollTop + el.clientHeight >= el.scrollHeight - 8, top: el.scrollTop }; }; });
  bindCopy(); bind();
  const again = keep && document.getElementById(keep[0]);
  if (again && again !== document.activeElement) { again.focus({ preventScroll: true }); try { again.setSelectionRange(keep[1], keep[2]); } catch {} }
}

function bind() {
  bindBatches(); bindPlayground(); bindLessons(); bindOverview(); bindRuns(); bindSettingsSearch(); bindSkills();
  document.querySelectorAll('[data-goto]').forEach((b) => b.onclick = (e) => { e.preventDefault(); go(b.dataset.goto); }); // links too: "#" would drop the token
  document.querySelectorAll('[data-clear]').forEach((b) => b.onclick = async () => { load(await api('POST', '/api/cooldowns/clear', { name: b.dataset.clear })); toast('Cooldown cleared'); });
  bindRoles(); bindProviders(); bindRouting(); bindLocal(); bindRoutingPreview(); bindProviderRows(); bindFree(); bindNewProvider(); bindKeys(); bindSettings();
}

(async () => {
  try { const sc = localStorage.getItem('sanchalak-scope') || localStorage.getItem('conductor-scope'); if (sc) $('#scope').value = sc; } catch {}
  if (!TOKEN) { $('#main').innerHTML = '<div class="err">Missing access token. Open the full URL printed by <span class="mono">sanchalak ui</span>.</div>'; return; }
  try { const st = await api('GET', '/api/state'); if (!st.hasProjectConfig && !(localStorage.getItem('sanchalak-scope') || localStorage.getItem('conductor-scope'))) $('#scope').value = 'global'; load(st); }
  catch (e) { $('#main').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
})();
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

