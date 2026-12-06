// Shared helpers: escaping, the API, toasts, status tags, copy buttons, formatting.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// a link from data: only http(s), so a javascript: URL in a catalog or config can never run (still pass it through esc)
const safeUrl = (u) => (/^https?:\/\//i.test(String(u ?? '')) ? String(u) : '#');
const clone = (x) => JSON.parse(JSON.stringify(x));
// the browser says only "Failed to fetch" when the page can't reach its server: say what that means here
const OFFLINE = 'Can\'t reach sanchalak ui: its server has stopped (the terminal that ran `sanchalak ui` was closed, or it was stopped). Run `sanchalak ui` again and use the new link. Nothing was saved.';
async function api(method, path, body) {
  let r;
  try { r = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-sanchalak-token': TOKEN }, body: body ? JSON.stringify(body) : undefined }); }
  catch { offline(true); throw new Error(OFFLINE); }
  offline(false);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function offline(on) { const b = $('#offline'); if (b) b.hidden = !on; }
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); }
const scopeText = () => ($('#scope').value === 'global' ? 'global config (all projects)' : 'this project');
function markDirty() { dirty = true; $('#savebar').classList.add('show'); $('#savewhere').textContent = 'Will save to ' + scopeText(); }
// the full path is long and mostly the same prefix: show the folder, keep the path in the tooltip and the copy button
const baseName = (p) => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const tilde = (p) => (S?.env?.home && p.startsWith(S.env.home) ? '~' + p.slice(S.env.home.length) : p);
function load(state) {
  S = state; W = clone(S.effective); dirty = false; $('#savebar').classList.remove('show');
  $('#proj').innerHTML = `<b title="${esc(S.root)}">${esc(baseName(S.root))}</b><button class="btn icon ghost copyi" data-copy="${esc(S.root)}" data-copied="Path copied" title="Copy the full path" aria-label="Copy the project path">${icon('copy')}</button>`;
  bellIcon(); render();
}
// leaf paths that differ, for the confirm dialog ("3 changes")
function changedPaths(a, b, pre = '') {
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (obj(a) && obj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => changedPaths(a[k], b[k], pre ? `${pre}.${k}` : k));
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [pre];
}
function provStatus(name) { return S.status.providers.find((p) => p.name === name) || { ready: false, reason: 'unknown' }; }
// short status for tight rows; the full reason is in the title
// a reason short enough for one line: the common states by name (their details are on the Providers page),
// anything else cut at a word, never mid-word ("cooling down until F…" read as broken)
const shortReason = (r) => /not set/.test(r) ? 'no key' : /not installed/.test(r) ? 'not installed' : /cooling down|cooldown/i.test(r) ? 'cooling down'
  : /rate.?limit|429/i.test(r) ? 'rate limited' : r.length > 28 ? `${r.slice(0, 28).replace(/\s+\S*$/, '')}…` : r;
// three kinds of worker, three icons: a CLI agent, a cloud API, a model served on this machine
const LOC_LABEL = { 'local-agent': 'local agent (CLI)', 'local-model': 'local model', 'cloud-api': 'cloud API', manual: 'you, in a web chat' };
const LOC_ICON = { 'local-agent': 'agent', 'local-model': 'server', 'cloud-api': 'cloud', manual: 'manual' };
const locOf = (n) => provStatus(n).location || (W.providers[n]?.type === 'cli' ? 'local-agent' : 'cloud-api');
const kindIcon = (n) => { const l = locOf(n); return `<span class="kind ${l}" title="${esc(LOC_LABEL[l] || l)}">${icon(LOC_ICON[l] || 'cloud')}</span>`; };
// compact status: an icon and a word or two; the full reason is in the tooltip and in the open row
function statusOf(n) {
  const p = W.providers[n], s = provStatus(n);
  if (!p) return { cls: 'bad', label: 'unknown', why: 'Not in your config' };
  if (!p.enabled) return { cls: '', ic: 'off', label: 'off', why: 'Switched off' };
  if (s.cooling) return { cls: 'warn', label: 'cooling down', why: s.reason };
  if (s.optional) return { cls: 'warn', label: 'add key', why: s.reason };
  if (s.ready) return { cls: 'ok', label: 'ready', why: 'Ready' };
  return { cls: 'bad', label: shortReason(s.reason || 'not ready'), why: s.reason || 'not ready' };
}
const statusTag = (n) => { const x = statusOf(n); return `<span class="st ${x.cls}" title="${esc(x.why)}">${icon(x.ic || x.cls)}${esc(x.label)}</span>`; };
function copyBtn(text) { return `<button class="btn small copy" data-copy="${esc(text)}" title="Copy">${icon('copy')}</button>`; }
function cmd(text) { return `<pre class="cmd">${esc(text)}${copyBtn(text)}</pre>`; }
function bindCopy() { document.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copy).then(() => toast(b.dataset.copied || 'Copied'), () => toast('Copy failed')); }); }
// a copy button for a value shown shortened (paths): copies the full value
function copyIcon(text, done = 'Copied', label = 'Copy') { return `<button class="btn icon ghost copyi" data-copy="${esc(text)}" data-copied="${esc(done)}" title="${esc(label)}" aria-label="${esc(label)}">${icon('copy')}</button>`; }

