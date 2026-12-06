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
const QUICK = [
  ['Ask about the code (read-only)', 'sanchalak ask "Where is login handled?"'],
  ['Run one plan task', 'sanchalak build --plan docs/plan/<f>.md --task T1'],
  ['Run tasks in parallel', 'sanchalak batch --plan docs/plan/<f>.md --tasks T1,T2'],
  ['Review a worker\'s branch', 'sanchalak diff sanchalak/<id>'],
];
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
// Batches: runs that came from a plan, grouped by plan file, latest run per task (runs are newest first)
Object.assign(views, {
  overview() {
    const st = S.status, runs = runsData?.runs || [];
    if (!runsData) loadRuns();
    const ready = st.providers.filter((p) => p.enabled && p.ready).length;
    const needed = st.providers.filter((p) => p.enabled && !p.optional).length;
    const ctl = esc(S.controllers[W.controller]?.label || W.controller);
    const today = runs.filter((r) => r.startedAt && new Date(r.startedAt).toDateString() === new Date().toDateString());
    const todayDone = today.filter((r) => r.state === 'done' && r.validated !== false).length;
    const live = runs.filter((r) => r.state === 'running');
    const list = issues();
    const strip = list.length
      ? `<div class="card issues" role="status"><h2>Needs your attention</h2>${list.map(([lvl, text, action]) => `<div class="issue ${lvl}">${icon(lvl === 'info' ? 'info' : lvl)}<div>${text}</div>${action}</div>`).join('')}</div>`
      : `<div class="issue ok solo" role="status">${icon('ok')}<div><b>All set.</b> ${ready} worker${ready === 1 ? '' : 's'} ready, verify is <span class="mono">${esc(st.verify)}</span>.</div></div>`;
    const runRow = (r) => `<tr><td>${r.state === 'running' && !r.startedAt ? esc(r.id) : `<a href="#" data-run="${esc(r.id)}">${esc(r.task || r.role)}</a>`}<div class="note">${esc(r.role)}</div></td><td>${result(r)}</td><td>${esc(r.winner || (r.state === 'running' ? '' : '–'))}</td><td class="time">${esc(r.startedAt ? ago(r.startedAt) : '–')}</td></tr>`;
    const recent = runs.filter((r) => r.state !== 'running').slice(0, 5);
    const main = !runsData ? '<div class="skel t"></div>' : runs.length ? `
      <div class="activity-row ${live.length ? '' : 'single'}">${live.length ? `<div class="card"><h2>Running now</h2><table class="overview-table"><colgroup><col class="task"><col class="result"><col class="worker"><col class="time"></colgroup><tr><th>Task</th><th>Result</th><th>Worker</th><th class="time">Time</th></tr>${live.map(runRow).join('')}</table></div>` : ''}
      <div class="card"><div class="row" style="margin-bottom:8px"><h2 style="margin:0">Recent runs</h2><span class="spacer"></span><button class="btn small ghost" data-goto="runs">All runs →</button></div>
        ${recent.length ? `<table class="overview-table"><colgroup><col class="task"><col class="result"><col class="worker"><col class="time"></colgroup><tr><th>Task</th><th>Result</th><th>Worker</th><th class="time">Time</th></tr>${recent.map(runRow).join('')}</table>` : '<p class="note">Nothing finished yet.</p>'}</div></div>`
      : firstRun();
    return `<div class="head"><h1>Overview</h1><p class="sub">Is everything ready, what's running, and what to do next in <b title="${esc(S.root)}">${esc(baseName(S.root))}</b>.</p></div>
    ${strip}
    <div class="grid">
      <div class="card stat"><div class="l">Controller</div><div class="n" style="font-size:20px">${ctl}</div><div class="note">plans, reviews and commits · <a href="#" data-goto="settings">change</a></div></div>
      <div class="card stat"><div class="l">Workers ready</div><div class="n">${ready}<span class="note" style="font-size:14px"> of ${needed}${needed !== st.providers.filter((p) => p.enabled).length ? ' + optional' : ''}</span></div><div class="note"><a href="#" data-goto="providers">providers</a> · <a href="#" data-goto="quota">quota left</a></div></div>
      <div class="card stat"><div class="l">Runs today</div><div class="n">${runsData ? today.length : '–'}</div><div class="note">${today.length ? `${todayDone} done and checked${live.length ? ` · ${live.length} running` : ''}` : live.length ? `${live.length} running` : 'none yet today'}</div></div>
      <div class="card stat"><div class="l">Branch</div><div class="n mono" style="font-size:16px">${st.repo ? esc(st.repo.branch) : 'no git'}</div><div class="note">${st.repo ? `${st.repo.dirty ? 'uncommitted changes' : 'clean'} · verify <span class="mono">${esc(st.verify || 'none')}</span>` : 'write roles need git'}</div></div>
    </div>
    <div class="dash"><div class="dash-main">${main}</div></div>
    <div class="reference-row">
        <div class="card"><h2>Quick actions</h2><p class="note" style="margin-top:-4px">Your controller usually runs these for you; copy one to run it yourself.</p>
          ${QUICK.map(([what, c]) => `<div class="qa"><span>${what}</span>${cmd(c)}</div>`).join('')}</div>
        <div class="card"><div class="row" style="margin-bottom:6px"><h2 style="margin:0">Who does what</h2><span class="spacer"></span><button class="btn small ghost" data-goto="roles">Change →</button></div>
          ${Object.entries(W.roles).map(([r, chain]) => `<div class="who"><b>${esc(S.roles[r]?.label || r)}</b><div class="chainline">${chain.map((n, i) => `${i ? '<span class="arrow">→</span>' : ''}<span class="pill"><span class="dot ${provStatus(n).ready && W.providers[n]?.enabled ? 'ok' : provStatus(n).optional ? 'opt' : ''}" title="${esc(provStatus(n).reason || '')}"></span>${esc(n)}</span>`).join('') || `<span class="note">${ctl} does it</span>`}</div></div>`).join('')}</div>
    </div>
    ${overviewExtras()}`;
  },
});
function bindOverview() {
  const gt = $('#guard-toggle'); if (gt) gt.onclick = async () => { try { guardData = await api('POST', '/api/guard', { on: !guardData.on }); render(); toast(`Push guard ${guardData.on ? 'on' : 'off'}`); } catch (e) { toast(e.message); } };
}
