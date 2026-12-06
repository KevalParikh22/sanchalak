const GCATS = [['all', 'All'], ['free', 'Free'], ['aggregator', 'Gateways'], ['frontier', 'Model makers'], ['fast', 'Fast hosts'], ['cloud', 'Cloud'], ['local', 'Local']];
const gMatch = (c) => (gFilter.cat === 'all' || c.category === gFilter.cat || (gFilter.cat === 'free' && !!c.free))
  && (!gFilter.q || `${c.id} ${c.label} ${c.about} ${c.free || ''}`.toLowerCase().includes(gFilter.q.toLowerCase()));
function gallery() {
  const card = (c) => `<div class="gcard" data-gid="${esc(c.id)}" ${gMatch(c) ? '' : 'hidden'}>
      <div class="prov-head"><b>${esc(c.label)}</b>${c.enabled ? '<span class="pill ok">on</span>' : c.added ? '<span class="pill">off</span>' : ''}<span class="spacer"></span>
        <a class="note" href="${GUIDE(c.id)}" target="_blank" rel="noopener">guide</a></div>
      <p class="note">${esc(c.about)}</p>
      ${c.free ? `<p class="note"><b>Free:</b> ${esc(c.free.replace(/^Free:\s*/i, ''))}</p>` : ''}
      ${c.privacy ? `<p class="note warn">${esc(c.privacy)}</p>` : ''}
      <div class="row" style="margin-top:auto;padding-top:4px">${c.enabled ? '<span class="note">On: see Your providers.</span>' : `<button class="btn small" data-gadd="${esc(c.id)}">${c.added ? 'Enable' : 'Add'}</button>`}</div>
    </div>`;
  // added first, then what runs on this machine, then everything else: one heading each instead of one long grid
  const secs = [['added', 'Added', 'already in your config', (c) => c.added],
    ['local', 'Local models', 'run on this machine; nothing leaves it', (c) => !c.added && c.category === 'local'],
    ['catalog', 'Catalog', 'cloud APIs, gateways and model makers', (c) => !c.added && c.category !== 'local']];
  const open = gOpen && S.catalog.find((c) => c.id === gOpen);
  return `<div class="card"><h2>Add a provider <span class="note">${S.catalog.length} available, ${S.catalog.filter((c) => c.free).length} with a free tier</span></h2>
    <div class="row" style="gap:10px;flex-wrap:wrap"><input type="search" id="g-q" placeholder="Search: groq, coding, free…" value="${esc(gFilter.q)}" style="max-width:280px" aria-label="Search providers">
      <div class="chips">${GCATS.map(([k, l]) => `<button class="chip ${gFilter.cat === k ? 'on' : ''}" data-gcat="${k}" aria-pressed="${gFilter.cat === k}">${l}</button>`).join('')}</div><span class="note" id="g-count">${S.catalog.filter(gMatch).length} shown</span></div>
    ${secs.map(([k, l, d, f]) => { const list = S.catalog.filter(f); return list.length ? `<div class="galsec" data-gsec="${k}" ${list.some(gMatch) ? '' : 'hidden'}><h3 class="sec">${l} <span class="note">${d}</span></h3><div class="gal">${list.map(card).join('')}</div></div>` : ''; }).join('')}
    <p class="note" id="g-none" style="margin-top:12px" ${S.catalog.some(gMatch) ? 'hidden' : ''}>Nothing matches. Any OpenAI-compatible endpoint works: add it as a custom provider below.</p>
    <details class="more" style="margin-top:16px"><summary>${icon('plus')} Custom provider (any OpenAI-compatible endpoint or another CLI agent)</summary>
      <div class="fields"><div><label class="f" for="np-name">Name</label><input type="text" id="np-name" placeholder="e.g. company-gateway"></div>
      <div><label class="f" for="np-type">Type</label><select id="np-type"><option value="openai">OpenAI-compatible API</option><option value="anthropic">Anthropic API</option><option value="cli">CLI agent</option></select></div>
      <div><label class="f" for="np-base">Base URL / CLI preset</label><input type="text" id="np-base" placeholder="https://api.example.com/v1  or  codex, grok, aider…"></div>
      <div><label class="f" for="np-key">API key env var</label><input type="text" id="np-key" placeholder="EXAMPLE_API_KEY"></div>
      <div><label class="f" for="np-model">Model</label><input type="text" id="np-model"></div></div>
      <div class="row" style="margin-top:10px"><button class="btn" id="np-add">Add</button></div></details></div>
    ${open ? addDialog(open) : ''}`;
}
// the add form opens in a dialog, so the card grid never reflows around it
function addDialog(c) {
  return `<dialog id="g-dlg" class="wide" aria-labelledby="g-dlg-t"><div class="dlg-b">
      <div class="prov-head"><h2 id="g-dlg-t" style="margin:0">${c.added ? 'Enable' : 'Add'} ${esc(c.label)}</h2><span class="spacer"></span><a class="note" href="${GUIDE(c.id)}" target="_blank" rel="noopener">guide</a></div>
      <p class="note">${esc(c.about)}</p>
      ${c.free ? `<p class="note"><b>Free:</b> ${esc(c.free.replace(/^Free:\s*/i, ''))}</p>` : ''}
      ${c.privacy ? `<p class="note" style="color:var(--warn)">${esc(c.privacy)}</p>` : ''}
      <div class="fields" style="grid-template-columns:1fr">
        ${c.apiKeyEnv && !c.keySet ? `<div><label class="f" for="g-key">${esc(c.apiKeyEnv)}${c.apiKeyOptional ? ' (optional: higher limits)' : ''} · <a href="${esc(c.keyUrl)}" target="_blank" rel="noopener">get a key</a>${c.referral ? ` <span class="note" title="This sign-up link carries a referral code from sanchalak's maintainer. Signing up without it works the same.">(referral · <a href="${esc(c.referral)}" target="_blank" rel="noopener">plain link</a>)</span>` : ''}</label><input type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore="true" data-form-type="other" id="g-key" placeholder="${c.apiKeyOptional ? 'optional: paste key' : 'paste key'}"></div>` : `<div class="note">${c.apiKeyEnv ? `${esc(c.apiKeyEnv)} is set.` : 'No key needed.'}</div>`}
        ${c.fields.map((f) => `<div><label class="f">${esc(f.replaceAll('_', ' ').toLowerCase())}</label><input type="text" data-gfield="${esc(f)}"></div>`).join('')}
      </div>
      <p class="note" style="margin-top:12px">Saved to ${$('#scope')?.value === 'project' ? 'this project' : 'global config'} and added to the docs, test, review and ask roles. The key goes to the secrets file, not the config.</p></div>
    <div class="dlg-f"><button class="btn" data-gclose>Cancel</button><button class="btn primary" data-gsave="${esc(c.id)}">Add and enable</button></div></dialog>`;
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

// a small people icon on CLIs that can hold several logins; the count shows once there is more than one
function accountsBadge(n) {
  if (!accountsData) loadAccounts(); // the count needs the list, even while the row is closed
  const k = (accountsData?.providers?.[n] || []).length;
  const tip = `Supports several accounts: add them under Accounts, and sanchalak switches to the next one when one runs out${k > 1 ? ` (${k} accounts now)` : ''}`;
  return `<span class="pill" style="gap:3px;padding:1px 6px" title="${esc(tip)}" aria-label="${esc(tip)}">${icon('users')}${k > 1 ? k : ''}</span>`;
}
function accountPill(a) {
  const [cls, text] = { ready: ['ok', 'ready'], cooling: ['warn', `cooling down until ${new Date(a.until).toLocaleString()}`],
    'needs-sign-in': ['bad', 'needs sign-in'], disabled: ['', 'off'], unchecked: ['warn', 'not checked'] }[a.state] || ['', a.state];
  return `<span class="pill ${cls}" title="${esc(a.reason || '')}">${esc(text)}</span>`;
}
function accountsBlock(n) {
  const rows = accountsData?.providers?.[n];
  if (!rows) { loadAccounts(); return `<div class="card" style="margin-top:12px;padding:12px"><h3>Accounts</h3><p class="note">Loading accounts…</p></div>`; }
  return `<div class="card" style="margin-top:12px;padding:12px"><h3>Accounts</h3>
    <p class="note">Accounts share this CLI: when one runs out of quota the next in order takes over. <b>default</b> is your normal login.</p>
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

// Overview: what needs doing, most urgent first, each with the button that fixes it. [level, html, action html]
Object.assign(views, {
  providers() {
    const field = (n, k, label, ph = '', list = '') => `<div><label class="f">${label}</label><input type="text" data-pf="${esc(n)}|${k}" value="${esc([].concat(W.providers[n][k] ?? '').join(', '))}" placeholder="${esc(ph)}" ${list ? `list="${list}"` : ''}></div>`;
    const permNote = (p) => { const m = { ...(S.presets[p.preset]?.permissions || {}), ...(p.permissions || {}) };
      if (!m.write) return '<div class="note">Permissions: custom CLI, check its own settings.</div>';
      return `<div class="note"><b>Write roles:</b> ${esc(m.write)}<br><b>Read roles:</b> ${esc(m.read)}${m.readOnlyEnforced ? '' : ' <span class="pill bad">read-only not enforced</span>'}</div>`; };
    const all = Object.keys(W.providers), on = all.filter((n) => W.providers[n].enabled);
    const order = (n) => ({ 'local-agent': 0, 'cloud-api': 1, 'local-model': 2 }[provStatus(n).location] ?? 1);
    const shown = (pAll ? all : on).sort((x, y) => order(x) - order(y));
    const row = (n) => { const p = W.providers[n], builtin = S.builtinProviders.includes(n), open = pOpen.has(n), x = statusOf(n);
      return `<div class="prow ${open ? 'open' : ''}"><div class="prow-main">
        <label class="switch" title="${p.enabled ? 'On' : 'Off'}"><input type="checkbox" data-en="${esc(n)}" ${p.enabled ? 'checked' : ''} aria-label="Enable ${esc(n)}"><span></span></label>
        <div class="prow-name">${kindIcon(n)}<b>${esc(n)}</b>${S.presets[p.preset]?.beta ? '<span class="pill" title="Newer agent: works, less tested. Off until you turn it on.">beta</span>' : p.type === 'manual' ? '<span class="pill" title="The web chat bridge: you paste the prompt into a web chat yourself">experimental</span>' : ''}${p.type === 'cli' && S.accountKinds?.includes(p.preset) ? accountsBadge(n) : ''}${statusTag(n)}${p.model ? `<span class="prow-model">${esc(p.model)}</span>` : ''}</div>
        <div class="row" style="gap:4px"><button class="btn small ghost" data-test="${esc(n)}" title="Send a one-word test prompt">${icon('test')} Test</button><button class="btn icon ghost small" data-popen="${esc(n)}" aria-label="Details" aria-expanded="${open}">${icon('chev').replace('class="i"', 'class="i chev"')}</button></div>
      </div><div class="prow-body" ${open ? '' : 'hidden'}>
        <div class="why"><span class="st ${x.cls}">${icon(x.ic || x.cls)}${esc(x.label)}</span> <span class="note">${esc(LOC_LABEL[locOf(n)] || '')}${x.why !== 'Ready' && x.why !== x.label ? ` · ${esc(x.why)}` : ''}</span>${x.label === 'add key' ? ` · <a href="#" data-goto="keys">add key</a>` : ''}</div>
        ${p.notes ? `<div class="note">${esc(p.notes)}</div>` : ''}
        ${p.type === 'cli' ? permNote(p) : ''}
        <div class="fields">${field(n, 'model', 'Model', p.type === 'cli' ? 'CLI default' : 'picked automatically', n.startsWith('openrouter') ? 'dl-or' : p.preset === 'opencode' ? 'dl-oc' : provModels[n] ? `dl-m-${n}` : '')}
          ${p.type !== 'cli' || S.presets[p.preset]?.takesModel ? field(n, 'fallbackModels', 'Fallback models', p.type !== 'cli' && (p.free || !p.model) ? 'found automatically' : 'comma-separated', n.startsWith('openrouter') ? 'dl-or' : p.preset === 'opencode' ? 'dl-oc' : provModels[n] ? `dl-m-${n}` : '') : ''}
          ${field(n, 'timeoutMin', 'Time limit (minutes)', p.type === 'cli' ? `default ${Math.round((W.settings.timeoutSec || 1200) / 60)}` : `default ${Math.round((W.settings.apiTimeoutSec || 300) / 60)}`)}
          ${p.type !== 'cli' ? field(n, 'baseUrl', 'Base URL') + field(n, 'apiKeyEnv', 'API key env var', 'none for local') : ''}</div>
        <div class="note" style="margin-top:8px">When a model is rate-limited (or, for APIs, stalls), the next fallback model runs on the same provider before the chain moves on. A worker that runs past its time limit is stopped and the next provider takes over.</div>
        ${provModels[n] ? `<datalist id="dl-m-${esc(n)}">${provModels[n].map((m) => `<option value="${esc(m.id)}">${m.free ? 'free' : ''}</option>`).join('')}</datalist>` : ''}
        <div class="row" style="margin-top:10px">${p.type !== 'cli' ? `<button class="btn small" data-lm="${esc(n)}">${icon('list')} ${provModels[n] ? `${provModels[n].length} models loaded` : 'Load models'}</button>` : ''}${n.startsWith('openrouter') ? `<button class="btn small" id="loadfree">${freeModels ? `${freeModels.length} free models loaded` : 'Load free models'}</button>` : ''}${p.catalog ? `<a class="btn small" href="${GUIDE(p.catalog)}" target="_blank" rel="noopener">${icon('guide')} Guide</a>` : ''}${builtin ? '' : `<button class="btn small" data-del="${esc(n)}">Remove</button>`}</div>
        ${p.type === 'cli' && S.accountKinds?.includes(p.preset) ? accountsBlock(n) : ''}
      </div><div class="note" id="test-${esc(n)}" style="padding:0 18px"></div></div>`; };
    return `<div class="head"><h1>Providers</h1><span class="spacer"></span>
        <button class="btn ${pAdd ? '' : 'primary'}" id="padd">${icon(pAdd ? 'x' : 'plus')} ${pAdd ? 'Close' : 'Add provider'}</button>
        <p class="sub">The workers sanchalak can hand tasks to: switch them on or off, and open a row for its model, endpoint and permissions.</p></div>
      <datalist id="dl-oc">${['opencode/big-pickle', 'opencode/glm-5.3-flash-free', 'opencode/deepseek-v4.1-flash-free', 'opencode/nemotron-3-ultra-free', 'opencode/mimo-v2.6-flash-free'].map((m) => `<option value="${m}">`).join('')}</datalist>
      <datalist id="dl-or"><option value="openrouter/free">${(freeModels || []).map((m) => `<option value="${esc(m.id)}">${m.tools ? 'tools · ' : ''}${m.context || ''}</option>`).join('')}</datalist>
      ${pAdd ? gallery() : ''}
      <div class="row" style="margin:6px 0 10px"><h3 class="sec" style="margin:0">Your providers</h3><span class="spacer"></span>
        <span class="note" style="display:inline-flex;gap:12px;flex-wrap:wrap">${['local-agent', 'cloud-api', 'local-model'].map((l) => `<span class="row" style="gap:6px"><span class="kind ${l}">${icon(LOC_ICON[l])}</span>${LOC_LABEL[l]}</span>`).join('')}</span>
        <div class="seg"><button data-pall="0" class="${pAll ? '' : 'on'}">Enabled (${on.length})</button><button data-pall="1" class="${pAll ? 'on' : ''}">All (${all.length})</button></div></div>
      <div class="plist">${shown.map(row).join('') || '<p class="note" style="padding:14px">Nothing enabled yet. Use <b>Add provider</b>, or show all.</p>'}</div>
      ${localBanner()}`;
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
    out.style.paddingBottom = '10px';
    b.disabled = true; out.textContent = 'Testing… (CLI agents can take a minute)';
    try { const r = await api('POST', '/api/test', { name: n, provider: W.providers[n] }); out.innerHTML = r.ok ? '<span class="pill ok">✓ responded</span>' : `<span class="pill bad">✗ ${esc(r.reason)}</span> ${esc(r.sample)}`; }
    catch (e) { out.textContent = '✗ ' + e.message; } finally { b.disabled = false; }
  });
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { const n = b.dataset.del; delete W.providers[n]; for (const c of Object.values(W.roles)) { const i = c.indexOf(n); if (i >= 0) c.splice(i, 1); } markDirty(); render(); });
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
  document.querySelectorAll('[data-popen]').forEach((b) => b.onclick = () => { const n = b.dataset.popen; pOpen.has(n) ? pOpen.delete(n) : pOpen.add(n); render(); });
  // account changes are global and take effect at once, so their result replaces this provider's rows
  const accountApply = (r, msg) => { (accountsData ||= { providers: {} }).providers[r.provider] = r.accounts; render(); toast(msg); };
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
  document.querySelectorAll('[data-pall]').forEach((b) => b.onclick = () => { pAll = b.dataset.pall === '1'; render(); });
  const pa = $('#padd'); if (pa) pa.onclick = () => { pAdd = !pAdd; gOpen = null; render(); if (pAdd) $('#g-q')?.focus(); };
  // the search and the category chip combine; neither resets the other
  const gq = $('#g-q'); if (gq) gq.oninput = () => { gFilter.q = gq.value; applyGalleryFilter(); };
  document.querySelectorAll('[data-gcat]').forEach((b) => b.onclick = () => { gFilter.cat = b.dataset.gcat; applyGalleryFilter(); });
  document.querySelectorAll('[data-gadd]').forEach((b) => b.onclick = () => { gOpen = b.dataset.gadd; render(); });
  const gd = $('#g-dlg');
  if (gd) {
    if (!gd.open) gd.showModal();
    (gd.querySelector('#g-key') || gd.querySelector('[data-gfield]') || gd.querySelector('[data-gsave]')).focus();
    // Esc or Cancel; a re-render also removes the dialog, and then there is nothing to close
    gd.onclose = () => { if (gOpen && gd.isConnected) { gOpen = null; render(); } };
  }
  document.querySelectorAll('[data-gclose]').forEach((b) => b.onclick = () => { gOpen = null; render(); });
  document.querySelectorAll('[data-gsave]').forEach((b) => b.onclick = async () => {
    if (dirty) return toast('Save or discard your other changes first');
    const fields = {}; document.querySelectorAll('[data-gfield]').forEach((i) => { fields[i.dataset.gfield] = i.value.trim(); });
    b.disabled = true; b.textContent = 'Adding…';
    try {
      const r = await api('POST', '/api/providers/add', { id: b.dataset.gsave, key: $('#g-key')?.value.trim() || undefined, fields, scope: $('#scope').value });
      gOpen = null; load(r);
      toast(`${r.added.name} added${r.added.model ? ` (${r.added.model})` : ''}. ${r.added.warning || 'Use Test on its card.'}`);
    } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Add and enable'; }
  });
  document.querySelectorAll('[data-lm]').forEach((b) => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Loading…';
    try { const r = await api('POST', '/api/provider-models', { name: b.dataset.lm }); if (r.error) toast(r.error); else { provModels[b.dataset.lm] = r.models; toast(`${r.models.length} models`); } } catch (e) { toast(e.message); }
    render();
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
