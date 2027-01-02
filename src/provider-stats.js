// One provider's record in this project: its recent attempts, success rate, median time, roles and errors.
import { listRuns } from './runs.js';

const NAME_RE = /^[A-Za-z0-9._-]+$/;

/** The median of a list of numbers, or null when it is empty. */
function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * How one provider did in this project, from the newest 500 finished runs.
 * → { recent, successRate, medianSeconds, roles, errors }
 */
export function providerStats({ root, name, last = 20 } = {}) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) {
    throw new Error('provider name must be a non-empty string of letters, digits, dots, underscores or dashes');
  }
  const attempts = [];
  const roleCounts = new Map();
  for (const r of listRuns(root, { limit: 500 })) {
    if (r.unfinished) continue;
    let used = false;
    // a later attempt in the same run is newer, so read each run's attempts from the end
    for (let i = (r.attempts || []).length - 1; i >= 0; i--) {
      const a = r.attempts[i];
      if (a.provider !== name) continue;
      used = true;
      attempts.push({ runId: r.id, role: r.role, ok: !!a.ok, seconds: a.seconds ?? null, reason: a.reason ?? null, at: r.startedAt || null });
    }
    if (used) roleCounts.set(r.role, (roleCounts.get(r.role) || 0) + 1);
  }
  const limit = Number.isFinite(last) ? Math.max(0, Math.trunc(last)) : 20;
  const recent = attempts.slice(0, limit).map((a) => ({ runId: a.runId, ok: a.ok, seconds: a.seconds, at: a.at }));
  const ok = recent.filter((a) => a.ok);
  return {
    recent,
    successRate: recent.length ? Math.round((ok.length / recent.length) * 100) : null,
    medianSeconds: median(ok.map((a) => a.seconds).filter((s) => typeof s === 'number' && Number.isFinite(s))),
    roles: [...roleCounts.keys()].sort((x, y) => roleCounts.get(y) - roleCounts.get(x)),
    errors: attempts.filter((a) => !a.ok).slice(0, 5).map((a) => ({ runId: a.runId, reason: String(a.reason ?? '').slice(0, 200), at: a.at })),
  };
}
