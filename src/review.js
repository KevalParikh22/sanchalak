// Q6: an independent review for risky work. After a write task passes every check, a model from a DIFFERENT family
// than the worker's reviews the diff against the task (models are blind to their own family's mistakes and judges
// favour their own output). It runs only when the work is risky: big, security-related, or asked for in the plan.
// Execution comes first: this adds findings for the controller and never overrides a passing check. Findings that
// don't point at a changed line are dropped, since a review of code the worker didn't touch is noise.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compactDiff } from './diffview.js';
import { providerKind, readOnlyEnforced } from './config.js';
import { unhealthy } from './selector.js';
import { agreeFindings, swarmVerdict } from './swarm.js';
import { estimateCost, readUsage, recordUsage } from './usage.js';
import { redactLoaded } from './packet.js';

function addUsage(total, res, provider) {
  if (res?.tokens) for (const [key, value] of Object.entries(res.tokens)) if (value != null) total.tokens[key] = (total.tokens[key] || 0) + value;
  const cost = res?.cost ?? (res?.tokens ? estimateCost(provider || {}, res.tokens) : null);
  if (cost != null) { total.cost += cost; total.costKnown = true; }
}

// each reviewer call goes in usage.jsonl like a worker attempt, so stats and benchmarks see what reviews cost
function logReview(c, res, project) {
  if (!res || res.reason === 'cancelled') return;
  recordUsage({ provider: c.name, model: res.model || c.p?.model || null, kind: providerKind(c.p || {}), role: 'review', project,
    ok: !!res.ok, reason: res.ok ? 'ok' : (res.reason || 'error'), tokens: res.tokens || null, cost: res.cost ?? null });
}

function usageFields(total) {
  return { ...(Object.keys(total.tokens).length ? { tokens: total.tokens } : {}), ...(total.costKnown ? { cost: total.cost } : {}) };
}

// model family from the model id, else from the CLI preset; unknown → the provider's own name (never "different")
const FAMILIES = [
  [/claude|anthropic|opus|sonnet|haiku|fable/i, 'anthropic'], [/gpt|openai|codex|\bo[1-9]\b/i, 'openai'],
  [/gemini|gemma|google/i, 'google'], [/qwen|alibaba/i, 'qwen'], [/deepseek/i, 'deepseek'], [/llama|meta-/i, 'meta'],
  [/mistral|codestral|devstral/i, 'mistral'], [/kimi|moonshot/i, 'moonshot'], [/glm|zhipu|z-ai/i, 'zhipu'],
  [/grok|xai/i, 'xai'], [/nemotron|nvidia/i, 'nvidia'], [/cohere|command-r/i, 'cohere'], [/minimax/i, 'minimax'],
];
const PRESET_FAMILY = { antigravity: 'google', codex: 'openai', claude: 'anthropic', kimi: 'moonshot', grok: 'xai', copilot: 'openai' };

export function modelFamily(name, p = {}, model = '') {
  const m = `${model || p.model || ''}`;
  for (const [re, fam] of FAMILIES) if (m && re.test(m)) return fam;
  if (p.preset && PRESET_FAMILY[p.preset]) return PRESET_FAMILY[p.preset];
  for (const [re, fam] of FAMILIES) if (re.test(name)) return fam;
  return `unknown:${name}`;
}

const SECURITY = /(^|[/._-])(auth|login|logout|password|passwd|token|secret|session|cookie|crypto|encrypt|permission|acl|role|oauth|jwt|csrf|payment|billing|checkout|sql|query|upload|sanitiz|escape)/i;

/** Why this work deserves a second opinion ([] = it doesn't). */
export function riskReasons({ changed = [], lines = 0, section = '', settings = {}, forced = false }) {
  const out = [];
  if (forced || /\*\*review:\*\*\s*(yes|true|always)/i.test(section)) out.push('the plan asks for a review');
  const limit = settings.reviewLines ?? 150;
  if (limit && lines > limit) out.push(`${lines} lines changed (over ${limit})`);
  const sec = changed.filter((f) => SECURITY.test(f));
  if (sec.length) out.push(`security-related files: ${sec.slice(0, 3).join(', ')}`);
  return out;
}

// several reviewers cost several times one: only for files that handle who may do what, or money.
// Words like token/role/query/session also name ordinary code (token counts, querystrings), so they get one reviewer.
const SWARM_SECURITY = /(^|[/._-])(auth|login|logout|password|passwd|secret|cookie|crypto|encrypt|permission|acl|oauth|jwt|csrf|payment|billing|sanitiz)/i;

