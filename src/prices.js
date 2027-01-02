export const CLAUDE_PRICES = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.20 },
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 1.00 },
  'claude-fable-5': { input: 10, output: 50, cacheRead: 1.00 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.20 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.50 },
  'claude-opus-4': { input: 5, output: 25, cacheRead: 0.50 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.10 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.20 },
  'claude-sonnet-4': { input: 3, output: 15, cacheRead: 0.30 },
  'claude-haiku-5-5': { input: 0.10, output: 0.50, cacheRead: 0.01 },
  'claude-haiku-4': { input: 1, output: 5, cacheRead: 0.10 },
};

const DEFAULT_WORKER_PRICES = {
  'codex-cli': { input: 1.25, output: 10, cacheRead: 0.125 },
  'antigravity-cli': { input: 1.25, output: 10, cacheRead: 0.125 },
};

export function claudePrice(model) {
  if (typeof model !== 'string') return null;
  const prefix = Object.keys(CLAUDE_PRICES)
    .filter((key) => model.startsWith(key))
    .sort((a, b) => b.length - a.length)[0];
  if (!prefix || model === '<synthetic>') return null;
  const { input, output, cacheRead } = CLAUDE_PRICES[prefix];
  return { input, output, cacheRead, cacheWrite: input * 1.25 };
}

export function priceClaude(model, tokens) {
  const price = claudePrice(model);
  if (!price || !tokens) return null;
  return ((tokens.input || 0) * price.input
    + (tokens.output || 0) * price.output
    + (tokens.cacheRead || 0) * price.cacheRead
    + (tokens.cacheWrite || 0) * price.cacheWrite) / 1e6;
}

export function workerListPrice(provider, settings = {}) {
  const configured = settings?.listPrices?.[provider];
  const defaults = DEFAULT_WORKER_PRICES[provider];
  if (!configured && !defaults) return null;
  const price = { ...defaults, ...configured };
  if (typeof price.input !== 'number' || typeof price.output !== 'number') return null;
  return price;
}
