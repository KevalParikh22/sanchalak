// Claude Code's session logs are the source of truth for the controller's own token usage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { priceClaude } from './prices.js';

export function claudeProjectDir(root, claudeDir = path.join(os.homedir(), '.claude')) {
  const project = path.resolve(root).replace(/[^a-z\d]/gi, '-');
  return path.join(claudeDir, 'projects', project);
}

export function controllerUsage(root, { since, until, claudeDir = path.join(os.homedir(), '.claude') } = {}) {
  const totals = { turns: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0, unpriced: 0, byModel: {} };
  const sinceMs = since == null ? -Infinity : (typeof since === 'number' ? since : Date.parse(since));
  const untilMs = until == null ? Infinity : (typeof until === 'number' ? until : Date.parse(until));
  const seen = new Set();
  let files = [];
  try { files = fs.readdirSync(claudeProjectDir(root, claudeDir)).filter((f) => f.endsWith('.jsonl')); } catch { return totals; }
  for (const file of files) {
    let lines;
    try { lines = fs.readFileSync(path.join(claudeProjectDir(root, claudeDir), file), 'utf8').split('\n'); } catch { continue; }
    for (const line of lines) {
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (entry.type !== 'assistant' || !entry.message?.usage || !entry.message?.id) continue;
      const at = Date.parse(entry.timestamp);
      if (!Number.isFinite(at) || at < sinceMs || at > untilMs || seen.has(entry.message.id)) continue;
      seen.add(entry.message.id);
      const usage = entry.message.usage;
      const input = Number(usage.input_tokens) || 0, output = Number(usage.output_tokens) || 0;
      const cacheRead = Number(usage.cache_read_input_tokens) || 0, cacheWrite = Number(usage.cache_creation_input_tokens) || 0;
      const model = entry.message.model || 'unknown';
      totals.turns++;
      totals.tokens.input += input; totals.tokens.output += output;
      totals.tokens.cacheRead += cacheRead; totals.tokens.cacheWrite += cacheWrite;
      const price = priceClaude(model);
      const row = totals.byModel[model] ||= { turns: 0, cost: 0 };
      row.turns++;
      if (!price) totals.unpriced++;
      else {
        const cost = ((input * price.input) + (output * price.output) + (cacheRead * price.cacheRead) + (cacheWrite * price.cacheWrite)) / 1e6;
        totals.cost += cost; row.cost += cost;
      }
    }
  }
  return totals;
}
