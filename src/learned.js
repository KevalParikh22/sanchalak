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

/** Recent first-pass acceptance scores from merged worktree runs. */
export function acceptedScores(root, names, { role, days = 30, min = 3, now = Date.now() } = {}) {
  if (!root || !role) return {};
  const key = `${path.resolve(root)}\0${role}`;
  const cached = acceptedCache.get(key);
  if (cached && cached.until > Date.now()) return cached.value;
  const out = {};
  try {
    const hashes = new Set(execFileSync('git', ['rev-list', `--since=${days + 5} days`, 'HEAD'], { cwd: root, stdio: 'pipe' }).toString().trim().split('\n'));
    const since = now - days * 86_400_000;
    const decidedBefore = now - 2 * 86_400_000;
    const counts = new Map();
    const runsDir = path.join(root, '.sanchalak', 'runs');
    for (const id of fs.readdirSync(runsDir, { withFileTypes: true })) {
      if (!id.isDirectory()) continue;
      const stamp = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/.exec(id.name);
      if (!stamp) continue;
      const started = Date.UTC(+stamp[1], +stamp[2] - 1, +stamp[3], +stamp[4], +stamp[5], +stamp[6]);
      if (started < since || started > now) continue;
      let summary;
      try { summary = JSON.parse(fs.readFileSync(path.join(runsDir, id.name, 'summary.json'), 'utf8')); } catch { continue; }
      const runStarted = Date.parse(summary.startedAt) || started;
      if (runStarted > decidedBefore) continue;
      if (summary.role !== role || !summary.winner) continue;
      const provider = summary.winner;
      const row = counts.get(provider) || { ok: 0, n: 0 };
      row.n++;
      if (summary.worktree?.commit && hashes.has(summary.worktree.commit) && !summary.worktree.continued && !(summary.escalated || []).length) row.ok++;
      counts.set(provider, row);
    }
    for (const [name, row] of counts) if (row.n >= min) out[name] = { score: wilson(row.ok, row.n).low, ok: row.ok, n: row.n };
  } catch { /* A missing runs directory or non-repository has no acceptance history. */ }
  acceptedCache.set(key, { value: out, until: Date.now() + 60_000 });
  return Object.fromEntries(names.filter((name) => out[name]).map((name) => [name, out[name]]));
}

/** Share left (0..1) on the provider's tightest limit, from the quota engine (provider-reported counts win); 1 when none is known. */
export function headroomShare(cfg, name, { now = Date.now(), usage } = {}) {
  const t = tightest(quotaStatus(cfg, { now, ...(usage ? { usage } : {}) })[name]);
  return t && t.limit > 0 ? Math.max(0, Math.min(1, t.left / t.limit)) : 1;
}
