#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function isTest(file) {
  return /(^|\/)(test|tests|__tests__|spec)\//.test(file) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);
}

function isSource(file) {
  return /\.(?:js|ts|mjs|cjs)$/.test(file) && !/(^|\/)(docs?|bench(?:marks?)?|examples?|config|configs)\//i.test(file) && !isTest(file);
}

export function classify(pr, files) {
  const tests = files.filter((f) => isTest(f.filename)).map((f) => f.filename);
  const srcFiles = files.filter((f) => isSource(f.filename));
  const src = srcFiles.map((f) => f.filename);
  const srcLines = srcFiles.reduce((sum, f) => sum + (Number(f.additions) || 0) + (Number(f.deletions) || 0), 0);
  let reason = null;
  if (!src.length) reason = 'docs or config only';
  else if (!tests.length) reason = 'no tests';
  else if (src.length > 4) reason = 'too many files';
  else if (srcLines < 10) reason = 'too small';
  else if (srcLines > 200) reason = 'too big';
  return { keep: reason === null, reason, src, tests, srcLines };
}

function gh(args) {
  try { return execFileSync('gh', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 << 20 }); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('GitHub CLI (gh) is required; install gh and authenticate first.');
    throw new Error(`gh ${args.join(' ')} failed: ${String(error.stderr || error.message).trim()}`);
  }
}

function option(args, name, fallback) {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
}

function main() {
  const [repo, ...args] = process.argv.slice(2);
  if (!repo || repo.startsWith('-')) throw new Error('usage: node bench/oss/select.mjs <owner/repo> [--since YYYY-MM-DD] [--limit 60]');
  const since = option(args, '--since', '2026-07-01');
  const limit = Number(option(args, '--limit', '60'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !Number.isInteger(limit) || limit < 1) throw new Error('invalid --since or --limit');
  const pulls = JSON.parse(gh(['api', `repos/${repo}/pulls?state=closed&per_page=100`]));
  const merged = pulls.filter((pr) => pr.merged_at && pr.merged_at.slice(0, 10) >= since).slice(0, limit);
  const kept = [], rejected = [];
  for (const pr of merged) {
    const files = JSON.parse(gh(['api', `repos/${repo}/pulls/${pr.number}/files?per_page=100`]));
    const result = classify(pr, files);
    let base = pr.base.sha;
    try {
      const commit = JSON.parse(gh(['api', `repos/${repo}/git/commits/${pr.merge_commit_sha}`]));
      base = commit.parents?.[0]?.sha || base;
    } catch { /* the PR base SHA remains a usable fallback */ }
    const linkedIssues = [...new Set([...String(pr.body || '').matchAll(/\b(?:Fixes|Closes)\s+#(\d+)\b/gi)].map((m) => Number(m[1])))];
    const entry = { number: pr.number, title: pr.title, url: pr.html_url, merge: pr.merge_commit_sha, base, src: result.src, tests: result.tests, srcLines: result.srcLines, issues: linkedIssues };
    if (result.keep) kept.push(entry);
    else rejected.push({ ...entry, reason: result.reason });
  }
  const out = path.join(ROOT, 'bench', 'local', 'oss', `candidates-${repo.replace('/', '__')}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify({ repo, since, kept, rejected }, null, 2)}\n`);
  console.log(`Saved ${kept.length} candidates and ${rejected.length} rejected PRs to ${path.relative(ROOT, out)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
