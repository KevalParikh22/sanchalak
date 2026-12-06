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
  providers: ['Add provider', 'plus', () => $('#padd')?.click()],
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
  ['Switch light / dark theme', 'sun', () => $('#theme').click()],
  ['Show notifications', 'bell', () => togglePanel(true)],
  ['Check failed runs again', 'runs', () => { go('runs'); recheck(); }],
  ['Open the user guide', 'guide', () => open(DOCS, '_blank', 'noopener')],
];
let palSel = 0, palList = [];
function palItems(q) {
  const all = [...NAV.flatMap(([g, items]) => items.map(([k, l]) => ({ label: l, grp: g, icon: k, run: () => go(k) }))),
    ...MORE_PAGES.map(([k, l]) => ({ label: l, grp: 'More', icon: k, run: () => go(k) })),
    ...ACTIONS.map(([l, i, run]) => ({ label: l, grp: 'Action', icon: i, run }))];
  q = q.trim().toLowerCase();
  if (!q) return all;
  const byLabel = all.filter((x) => x.label.toLowerCase().includes(q)); // a group name ("workers") matches only when no label does
  return byLabel.length ? byLabel : all.filter((x) => x.grp.toLowerCase().includes(q));
}
function palRender() {
  palList = palItems($('#pal-q').value); palSel = Math.min(palSel, Math.max(0, palList.length - 1));
  $('#pal-list').innerHTML = palList.length ? palList.map((x, i) => `<li role="option" id="pal-${i}" data-i="${i}" class="${i === palSel ? 'on' : ''}" aria-selected="${i === palSel}">${icon(x.icon)}<span>${esc(x.label)}</span><span class="hint grp">${esc(x.grp)}</span></li>`).join('')
    : '<li class="none">Nothing matches. Try a page name such as "runs" or "keys".</li>';
  $('#pal-q').setAttribute('aria-activedescendant', palList.length ? `pal-${palSel}` : '');
  $('#pal-list .on')?.scrollIntoView({ block: 'nearest' });
}
function palRun(i) { const x = palList[i]; if (!x) return; $('#palette').close(); x.run(); }
function openPalette() { const d = $('#palette'); if (d.open) return; $('#pal-q').value = ''; palSel = 0; palRender(); d.showModal(); $('#pal-q').focus(); }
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
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  else if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) { e.preventDefault(); openPalette(); }
  else if (e.key === 'Escape' && $('.app').classList.contains('nav-open')) setNav(false);
});
function render() {
  renderNav();
  renderPrimaryAction();
  // a redraw (a live refresh) keeps the sections you opened open
  const page = `${tab}|${runOpen || ''}`, same = page === render.page; render.page = page; // only within the same page
  const was = new Map(same ? [...document.querySelectorAll('#main details > summary')].map((x) => [x.textContent, x.parentElement.open]) : []);
  $('#main').innerHTML = views[tab]();
  if (was.size) document.querySelectorAll('#main details > summary').forEach((x) => { if (was.has(x.textContent)) x.parentElement.open = was.get(x.textContent); });
  // live output follows its end, unless you scrolled up in it to read
  document.querySelectorAll('#main .live-out').forEach((el, i) => { const k = `${page}|${i}`, w = render.tail?.[k]; el.scrollTop = w === undefined || w.atEnd ? el.scrollHeight : w.top;
    el.onscroll = () => { (render.tail ||= {})[k] = { atEnd: el.scrollTop + el.clientHeight >= el.scrollHeight - 8, top: el.scrollTop }; }; });
  bindCopy(); bind();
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

