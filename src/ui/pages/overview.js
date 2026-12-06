let overviewIssuesOpen = false;
let overviewQuotaLoading = false;

/** Format a run's state as a dsStatus pill. */
function runPill(r) {
  const state = r?.state;
  if (state === 'running') return dsStatus('running', 'running');
  if (state === 'done') {
    if (r.merged) return dsStatus('ok', 'merged');
    if (r.validated === false) return dsStatus('warn', 'to check');
    return dsStatus('ok', 'done');
  }
  if (state === 'partial') return dsStatus('warn', 'partial');
  if (state === 'verify-failed') return dsStatus('bad', 'verify failed');
  if (state === 'failed') return dsStatus('bad', 'failed');
  if (state === 'out-of-scope') return dsStatus('warn', 'out of scope');
  if (state === 'unverified') return dsStatus('warn', 'unverified');
  return dsStatus('neutral', state || 'neutral');
}

function overviewFormatDuration(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds)) || Number(seconds) < 0) return '–';
  const total = Math.round(Number(seconds));
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}m ${total % 60}s`;
}

function ensureOverviewQuota() {
  if (quotaData || overviewQuotaLoading || typeof loadQuota !== 'function') return;
  overviewQuotaLoading = true;
  loadQuota();
  const poll = setInterval(() => {
    if (quotaData) {
      clearInterval(poll);
      overviewQuotaLoading = false;
      if (typeof tab !== 'undefined' && tab === 'overview' && typeof render === 'function') render();
    }
  }, 150);
  poll?.unref?.();
  const timer = setTimeout(() => { clearInterval(poll); overviewQuotaLoading = false; }, 10000);
  timer?.unref?.();
}

function pickQuotaLimit(q) {
  let best = null;
  for (const l of q?.limits || []) {
    for (const unit of ['requests', 'tokens']) {
      const u = l?.[unit];
      if (!u) continue;
      const left = unit === 'requests' ? (l.reported?.requestsLeft ?? u.left) : (l.reported?.tokensLeft ?? u.left);
      const used = l.reported ? Math.max(0, u.limit - left) : u.used;
      const pct = u.limit > 0 ? (used / u.limit) * 100 : 0;
      if (!best || pct > best.pct) best = { used, limit: u.limit, unit, pct, resetsInMs: l.resetsInMs || 0 };
    }
  }
  return best;
}

function overviewExtras() {
  if (!statsData || !guardData) { loadOverviewExtras(); return ''; }
  const q = statsData.quality, g = guardData;
  const quality = q ? `<div class="card stat"><div class="l" title="Done with one worker, no hand-off or retry (sanchalak stats)">Accepted first try (${q.days} days)</div><div class="n">${q.writeTasks ? `${q.firstTryRate}%` : '–'}</div><div class="note">${q.writeTasks ? `${q.firstTry} of ${q.writeTasks} write tasks · alpha gate: ${esc(q.gate)}` : 'no write tasks yet'}</div></div>` : '';
  const guard = g.controller ? `<div class="card stat"><div class="l" title="sanchalak guard">Push guard</div><div class="n" style="font-size:16px">${!g.supported ? 'not available' : g.on ? 'on' : 'off'}</div><div class="note">${g.supported ? `blocks the controller's git push while the last verify failed (commits are fine) · last verify: ${g.lastVerify ? esc(g.lastVerify.status) : 'none'}` : 'only Claude Code and Antigravity'}</div>${g.supported ? `<button class="btn small" id="guard-toggle" style="margin-top:6px">${g.on ? 'Turn off' : 'Turn on'}</button>` : ''}</div>` : '';
  // failure causes (this project's runs, then worker attempts everywhere) and the weekly first-try trend
  const f = statsData.failures || {};
  const causes = (f.causes || []).slice(0, 4), kinds = (f.attempts || []).slice(0, 3);
  const why = causes.length || kinds.length ? `<div class="card"><h2>Why work failed (${f.days} days)</h2>
    ${causes.length ? `<table><tr><th>Runs not done</th><th>How many</th></tr>${causes.map((c) => `<tr><td>${esc(c.cause)}</td><td>${c.count}</td></tr>`).join('')}</table>` : '<p class="note">Every run in this project ended done.</p>'}
    ${kinds.length ? `<p class="note" style="margin-top:8px">Failed worker attempts (all projects): ${kinds.map((k) => `${esc(k.kind)} <b>${k.count}</b>`).join(' · ')}. Details: <span class="mono">sanchalak stats --failures</span></p>` : ''}</div>` : '';
  const tr = statsData.trend || [];
  const trend = tr.some((w) => w.writeTasks) ? `<div class="card"><h2>Accepted first try, by week</h2><div class="trend">${tr.map((w) => `<div class="tw" title="${esc(`week of ${w.week}: ${w.writeTasks ? `${w.firstTry} of ${w.writeTasks} write tasks` : 'no write tasks'}`)}">
      <div class="tbar"><span style="height:${w.rate ?? 0}%" class="${w.rate == null ? '' : w.rate >= 70 ? 'ok' : 'low'}"></span></div><b>${w.rate == null ? '–' : `${w.rate}%`}</b><span class="note">${esc(w.week.slice(5))}</span></div>`).join('')}</div>
    <p class="note">The alpha gate is 70% or more over at least 10 write tasks. Hover a week for its numbers.</p></div>` : '';
  return `${quality || guard ? `<div class="grid">${quality}${guard}</div>` : ''}${why}${trend}`;
}

// Quota and Free models: the same data as `sanchalak quota` and `sanchalak free`
function issues() {
  const st = S.status, runs = runsData?.runs || [], out = [];
  const act = (label, page) => `<button class="btn small" data-goto="${page}">${label}</button>`;
  const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
  if (S.errors.length) out.push(['bad', `Config problems: ${S.errors.map(esc).join('; ')}`, act('Open settings', 'settings')]);
  if (!S.inRepo) out.push(['warn', 'This folder isn\'t a git repository, so roles that edit files (build, fix, test, docs) can\'t run here.', '']);
  else if (!S.hasProjectConfig) out.push(['warn', 'This project isn\'t set up yet: no AGENTS.md rules, controller commands or plan template.', act('Set up', 'settings')]);
  if (!st.verify) out.push(['warn', 'No verify command, so nothing proves a worker\'s code works.', act('Set one', 'settings')]);
  const down = st.providers.filter((p) => p.enabled && !p.ready && !p.optional);
  if (down.length) out.push(['warn', `${many(down.length, 'enabled worker')} not ready: ${down.map((p) => `<b>${esc(p.name)}</b> (${esc(shortReason(p.reason || ''))})`).join(', ')}.`, act('Fix in Providers', 'providers')]);
  const opt = st.providers.filter((p) => p.enabled && p.optional && !p.ready);
  if (opt.length) out.push(['info', `${many(opt.length, 'optional worker')} would start working with a key: ${opt.map((p) => esc(p.name)).join(', ')}.`, act('Add a key', 'keys')]);
  for (const r of runs.filter((x) => x.state === 'waiting').slice(0, 3)) out.push(['warn', `<b>${esc(r.task || r.role)}</b> is waiting for an answer you paste from a web chat.`, `<button class="btn small" data-run="${esc(r.id)}">Open</button>`]);
  const failed = runs.filter((r) => r.verify === 'FAIL').length;
  if (failed) out.push(['bad', `${many(failed, 'recent run')} failed verify.`, act('Review runs', 'runs')]);
  for (const [n, c] of Object.entries(S.cooldowns)) out.push(['info', `<b>${esc(n)}</b> is rate-limited until ${esc(new Date(c.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}${c.reason ? ` (${esc(c.reason)})` : ''}; its role chains skip it until then.`, `<button class="btn small" data-clear="${esc(n)}">Clear</button>`]);
  if (st.repo?.dirty && W.settings.requireCleanTree) out.push(['info', 'Uncommitted changes: roles that edit files need a clean tree, so commit or stash first.', '']);
  return out;
}

// First-run guide (shown on Overview until something has run): the same checks as `sanchalak setup`
function firstRun() {
  const agents = Object.values(S.presets).filter((v) => v.installed).length, keys = S.secrets.filter((x) => x.set).length;
  const ready = S.status.providers.filter((p) => p.enabled && p.ready).length;
  loadLocal(); const local = (localInfo || []).filter((l) => l.running);
  const step = (done, title, text, action = '') => `<li class="${done ? 'done' : ''}"><div class="row"><b>${title}</b>${done ? `<span class="st ok">${icon('ok')}done</span>` : ''}</div><div class="note">${text}</div>${action}</li>`;
  return `<div class="card"><span class="eyebrow">Get started</span><h2 style="margin-top:4px">Your first run in four steps</h2>
    <p class="note">Nothing has run in this project yet. ${ready ? `${ready} worker${ready === 1 ? ' is' : 's are'} already ready, so you can go straight to step 4.` : 'Set up at least one worker, then try a run.'}</p>
    <ol class="steps">
      ${step(agents > 0, 'Coding agents', agents ? `${agents} found on this machine. They edit files and run tests themselves.` : 'None found. Optional: free API models work without one.', '<a href="#" data-goto="setup">See which agents you can add</a>')}
      ${step(keys > 0, 'API keys', keys ? `${keys} key${keys === 1 ? '' : 's'} saved.` : 'kilo-free works without a key. A free key from OpenRouter, Groq or Gemini adds more capacity.', '<a href="#" data-goto="free">Free models you can add</a>')}
      ${step(local.length > 0, 'Local models (optional)', local.length ? `${local.map((l) => esc(l.label)).join(', ')} running.` : 'Run models on your own machine with Ollama: free and private.', local.length ? '' : '<a href="https://ollama.com/download" target="_blank" rel="noopener">Get Ollama</a>')}
      ${step(false, 'A test run', 'Ask a worker a question about this project. It only reads; nothing changes. Or watch a full parallel run on a throwaway project with <span class="mono">sanchalak demo</span>.', cmd('sanchalak ask "What does this project do?"'))}
    </ol></div>`;
}

// the next step for a task, as a command to copy: merge what passed, send what didn't back to its worker
function fixIt(r) {
  const btn = (c, label) => `<button class="btn small ghost" data-copy="${esc(c)}" data-copied="Copied: ${esc(c)}" title="${esc(c)}">${icon('copy')}${label}</button>`;
  if (r.merged) return '';
  if (r.state === 'done' && r.validated !== false && r.branch) return btn(`git merge --no-ff ${r.branch}`, 'Merge');
  if (r.task && ['verify-failed', 'partial', 'out-of-scope', 'unverified', 'failed'].includes(r.state)) return btn(`sanchalak retry ${r.task} --note "…"`, 'Retry');
  return '';
}

function overviewAttentionBar(list) {
  if (!list.length) return '';
  const rank = { bad: 3, warn: 2, info: 1 };
  const lvlName = (lvl) => (lvl === 'bad' ? 'error' : lvl === 'warn' ? 'warning' : 'info');
  const worst = list.reduce((w, [lvl]) => ((rank[lvl] || 0) > (rank[w] || 0) ? lvl : w), list[0][0]);
  const [, firstText, firstAction] = list[0];
  const moreCount = list.length - 1;
  const moreBtn = moreCount > 0
    ? `<button type="button" class="btn small ghost overview-att-more" id="overview-att-more" aria-expanded="${overviewIssuesOpen ? 'true' : 'false'}">${overviewIssuesOpen ? 'Hide' : `+${moreCount} more`}</button>`
    : '';
  const expanded = overviewIssuesOpen && moreCount > 0
    ? `<div class="overview-att-list">${list.slice(1).map(([lvl, text, action]) => `<div class="overview-att-item">${dsDot(lvl, lvlName(lvl))}<div class="overview-att-item-text">${text}</div>${action ? `<div class="overview-att-actions">${action}</div>` : ''}</div>`).join('')}</div>`
    : '';
  return `<div class="overview-att" role="status"><div class="overview-att-bar">${dsDot(worst, lvlName(worst))}<div class="overview-att-text">${firstText}</div>${moreBtn}${firstAction ? `<div class="overview-att-actions">${firstAction}</div>` : ''}</div>${expanded}</div>`;
}

function overviewStatsSection(st, runs) {
  if (runsData && !runs.length) return `<div class="overview-firstrun">${firstRun()}</div>`;
  if (!statsData) {
    return `<div class="overview-stats">${Array.from({ length: 4 }, () => `<section class="ds-stat">${dsSkeleton(3)}</section>`).join('')}</div>`;
  }
  const daily = Array.isArray(statsData.daily) ? statsData.daily : [];
  const todayRow = daily[daily.length - 1];
  const todayRuns = runs.filter((r) => r.startedAt && new Date(r.startedAt).toDateString() === new Date().toDateString());
  const todayCount = todayRow ? todayRow.runs : todayRuns.length;
  const todayPassed = todayRow ? todayRow.done : todayRuns.filter((r) => r.state === 'done').length;
  const providers = st.providers || [];
  const ready = providers.filter((p) => p.enabled && p.ready).length;
  const needed = providers.filter((p) => p.enabled && !p.optional).length;
  const savedTotal = daily.reduce((sum, d) => sum + (d.tokensSaved || 0), 0);
  const q = statsData.quality;
  const rate = q?.firstTryRate ?? 0;

  return `<div class="overview-stats">${[
    dsStat({
      label: 'Runs today',
      value: String(todayCount),
      sub: `(${todayPassed} passed)`,
      spark: daily.map((d) => d.runs || 0),
      status: todayPassed > 0 ? 'ok' : 'neutral',
    }),
    dsStat({
      label: 'Workers ready',
      value: `${ready} of ${needed}`,
      sub: 'ready to take work',
      status: ready > 0 ? 'ok' : 'warn',
    }),
    dsStat({
      label: 'Tokens kept out of your controller',
      value: human(savedTotal),
      sub: 'this week',
      spark: daily.map((d) => d.tokensSaved || 0),
      status: 'info',
    }),
    dsStat({
      label: 'First-try pass rate',
      value: `${rate}%`,
      sub: q?.writeTasks ? `${q.firstTry} of ${q.writeTasks} write tasks` : 'no write tasks yet',
      spark: daily.map((d) => d.firstTryRate || 0),
      status: rate >= 70 ? 'ok' : q?.writeTasks ? 'warn' : 'neutral',
    }),
  ].join('')}</div>`;
}

function overviewActivitySection(runs) {
  const head = '<div class="overview-sec-head"><h2>Activity</h2><a href="#" data-goto="runs">View all runs</a></div>';
  if (!runsData) {
    return `<section class="overview-activity">${head}<div class="ds-card"><div class="ds-card-body">${dsSkeleton(4)}</div></div></section>`;
  }
  const ordered = [
    ...runs.filter((r) => r.state === 'running'),
    ...runs.filter((r) => r.state !== 'running'),
  ].slice(0, 8);
  const cols = [
    { key: 'task', label: 'Task', width: '36%' },
    { key: 'role', label: 'Role', width: '11%' },
    { key: 'worker', label: 'Worker', mono: true, width: '17%' },
    { key: 'result', label: 'Result', width: '14%' },
    { key: 'duration', label: 'Duration', mono: true, align: 'right', width: '10%' },
    { key: 'when', label: 'When', align: 'right', width: '12%' },
  ];
  const rows = ordered.map((r) => ({
    _cls: 'overview-run-row',
    _attrs: { 'data-open-run': r.id },
    task: `<a href="#" class="overview-task-link" data-run="${esc(r.id)}" title="${esc(r.id)}"><span class="overview-run-task">${esc(r.task || r.role || '')}</span>${r.title ? `<span class="overview-run-task note">${esc(r.title)}</span>` : ''}</a>`,
    role: esc(r.role || '–'),
    worker: esc(r.winner || (r.state === 'running' ? '…' : '–')),
    result: runPill(r),
    duration: esc(r.state === 'running' ? '…' : overviewFormatDuration(r.seconds)),
    when: esc(r.startedAt ? ago(r.startedAt) : '–'),
  }));
  const empty = dsEmpty({
    icon: 'runs',
    title: 'No runs yet',
    text: 'Run a task in the Playground or from your controller to see activity here.',
    action: { label: 'Open Playground', attrs: { 'data-goto': 'playground' } },
  });
  return `<section class="overview-activity">${head}${dsTable({ cols, rows, empty })}</section>`;
}

function overviewChainCard() {
  const roles = Object.entries(W?.roles || {});
  const body = roles.length
    ? `<div class="overview-chain-list">${roles.map(([role, chain]) => {
      const label = S?.roles?.[role]?.label || role;
      const chips = (chain || []).map((name, i) => {
        const ps = provStatus(name);
        const enabled = Boolean(W?.providers?.[name]?.enabled);
        const dotStatus = ps.ready && enabled ? 'ok' : ps.optional ? 'warn' : 'bad';
        const dotTitle = ps.reason || (ps.ready && enabled ? 'ready' : 'not ready');
        return `${i ? `<span class="overview-chain-arrow" aria-hidden="true">${icon('arrow-right')}</span>` : ''}<span class="ds-chip ds-mono" title="${esc(dotTitle)}">${dsDot(dotStatus, dotTitle)}${esc(name)}</span>`;
      }).join('');
      return `<div class="overview-chain-row"><span class="overview-chain-role">${esc(label)}</span><div class="overview-chain-pills">${chips || '<span class="overview-muted">Controller</span>'}</div></div>`;
    }).join('')}</div>`
    : '<p class="overview-muted">No roles configured</p>';
  return dsCard({
    title: 'Worker chain',
    action: '<button type="button" class="btn small ghost" data-goto="routing">Configure</button>',
    body,
    cls: 'overview-chain-card',
  });
}

function overviewQuotaCard() {
  if (!quotaData) {
    ensureOverviewQuota();
    return dsCard({ title: 'Free quota today', body: dsSkeleton(3), cls: 'overview-quota-card' });
  }
  const entries = Object.entries(quotaData).map(([name, q]) => {
    const pick = pickQuotaLimit(q);
    return pick ? { name, ...pick } : null;
  }).filter(Boolean);
  const resets = Object.values(quotaData)
    .flatMap((q) => (q?.limits || []).map((l) => l?.resetsInMs))
    .filter((ms) => Number.isFinite(ms) && ms > 0);
  const soonest = resets.length ? Math.min(...resets) : 0;
  const action = soonest > 0 ? `<span class="overview-quota-reset">Resets in ${esc(inWords(soonest))}</span>` : null;
  const body = entries.length
    ? `<div class="overview-quota-list">${entries.map((e) => {
      const status = e.pct >= 100 ? 'bad' : e.pct >= 80 ? 'warn' : 'ok';
      const suffix = e.unit === 'requests' ? 'req' : 'tok';
      return `<div class="overview-quota-row"><div class="overview-quota-head"><span class="overview-quota-name ds-mono">${esc(e.name)}</span><span class="overview-quota-val">${esc(`${human(e.used)} / ${human(e.limit)} ${suffix}`)}</span></div>${dsProgress(e.used, e.limit, status)}</div>`;
    }).join('')}</div>`
    : '<p class="overview-muted">No free quotas tracked</p>';
  return dsCard({ title: 'Free quota today', action, body, cls: 'overview-quota-card' });
}

Object.assign(typeof views !== 'undefined' ? views : {}, {
  overview() {
    const st = S.status, runs = runsData?.runs || [];
    if (!runsData) loadRuns();
    const extras = overviewExtras();
    return `<div class="head"><h1>Overview</h1><p class="sub">Is everything ready, what's running, and what to do next in <b title="${esc(S.root)}">${esc(baseName(S.root))}</b>.</p></div>
    ${overviewAttentionBar(issues())}
    ${overviewStatsSection(st, runs)}
    ${overviewActivitySection(runs)}
    <div class="overview-bottom">${overviewChainCard()}${overviewQuotaCard()}</div>
    <details class="overview-more"><summary>Controller, push guard and quality</summary><div class="overview-more-body">${extras}</div></details>`;
  },
});

function bindOverview() {
  const gt = $('#guard-toggle');
  if (gt) gt.onclick = async () => { try { guardData = await api('POST', '/api/guard', { on: !guardData.on }); render(); toast(`Push guard ${guardData.on ? 'on' : 'off'}`); } catch (e) { toast(e.message); } };
  const attMore = $('#overview-att-more');
  if (attMore) attMore.onclick = () => { overviewIssuesOpen = !overviewIssuesOpen; render(); };
  document.querySelectorAll('.overview-run-row').forEach((tr) => {
    tr.onclick = (e) => {
      if (e.target.closest('a, button')) return;
      const id = tr.dataset.openRun;
      if (id) openRun(id);
    };
  });
}
