import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { UsageError } from './core.js';
import { runsDir } from './runs.js';
import { extractTask } from './plan.js';
import { outcome } from './outcome.js';

export function replaySpec(root, runId) {
  if (!runId || /[\\/]/.test(runId)) throw new UsageError('usage: sanchalak replay <run> --provider a,b');
  let dirs = [];
  try { dirs = fs.readdirSync(runsDir(root)); } catch { /* no runs */ }
  const hits = dirs.includes(runId) ? [runId] : dirs.filter((id) => id.startsWith(runId));
  if (hits.length !== 1) throw new UsageError(`no single run matches "${runId}"`);
  const run = hits[0], dir = path.join(runsDir(root), run);
  let summary;
  try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); } catch { summary = null; }
  if (!summary?.plan || !summary?.task) throw new UsageError(`run "${run}" has no plan task to replay`);
  const planFile = path.resolve(root, summary.plan);
  if (!fs.existsSync(planFile)) throw new UsageError(`plan not found: ${summary.plan}`);
  if (!extractTask(fs.readFileSync(planFile, 'utf8'), summary.task)) throw new UsageError(`task "${summary.task}" not found in ${summary.plan}`);
  // the same starting code, or the comparison means nothing: never fall back to today's HEAD
  const start = summary.worktree?.base || summary.base?.head;
  if (!start) throw new UsageError(`run "${run}" did not record the commit it started from, so it can't be replayed from the same code`);
  return { role: summary.role, plan: summary.plan, task: summary.task, start, run };
}

export const LEARNING_SETTINGS = ['packet', 'packetBytes', 'contextPack', 'contextPackBytes', 'workerTokenBudget', 'promptOptimizer', 'smartSelect', 'learnedRouting'];

export function parseSet(list = []) {
  const result = {};
  for (const item of list) {
    const i = String(item).indexOf('=');
    const key = i < 0 ? String(item) : String(item).slice(0, i), raw = i < 0 ? '' : String(item).slice(i + 1);
    if (!LEARNING_SETTINGS.includes(key)) throw new UsageError(`unknown setting "${key}"; allowed: ${LEARNING_SETTINGS.join(', ')}`);
    try { result[key] = JSON.parse(raw); } catch { result[key] = raw; }
  }
  return result;
}

