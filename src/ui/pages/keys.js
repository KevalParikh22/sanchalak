Object.assign(views, {
  keys() {
    const keys = S.secrets.filter((k) => k.set || k.usedBy.some((n) => W.providers[n]?.enabled));
    return `<div class="head"><h1>API keys</h1><p class="sub">Keys for the cloud API providers you use; agents and local models don't need one.</p></div>
    <div class="callout">${icon('lock')}<ul>
      <li>Saved in <span class="pathbox" title="${esc(S.paths.secrets)}">${esc(tilde(S.paths.secrets))}${copyIcon(S.paths.secrets, 'Path copied', 'Copy the full path')}</span>, a file only you can read (chmod 600). Never in config files or git.</li>
      <li>A real environment variable with the same name wins over the file.</li>
      <li>The list shows keys that are set, or used by a provider you have on.</li></ul></div>
    <div class="card"><table><tr><th>Variable</th><th>Status</th><th>Used by</th><th style="width:38%">Set / replace</th></tr>
    ${keys.map((k) => `<tr><td class="mono">${esc(k.name)}</td><td>${k.set ? `<span class="pill ok">set ${esc(k.hint)}</span> <span class="note">${esc(k.source)}</span>` : '<span class="pill" title="Optional: only the providers that use this key need it">not set</span>'}</td><td class="note">${esc(k.usedBy.join(', ') || '-')}</td>
      <td><div class="row" style="flex-wrap:nowrap"><input type="text" class="secret" autocomplete="off" spellcheck="false" autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore="true" data-form-type="other" data-key="${esc(k.name)}" placeholder="paste key" aria-label="${esc(k.name)}"><button class="btn small" data-savekey="${esc(k.name)}">Save</button>${k.source === 'secrets file' ? `<button class="btn small" data-delkey="${esc(k.name)}">Remove</button>` : ''}</div></td></tr>`).join('')}
    </table></div>
    <p class="note">Need a key? Each provider's guide links to where you get one: <b>Providers → Add provider</b> (filter <b>Free</b>), or <span class="mono">sanchalak providers --free</span>. kilo-free and OVHcloud work without one.</p>`;
  },
});
function bindKeys() {
  document.querySelectorAll('[data-savekey]').forEach((b) => b.onclick = async () => {
    const k = b.dataset.savekey, v = document.querySelector(`[data-key="${k}"]`).value.trim(); if (!v) return toast('Paste a key first');
    try { load(await api('PUT', '/api/secrets', { updates: { [k]: v } })); toast(`${k} saved`); } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-delkey]').forEach((b) => b.onclick = async () => { try { load(await api('PUT', '/api/secrets', { updates: { [b.dataset.delkey]: null } })); toast('Removed'); } catch (e) { toast(e.message); } });
}
