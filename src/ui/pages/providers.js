const GCATS = [['all', 'All'], ['free', 'Free'], ['aggregator', 'Gateways'], ['frontier', 'Model makers'], ['fast', 'Fast hosts'], ['cloud', 'Cloud'], ['local', 'Local']];
let gStep = 1, gKeyDraft = '', gFieldDraft = {}, gAddError = '', gTest = null, gTestRunning = false;
const gMatch = (c) => (gFilter.cat === 'all' || c.category === gFilter.cat || (gFilter.cat === 'free' && !!c.free))
  && (!gFilter.q || `${c.id} ${c.label} ${c.about} ${c.free || ''}`.toLowerCase().includes(gFilter.q.toLowerCase()));
function addDialog() {
  const c = gOpen && S.catalog.find((x) => x.id === gOpen);
  const steps = ['Pick', 'Set up', 'Test'];
  const stepHeader = `<nav class="providers-add-steps" aria-label="Provider setup"><span class="note">1 Pick · 2 Set up · 3 Test</span>${steps.map((label, i) => `<button type="button" class="btn small ${gStep === i + 1 ? 'primary' : ''}" data-gstep="${i + 1}" ${i + 1 >= gStep ? 'disabled' : ''}>${i + 1} ${label}</button>`).join('')}</nav>`;
  let body;
  if (gStep === 1) body = `<h2>Add a provider <span class="note">${S.catalog.length} available, ${S.catalog.filter((x) => x.free).length} with a free tier</span></h2>
      <div class="row" style="gap:10px;flex-wrap:wrap"><input type="search" id="g-q" placeholder="Search: groq, coding, free…" value="${esc(gFilter.q)}" style="max-width:280px" aria-label="Search providers">
      <div class="chips">${GCATS.map(([k, l]) => `<button class="chip ${gFilter.cat === k ? 'on' : ''}" data-gcat="${k}" aria-pressed="${gFilter.cat === k}">${l}</button>`).join('')}</div><span class="note" id="g-count">${S.catalog.filter(gMatch).length} shown</span></div>
      <div class="providers-add-grid">${S.catalog.map((x) => `<article class="gcard" data-gid="${esc(x.id)}" ${gMatch(x) ? '' : 'hidden'}><div class="prov-head"><b>${esc(x.label)}</b><span class="spacer"></span><a class="note" href="${esc(GUIDE(x.id))}" target="_blank" rel="noopener">guide</a></div><p class="note">${esc(x.about)}</p>${x.free ? `<p class="note"><b>Free:</b> ${esc(x.free.replace(/^Free:\s*/i, ''))}</p>` : ''}${x.privacy ? `<p class="note warn">${esc(x.privacy)}</p>` : ''}<button class="btn small" data-gadd="${esc(x.id)}">${x.added ? 'Enable' : 'Choose'}</button></article>`).join('')}</div>
      <p class="note" id="g-none" ${S.catalog.some(gMatch) ? 'hidden' : ''}>Nothing matches. Any OpenAI-compatible endpoint works: add it as a custom provider below.</p>
      <details class="more providers-add-custom"><summary>${icon('plus')} Custom provider (any OpenAI-compatible endpoint or another CLI agent)</summary>
        <div class="fields"><div><label class="f" for="np-name">Name</label><input type="text" id="np-name" placeholder="e.g. company-gateway"></div>
        <div><label class="f" for="np-type">Type</label><select id="np-type"><option value="openai">OpenAI-compatible API</option><option value="anthropic">Anthropic API</option><option value="cli">CLI agent</option></select></div>
        <div><label class="f" for="np-base">Base URL / CLI preset</label><input type="text" id="np-base" placeholder="https://api.example.com/v1  or  codex, grok, aider…"></div>
        <div><label class="f" for="np-key">API key env var</label><input type="text" id="np-key" placeholder="EXAMPLE_API_KEY"></div>
        <div><label class="f" for="np-model">Model</label><input type="text" id="np-model"></div></div>
        <div class="row" style="margin-top:10px"><button class="btn" id="np-add">Add</button></div></details>`;
  else if (gStep === 2 && c) body = `<div class="prov-head"><h2 id="g-dlg-t" style="margin:0">${c.added ? 'Enable' : 'Add'} ${esc(c.label)}</h2><span class="spacer"></span><a class="note" href="${esc(GUIDE(c.id))}" target="_blank" rel="noopener">guide</a></div>
      <p class="note">${esc(c.about)}</p>
      ${c.free ? `<p class="note"><b>Free:</b> ${esc(c.free.replace(/^Free:\s*/i, ''))}</p>` : ''}
      ${c.privacy ? `<p class="note" style="color:var(--warn)">${esc(c.privacy)}</p>` : ''}
      <div class="fields" style="grid-template-columns:1fr">
        ${c.apiKeyEnv && !c.keySet ? `<div><label class="f" for="g-key">${esc(c.apiKeyEnv)}${c.apiKeyOptional ? ' (optional: higher limits)' : ''} · <a href="${esc(safeUrl(c.keyUrl))}" target="_blank" rel="noopener">get a key</a>${c.referral ? ` <span class="note" title="This sign-up link carries a referral code from sanchalak's maintainer. Signing up without it works the same.">(referral · <a href="${esc(safeUrl(c.referral))}" target="_blank" rel="noopener">plain link</a>)</span>` : ''}</label><input type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore="true" data-form-type="other" id="g-key" value="${esc(gKeyDraft)}" placeholder="${c.apiKeyOptional ? 'optional: paste key' : 'paste key'}"></div>` : `<div class="note">${c.apiKeyEnv ? `${esc(c.apiKeyEnv)} is set.` : 'No key needed.'}</div>`}
        ${c.fields.map((f) => `<div><label class="f">${esc(f.replaceAll('_', ' ').toLowerCase())}</label><input type="text" data-gfield="${esc(f)}" value="${esc(gFieldDraft[f] || '')}"></div>`).join('')}
      </div>
      <p class="note" style="margin-top:12px">Saved to ${$('#scope')?.value === 'project' ? 'this project' : 'global config'} and added to the docs, test, review and ask roles. The key goes to the secrets file, not the config.</p></div>
    `;
  else body = `<h2 id="g-dlg-t">Test ${esc(gTest?.name || '')}</h2><p role="status">${gTestRunning ? 'Testing connection…' : dsStatus(gTest?.ok ? 'ok' : 'bad', gTest?.ok ? 'Connected' : 'Test failed')} ${esc(gTest?.message || '')}</p>${!gTestRunning && !gTest?.ok ? `<button class="btn" data-gsettings>Open its settings</button>` : ''}<button class="btn" data-gagain ${gTestRunning ? 'disabled' : ''}>Test again</button><button class="btn primary" data-gdone>Done</button>`;
  const footer = gStep === 1 ? '<button class="btn" data-gclose>Cancel</button>' : gStep === 2 ? `<p class="note providers-add-error" role="alert">${esc(gAddError)}</p><button class="btn" data-gback>Back</button><button class="btn primary" data-gsave="${esc(c.id)}">Add and enable</button>` : '';
  return `<dialog id="g-dlg" class="wide" aria-labelledby="g-dlg-t"><div class="dlg-b">${stepHeader}${body}</div><div class="dlg-f">${footer}</div></dialog>`;
}
// local model servers found on this machine: one line each, with Enable when there is a chat model
function localBanner() {
  loadLocal();
  const seen = (localInfo || []).filter((l) => l.running || l.installed);
  if (!seen.length) return '';
  return `<h3 class="sec">Local models on this machine</h3><div class="card"><p class="note" style="margin:0">Free and private: nothing leaves this machine.</p>
    ${seen.map((l) => { const name = Object.entries(W.providers).find(([, p]) => p.catalog === l.id)?.[0] || l.id; const p = W.providers[name]; const on = p?.enabled && l.models.includes(p.model);
      return `<div class="row" style="margin-top:10px"><span class="kind local-model">${icon('server')}</span><b>${esc(l.label)}</b>
        <span class="note">${l.running ? `${l.models.length} model${l.models.length === 1 ? '' : 's'}${l.best ? ` · best for code: <span class="mono">${esc(l.best)}</span>` : ''}` : 'installed, not running'}</span><span class="spacer"></span>
        ${on ? `<span class="pill ok">on · ${esc(p.model)}</span>` : l.running && l.best ? `<button class="btn small primary" data-local="${esc(l.id)}|${esc(l.best)}">Enable</button>` : ''}</div>
        ${l.next ? `<div class="note" style="margin-left:38px">${esc(l.next.split(': ')[0])}: ${cmd(l.next.split(': ').slice(1).join(': '))}</div>` : ''}`; }).join('')}</div>`;
}

