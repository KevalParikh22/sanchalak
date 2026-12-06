let quotaData = null, freeData = null;
function loadQuota() { Promise.all([api('GET', '/api/quota'), api('GET', '/api/free')]).then(([q, f]) => { quotaData = q.quota; freeData = f.rows; if (tab === 'quota' || tab === 'free') render(); }, (e) => { quotaData ||= {}; freeData ||= []; toast(e.message); if (tab === 'quota' || tab === 'free') render(); }); }
Object.assign(views, {
  quota() {
    const head = '<div class="head"><h1>Quota</h1><p class="sub">How much of each enabled provider\'s free limits you have used, and when they reset. Same as <span class="mono">sanchalak quota</span>.</p></div>';
    if (!quotaData) { loadQuota(); return head + '<div class="skel t" aria-busy="true"></div>'; }
    const names = Object.keys(quotaData);
    if (!names.length) return `${head}<div class="card empty">${icon('quota')}<h2>No free limits to track yet</h2><p>None of your enabled providers has known free limits. Add a free provider and its use shows up here.</p><p><button class="btn primary" data-goto="free">${icon('free')} See free models</button></p></div>`;
    const row = (l, unit) => {
      const u = l[unit]; if (!u) return '';
      const left = unit === 'requests' ? (l.reported?.requestsLeft ?? u.left) : (l.reported?.tokensLeft ?? u.left);
      const share = u.limit ? Math.min(100, Math.round((1 - left / u.limit) * 100)) : 0;
      return `<tr><td>${esc(PER[l.per] || l.per)}${l.scope === 'model' ? ' <span class="pill">per model</span>' : ''}${l.when ? `<div class="note">${esc(l.when)}</div>` : ''}</td>
        <td class="num nowrap">${human(u.used)} / ${human(u.limit)} <span class="note">${unit}</span></td>
        <td><div class="meter" role="img" aria-label="${share}% used"><span class="${share >= 90 ? 'bad' : share >= 70 ? 'warn' : ''}" style="width:${share}%"></span></div></td>
        <td class="num">${human(left)}${l.reported ? ' <span class="pill info" title="Reported by the provider in its rate-limit headers">reported</span>' : ''}</td>
        <td>${l.resetsInMs ? `in ${inWords(l.resetsInMs)}` : '<span class="note">nothing used</span>'}</td></tr>`;
    };
    return `${head}${names.map((n) => { const s = quotaData[n]; return `<div class="card"><div class="row" style="margin-bottom:12px"><h2 style="margin:0">${esc(n)}</h2>${trainsPill(s.trains)}${s.bonus ? `<span class="pill info">bonus: ${esc(s.bonus)}</span>` : ''}<span class="spacer"></span>${s.forecast ? `<span class="note">at your pace this runs out in about <b>${inWords(s.forecast.runsOutInMs)}</b></span>` : ''}</div>
      <table><tr><th>Window</th><th class="num">Used</th><th>Share used</th><th class="num">Left</th><th>Resets</th></tr>${s.limits.map((l) => row(l, 'requests') + row(l, 'tokens')).join('')}</table></div>`; }).join('')}
      <p class="note">Counts are what sanchalak sent from this machine; a provider's own count wins when it reports one. Set your account's real limits with <span class="mono">limits</span> on a provider in the config.</p>`;
  },
  free() {
    const head = '<div class="head"><h1>Free models</h1><p class="sub">Every free route sanchalak can use, the ones you can add in one command, and free providers checked by hand. Same as <span class="mono">sanchalak free</span>.</p></div>';
    if (!freeData) { loadQuota(); return head + '<div class="skel t" aria-busy="true"></div>'; }
    const groups = [
      ['In use', freeData.filter((r) => r.enabled && r.category !== 'local')],
      ['Ready to add', freeData.filter((r) => !r.enabled && r.add && r.category !== 'local')],
      ['Run on this machine', freeData.filter((r) => r.category === 'local')],
      ['More free providers (sign up first)', freeData.filter((r) => r.category === 'directory')],
    ].filter(([, rows]) => rows.length);
    if (!groups.length) return `${head}<div class="card empty">${icon('free')}<h2>No free providers found</h2><p>The catalog didn't load. Run <span class="mono">sanchalak free</span> in a terminal to see the error.</p></div>`;
    const keyPill = (k) => `<span class="pill ${k === 'set' || k === 'not needed' ? 'ok' : k === 'needed' ? 'warn' : ''}">key: ${esc(k)}</span>`;
    return head + groups.map(([g, rows]) => `<h3 class="sec">${esc(g)} <span class="note">${rows.length}</span></h3><div class="card" style="padding:0;overflow:hidden"><table>
      <tr><th>Provider</th><th>Free limits</th><th>Data use</th><th></th></tr>
      ${rows.map((r) => `<tr><td><b>${esc(r.label)}</b> <span class="note mono">${esc(r.id)}</span><div class="row" style="margin-top:4px;gap:6px">${r.category === 'directory' ? '' : keyPill(r.key)}${r.bonus ? `<span class="pill info">${esc(r.bonus)}</span>` : ''}</div></td>
        <td>${r.limits.length ? r.limits.map((l) => `<div>${esc(limitText(l))}</div>`).join('') : `<span class="note">${esc(r.free || 'not published')}</span>`}</td>
        <td>${r.category === 'directory' ? '<span class="note">check their terms</span>' : trainsPill(r.trains)}</td>
        <td style="text-align:right">${r.add ? copyIcon(r.add, 'Command copied: run it in a terminal', `Copy: ${r.add}`) : r.signup ? `<a class="btn small" href="${esc(r.signup)}" target="_blank" rel="noopener">${icon('ext')} Sign up</a>` : ''}</td></tr>`).join('')}
      </table></div>`).join('');
  },
});
function bindFree() {
  const lf = $('#loadfree'); if (lf) lf.onclick = async () => { lf.disabled = true; lf.textContent = 'Loading…'; try { freeModels = (await api('GET', '/api/models')).models; toast(`${freeModels.length} free models`); } catch (e) { toast(e.message); } render(); };
}
