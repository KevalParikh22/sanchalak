Object.assign(views, {
  settings() {
    // shown in the unit people think in (minutes, KB); saved in the unit the config uses (seconds, bytes)
    const st = W.settings;
    const row = (label, ctl, help, id = '') => `<div class="setrow"><div><label class="lbl" ${id ? `for="${id}"` : ''}>${label}</label>${help ? `<div class="note">${help}</div>` : ''}</div><div>${ctl}</div></div>`;
    const num = (k, factor = 1, inc = 1) => `<div class="num"><button type="button" data-step="-1" tabindex="-1" aria-hidden="true">−</button><input type="number" id="s-${k}" min="0" step="any" data-set="${k}" data-factor="${factor}" data-inc="${inc}" value="${esc(st[k] == null ? '' : Math.round((st[k] / factor) * 100) / 100)}"><button type="button" data-step="1" tabindex="-1" aria-hidden="true">+</button></div>`;
    const chk = (k, l, h) => `<label class="chk"><input type="checkbox" data-setb="${k}" ${st[k] ? 'checked' : ''}><span>${l}${h ? `<span class="note" style="display:block">${h}</span>` : ''}</span></label>`;
    return `<div class="head"><h1>Settings</h1><p class="sub">How runs behave and what keeps your code safe; the defaults suit most projects.</p></div>
    <div class="setsearch"><input type="search" id="set-q" placeholder="Find a setting" aria-label="Find a setting"></div>
    <div class="card"><h2>Controller</h2><p class="note" style="margin-top:-4px">The agent that plans, delegates, reviews and commits. Applying writes its instruction file, <span class="mono">/conduct-*</span> commands and MCP entry into this project, keeping your own content.</p>
      ${(() => { const cur = S.effective.controller, pick = ctrlPick || cur, lbl = (k) => esc(S.controllers[k]?.label || k); return `
      <div class="ctrl">${Object.entries(S.controllers).map(([k, c]) => `<label class="${pick === k ? 'sel' : ''}"><input type="radio" name="ctrl" value="${k}" ${pick === k ? 'checked' : ''}><b>${esc(c.label)}</b><div class="note">${esc(c.file)}${k === cur ? ' · current' : ''}</div></label>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" id="apply-ctrl" ${S.inRepo && pick !== cur ? '' : 'disabled'}>${pick !== cur ? `Switch this project to ${lbl(pick)}` : `${lbl(cur)} is this project's controller`}</button>`; })()}<label class="chk note"><input type="checkbox" id="ctrl-mcp" checked> also register the MCP server</label>${S.inRepo ? '' : '<span class="note">Open the UI inside a git project to apply.</span>'}</div>
      <pre class="cmd" id="init-out" style="display:none"></pre></div>
    <div class="card setgrp"><h2>Basics</h2><div class="setlist">
      ${row('Time limit per attempt (minutes)', num('timeoutSec', 60), "A worker past this is stopped and the next one tried. A plan task's <span class=\"mono\">eta:</span> line can raise it.", 's-timeoutSec')}
      ${row('Daily budget for paid APIs ($)', num('dailyBudgetUSD', 1, 0.5), '0 = no cap. Counts API providers with a price set; free routes and subscription agents never count.', 's-dailyBudgetUSD')}
      ${row('Verify command', `<input type="text" id="s-verify" data-sets="verify" value="${esc(st.verify)}" placeholder="auto-detected">`, `Must pass before a task counts as done. Empty: the AGENTS.md Verify line, then npm/composer/pytest/cargo/go.${!st.verify && S.status.verify ? ` Detected now: <span class="mono">${esc(S.status.verify)}</span>` : ''}`, 's-verify')}
      ${row('Protected branches', `<input type="text" id="s-pb" data-setl="protectedBranches" value="${esc((st.protectedBranches || []).join(', '))}">`, 'Workers never write on these. Comma-separated.', 's-pb')}
    </div><div class="chks">
      ${chk('autoVerify', 'Run verify automatically after each write task')}</div></div>
    <details class="card adv setgrp" id="set-adv"><summary><b>Advanced</b> <span class="note">cooldowns, size limits, protected files, run selection</span></summary><div class="setlist">
      ${row('Cooldown after a rate limit (minutes)', num('cooldownMinutes', 1, 5), "A rate-limited provider is skipped this long, or for the provider's Retry-After.", 's-cooldownMinutes')}
      ${row('Max review diff (KB)', num('maxDiffBytes', 1000, 10), 'Larger diffs are cut before review.', 's-maxDiffBytes')}
      ${row('Max file context for API models (KB)', num('maxContextBytes', 1000, 10), 'File content sent to chat-only providers.', 's-maxContextBytes')}
      ${row('Protected paths', `<input type="text" id="s-pp" data-setl="protectedPaths" value="${esc((st.protectedPaths || []).join(', '))}" placeholder="^app/etc/env\\.php$">`, 'Regexes for files workers must never change. Comma-separated.', 's-pp')}
    </div><div class="chks">
      ${chk('requireCleanTree', 'Require a clean git tree before write roles (so a failed attempt can be stashed safely)')}
      ${chk('smartSelect', 'Smart selector: try the cheapest capable provider first (free API models for small tasks, agents for big ones)')}</div></div></div></details>
    <div class="card"><h2>${icon('lock')} Your data</h2><ul style="margin:0;padding-left:20px;line-height:1.7">
      <li>Everything stays on this machine: your config, API keys and run logs.</li>
      <li>sanchalak has no telemetry and no account.</li>
      <li>Prompts go only to the providers you enable. Free routes may log prompts, so keep secrets out of tasks you send them.</li></ul>
      <p class="note" style="margin-bottom:0"><a href="https://github.com/KevalParikh22/sanchalak/blob/main/SECURITY.md" target="_blank" rel="noopener">Security policy (SECURITY.md)</a></p></div>`;
  },
});
function bindSettingsSearch() {
  const sq = $('#set-q'); if (sq) sq.oninput = () => { // Settings search: hide rows that don't match, open Advanced when it holds a match
    const q = sq.value.trim().toLowerCase();
    document.querySelectorAll('#main .setrow, #main .chks > label').forEach((r) => { r.hidden = !!q && !r.textContent.toLowerCase().includes(q); });
    document.querySelectorAll('#main .setgrp').forEach((g) => { g.hidden = !!q && ![...g.querySelectorAll('.setrow, .chks > label')].some((r) => !r.hidden); });
    if (q) $('#set-adv').open = !$('#set-adv').hidden;
  };
}
function bindSettings() {
  document.querySelectorAll('input[name=ctrl]').forEach((r) => r.onchange = () => { ctrlPick = r.value; render(); });
  const ap = $('#apply-ctrl'); if (ap) ap.onclick = async () => {
    ap.disabled = true;
    try {
      const r = await api('POST', '/api/init', { controller: ctrlPick || S.effective.controller, mcp: $('#ctrl-mcp').checked });
      const out = r.lines.join('\n') + (r.notes.length ? '\n\n' + r.notes.join('\n') : '');
      S = r.state; W.controller = S.effective.controller; ctrlPick = null; render();
      const pre = $('#init-out'); pre.style.display = 'block'; pre.textContent = out; toast('Project updated');
    } catch (e) { toast(e.message); ap.disabled = false; }
  };
  document.querySelectorAll('[data-step]').forEach((b) => b.onclick = () => {
    const i = b.parentElement.querySelector('input'), v = Number(i.value || 0) + Number(b.dataset.step) * Number(i.dataset.inc || 1);
    i.value = Math.max(0, Math.round(v * 100) / 100); i.dispatchEvent(new Event('input'));
  });
  document.querySelectorAll('[data-set]').forEach((i) => i.oninput = () => { const f = Number(i.dataset.factor || 1); W.settings[i.dataset.set] = f === 1 ? Number(i.value) : Math.round(Number(i.value) * f); markDirty(); });
  document.querySelectorAll('[data-sets]').forEach((i) => i.oninput = () => { W.settings[i.dataset.sets] = i.value; markDirty(); });
  document.querySelectorAll('[data-setl]').forEach((i) => i.oninput = () => { W.settings[i.dataset.setl] = i.value.split(',').map((x) => x.trim()).filter(Boolean); markDirty(); });
  document.querySelectorAll('[data-setb]').forEach((i) => i.onchange = () => { W.settings[i.dataset.setb] = i.checked; markDirty(); });
}
