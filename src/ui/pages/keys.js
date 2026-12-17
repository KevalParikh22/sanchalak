let keyEditing = null;
function renderKeysContent() {
    const keys = S.secrets.filter((k) => k.set || k.usedBy.some((n) => W.providers[n]?.enabled));
    const row = (k) => {
      const actions = keyEditing === k.name ? `<div class="row settings-key-edit"><input type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore="true" data-form-type="other" data-key="${esc(k.name)}" placeholder="paste key" aria-label="${esc(k.name)}"><button class="btn small" data-savekey="${esc(k.name)}">Save</button>${k.source === 'secrets file' ? `<button class="btn small" data-delkey="${esc(k.name)}">Remove</button>` : ''}<button class="btn small ghost" data-cancelkey>Cancel</button></div>` : `<div class="row settings-key-actions"><button class="btn small" data-editkey="${esc(k.name)}">${k.set ? 'Replace' : 'Add key'}</button>${k.source === 'secrets file' ? `<button class="btn small" data-delkey="${esc(k.name)}">Remove</button>` : ''}</div>`;
      return { name: `<span class="mono">${esc(k.name)}</span>`, status: k.set ? dsDot('ok', 'Set') : dsDot('neutral', 'Not set'), value: `<span class="mono">${k.set ? esc(k.hint) : '—'}</span>`, used: k.usedBy.length ? k.usedBy.map((n) => dsChip(n)).join(' ') : '—', actions };
    };
    return `<div class="callout">${icon('lock')}<ul><li>Keys are stored on this machine in <span class="pathbox" title="${esc(S.paths.secrets)}">${esc(tilde(S.paths.secrets))}${copyIcon(S.paths.secrets, 'Path copied', 'Copy the full path')}</span> (mode 600) and never sent to Sanchalak.</li><li>A real environment variable with the same name wins over the file.</li><li>The list shows keys that are set, or used by a provider you have on.</li></ul></div><div class="card settings-keys-card">${dsTable({ cols: [{ key: 'status', label: 'Status', width: '72px' }, { key: 'name', label: 'Key name', mono: true }, { key: 'value', label: 'Value', mono: true }, { key: 'used', label: 'Used by' }, { key: 'actions', label: 'Actions', width: '250px' }], rows: keys.map(row) })}</div><p class="note">Need a key? Each provider's guide links to where you get one: <b>Providers → Add provider</b> (filter <b>Free</b>), or <span class="mono">sanchalak providers --free</span>. kilo-free and OVHcloud work without one.</p>`;
}
Object.assign(views, {
  keys() { settingsTab = 'keys'; tab = 'settings'; const h = new URLSearchParams(location.hash.slice(1)); h.set('p', 'settings'); h.set('tab', 'keys'); history.replaceState(null, '', `#${h}`); document.querySelectorAll('#nav [data-tab]').forEach((b) => { const active = b.dataset.tab === 'settings'; b.classList.toggle('active', active); if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); return views.settings(); },
});
function bindKeys() {
  document.querySelectorAll('[data-editkey]').forEach((b) => b.onclick = () => { keyEditing = b.dataset.editkey; render(); document.querySelector(`[data-key="${CSS.escape(keyEditing)}"]`)?.focus(); });
  document.querySelectorAll('[data-cancelkey]').forEach((b) => b.onclick = () => { keyEditing = null; render(); });
  document.querySelectorAll('[data-savekey]').forEach((b) => b.onclick = async () => {
    const k = b.dataset.savekey, v = document.querySelector(`[data-key="${CSS.escape(k)}"]`).value.trim(); if (!v) return toast('Paste a key first');
    try { load(await api('PUT', '/api/secrets', { updates: { [k]: v } })); keyEditing = null; toast(`${k} saved`); } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-delkey]').forEach((b) => b.onclick = async () => { try { load(await api('PUT', '/api/secrets', { updates: { [b.dataset.delkey]: null } })); toast('Removed'); } catch (e) { toast(e.message); } });
}