export function acceptedRuns(root, { last = 5 } = {}) {
  let commits = new Set();
  try { commits = new Set(execFileSync('git', ['rev-list', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')); } catch { return []; }
  let dirs = [];
  try { dirs = fs.readdirSync(runsDir(root)); } catch { return []; }
  const now = Date.now(), eligible = [];
  for (const run of dirs.sort().reverse()) {
    let s; try { s = JSON.parse(fs.readFileSync(path.join(runsDir(root), run, 'summary.json'), 'utf8')); } catch { continue; }
    if (!s.worktree?.commit || !commits.has(s.worktree.commit) || s.worktree.continued || s.escalated?.length) continue;
    const started = Date.parse(s.startedAt);
    if (outcome(s) !== 'done' && (!Number.isFinite(started) || now - started <= 2 * 86400000)) continue;
    if (!s.plan || !s.task || !s.worktree.base) continue;
    try { replaySpec(root, run); } catch { continue; }
    eligible.push({ run, summary: s });
    if (eligible.length >= last) break;
  }
  return eligible;
}

export async function replayAccepted(cfg, { last = 5, provider, set = {}, dispatch, onEvent } = {}) {
  const runs = acceptedRuns(cfg.root, { last }), rows = [];
  for (const { run, summary } of runs) {
    const spec = replaySpec(cfg.root, run), original = compareRow(cfg.root, summary, { label: 'original' });
    const replaySummary = await dispatch({ ...cfg, settings: { ...cfg.settings, ...set } }, { role: spec.role, planPath: spec.plan, taskId: spec.task, provider, chain: [provider], worktree: true, worktreeId: `${spec.task}-replay-${provider}`, replace: true, startAt: spec.start, onEvent });
    rows.push({ run, original, replay: compareRow(cfg.root, replaySummary, { label: provider }) });
  }
  const passed = (key) => rows.filter((r) => r[key].outcome === 'done').length;
  const tokens = (key) => rows.reduce((n, r) => n + (Number(r[key].tokens) || 0), 0);
  const before = passed('original'), after = passed('replay'), oldTokens = tokens('original'), newTokens = tokens('replay');
  return { rows, total: { runs: rows.length, passed: { original: before, replay: after }, tokens: { original: oldTokens, replay: newTokens }, verdict: after < before ? 'fewer passed' : newTokens < oldTokens ? 'cheaper at the same pass rate' : 'not cheaper' } };
}

const columns = ['label', 'outcome', 'verify', 'accept', 'files', 'lines', 'seconds', 'tokens', 'cost', 'branch'];

/** +added/-removed of a branch against its starting commit (git diff --numstat), or '-' when it's gone. */
function lineCounts(root, base, branch) {
  if (!base || !branch) return '-';
  try {
    let added = 0, removed = 0;
    const out = execFileSync('git', ['diff', '--numstat', `${base}..${branch}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const l of out.split('\n')) {
      const [a, d] = l.split('\t');
      if (/^\d+$/.test(a)) added += Number(a);
      if (/^\d+$/.test(d)) removed += Number(d);
    }
    return `+${added}/-${removed}`;
  } catch { return '-'; }
}

export function compareRow(root, summary, { label } = {}) {
  const tried = (summary.attempts || []).filter((a) => !a.skipped);
  const tokens = tried.reduce((n, a) => n + (a.tokens?.input || 0) + (a.tokens?.output || 0), 0);
  const row = {
    label: label || summary.winner || '-',
    outcome: outcome(summary) || '-',
    verify: summary.verify?.status || '-',
    accept: summary.acceptance?.total ? `${summary.acceptance.met}/${summary.acceptance.total}` : '-',
    files: summary.changed?.length ?? '-',
    lines: lineCounts(root, summary.worktree?.base, summary.worktree?.branch),
    seconds: tried.length ? Math.round(tried.reduce((n, a) => n + (a.seconds || 0), 0)) : '-',
    tokens: tokens || '-',
    cost: tried.some((a) => a.cost != null) ? `$${tried.reduce((n, a) => n + (a.cost || 0), 0).toFixed(4)}` : '-',
    branch: summary.worktree?.branch || '-',
  };
  if (summary.winner && label && label !== summary.winner) row.label = `${label} (${summary.winner})`;
  return Object.fromEntries(columns.map((key) => [key, row[key] ?? '-']));
}

export function formatCompare(rows) {
  const widths = columns.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c] ?? '-').length)));
  const lines = [columns.map((c, i) => c.padEnd(widths[i])).join('  '), ...rows.map((r) => columns.map((c, i) => String(r[c] ?? '-').padEnd(widths[i])).join('  '))];
  for (const r of rows) if (r.branch && r.branch !== '-') lines.push(`sanchalak diff ${r.branch}`);
  return lines.join('\n');
}

export async function replay(cfg, runId, providers, { dispatch, onEvent } = {}) {
  const spec = replaySpec(cfg.root, runId);
  if (!Array.isArray(providers) || !providers.length) throw new UsageError('usage: sanchalak replay <run> --provider a,b');
  const original = JSON.parse(fs.readFileSync(path.join(runsDir(cfg.root), spec.run, 'summary.json'), 'utf8'));
  const rows = [compareRow(cfg.root, original, { label: 'original' })];
  for (const provider of providers) {
    const summary = await dispatch(cfg, { role: spec.role, planPath: spec.plan, taskId: spec.task, provider,
      chain: [provider], worktree: true, worktreeId: `${spec.task}-replay-${provider}`, replace: true, startAt: spec.start, onEvent });
    rows.push(compareRow(cfg.root, summary, { label: provider }));
  }
  return rows;
}
