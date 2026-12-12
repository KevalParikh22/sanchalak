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
    let lines;
    try { lines = fs.readFileSync(path.join(dir, file), 'utf8').split('\n'); } catch { continue; }
    for (const line of lines) {
      if (!line.trim()) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (!entry || typeof entry !== 'object' || entry.type !== 'assistant') continue;
      const msg = entry.message;
      if (!msg || typeof msg !== 'object' || !msg.usage || typeof msg.usage !== 'object') continue;

      const at = entry.timestamp == null ? NaN : Date.parse(entry.timestamp);
      if (hasWindow && (!Number.isFinite(at) || at < sinceMs || at > untilMs)) continue;
      if (!hasWindow && entry.timestamp != null && !Number.isFinite(at)) continue;

      if (msg.id != null) {
        if (seen.has(msg.id)) continue;
        seen.add(msg.id);
      }

      const usage = msg.usage;
      const input = tokenCount(usage.input_tokens);
      const output = tokenCount(usage.output_tokens);
      const cacheRead = tokenCount(usage.cache_read_input_tokens);
      const cacheWrite = tokenCount(usage.cache_creation_input_tokens);
      const model = msg.model || 'unknown';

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