function applyGalleryFilter() {
  document.querySelectorAll('[data-gid]').forEach((el) => { el.hidden = !gMatch(S.catalog.find((c) => c.id === el.dataset.gid)); });
  document.querySelectorAll('[data-gsec]').forEach((el) => { el.hidden = !el.querySelector('.gcard:not([hidden])'); });
  document.querySelectorAll('[data-gcat]').forEach((b) => { b.classList.toggle('on', b.dataset.gcat === gFilter.cat); b.setAttribute('aria-pressed', String(b.dataset.gcat === gFilter.cat)); });
  const none = $('#g-none'); if (none) none.hidden = S.catalog.some(gMatch);
  const n = $('#g-count'); if (n) n.textContent = `${S.catalog.filter(gMatch).length} shown`;
}

// ---- D5a: your providers as a card grid, with the settings in a drawer ----
const PFILTERS = [['all', 'All'], ['agents', 'Agents'], ['apis', 'APIs'], ['free', 'Free'], ['local', 'Local']];
const P_KIND = { 'local-agent': 'agent', 'cloud-api': 'API', 'local-model': 'local', manual: 'manual' };
let pFilter = 'all', pQuery = '', pDrawer = null, pQuotaLoading = false;
const quotaState = () => (typeof quotaData === 'undefined' ? null : quotaData);
function loadProviderQuota() {
  if (pQuotaLoading || quotaState() || typeof quotaData === 'undefined') return;
  pQuotaLoading = true;
  api('GET', '/api/quota').then((d) => { quotaData = d.quota; if (typeof agentData !== 'undefined') agentData = d.agents || {}; pQuotaLoading = false; if (tab === 'providers') { render(); if (pDrawer) openProviderDrawer(pDrawer); } }, () => { pQuotaLoading = false; });
}
const agentState = () => (typeof agentData === 'undefined' ? null : agentData);
const freeState = () => (typeof freeData === 'undefined' ? null : freeData);
function ensureFreeData() {
  if (freeState() || typeof loadQuota !== 'function') return;
  loadQuota();
}
function providerCatalogRow(n) {
  const p = W.providers[n];
  return (S.catalog || []).find((c) => c.id === n || (p?.catalog && c.id === p.catalog));
}
function providerIsFree(n) {
  const p = W.providers[n], c = providerCatalogRow(n);
  return !!(p?.free || c?.free || c?.category === 'free');
}
function pMatch(n) {
  const p = W.providers[n];
  if (!p) return false;
  if (pFilter !== 'all') {
    if (!p.enabled) return false;
    if (pFilter === 'agents' && locOf(n) !== 'local-agent') return false;
    if (pFilter === 'apis' && locOf(n) !== 'cloud-api') return false;
    if (pFilter === 'local' && locOf(n) !== 'local-model') return false;
    if (pFilter === 'free' && !providerIsFree(n)) return false;
  }
  if (pQuery) {
    const hay = `${n} ${p.model || ''}`.toLowerCase();
    if (!hay.includes(pQuery.toLowerCase())) return false;
  }
  return true;
}
function applyProviderFilter() {
  document.querySelectorAll('[data-pcard]').forEach((el) => { el.hidden = !pMatch(el.dataset.pcard); });
  document.querySelectorAll('[data-seg="prov-filter"]').forEach((b) => { const on = b.dataset.value === pFilter; b.setAttribute('aria-pressed', String(on)); });
  const none = $('#p-none'); if (none) none.hidden = Object.keys(W.providers).some((n) => pMatch(n));
  const count = $('#p-count'); if (count) count.textContent = `${Object.keys(W.providers).filter((n) => pMatch(n)).length} shown`;
}
// coding agents publish no plan limits: what sanchalak counts locally is all there is to show
function providerAgentQuota(n) {
  const s = provStatus(n), a = agentState()?.[n];
  if (!agentState()) loadProviderQuota();
  const runs5h = a?.runs5h || 0, runsWeek = a?.runsWeek || 0;
  const runs = runs5h || runsWeek
    ? `<div>${esc(`${runs5h} runs in 5 h · ${runsWeek} this week`)}</div>`
    : '<span class="note">No runs yet</span>';
  const limited = s.cooling || a?.lastLimited;
  // until is epoch ms (or an ISO date): new Date reads both; without a known reset, say only that it was limited
  const resetsInMs = a?.lastLimited?.resetsInMs ?? (s.cooling?.until ? new Date(s.cooling.until).getTime() - Date.now() : 0);
  const warn = limited ? `<div class="providers-rate-limited">${esc(resetsInMs > 0 ? `Rate-limited · resets in ${inWords(resetsInMs)}` : 'Rate-limited recently')}</div>` : '';
  return runs + warn;
}
function providerQuota(n) {
  if (locOf(n) === 'local-model') return '<span class="note">Unlimited local</span>';
  if (W.providers[n]?.type === 'cli') return providerAgentQuota(n);
  const q = quotaState()?.[n];
  if (!q) { loadProviderQuota(); return '<span class="note">No daily limit</span>'; }
  const limit = (q.limits || []).find((l) => l.per === 'day' && (l.requests || l.tokens));
  if (!limit) return '<span class="note">No daily limit</span>';
  const unit = limit.requests ? 'requests' : 'tokens';
  const used = Number(limit[unit]?.used) || 0, max = Number(limit[unit]?.limit) || 0;
  const pct = max > 0 ? Math.round(used / max * 100) : 0;
  const status = pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : 'neutral';
  return `<div class="providers-quota-row"><span>${esc(`${human(used)} of ${human(max)} ${unit} today`)}</span><span class="providers-quota-pct">${pct}%</span></div>${dsProgress(used, max, status)}`;
}
function providerCard(n, i) {
  const p = W.providers[n], x = statusOf(n), free = providerIsFree(n);
  const tags = [free ? 'free' : '', P_KIND[locOf(n)] || ''].filter(Boolean);
  // dsToggle keeps its own id; data-en is what bindProviders has always listened for
  const toggle = dsToggle(`p-en-${i}`, !!p.enabled, p.enabled ? 'On' : 'Off').replace('<input ', `<input data-en="${esc(n)}" `);
  return `<article class="providers-card${p.enabled ? '' : ' is-off'}" data-pcard="${esc(n)}" tabindex="0" aria-label="${esc(n)}: press Enter for details" ${pMatch(n) ? '' : 'hidden'}>
    <div class="providers-card-head">
      ${kindIcon(n)}
      <span class="providers-name ds-mono" title="${esc(n)}">${esc(n)}</span>
      <span class="spacer"></span>
      ${toggle}
      <button type="button" class="btn icon ghost small providers-more" data-popen="${esc(n)}" aria-label="Details for ${esc(n)}" title="Details">${icon('more')}</button>
    </div>
    <div class="providers-status" title="${esc(x.why)}">${dsStatus(x.cls || 'neutral', x.label)}${x.label === 'add key' ? ' <a class="providers-addkey" href="#" data-goto="keys">Add key</a>' : ''}</div>
    <div class="providers-tags">${tags.map((t) => dsChip(t)).join('')}</div>
    <div class="providers-model ds-mono${p.model ? '' : ' is-empty'}" title="${esc(p.model || '')}">${p.model ? esc(p.model) : 'Default model'}</div>
    <div class="providers-quota">${providerQuota(n)}</div>
  </article>`;
}
function providerField(n, k, label, ph = '', list = '') {
  return `<div><label class="f">${label}</label><input type="text" data-pf="${esc(n)}|${k}" value="${esc([].concat(W.providers[n][k] ?? '').join(', '))}" placeholder="${esc(ph)}" ${list ? `list="${esc(list)}"` : ''}></div>`;
}
function providerPermNote(p) {
  const m = { ...((S.presets || {})[p.preset]?.permissions || {}), ...(p.permissions || {}) };
  if (!m.write) return '<div class="note">Permissions: custom CLI, check its own settings.</div>';
  return `<div class="note"><b>Write roles:</b> ${esc(m.write)}<br><b>Read roles:</b> ${esc(m.read)}${m.readOnlyEnforced ? '' : ' <span class="pill bad">read-only not enforced</span>'}</div>`;
}
function providerSettings(n) {
  const p = W.providers[n], builtin = (S.builtinProviders || []).includes(n);
  return `${p.notes ? `<div class="note">${esc(p.notes)}</div>` : ''}
    ${p.type === 'cli' ? providerPermNote(p) : ''}
    <div class="fields">${providerField(n, 'model', 'Model', p.type === 'cli' ? 'CLI default' : 'picked automatically', n.startsWith('openrouter') ? 'dl-or' : p.preset === 'opencode' ? 'dl-oc' : provModels[n] ? `dl-m-${n}` : '')}
      ${p.type !== 'cli' || (S.presets || {})[p.preset]?.takesModel ? providerField(n, 'fallbackModels', 'Fallback models', p.type !== 'cli' && (p.free || !p.model) ? 'found automatically' : 'comma-separated', n.startsWith('openrouter') ? 'dl-or' : p.preset === 'opencode' ? 'dl-oc' : provModels[n] ? `dl-m-${n}` : '') : ''}
      ${providerField(n, 'timeoutMin', 'Time limit (minutes)', p.type === 'cli' ? `default ${Math.round((W.settings.timeoutSec || 1200) / 60)}` : `default ${Math.round((W.settings.apiTimeoutSec || 300) / 60)}`)}
      ${p.type !== 'cli' ? providerField(n, 'baseUrl', 'Base URL') + providerField(n, 'apiKeyEnv', 'API key env var', 'none for local') : ''}</div>
    <div class="note" style="margin-top:8px">When a model is rate-limited (or, for APIs, stalls), the next fallback model runs on the same provider before the chain moves on. A worker that runs past its time limit is stopped and the next provider takes over.</div>
    ${provModels[n] ? `<datalist id="dl-m-${esc(n)}">${provModels[n].map((m) => `<option value="${esc(m.id)}">${m.free ? 'free' : ''}</option>`).join('')}</datalist>` : ''}
    <div class="row" style="margin-top:10px">${p.type !== 'cli' ? `<button class="btn small" data-lm="${esc(n)}">${icon('list')} ${provModels[n] ? `${provModels[n].length} models loaded` : 'Load models'}</button>` : ''}${n.startsWith('openrouter') ? `<button class="btn small" data-loadfree="1">${freeModels ? `${freeModels.length} free models loaded` : 'Load free models'}</button>` : ''}${p.catalog ? `<a class="btn small" href="${esc(GUIDE(p.catalog))}" target="_blank" rel="noopener">${icon('guide')} Guide</a>` : ''}${builtin ? '' : `<button class="btn small" data-del="${esc(n)}">Remove</button>`}</div>
    ${p.type === 'cli' && S.accountKinds?.includes(p.preset) ? accountsBlock(n) : ''}`;
}
function providerStatsHtml(st, n) {
  const recent = Array.isArray(st.recent) ? st.recent : [];
  const pct = st.successRate == null ? '<span class="note">No runs yet</span>' : `<b>${esc(st.successRate)}%</b>`;
  const bars = recent.length
    ? `<div class="providers-runs" role="img" aria-label="Last ${recent.length} attempts">${recent.map((a) => `<span class="providers-run ${a.ok ? 'is-ok' : 'is-bad'}" title="${esc(`${a.ok ? 'ok' : 'failed'}${a.seconds == null ? '' : ` · ${a.seconds}s`}`)}"></span>`).join('')}</div>`
    : '<p class="note providers-noruns">No runs yet</p>';
  const median = st.medianSeconds == null ? '—' : `${st.medianSeconds}s`;
  const roles = (st.roles || []).length
    ? st.roles.map((r) => {
      const chain = [].concat(W.roles?.[r] || []), pos = chain.indexOf(n), label = S.roles?.[r]?.label || r;
      return dsChip(pos >= 0 ? `${label} #${pos + 1}` : label);
    }).join(' ')
    : '<span class="note">No runs yet</span>';
  const errors = (st.errors || []).length
    ? `<ul class="providers-errors">${st.errors.map((e) => `<li><span class="providers-error-reason">${esc(e.reason)}</span>${e.at ? `<span class="note">${esc(ago(e.at))}</span>` : ''}</li>`).join('')}</ul>`
    : '<p class="note">No errors</p>';
  return `<section class="providers-stats">
    <div class="providers-stat-row"><span class="providers-stat-label">Success rate (last 20 runs)</span><span class="providers-stat-value">${pct}</span></div>
    ${bars}
    <div class="providers-stat-row"><span class="providers-stat-label">Median time</span><span class="providers-stat-value">${esc(median)}</span></div>
    <div class="providers-stat-block"><span class="providers-stat-label">Roles used in</span><div class="providers-chips">${roles}</div></div>
    <div class="providers-stat-block"><span class="providers-stat-label">Recent errors</span>${errors}</div>
  </section>`;
}
// every free-limit window, with the old Quota page's rules: the provider's own reported count wins
function providerLimitsHtml(n) {
  const q = quotaState()?.[n];
  if (!q?.limits?.length) return '';
  const row = (l, unit) => {
    const u = l[unit]; if (!u) return '';
    const left = (unit === 'requests' ? l.reported?.requestsLeft : l.reported?.tokensLeft) ?? u.left;
    const share = u.limit ? Math.min(100, Math.round((1 - left / u.limit) * 100)) : 0;
    return `<li class="providers-limit">
      <div class="providers-limit-head"><span class="providers-limit-per">${esc(PER[l.per] || `per ${l.per}`)}</span><span class="note">${esc(unit)}</span>${l.scope === 'model' ? dsChip('per model') : ''}<span class="spacer"></span><span class="providers-limit-used">${esc(`${human(u.used)} / ${human(u.limit)}`)}</span></div>
      ${dsProgress(u.limit - left, u.limit, share >= 90 ? 'bad' : share >= 70 ? 'warn' : 'neutral')}
      <div class="providers-limit-foot"><span>${esc(`${human(left)} left`)}${l.reported ? ' <span class="pill info" title="Reported by the provider in its rate-limit headers">reported</span>' : ''}</span><span>${l.resetsInMs ? esc(`resets in ${inWords(l.resetsInMs)}`) : 'nothing used'}</span></div>
      ${l.when ? `<div class="note">${esc(l.when)}</div>` : ''}
    </li>`;
  };
  return `<section class="providers-limits"><div class="providers-limits-head"><h3>Free limits</h3>${trainsPill(q.trains)}${q.bonus ? `<span class="pill info">${esc(`bonus: ${q.bonus}`)}</span>` : ''}</div>
    <ul class="providers-limit-list">${q.limits.map((l) => row(l, 'requests') + row(l, 'tokens')).join('')}</ul></section>`;
}
// the same commands Setup shows on an agent card: install while it is missing, then sign in
function providerAgentSetup(n) {
  const p = W.providers[n];
  if (p?.type !== 'cli') return '';
  const preset = (S.presets || {})[p.preset] || {};
  const alt = /\(or: /.test(preset.install || '') ? preset.install.split(/\(or: /)[1].replace(/\)$/, '') : '';
  return `<section class="providers-agent-setup"><h3>Install and sign in</h3>
    <p class="note">Plan limits aren't published; sanchalak counts its own use and moves on when an agent is rate-limited.</p>
    ${preset.installed || !preset.install ? '' : `<span class="note">Install</span>${cmd(preset.install.split(/\s+\(or: /)[0])}${alt ? `<span class="note">or: <span class="mono">${esc(alt)}</span></span>` : ''}`}
    ${preset.login ? `<span class="note">Sign in</span>${cmd(preset.login.split(/\s+\(/)[0])}${/\s\(/.test(preset.login) ? `<span class="note">${esc(preset.login.slice(preset.login.search(/\s\(/)).trim().replace(/^\(|\)$/g, ''))}</span>` : ''}` : ''}</section>`;
}
function providerDrawerHtml(n) {
  const x = statusOf(n), why = x.why && x.why !== 'Ready' && x.why !== x.label ? `<p class="note">${esc(x.why)}</p>` : '';
  return dsDrawer({
    id: 'provider-drawer',
    title: n,
    sub: `<span title="${esc(x.why)}">${dsStatus(x.cls || 'neutral', x.label)}</span>`,
    body: `${why}<div id="provider-stats">${dsSkeleton(4)}</div>${providerLimitsHtml(n)}${providerAgentSetup(n)}<div class="providers-settings"><h3>Settings</h3>${providerSettings(n)}</div>`,
    actions: `<div class="providers-actions"><button type="button" class="btn primary small" data-test="${esc(n)}">${icon('test')} Test connection</button><div class="note" id="test-${esc(n)}" role="status"></div></div>`,
  });
}
function refreshProviderStats(n) {
  const box = $('#provider-stats');
  if (!box) return;
  api('GET', `/api/provider-stats?name=${encodeURIComponent(n)}`).then((st) => {
    if (pDrawer !== n) return;
    const el = $('#provider-stats'); if (el) el.innerHTML = providerStatsHtml(st, n);
  }, (e) => {
    if (pDrawer !== n) return;
    const el = $('#provider-stats'); if (el) el.innerHTML = `<p class="note">${esc(e.message)}</p>`;
  });
}
function loadDrawerAccounts(n) {
  const p = W.providers[n];
  if (accountsData || !(p?.type === 'cli' && S.accountKinds?.includes(p.preset))) return;
  api('GET', '/api/accounts').then((d) => {
    accountsData = d;
    if (pDrawer === n) openProviderDrawer(n);
  }, (e) => toast(e.message));
}
function openProviderDrawer(n) {
  if (!W.providers[n]) return;
  openDrawer(providerDrawerHtml(n), { onClose: () => { if (pDrawer === n) pDrawer = null; } });
  pDrawer = n;
  bindProviders();
  bindProviderRows();
  if (typeof bindFree === 'function') bindFree();
  if (typeof bindCopy === 'function') bindCopy();
  loadDrawerAccounts(n);
  refreshProviderStats(n);
}

function accountPill(a) {
  const [cls, text] = { ready: ['ok', 'ready'], cooling: ['warn', `cooling down until ${new Date(a.until).toLocaleString()}`],
    'needs-sign-in': ['bad', 'needs sign-in'], disabled: ['', 'off'], unchecked: ['warn', 'not checked'] }[a.state] || ['', a.state];
  return `<span class="pill ${cls}" title="${esc(a.reason || '')}">${esc(text)}</span>`;
}
function accountsBlock(n) {
  if (!accountsData) return `<div class="card" style="margin-top:12px;padding:12px"><h3>Accounts</h3><p class="note">Loading accounts…</p></div>`;
  const rows = accountsData.providers?.[n] || [];
  return `<div class="card" style="margin-top:12px;padding:12px"><h3>Accounts</h3>
    <p class="note">Supports several accounts: they share this CLI, and when one runs out of quota the next in order takes over. <b>default</b> is your normal login.</p>
    ${rows.length ? `<table><tr><th>Label</th><th>State</th><th></th></tr>${rows.map((a, i) => {
      return `<tr><td><b>${esc(a.label)}</b>${a.label === 'default' ? ' <span class="note">normal login</span>' : ''}</td>
        <td>${accountPill(a)}${a.state === 'cooling' && a.reason ? `<div class="note">${esc(a.reason)}</div>` : ''}</td>
        <td style="text-align:right;white-space:nowrap"><label class="switch" style="display:inline-block;vertical-align:middle;margin-right:6px" title="${a.enabled ? 'On' : 'Off'}"><input type="checkbox" data-account-on="${esc(n)}|${esc(a.label)}" ${a.enabled ? 'checked' : ''} aria-label="Enable ${esc(a.label)}"><span></span></label>
          <button class="btn icon ghost small" data-account-mv="${esc(n)}|${i}|-1" ${i ? '' : 'disabled'} aria-label="Move up">${icon('up')}</button>
          <button class="btn icon ghost small" data-account-mv="${esc(n)}|${i}|1" ${i < rows.length - 1 ? '' : 'disabled'} aria-label="Move down">${icon('down')}</button>
          ${a.label !== 'default' && (a.state === 'unchecked' || a.state === 'needs-sign-in') ? `<button class="btn small primary" data-account-signin="${esc(n)}|${esc(a.label)}">Sign in</button>` : ''}
          <button class="btn small" data-account-check="${esc(n)}|${esc(a.label)}">Check</button>
          <button class="btn small ghost" data-account-rename="${esc(n)}|${esc(a.label)}" ${a.label === 'default' ? 'disabled' : ''}>Rename</button>
          <button class="btn small ghost" data-account-rm="${esc(n)}|${esc(a.label)}" ${a.label === 'default' ? 'disabled' : ''}>Remove</button></td></tr>`;
    }).join('')}</table>` : '<p class="note">No accounts yet: runs use your normal login.</p>'}
    <div class="row" style="margin-top:10px"><input type="text" id="account-label-${esc(n)}" placeholder="Account label" style="max-width:220px"><button class="btn small" data-account-add="${esc(n)}">${icon('plus')} Add account</button></div></div>`;
}

function freeCatalogue() {
  ensureFreeData();
  const rows = Array.isArray(freeState()) ? freeState() : null;
  const loadBtn = `<button class="btn small" data-loadfree="1">${freeModels ? `${freeModels.length} free models loaded` : 'Load free models'}</button>`;
  const head = `<div class="head" style="margin-top:8px"><h2 id="free-catalog-title" style="margin:0">Free providers you can add</h2><span class="spacer"></span>${loadBtn}<p class="sub">Every free route sanchalak can use, including ones you can add in one command.</p></div>`;
  if (!rows) return `<section class="providers-free-catalog" id="free-catalog" aria-labelledby="free-catalog-title">${head}${dsSkeleton(4)}</section>`;
  // the old Free models page's four groups: what is on, what one command adds, what runs here, and checked-by-hand signups
  const groups = [
    ['In use', rows.filter((r) => r.enabled && r.category !== 'local' && r.category !== 'directory')],
    ['Ready to add', rows.filter((r) => !r.enabled && r.add && r.category !== 'local' && r.category !== 'directory')],
    ['Run on this machine', rows.filter((r) => r.category === 'local')],
    ['More free providers (sign up first)', rows.filter((r) => r.category === 'directory')],
  ].filter(([, list]) => list.length);
  if (!groups.length) return `<section class="providers-free-catalog" id="free-catalog" aria-labelledby="free-catalog-title">${head}${dsEmpty({ icon: 'free', title: 'No free providers found', text: 'The catalog did not load. Run sanchalak free in a terminal to see the error.' })}</section>`;
  const keyPill = (k) => `<span class="pill ${k === 'set' || k === 'not needed' ? 'ok' : k === 'needed' ? 'warn' : ''}">key: ${esc(k)}</span>`;
  const table = (list) => dsTable({
    cols: [
      { key: 'provider', label: 'Provider' },
      { key: 'limits', label: 'Free limits' },
      { key: 'data', label: 'Data use' },
      { key: 'action', label: '' },
    ],
    rows: list.map((r) => {
      const openName = r.name && W.providers[r.name]
        ? r.name
        : Object.keys(W.providers).find((k) => k === r.id || W.providers[k]?.catalog === r.id) || r.name || r.id;
      return {
        provider: `<b>${esc(r.label)}</b> <span class="note mono">${esc(r.id)}</span><div class="row" style="margin-top:4px;gap:6px">${r.category === 'directory' ? '' : keyPill(r.key)}${r.bonus ? `<span class="pill info">${esc(r.bonus)}</span>` : ''}</div>`,
        limits: (r.limits || []).length ? r.limits.map((l) => `<div>${esc(limitText(l))}</div>`).join('') : `<span class="note">${esc(r.free || 'not published')}</span>`,
        data: r.category === 'directory' ? '<span class="note">check their terms</span>' : trainsPill(r.trains),
        action: r.enabled && openName
          ? `<a class="btn small providers-free-open" href="#" data-popen="${esc(openName)}">On</a>`
          : r.add ? copyIcon(r.add, 'Command copied: run it in a terminal', `Copy: ${r.add}`)
            : r.signup ? `<a class="btn small" href="${esc(safeUrl(r.signup))}" target="_blank" rel="noopener">${icon('ext')} Sign up</a>` : '',
      };
    }),
  });
  return `<section class="providers-free-catalog" id="free-catalog" aria-labelledby="free-catalog-title">${head}${groups.map(([title, list]) => `<section class="providers-free-group"><h3 class="sec">${esc(title)} <span class="note">${list.length}</span></h3>${table(list)}</section>`).join('')}</section>`;
}

Object.assign(views, {
  providers() {
    if (typeof pendingPFilter === 'string') { pFilter = pendingPFilter; pendingPFilter = null; }
    const all = Object.keys(W.providers);
    const order = (n) => ({ 'local-agent': 0, 'cloud-api': 1, 'local-model': 2 }[provStatus(n).location] ?? 1);
    const shown = [...all].sort((x, y) => (W.providers[y].enabled - W.providers[x].enabled) || order(x) - order(y)); // enabled first
    return `<div class="head"><h1>Providers</h1><span class="spacer"></span>
        <button class="btn ${pAdd ? '' : 'primary'}" id="padd">${icon(pAdd ? 'x' : 'plus')} ${pAdd ? 'Close' : 'Add provider'}</button>
        <p class="sub">The workers sanchalak can hand tasks to: switch them on or off, and open a card for its model, endpoint and permissions.</p></div>
      <datalist id="dl-oc">${['opencode/big-pickle', 'opencode/glm-5.3-flash-free', 'opencode/deepseek-v4.1-flash-free', 'opencode/nemotron-3-ultra-free', 'opencode/mimo-v2.6-flash-free'].map((m) => `<option value="${m}">`).join('')}</datalist>
      <datalist id="dl-or"><option value="openrouter/free">${(freeModels || []).map((m) => `<option value="${esc(m.id)}">${m.tools ? 'tools · ' : ''}${esc(m.context ?? '')}</option>`).join('')}</datalist>
      ${pAdd ? addDialog() : ''}
      <div class="providers-toolbar">
        <label class="providers-search">${icon('search')}<input type="search" id="p-q" placeholder="Search providers…" value="${esc(pQuery)}" aria-label="Search providers"></label>
        ${dsSegmented('prov-filter', PFILTERS, pFilter)}
        <span class="note" id="p-count">${all.filter((n) => pMatch(n)).length} shown</span>
      </div>
      <div class="providers-grid">${shown.map(providerCard).join('')}</div>
      <p class="note providers-none" id="p-none" ${all.some((n) => pMatch(n)) ? 'hidden' : ''}>Nothing matches. Clear the search or try another filter.</p>
      ${localBanner()}
      ${pFilter === 'free' ? freeCatalogue() : ''}`;
  },
});
function bindProviders() {
  document.querySelectorAll('[data-en]').forEach((c) => c.onchange = () => { W.providers[c.dataset.en].enabled = c.checked; markDirty(); render(); });
  document.querySelectorAll('[data-pf]').forEach((i) => i.oninput = () => {
    const [n, k] = i.dataset.pf.split('|'), v = i.value.trim(), pr = W.providers[n];
    if (k === 'fallbackModels') { const l = v.split(',').map((x) => x.trim()).filter(Boolean); if (l.length) pr[k] = l; else delete pr[k]; }
    else if (k === 'timeoutMin') { if (Number(v) > 0) pr[k] = Number(v); else delete pr[k]; }
    else pr[k] = v;
    markDirty(); });
  document.querySelectorAll('[data-test]').forEach((b) => b.onclick = async () => {
    const n = b.dataset.test, out = document.getElementById('test-' + n);
    if (!out) return;
    b.disabled = true; out.textContent = 'Testing… (CLI agents can take a minute)';
    try { const r = await api('POST', '/api/test', { name: n, provider: W.providers[n] }); out.innerHTML = r.ok ? '<span class="pill ok">✓ responded</span>' : `<span class="pill bad">✗ ${esc(r.reason)}</span> ${esc(r.sample)}`; }
    catch (e) { out.textContent = '✗ ' + e.message; } finally { b.disabled = false; }
  });
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { const n = b.dataset.del; if (pDrawer === n) { pDrawer = null; closeDrawer(); } delete W.providers[n]; for (const c of Object.values(W.roles)) { const i = c.indexOf(n); if (i >= 0) c.splice(i, 1); } markDirty(); render(); });
  // the search and the filter tabs combine; neither resets the other, and the search keeps focus
  const pq = $('#p-q'); if (pq) pq.oninput = () => { pQuery = pq.value; applyProviderFilter(); };
  document.querySelectorAll('[data-seg="prov-filter"]').forEach((b) => b.onclick = () => {
    const prev = pFilter;
    pFilter = b.dataset.value;
    if (pFilter === 'free' || prev === 'free') render();
    else applyProviderFilter();
  });
  // a card opens the drawer; its switch, menu and links keep their own actions
  document.querySelectorAll('[data-pcard]').forEach((card) => {
    const open = () => openProviderDrawer(card.dataset.pcard);
    card.onclick = (e) => { if (e.target.closest('button, a, input, select, textarea, .ds-toggle')) return; open(); };
    card.onkeydown = (e) => { if (e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return; e.preventDefault(); open(); };
  });
}
function bindLocal() {
  document.querySelectorAll('[data-local]').forEach((b) => b.onclick = async () => {
    if (dirty) return toast('Save or discard your other changes first');
    const [id, model] = b.dataset.local.split('|');
    b.disabled = true;
    try { const r = await api('POST', '/api/providers/add', { id, model, scope: $('#scope').value }); load(r); localAt = 0; loadLocal(); toast(`${r.added.name} on with ${r.added.model}`); } catch (e) { toast(e.message); b.disabled = false; }
  });
}
function bindProviderRows() {
  document.querySelectorAll('[data-popen]').forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openProviderDrawer(b.dataset.popen); });
  // account changes are global and take effect at once, so their result replaces this provider's rows
  const accountApply = (r, msg) => { (accountsData ||= { providers: {} }).providers[r.provider] = r.accounts; render(); if (pDrawer) { const n = pDrawer; openProviderDrawer(n); } toast(msg); };
  // signing in happens in the user's terminal, inside the CLI's own flow: the UI only hands over the command
  document.querySelectorAll('[data-account-signin]').forEach((b) => b.onclick = () => {
    const [provider, label] = b.dataset.accountSignin.split('|');
    $('#as-title').textContent = `Sign in to ${label}`;
    $('#as-command').innerHTML = cmd(`sanchalak accounts login ${provider} ${label}`);
    const agy = W.providers[provider]?.preset === 'antigravity';
    $('#as-hint').hidden = !agy;
    if (agy) $('#as-hint').textContent = 'agy opens its own screen: type /login, sign in with this account\'s Google account in your browser, then /quit.';
    bindCopy();
    $('#as-check').disabled = false;
    $('#as-check').onclick = async () => {
      $('#as-check').disabled = true;
      try {
        const r = await api('POST', '/api/accounts/check', { provider, label });
        const ok = r.accounts.find((a) => a.label === label)?.state === 'ready';
        accountApply(r, ok ? `${label} is signed in` : `${label} is not signed in yet: run the command, then check again`);
        if (ok) $('#account-signin').close();
      } catch (e) { toast(e.message); }
      $('#as-check').disabled = false;
    };
    $('#account-signin').showModal();
  });
  $('#as-close').onclick = () => $('#account-signin').close();
  document.querySelectorAll('[data-account-add]').forEach((b) => b.onclick = async () => {
    const n = b.dataset.accountAdd, label = document.getElementById('account-label-' + n)?.value.trim();
    if (!label) return toast('Enter a label first');
    try { accountApply(await api('POST', '/api/accounts/add', { provider: n, label }), `Account ${label} added`); } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-account-rename]').forEach((b) => b.onclick = async () => {
    const [n, label] = b.dataset.accountRename.split('|'), to = prompt(`Rename ${label} to`, label);
    if (!to || to === label) return;
    try { accountApply(await api('POST', '/api/accounts/rename', { provider: n, from: label, to }), `Renamed to ${to}`); } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-account-rm]').forEach((b) => b.onclick = () => {
    const [provider, label] = b.dataset.accountRm.split('|');
    accountToRemove = { provider, label };
    $('#ar-body').innerHTML = `<p>Removing <b>${esc(label)}</b> deletes its folder and its login. You would need to sign in again to use it.</p>`;
    $('#account-remove').showModal();
  });
  $('#ar-cancel').onclick = () => { accountToRemove = null; $('#account-remove').close(); };
  $('#ar-remove').onclick = async () => {
    if (!accountToRemove) return;
    const { provider, label } = accountToRemove;
    try { const r = await api('POST', '/api/accounts/remove', { provider, label, confirm: true }); accountToRemove = null; $('#account-remove').close(); accountApply(r, `Account ${label} removed`); } catch (e) { toast(e.message); }
  };
  document.querySelectorAll('[data-account-check]').forEach((b) => b.onclick = async () => {
    const [provider, label] = b.dataset.accountCheck.split('|'); b.disabled = true;
    try { accountApply(await api('POST', '/api/accounts/check', { provider, label }), `${label} checked`); } catch (e) { toast(e.message); b.disabled = false; }
  });
  document.querySelectorAll('[data-account-on]').forEach((c) => c.onchange = async () => {
    const [provider, label] = c.dataset.accountOn.split('|'); c.disabled = true;
    try { accountApply(await api('POST', '/api/accounts/toggle', { provider, label, enabled: c.checked }), `${label} ${c.checked ? 'on' : 'off'}`); } catch (e) { toast(e.message); c.disabled = false; }
  });
  document.querySelectorAll('[data-account-mv]').forEach((b) => b.onclick = async () => {
    const [provider, i, d] = b.dataset.accountMv.split('|'), labels = (accountsData.providers[provider] || []).map((a) => a.label), j = +i + +d;
    [labels[+i], labels[j]] = [labels[j], labels[+i]];
    try { accountApply(await api('POST', '/api/accounts/order', { provider, labels }), 'Order updated'); } catch (e) { toast(e.message); }
  });
  const pa = $('#padd'); if (pa) pa.onclick = () => {
    pAdd = !pAdd; gOpen = null; gStep = 1; gKeyDraft = ''; gFieldDraft = {}; gAddError = ''; gTest = null; render();
  };
  const gq = $('#g-q'); if (gq) gq.oninput = () => { gFilter.q = gq.value; applyGalleryFilter(); };
  document.querySelectorAll('[data-gcat]').forEach((b) => b.onclick = () => { gFilter.cat = b.dataset.gcat; render(); $('#g-q')?.focus(); });
  document.querySelectorAll('[data-gadd]').forEach((b) => b.onclick = () => { gOpen = b.dataset.gadd; gStep = 2; render(); });
  document.querySelectorAll('[data-gstep]').forEach((b) => b.onclick = () => { gStep = Number(b.dataset.gstep); render(); });
  const key = $('#g-key'); if (key) key.oninput = () => { gKeyDraft = key.value; };
  document.querySelectorAll('[data-gfield]').forEach((i) => i.oninput = () => { gFieldDraft[i.dataset.gfield] = i.value; });
  const gd = $('#g-dlg');
  if (gd) {
    if (!gd.open) gd.showModal();
    gd.onclose = () => { if (pAdd && gd.isConnected) { pAdd = false; gOpen = null; render(); } };
    (gd.querySelector('#g-key') || gd.querySelector('[data-gadd]') || gd.querySelector('[data-gsave]') || gd.querySelector('[data-gdone]'))?.focus();
  }
  document.querySelectorAll('[data-gclose]').forEach((b) => b.onclick = () => { pAdd = false; gOpen = null; render(); });
  document.querySelectorAll('[data-gback]').forEach((b) => b.onclick = () => { gStep = 1; render(); });
  document.querySelectorAll('[data-gsave]').forEach((b) => b.onclick = async () => {
    if (dirty) return toast('Save or discard your other changes first');
    const fields = { ...gFieldDraft };
    b.disabled = true; b.textContent = 'Adding…';
    try {
      const r = await api('POST', '/api/providers/add', { id: b.dataset.gsave, key: gKeyDraft.trim() || undefined, fields, scope: $('#scope').value });
      const name = r.added.name;
      gKeyDraft = ''; gFieldDraft = {}; gAddError = ''; gTest = { name, ok: false, message: '' }; gStep = 3;
      load(r); runProviderAddTest();
    } catch (e) { gAddError = e.message; render(); }
  });
  const runProviderAddTest = async () => {
    if (!gTest || gTestRunning) return;
    gTestRunning = true; gTest = { ...gTest, message: '' }; render();
    try {
      const r = await api('POST', '/api/test', { name: gTest.name, provider: W.providers[gTest.name] });
      gTest = { ...gTest, ok: !!r.ok, message: r.message || r.reason || r.sample || (r.ok ? 'Provider responded.' : 'Provider was added, but the test failed.') };
    } catch (e) { gTest = { ...gTest, ok: false, message: e.message }; }
    finally { gTestRunning = false; render(); }
  };
  document.querySelectorAll('[data-gagain]').forEach((b) => b.onclick = runProviderAddTest);
  document.querySelectorAll('[data-gdone]').forEach((b) => b.onclick = () => { pAdd = false; gOpen = null; gStep = 1; gTest = null; render(); });
  document.querySelectorAll('[data-gsettings]').forEach((b) => b.onclick = () => { const n = gTest.name; pAdd = false; gOpen = null; render(); openProviderDrawer(n); });
  document.querySelectorAll('[data-lm]').forEach((b) => b.onclick = async () => {
    const n = b.dataset.lm;
    b.disabled = true; b.textContent = 'Loading…';
    try { const r = await api('POST', '/api/provider-models', { name: n }); if (r.error) toast(r.error); else { provModels[n] = r.models; toast(`${r.models.length} models`); } } catch (e) { toast(e.message); }
    render(); if (pDrawer === n) openProviderDrawer(n);
  });
}
function bindNewProvider() {
  const add = $('#np-add'); if (add) add.onclick = () => {
    const name = $('#np-name').value.trim(), type = $('#np-type').value, base = $('#np-base').value.trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return toast('Name: lowercase letters, digits and dashes');
    if (W.providers[name]) return toast('That name exists');
    W.providers[name] = type === 'cli' ? { type, preset: base || 'opencode', enabled: true, model: $('#np-model').value.trim() }
      : { type, enabled: true, baseUrl: base, apiKeyEnv: $('#np-key').value.trim(), model: $('#np-model').value.trim() };
    markDirty(); render(); toast('Added. Put it in a role chain, then Save');
  };
}
