// Learned routing scores use recent, verified outcomes and known quota headroom.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readUsage } from './usage.js';
import { wilson } from './evalstats.js';
import { WINDOW_MS, quotaStatus, tightest } from './quota.js';

const acceptedCache = new Map();

// rate limits, quota and cooldowns say nothing about how well a provider works (same rule as speedStats)
const rateLimited = (e) => e.reason === 'quota' || /rate.?limit|429|quota|cooldown/i.test(e.reason || '');

/** Recent provider success scores at the most specific context with enough evidence. */
export function learnedScores(names, { role, size, lang } = {}, options = {}) {
  const { now = Date.now(), days = 30, min = 3 } = options;
  const usage = options.usage ?? readUsage(now - days * 86400e3);
  const since = now - days * 86400e3;
  const entries = usage.filter((e) => {
    const ts = Date.parse(e.ts);
    return Number.isFinite(ts) && ts >= since && ts <= now && e.kind !== 'saving' && !rateLimited(e);
  });
  const out = {};
  for (const name of names) {
    const own = entries.filter((e) => e.provider === name);
    const levels = [
      ['role+size+lang', (e) => e.role === role && e.size === size && e.lang === lang],
      ['role+size', (e) => e.role === role && e.size === size],
      ['role', (e) => e.role === role],
    ];
    for (const [level, match] of levels) {
      const rows = own.filter(match);
      if (rows.length < min) continue;
      const ok = rows.filter((e) => e.ok === true).length;
      out[name] = { score: wilson(ok, rows.length).low, ok, n: rows.length, level };
      break;
    }
  }
  return out;
}

const DAY = 86_400_000;

/**
 * Worktree runs with the manager's decision (one git call). accepted: merged with no retry or hand-on for its task
 * (same rule as the ledger); decided: merged, or not merged after 2 days. Replays are left out: nobody merges them.
 */
export function decidedRuns(root, { days = 30, now = Date.now() } = {}) {
  let full, dirs;
  try {
    full = execFileSync('git', ['rev-list', `--since=${days + 5} days`, 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split('\n');
    dirs = fs.readdirSync(path.join(root, '.sanchalak', 'runs'));
  } catch { return []; }
  // summaries record the short hash (7+ characters): match on the first 7
  const short = new Set(full.map((h) => h.slice(0, 7)));
  const inHistory = (c) => typeof c === 'string' && c.length >= 7 && short.has(c.slice(0, 7));
  const since = now - days * DAY, rows = [];
  for (const id of dirs) {
    const m = /^(\d{4})(\d{2})(\d{2})-/.exec(id);
    // the folder name's date (local time) picks candidates with a day to spare; startedAt decides
    if (!m || Date.UTC(+m[1], +m[2] - 1, +m[3]) < since - DAY) continue;
    let s;
    try { s = JSON.parse(fs.readFileSync(path.join(root, '.sanchalak', 'runs', id, 'summary.json'), 'utf8')); } catch { continue; }
    const started = Date.parse(s.startedAt);
    if (!s.worktree || /-replay-/.test(s.worktree.id || '') || !Number.isFinite(started) || started < since || started > now) continue;
    const provider = s.winner || (s.attempts || []).find((a) => !a.skipped)?.provider;
    if (!provider) continue;
    rows.push({ id, summary: s, provider, role: s.role, started, task: s.plan && s.task ? `${s.plan}\0${s.task}` : id,
      merged: inHistory(s.worktree.commit), retried: !!(s.worktree.continued || (s.escalated || []).length) });
  }
  const retried = new Set(rows.filter((r) => r.retried).map((r) => r.task));
  return rows.map((r) => ({ ...r, accepted: r.merged && !retried.has(r.task), decided: r.merged || r.started <= now - 2 * DAY }));
}

/** First-pass acceptance per provider for a role, from decidedRuns: { name: { score, ok, n } } (n >= min). */
export function acceptedScores(root, names, { role, days = 30, min = 3, now = Date.now() } = {}) {
  if (!root || !role) return {};
  const key = `${path.resolve(root)}\0${role}\0${days}`;
  const cached = acceptedCache.get(key);
  let out = cached && cached.until > Date.now() ? cached.value : null;
  if (!out) {
    out = {};
    const counts = {};
    for (const r of decidedRuns(root, { days, now })) {
      if (r.role !== role || !r.decided) continue;
      const c = counts[r.provider] ||= { ok: 0, n: 0 };
      c.n++; if (r.accepted) c.ok++;
    }
    for (const [name, c] of Object.entries(counts)) if (c.n >= min) out[name] = { score: wilson(c.ok, c.n).low, ok: c.ok, n: c.n };
    acceptedCache.set(key, { value: out, until: Date.now() + 60_000 });
  }
  return Object.fromEntries(names.filter((name) => out[name]).map((name) => [name, out[name]]));
}

const LEARNED_ROLES = ['build', 'fix', 'test', 'docs', 'review'];

/** Aggregated routing outcomes for the CLI; run summaries and usage details never leave this module. */
export function learnedReport(root, names, { now = Date.now(), days = 30 } = {}) {
  const usage = readUsage(now - days * DAY);
  const providers = [...new Set([...names, ...usage.map((e) => e.provider).filter(Boolean)])];
  return Object.fromEntries(LEARNED_ROLES.map((role) => [role, {
    acceptedScores: acceptedScores(root, providers, { role, days, now }),
    learnedScores: learnedScores(providers, { role }, { now, days, usage }),
  }]));
}

/** Render only role/provider names and aggregate counts, never task or run text. */
export function formatLearned(report) {
  const lines = [];
  for (const [role, data] of Object.entries(report)) {
    const names = [...new Set([...Object.keys(data.acceptedScores), ...Object.keys(data.learnedScores)])].sort();
    if (!names.length) continue;
    lines.push(`${role}:`);
    for (const name of names) {
      const accepted = data.acceptedScores[name], learned = data.learnedScores[name];
      lines.push(`  ${name.padEnd(18)} accepted first pass ${accepted ? `${accepted.ok}/${accepted.n}` : '—'}  ·  finished ${learned ? `${learned.ok}/${learned.n}` : '—'}`);
    }
  }
  if (!lines.length) return 'No routing outcomes learned yet.';
  lines.push('', 'Turn routing learning off: settings.learnedRouting false (sanchalak config)');
  return lines.join('\n');
}

/** Share left (0..1) on the provider's tightest limit, from the quota engine (provider-reported counts win); 1 when none is known. */
export function headroomShare(cfg, name, { now = Date.now(), usage } = {}) {
  const t = tightest(quotaStatus(cfg, { now, ...(usage ? { usage } : {}) })[name]);
  return t && t.limit > 0 ? Math.max(0, Math.min(1, t.left / t.limit)) : 1;
}
