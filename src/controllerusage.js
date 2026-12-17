// Claude Code's session logs are the source of truth for the controller's own token usage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { claudePrice } from './prices.js';

const defaultClaudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

function toMs(value, fallback) {
  if (value == null) return fallback;
  if (value instanceof Date) return value.getTime();
  return typeof value === 'number' ? value : Date.parse(value);
}

function tokenCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function claudeProjectDir(root, claudeDir = defaultClaudeDir()) {
  const project = path.resolve(root || '.').replace(/[^a-z\d]/gi, '-');
  return path.join(claudeDir, 'projects', project);
}

// parsed turns per log file, kept while its size and mtime are unchanged: the Runs page asks on every load, and a long
// session's log is tens of MB
const parsed = new Map();
function turnsIn(abs, st) {
  const hit = parsed.get(abs);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.turns;
  let lines;
  try { lines = fs.readFileSync(abs, 'utf8').split('\n'); } catch { return []; }
  const turns = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!entry || typeof entry !== 'object' || entry.type !== 'assistant') continue;
    const msg = entry.message;
    if (!msg || typeof msg !== 'object' || !msg.usage || typeof msg.usage !== 'object') continue;
    const at = entry.timestamp == null ? NaN : Date.parse(entry.timestamp);
    const u = msg.usage;
    turns.push({ id: msg.id, at, badTime: entry.timestamp != null && !Number.isFinite(at), model: msg.model || 'unknown',
      input: tokenCount(u.input_tokens), output: tokenCount(u.output_tokens), cacheRead: tokenCount(u.cache_read_input_tokens), cacheWrite: tokenCount(u.cache_creation_input_tokens) });
  }
  parsed.set(abs, { size: st.size, mtimeMs: st.mtimeMs, turns });
  return turns;
}

export function controllerUsage(root, { since, until, claudeDir = defaultClaudeDir(), priceOf = claudePrice } = {}) {
  const totals = { turns: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0, unpriced: 0, byModel: {} };
  const sinceMs = toMs(since, -Infinity);
  const untilMs = toMs(until, Infinity);
  if (Number.isNaN(sinceMs) || Number.isNaN(untilMs) || sinceMs > untilMs) return totals;
  const hasWindow = since != null || until != null;

  const dir = claudeProjectDir(root, claudeDir);
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { return totals; }
  // subagents Claude started are Claude spend too: <session>/subagents/*.jsonl
  for (const sub of fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    try { files.push(...fs.readdirSync(path.join(dir, sub.name, 'subagents')).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(sub.name, 'subagents', f))); } catch { /* no subagents */ }
  }

  const seen = new Set();
  for (const file of files) {
    const abs = path.join(dir, file);
    let st;
    try { st = fs.statSync(abs); } catch { continue; }
    // Claude only appends: a log last written before the window holds nothing in it
    if (hasWindow && st.mtimeMs < sinceMs) continue;
    for (const t of turnsIn(abs, st)) {
      if (hasWindow && (!Number.isFinite(t.at) || t.at < sinceMs || t.at > untilMs)) continue;
      if (!hasWindow && t.badTime) continue;
      if (t.id != null) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
      }

      const { input, output, cacheRead, cacheWrite, model } = t;

      totals.turns++;
      totals.tokens.input += input;
      totals.tokens.output += output;
      totals.tokens.cacheRead += cacheRead;
      totals.tokens.cacheWrite += cacheWrite;

      const price = priceOf(model);
      const row = totals.byModel[model] ||= { turns: 0, cost: 0 };
      row.turns++;
      if (!price) {
        totals.unpriced++;
      } else {
        const inputPrice = Number(price.input) || 0;
        const outputPrice = Number(price.output) || 0;
        const cacheReadPrice = Number(price.cacheRead) || 0;
        const cacheWritePrice = price.cacheWrite != null ? (Number(price.cacheWrite) || 0) : inputPrice * 1.25;
        const cost = (input * inputPrice + output * outputPrice + cacheRead * cacheReadPrice + cacheWrite * cacheWritePrice) / 1e6;
        totals.cost += cost;
        row.cost += cost;
      }
    }
  }
  return totals;
}
