// Shared helpers: escaping, the API, toasts, status tags, copy buttons, formatting.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
const shortReason = (r) => /not set/.test(r) ? 'no key' : /not installed/.test(r) ? 'not installed' : r.length > 22 ? r.slice(0, 20) + '…' : r;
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
