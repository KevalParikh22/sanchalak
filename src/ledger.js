import fs from 'node:fs';
import path from 'node:path';
import { listRuns, runsDir } from './runs.js';
import { readJSON } from './util.js';
import { workerListPrice } from './prices.js';
import { controllerUsage } from './controllerusage.js';

const tokenTotal = (t = {}) => (t.input || 0) + (t.output || 0) + (t.cacheRead || 0) + (t.cacheWrite || 0);
const costAtList = (tokens, price) => price && ((tokens.input || 0) * price.input + (tokens.output || 0) * price.output) / 1e6;

export function buildLedger({ root, days = 7, plan, settings = {}, claudeDir, now = Date.now() }) {
  const since = now - Math.max(0, Number(days) || 0) * 86_400_000;
  const runs = listRuns(root, { limit: 1000 }).filter((r) => !r.unfinished && (!r.startedAt || (Date.parse(r.startedAt) >= since && Date.parse(r.startedAt) <= now)) && (!plan || r.plan === plan));
  const tasks = new Map(), workers = { tokens: 0, cost: 0, unpricedRuns: 0, byProvider: {} };
  for (const run of runs) {
    if (!run.plan || !run.task) continue;
    const key = `${run.plan}\0${run.task}`;
    const task = tasks.get(key) || { plan: run.plan, task: run.task, title: run.title, state: 'dropped', firstPass: false, runs: 0, workerTokens: 0, workerCost: 0, unpricedRuns: 0, _merged: false, _branch: false, _firstRun: null };
    task.runs++;
    task._branch ||= !!run.branch;
    task._merged ||= run.merged;
    if (!task._firstRun || String(run.startedAt || '').localeCompare(task._firstRun.startedAt || '') < 0) task._firstRun = run;
    const summary = readJSON(path.join(runsDir(root), run.id, 'summary.json'), {});
    const charge = (provider, tokens, reportedCost) => {
      if (!tokens || !Object.keys(tokens).length) return;
      const n = tokenTotal(tokens); task.workerTokens += n; workers.tokens += n;
      let cost = reportedCost;
      if (cost == null) cost = costAtList(tokens, workerListPrice(provider, settings));
      const row = workers.byProvider[provider] ||= { tokens: 0, cost: 0, unpricedRuns: 0 };
      row.tokens += n;
      if (cost == null) { task.unpricedRuns++; workers.unpricedRuns++; row.unpricedRuns++; }
      else { task.workerCost += cost; workers.cost += cost; row.cost += cost; }
    };
    for (const a of summary.attempts || []) if (!a.skipped) charge(a.provider || 'unknown', a.tokens, a.cost);
    if (summary.review) charge(summary.review.reviewer || summary.review.reviewers?.map((r) => r.name).join(',') || 'review', summary.review.tokens, summary.review.cost);
    if (summary.pair) charge(summary.pair.adversary || 'pair', summary.pair.tokens, summary.pair.cost);
    tasks.set(key, task);
  }
  const rows = [...tasks.values()].map((t) => {
    t.state = t._merged ? 'accepted' : t._branch ? 'pending' : 'dropped';
    t.firstPass = t.state === 'accepted' && t._firstRun?.merged && !t._firstRun.continued && !t._firstRun.handedOn;
    delete t._merged; delete t._branch; delete t._firstRun;
    return t;
  });
  const accepted = rows.filter((t) => t.state === 'accepted').length;
  const firstPass = rows.filter((t) => t.firstPass).length;
  const claude = controllerUsage(root, { since: new Date(since), until: new Date(now), claudeDir });
  const ctokens = tokenTotal(claude.tokens);
  return { days, plan: plan || null, tasks: rows, accepted, firstPass, workers, claude: { turns: claude.turns, tokens: ctokens, cost: claude.cost },
    perAccepted: { claude: accepted ? claude.cost / accepted : null, workers: accepted ? workers.cost / accepted : null, total: accepted ? (claude.cost + workers.cost) / accepted : null } };
}

export function formatLedger(l) {
  const money = (n) => n == null ? 'n/a' : `$${n.toFixed(3)}`;
  const L = [`${l.accepted} changes accepted (${l.firstPass} on the first pass)`,
    `Claude: ${money(l.claude.cost)} · ${l.claude.tokens.toLocaleString()} tokens`,
    `Workers: ${money(l.workers.cost)} · ${l.workers.tokens.toLocaleString()} tokens${l.workers.unpricedRuns ? ` · ${l.workers.unpricedRuns} unpriced run(s)` : ''}`,
    `Total: ${money(l.claude.cost + l.workers.cost)}`,
    `Per accepted change: Claude ${money(l.perAccepted.claude)} · workers ${money(l.perAccepted.workers)} · total ${money(l.perAccepted.total)}`, ''];
  for (const t of l.tasks) L.push(`${t.state.padEnd(8)} ${t.plan} ${t.task}${t.title ? `: ${t.title}` : ''} · ${t.runs} run(s)`);
  if (!l.tasks.length) L.push('No tasks in this window.');
  return L.join('\n');
}
