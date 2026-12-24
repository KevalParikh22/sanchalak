import fs from 'node:fs';
import path from 'node:path';
import { listRuns, runsDir } from './runs.js';
import { readJSON } from './util.js';
import { workerListPrice } from './prices.js';
import { controllerUsage } from './controllerusage.js';

const workerTokenTotal = (t = {}) => (t.input || 0) + (t.output || 0);
const claudeTokenTotal = (t = {}) => (t.input || 0) + (t.output || 0) + (t.cacheRead || 0) + (t.cacheWrite || 0);
// cacheRead is part of input: priced at the cached rate when the provider has one
export const costAtList = (tokens, price) => {
  if (!price) return price;
  const cached = price.cacheRead == null ? 0 : Math.min(tokens.cacheRead || 0, tokens.input || 0);
  return (((tokens.input || 0) - cached) * price.input + cached * (price.cacheRead ?? 0) + (tokens.output || 0) * price.output) / 1e6;
};

export function buildLedger({ root, days = 7, plan, settings = {}, claudeDir, now = Date.now() } = {}) {
  const nowMs = now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.parse(now) || Date.now());
  const windowDays = Math.max(0, Number.isFinite(Number(days)) ? Number(days) : 7);
  const since = nowMs - windowDays * 86_400_000;
  const runs = listRuns(root, { limit: 1000 }).filter((r) => !r.unfinished && (!r.startedAt || (Date.parse(r.startedAt) >= since && Date.parse(r.startedAt) <= nowMs)) && (!plan || r.plan === plan));
  const tasks = new Map(), workers = { tokens: 0, cost: 0, unpricedRuns: 0, byProvider: {} };
  for (const run of runs) {
    if (!run.plan || !run.task) continue;
    const key = `${run.plan}\0${run.task}`;
    const task = tasks.get(key) || { plan: run.plan, task: run.task, title: run.title || null, state: 'dropped', firstPass: false, runs: 0, workerTokens: 0, workerCost: 0, unpricedRuns: 0, _merged: false, _branch: false, _anyContinued: false, _anyHandedOn: false, _firstRun: null };
    task.title ||= run.title || null;
    task.runs++;
    task._branch ||= !!run.branch;
    task._merged ||= !!run.merged;
    task._anyContinued ||= !!run.continued;
    task._anyHandedOn ||= !!run.handedOn;
    if (!task._firstRun) {
      task._firstRun = run;
    } else {
      const a = Date.parse(run.startedAt || '') || 0;
      const b = Date.parse(task._firstRun.startedAt || '') || 0;
      if (a < b || (a === b && run.id < task._firstRun.id)) task._firstRun = run;
    }
    const summary = readJSON(path.join(runsDir(root), run.id, 'summary.json'), {}) || {};
    const charge = (provider, tokens, reportedCost) => {
      const hasTokens = tokens && Object.keys(tokens).length > 0;
      if (!hasTokens && reportedCost == null) return;
      const n = hasTokens ? workerTokenTotal(tokens) : 0;
      task.workerTokens += n;
      workers.tokens += n;
      let cost = reportedCost;
      if (cost == null && hasTokens) cost = costAtList(tokens, workerListPrice(provider, settings || {}));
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
    t.firstPass = Boolean(t.state === 'accepted' && t._firstRun?.merged && !t._anyContinued && !t._anyHandedOn);
    delete t._merged; delete t._branch; delete t._anyContinued; delete t._anyHandedOn; delete t._firstRun;
    return t;
  });
  const accepted = rows.filter((t) => t.state === 'accepted').length;
  const firstPass = rows.filter((t) => t.firstPass).length;
  const claude = controllerUsage(root, { since: new Date(since), until: new Date(nowMs), claudeDir });
  const ctokens = claudeTokenTotal(claude.tokens);
  return { days: windowDays, plan: plan || null, tasks: rows, accepted, firstPass, workers, claude: { turns: claude.turns, tokens: ctokens, cost: claude.cost, unpriced: claude.unpriced },
    perAccepted: { claude: accepted ? claude.cost / accepted : null, workers: accepted ? workers.cost / accepted : null, total: accepted ? (claude.cost + workers.cost) / accepted : null } };
}

export function formatLedger(l) {
  const money = (n) => n == null ? 'n/a' : `$${n.toFixed(3)}`;
  const claudeUnpriced = l.claude.unpriced || (l.claude.turns > 0 && l.claude.cost === 0 ? l.claude.turns : 0);
  const claudeAllUnknown = claudeUnpriced > 0 && l.claude.cost === 0;
  const workersAllUnknown = l.workers.unpricedRuns > 0 && l.workers.cost === 0;
  const anyUnknown = claudeUnpriced > 0 || l.workers.unpricedRuns > 0;
  const totalCost = l.claude.cost + l.workers.cost;
  const totalAllUnknown = anyUnknown && totalCost === 0;

  const claudeCostText = claudeAllUnknown ? 'unknown' : `${money(l.claude.cost)}${claudeUnpriced ? ` (+ ${claudeUnpriced} unknown)` : ''}`;
  const workersCostText = workersAllUnknown ? 'unknown' : money(l.workers.cost);
  const workersExtra = l.workers.unpricedRuns ? ` · ${l.workers.unpricedRuns} unknown price(s)` : '';
  const totalCostText = totalAllUnknown ? 'unknown' : `${money(totalCost)}${anyUnknown ? ' (+ unknown)' : ''}`;
  const perClaude = l.accepted && claudeAllUnknown ? 'unknown' : money(l.perAccepted.claude);
  const perWorkers = l.accepted && workersAllUnknown ? 'unknown' : money(l.perAccepted.workers);
  const perTotal = l.accepted && totalAllUnknown ? 'unknown' : money(l.perAccepted.total);

  const L = [`${l.accepted} changes accepted (${l.firstPass} on the first pass)`,
    `Claude: ${claudeCostText} · ${l.claude.tokens.toLocaleString()} tokens`,
    `Workers: ${workersCostText} · ${l.workers.tokens.toLocaleString()} tokens${workersExtra}`,
    `Total: ${totalCostText}`,
    `Per accepted change: Claude ${perClaude} · workers ${perWorkers} · total ${perTotal}`, ''];
  for (const t of l.tasks) {
    const costPart = t.workerCost ? ` · ${money(t.workerCost)}${t.unpricedRuns ? ` (+ ${t.unpricedRuns} unknown)` : ''}` : t.unpricedRuns ? ' · cost unknown' : '';
    L.push(`${t.state.padEnd(8)} ${t.plan} ${t.task}${t.title ? `: ${t.title}` : ''} · ${t.runs} run(s)${costPart}`);
  }
  if (!l.tasks.length) L.push('No tasks in this window.');
  return L.join('\n');
}