/** A task asking for a swarm, or a change to security files, gets several independent reviewers (settings.autoSwarm: false turns the second off). */
export function wantsSwarm({ changed = [], section = '', settings = {} }) {
  return /(?:\*\*review:\*\*|\breview:)\s*swarm\b/i.test(section) || (settings?.autoSwarm !== false && changed.some((f) => SWARM_SECURITY.test(f)));
}

function reviewCandidates(cfg, resolveChain, worker, workerModel) {
  const wf = modelFamily(worker, cfg.providers[worker] || {}, workerModel);
  const names = cfg.settings?.reviewers?.length ? cfg.settings.reviewers : [...new Set([...(cfg.roles.review || []), ...Object.keys(cfg.providers)])];
  const ready = resolveChain(cfg, 'review', { chain: names }).filter((c) => !c.skip && c.p && c.name !== worker
    && (providerKind(c.p) === 'chat' || readOnlyEnforced(c.p)));
  // a reviewer whose last 3 attempts today failed (B2: AgentRouter, its models gone) goes after the others
  const bad = unhealthy(ready.map((c) => c.name));
  // B2: freemodel passed 1 of 15 reviews and each hang cost 300 s before the next reviewer, so a route that fails most
  // of its recent reviews goes after the others too
  const reviews = readUsage(Date.now() - 14 * 86_400_000).filter((e) => e.role === 'review' && e.reason !== 'quota' && !/cooldown|rate/i.test(e.reason || ''));
  for (const c of ready) {
    const mine = reviews.filter((e) => e.provider === c.name);
    if (mine.length >= 5 && mine.filter((e) => e.ok).length / mine.length < 1 / 3) bad.set(c.name, 'fails most reviews');
  }
  const healthyFirst = (list) => [...list.filter((c) => !bad.has(c.name)), ...list.filter((c) => bad.has(c.name))];
  const candidates = healthyFirst(ready.filter((c) => modelFamily(c.name, c.p) !== wf && !modelFamily(c.name, c.p).startsWith('unknown:')));
  // last resort, single review only: a chat route whose model is picked at run time (kilo-free), so its family can't be
  // checked. Better than merging risky work unreviewed; the review says its family was unknown.
  const unknownFamily = healthyFirst(ready.filter((c) => providerKind(c.p) === 'chat' && modelFamily(c.name, c.p).startsWith('unknown:')));
  return { wf, candidates, unknownFamily, bad };
}

function reviewPrompt({ work, base, worker, wf, section, cfg, loadPrompt, makeDiff = compactDiff }) {
  // the budget goes to compactDiff, which drops whole files and says so, instead of a blind slice mid-line
  const diff = makeDiff(work, { base, maxFileLines: 150, maxTotalChars: cfg.settings?.maxDiffBytes || 30000 });
  if (diff.empty) return null;
  const cut = diff.omitted?.length || /… \d+ more lines in |… \[cut to fit /.test(diff.text);
  const cutNote = cut ? `\nThis diff is shortened: the lines marked "…" are left out. Agents can read the full change with \`git diff ${base}\`; if you can't, judge only what you see and don't guess about the rest.\n` : '';
  const prompt = `# Independent review\nAnother model (${worker}, ${wf}) did the task below, and it passes the project's checks. Review the diff for what checks miss: wrong behaviour against the task, security problems, missing error handling, unmet acceptance criteria. Cite \`path:line\` from the diff for every finding.\n\n## Task\n${section || '(no plan task)'}\n\n## Diff\n\`\`\`diff\n${diff.text}\n\`\`\`\n${cutNote}`;
  return { prompt, system: `${loadPrompt('_worker')}\n${loadPrompt('review')}` };
}

function parseReviewAnswer(text, ranges) {
  const all = parseFindings(text);
  const { kept, dropped } = keepInDiff(all, ranges);
  const verdict = (String(text).match(/VERDICT:\s*\**\s*(APPROVE|CHANGES_REQUESTED)/i) || [])[1]?.toUpperCase() || null;
  return { verdict, findings: kept, dropped: dropped.length };
}

/** Changed line ranges per file (new files: every line), from `git diff -U0 <base>` plus untracked files. */
export function changedRanges(work, base) {
  const ranges = {};
  let diff = '';
  try { diff = execFileSync('git', ['diff', '-U0', '--no-color', base], { cwd: work, maxBuffer: 64 << 20 }).toString(); } catch { /* none */ }
  let file = null;
  for (const l of diff.split('\n')) {
    const f = l.match(/^\+\+\+ b\/(.+)$/);
    if (f) { file = f[1]; ranges[file] ||= []; continue; }
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (h && file) { const s = Number(h[1]), n = h[2] === undefined ? 1 : Number(h[2]); ranges[file].push([s, s + Math.max(n, 1) - 1]); }
  }
  try {
    for (const f of execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: work }).toString().split('\n').filter(Boolean)) ranges[f] = [[1, Infinity]];
  } catch { /* not a repo */ }
  return ranges;
}