const human = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n));
const inWords = (ms) => { if (!(ms > 0)) return 'now'; const m = Math.ceil(ms / 60000); if (m < 60) return `${m}m`; const h = Math.round(m / 60); return h < 48 ? `${h}h` : `${Math.round(h / 24)} days`; };
const PER = { minute: 'per minute', hour: 'per hour', '5h': 'per 5 hours', day: 'per day', week: 'per week', month: 'per month' };
const TRAINS = { true: ['bad', 'trains on prompts'], may: ['warn', 'may train on prompts'], false: ['ok', 'no training on prompts'] };
const trainsPill = (t) => { const [c, l] = TRAINS[String(t)] || ['', 'data use unknown']; return `<span class="pill ${c}">${l}</span>`; };
const limitText = (l) => `${l.requests ? `${human(l.requests)} requests` : `${human(l.tokens)} tokens`} ${PER[l.per] || `per ${l.per}`}${l.when ? ` (${l.when})` : ''}`;
// a run's result as a pill, the same on Runs, Overview and Batches
const ago = (iso) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

// ---------- design system (ds-*) ----------
const DS_STATUSES = ['ok', 'warn', 'bad', 'info', 'running', 'neutral'];
const dsStatusClass = (status) => DS_STATUSES.includes(status) ? status : 'neutral';
function dsStatus(status, label) {
  const s = dsStatusClass(status);
  return `<span class="ds-pill ds-${s}"><span class="ds-dot${s === 'running' ? ' ds-pulse' : ''}" aria-hidden="true"></span>${esc(label ?? status ?? 'neutral')}</span>`;
}
function dsDot(status, title) { return `<span class="ds-dot ds-${dsStatusClass(status)}" role="img" aria-label="${esc(title)}"></span>`; }
function dsSpark(values, status = 'neutral') {
  if (!Array.isArray(values) || values.length < 2) return '';
  const nums = values.map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return '';
  const min = Math.min(...nums), max = Math.max(...nums), span = max - min || 1;
  const points = nums.map((n, i) => `${(i * 96 / (nums.length - 1)).toFixed(2)},${(22 - (n - min) / span * 20).toFixed(2)}`).join(' ');
  return `<svg class="ds-spark ds-${dsStatusClass(status)}" width="96" height="24" viewBox="0 0 96 24" aria-hidden="true"><polyline points="${points}" stroke="currentColor" fill="none" vector-effect="non-scaling-stroke"/></svg>`;
}
function dsStat({ label, value, sub, spark, status = 'neutral' } = {}) {
  return `<section class="ds-stat"><div class="ds-stat-head"><span class="ds-stat-label">${esc(label)}</span>${spark ? dsSpark(spark, status) : ''}</div><div class="ds-stat-value">${esc(value)}</div>${sub == null || sub === '' ? '' : `<div class="ds-stat-sub">${esc(sub)}</div>`}</section>`;
}
function dsSegmented(name, options, value) {
  const items = Array.isArray(options) ? options : [];
  return `<div class="ds-segmented" role="group" aria-label="${esc(name)}">${items.map((o) => {
    if (!Array.isArray(o)) return '';
    return `<button type="button" class="ds-segment" data-seg="${esc(name)}" data-value="${esc(o[0])}" aria-pressed="${String(o[0]) === String(value)}">${esc(o[1])}</button>`;
  }).join('')}</div>`;
}
function dsChip(label, { remove, icon: iconName } = {}) {
  return `<span class="ds-chip">${iconName ? icon(iconName) : ''}${esc(label)}${remove == null ? '' : `<button type="button" class="ds-chip-remove" data-chip-remove="${esc(remove)}" aria-label="Remove ${esc(label)}">${icon('x')}</button>`}</span>`;
}
function dsToggle(id, on, label) {
  return `<label class="ds-toggle"><input type="checkbox" role="switch" id="${esc(id)}"${on ? ' checked' : ''}><span class="ds-toggle-track" aria-hidden="true"></span><span class="ds-toggle-label">${esc(label)}</span></label>`;
}
function dsProgress(value, max, status = 'neutral') {
  const v = Number(value), m = Number(max), pct = Number.isFinite(v) && Number.isFinite(m) && m > 0 ? Math.max(0, Math.min(100, v / m * 100)) : 0;
  const now = Number.isFinite(v) ? Math.max(0, Math.min(Number.isFinite(m) && m > 0 ? m : 0, v)) : 0;
  return `<div class="ds-progress ds-${dsStatusClass(status)}" role="progressbar" aria-valuenow="${now}" aria-valuemin="0" aria-valuemax="${Number.isFinite(m) && m > 0 ? m : 0}"><span class="ds-progress-fill" style="width:${pct}%"></span></div>`;
}
function dsSegBar(parts) {
  const items = Array.isArray(parts) ? parts : [];
  return `<div class="ds-segbar" role="img">${items.filter((p) => Number(p?.n) > 0).map((p) => `<span class="ds-seg ds-${dsStatusClass(p.status)}" style="flex-grow:${Number(p.n)}" title="${esc(p.n)} ${esc(p.label)}"></span>`).join('')}</div>`;
}
function dsKbd(keys) { return (Array.isArray(keys) ? keys : []).map((key) => `<kbd class="ds-kbd">${esc(key)}</kbd>`).join(''); }
function dsEmpty({ icon: iconName, title, text, action } = {}) {
  let button = '';
  if (action && typeof action === 'object') {
    const attrs = Object.entries(action.attrs || {}).filter(([k]) => /^data-[a-z-]+$/.test(k)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    button = `<button type="button" class="ds-button"${attrs}>${esc(action.label)}</button>`;
  }
  return `<div class="ds-empty">${iconName ? icon(iconName) : ''}<h3>${esc(title)}</h3><p>${esc(text)}</p>${button}</div>`;
}
function dsSkeleton(lines = 3) {
  const count = Math.max(0, Math.min(50, Math.floor(Number(lines) || 0)));
  return `<div class="ds-skeleton" aria-busy="true">${Array.from({ length: count }, () => '<span class="ds-skeleton-line"></span>').join('')}</div>`;
}
// body and action are HTML the caller already built.
function dsCard({ title, action, body, cls = '' } = {}) {
  const safeCls = /^[a-z0-9 -]*$/.test(cls) ? cls.trim() : '';
  return `<section class="ds-card${safeCls ? ` ${safeCls}` : ''}">${title == null && action == null ? '' : `<header class="ds-card-head">${title == null ? '' : `<h3>${esc(title)}</h3>`}${action || ''}</header>`}<div class="ds-card-body">${body || ''}</div></section>`;
}
function dsTable({ cols, rows, empty = '' } = {}) {
  const columns = Array.isArray(cols) ? cols : [], data = Array.isArray(rows) ? rows : [];
  const headers = columns.map((c) => {
    const align = ['left', 'center', 'right'].includes(c.align) ? c.align : 'left';
    return `<th scope="col" class="ds-align-${align}${c.mono ? ' ds-mono' : ''}"${c.width == null ? '' : ` style="width:${esc(c.width)}"`}>${esc(c.label)}</th>`;
  }).join('');
  // a row may carry _cls (e.g. 'is-selected') and _attrs ({ 'data-run': id }); only safe names pass
  const rowAttrs = (r) => `${/^[a-z0-9 -]+$/.test(r?._cls || '') ? ` class="${r._cls}"` : ''}${Object.entries(r?._attrs || {}).filter(([k]) => /^data-[a-z-]+$/.test(k)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}`;
  const body = data.length ? data.map((r) => `<tr${rowAttrs(r)}>${columns.map((c) => {
    const align = ['left', 'center', 'right'].includes(c.align) ? c.align : 'left';
    return `<td class="ds-align-${align}${c.mono ? ' ds-mono' : ''}">${r?.[c.key] ?? ''}</td>`;
  }).join('')}</tr>`).join('') : `<tr><td class="ds-table-empty" colspan="${Math.max(1, columns.length)}">${empty || ''}</td></tr>`;
  return `<div class="ds-table-wrap"><table class="ds-table"><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function dsDrawer({ id, title, sub, body, actions } = {}) {
  // Invalid IDs are refused so they cannot form an unsafe aria-labelledby reference.
  if (!/^[a-z0-9-]+$/.test(id || '')) return '';
  return `<aside class="ds-drawer" id="${esc(id)}" role="dialog" aria-modal="true" aria-labelledby="${esc(id)}-title"><header class="ds-drawer-head"><div><h2 id="${esc(id)}-title">${esc(title)}</h2>${sub == null ? '' : `<div class="ds-drawer-sub">${sub}</div>`}</div><button type="button" class="ds-drawer-close" data-drawer-close aria-label="Close">${icon('x')}</button></header><div class="ds-drawer-body">${body || ''}</div>${actions ? `<footer class="ds-drawer-actions">${actions}</footer>` : ''}</aside>`;
}
function dsTip(text) { return `<span class="ds-tip" title="${esc(text)}" aria-label="${esc(text)}" tabindex="0">${icon('help')}</span>`; }
