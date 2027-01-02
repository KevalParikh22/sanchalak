// sanchalak dataset: the local training set for step 8. One record per decided worker run: the task card the worker
// got (with its packet), the accepted diff, the verify result and whether it was accepted on the first pass.
// Accepted runs are (task → diff) pairs; accepted vs returned runs are preference data. Nothing leaves the machine.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { decidedRuns } from './learned.js';
import { redactSecrets } from './packet.js';
import { SECRET } from './context.js';

export const NEEDED = 300; // accepted pairs before a worker model is worth training (docs/plan: "several hundred")
const MAX_DIFF = 200_000;

function acceptedDiff(root, base, commit) {
  if (!/^[0-9a-f]{7,40}$/.test(base || '') || !/^[0-9a-f]{7,40}$/.test(commit || '')) return null;
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).toString();
  try {
    // key files never go into the dataset, even redacted
    const files = git('diff', '--name-only', `${base}..${commit}`).split('\n').filter((f) => f && !SECRET.test(f));
    return files.length ? git('diff', '--no-color', `${base}..${commit}`, '--', ...files) : '';
  } catch { return null; }
}

/** → { records, counts } from the project's run history; every text field is redacted with `secrets`. */
export function buildDataset(root, { secrets = [], days = 3650, now = Date.now() } = {}) {
  const clean = (t) => (t == null ? t : redactSecrets(t, secrets));
  const records = [];
  for (const r of decidedRuns(root, { days, now })) {
    if (!r.decided) continue;
    const s = r.summary;
    let card = null;
    try { card = fs.readFileSync(path.join(root, '.sanchalak', 'runs', r.id, 'task.md'), 'utf8'); } catch { /* older runs have none */ }
    let diff = r.merged ? acceptedDiff(root, s.worktree.base, s.worktree.commit) : null;
    const tooBig = diff != null && diff.length > MAX_DIFF;
    if (tooBig) diff = null;
    records.push({
      id: r.id, role: r.role, provider: r.provider, plan: s.plan || null, task: s.task || null, startedAt: s.startedAt,
      accepted: r.accepted, merged: r.merged, continued: !!s.worktree.continued,
      verify: s.verify?.status || null, changed: (s.changed || []).filter((f) => !SECRET.test(f)),
      card: clean(card), diff: clean(diff), ...(tooBig ? { diffOmitted: 'over 200 KB' } : {}),
    });
  }
  const pairs = records.filter((x) => x.accepted && x.card && x.diff).length;
  return { records, counts: { decided: records.length, accepted: records.filter((x) => x.accepted).length, pairs, returned: records.filter((x) => !x.merged).length, needed: NEEDED } };
}

/** Writes records as JSONL, readable by the user only. */
export function writeDataset(file, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, records.map((x) => JSON.stringify(x)).join('\n') + (records.length ? '\n' : ''), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

export function formatDataset({ counts }, file) {
  return [
    `${counts.decided} decided worker runs: ${counts.accepted} accepted on the first pass, ${counts.returned} not merged.`,
    `Training pairs (task card → accepted diff): ${counts.pairs} of about ${counts.needed} needed before a worker model is worth training.`,
    file ? `Written to ${file} (local only, secrets redacted, readable by you only).` : '',
  ].filter(Boolean).join('\n');
}