/** Findings from the review's "## Findings" list: [{ n, severity, confidence, file, line, text }]. */
export function parseFindings(text) {
  const sec = (String(text).match(/^#{1,4}\s*Findings\b[^\n]*\n([\s\S]*?)(?=^#{1,4}\s|\s*$(?![\s\S]))/im) || [])[1] || '';
  const out = [];
  let cur = null;
  for (const l of sec.split('\n')) {
    const m = l.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (m) {
      const body = m[2];
      const loc = body.match(/`?([\w./@-]+\.[\w]+):(\d+)(?:-\d+)?`?/);
      cur = {
        n: Number(m[1]),
        severity: (body.match(/severity:\s*(high|medium|low|critical)/i) || [])[1]?.toLowerCase() || 'unknown',
        confidence: (body.match(/confidence:\s*(high|low|medium)/i) || [])[1]?.toLowerCase() || 'unknown',
        file: loc ? loc[1].replace(/^\.\//, '') : null, line: loc ? Number(loc[2]) : null,
        text: body.replace(/\[[^\]]*\]\s*/g, '').trim().slice(0, 400),
      };
      out.push(cur);
    } else if (cur && /^\s+-\s*(scenario|fix):/i.test(l)) cur.text += `\n  ${l.trim().slice(0, 300)}`;
  }
  return out;
}

/** Keep findings that point at a changed line (±3); the rest are dropped as outside the diff. */
export function keepInDiff(findings, ranges) {
  const kept = [], dropped = [];
  for (const f of findings) {
    const r = f.file && Object.entries(ranges).find(([file]) => file === f.file || file.endsWith(`/${f.file}`))?.[1];
    if (r && f.line && r.some(([a, b]) => f.line >= a - 3 && f.line <= b + 3)) kept.push(f); else dropped.push(f);
  }
  return { kept, dropped };
}

/**
 * Review the work in `work` (vs `base`) with a provider of another family. deps: { cfg, resolveChain, runProvider,
 * loadPrompt, timeoutMs, quotaRe, runDir }. → summary.review object, or null when no reviewer is available.
 */
export async function independentReview({ work, base, worker, workerModel, section, reasons, deps }) {
  const { cfg, resolveChain, runProvider, loadPrompt, timeoutMs, quotaRe, runDir } = deps;
  const { wf, candidates: known, unknownFamily, bad } = reviewCandidates(cfg, resolveChain, worker, workerModel);
  // up to 3 tries: a dead route fails in a second, and two of them shouldn't leave risky work unreviewed. An unhealthy
  // reviewer of a known family goes after a healthy one of unknown family: a hang costs minutes, the warning says the rest
  const all = [...known, ...unknownFamily];
  const candidates = [...all.filter((c) => !bad.has(c.name)), ...all.filter((c) => bad.has(c.name))].slice(0, 3);
  if (!candidates.length) return { skipped: `no ready reviewer from another model family than ${wf}`, reasons };
  const review = reviewPrompt({ work, base, worker, wf, section, cfg, loadPrompt, makeDiff: deps.compactDiff });
  if (!review) return null;
  const { prompt, system } = review;
  const usage = { tokens: {}, cost: 0, costKnown: false };
  // B2: a free reviewer's one-off 503 or timeout left risky work unreviewed, so the first one that failed that way gets one more try
  const tries = [...candidates];
  let retried = false;
  for (const c of tries) {
    const res = await runProvider(c.name, c.p, { mode: 'read', prompt, system, cwd: work, runDir, quotaRe, timeoutMs });
    if (!res.ok && !retried && /^(server 5|timeout|network)/.test(res.reason || '')) { tries.push(c); retried = true; }
    addUsage(usage, res, c.p);
    logReview(c, res, deps.project);
    fs.writeFileSync(path.join(runDir, `review-${c.name}.log`), redactLoaded(res.log || ''));
    if (!res.ok) continue;
    fs.writeFileSync(path.join(runDir, 'review.md'), res.text);
    const parsed = parseReviewAnswer(res.text, (deps.changedRanges || changedRanges)(work, base));
    const family = modelFamily(c.name, c.p);
    return { reviewer: c.name, family, workerFamily: wf, reasons, ...(family.startsWith('unknown:') ? { warning: `${c.name}'s model family is unknown, so it may share ${wf}'s blind spots` } : {}), ...parsed, ...usageFields(usage), report: path.join(runDir, 'review.md') };
  }
  return { skipped: 'every reviewer failed', reasons, ...usageFields(usage) };
}

/** Run settings.reviewSwarm (2–5, default 3) reviewers from distinct families in parallel; a finding counts when two agree. */
export async function swarmReview({ work, base, worker, workerModel, section, reasons, deps }) {
  const { cfg, resolveChain, runProvider, loadPrompt, timeoutMs, quotaRe, runDir } = deps;
  const { wf, candidates } = reviewCandidates(cfg, resolveChain, worker, workerModel);
  const size = Math.min(5, Math.max(2, Number(cfg.settings?.reviewSwarm) || 3));
  const distinct = [];
  for (const c of candidates) {
    const family = modelFamily(c.name, c.p);
    if (!distinct.some((x) => x.family === family)) distinct.push({ ...c, family });
    if (distinct.length === size) break;
  }
  if (distinct.length < 2) return independentReview({ work, base, worker, workerModel, section, reasons, deps });
  const review = reviewPrompt({ work, base, worker, wf, section, cfg, loadPrompt, makeDiff: deps.compactDiff });
  if (!review) return null;
  const ranges = (deps.changedRanges || changedRanges)(work, base);
  const usage = { tokens: {}, cost: 0, costKnown: false };
  const results = await Promise.all(distinct.map(async (c) => {
    try {
      const res = await runProvider(c.name, c.p, { mode: 'read', ...review, cwd: work, runDir, quotaRe, timeoutMs });
      addUsage(usage, res, c.p);
      logReview(c, res, deps.project);
      fs.writeFileSync(path.join(runDir, `review-${c.name}.log`), redactLoaded(res.log || ''));
      if (!res.ok) return null;
      fs.writeFileSync(path.join(runDir, `review-${c.name}.md`), res.text);
      return { name: c.name, family: c.family, ...parseReviewAnswer(res.text, ranges) };
    } catch (e) {
      fs.writeFileSync(path.join(runDir, `review-${c.name}.log`), redactLoaded(String(e?.message || e)));
      return null;
    }
  }));
  const successful = results.filter(Boolean);
  if (!successful.length) return { skipped: 'every reviewer failed', reasons, ...usageFields(usage) };
  if (successful.length === 1) {
    // one answer can't agree with anything: report it as the ordinary single review it is
    const [r] = successful;
    const one = path.join(runDir, 'review.md');
    fs.copyFileSync(path.join(runDir, `review-${r.name}.md`), one);
    return { reviewer: r.name, family: r.family, workerFamily: wf, reasons, verdict: r.verdict, findings: r.findings, dropped: r.dropped, ...usageFields(usage), report: one };
  }
  const { agreed, single } = agreeFindings(successful);
  const verdict = swarmVerdict(successful, agreed);
  const report = path.join(runDir, 'review-swarm.md');
  const line = (f) => `- \`${f.file}:${f.line}\` [${f.severity}] ${f.text.split('\n')[0]} (${f.by.join(', ')})`;
  fs.writeFileSync(report, [`# Review swarm: ${verdict}`, '', `## Agreed findings (${agreed.length}): two or more reviewers`, ...(agreed.length ? agreed.map(line) : ['(none)']), '',
    `## Raised by one reviewer only (${single.length}): advisory`, ...(single.length ? single.map(line) : ['(none)']), '',
    '## Reviewers', ...successful.map((r) => `- ${r.name} (${r.family}): ${r.verdict || 'no verdict'}, full answer in review-${r.name}.md`)].join('\n') + '\n');
  return { swarm: true, reviewers: successful.map(({ name, family }) => ({ name, family })), workerFamily: wf, reasons, verdict,
    findings: agreed, single, dropped: successful.reduce((n, r) => n + r.dropped, 0), ...usageFields(usage), report };
}
