// Rate-limit cooldowns (shared across projects) and per-provider parallel slots (moved out of core.js unchanged, V12).
import path from 'node:path';
import fs from 'node:fs';
import { GLOBAL_DIR, readJSON, writeJSON } from './util.js';

// ---------------- cooldowns (shared across projects) ----------------
const STATE = () => path.join(GLOBAL_DIR, 'state.json');

export function getCooldowns() {
  const s = readJSON(STATE(), {});
  const now = Date.now(), out = {};
  for (const [n, c] of Object.entries(s.cooldowns || {})) if (c.until > now) out[n] = c;
  return out;
}
export function setCooldown(name, minutes, reason) {
  const s = readJSON(STATE(), {});
  s.cooldowns = { ...getCooldowns(), [name]: { until: Date.now() + minutes * 60_000, reason } };
  writeJSON(STATE(), s);
}
export function clearCooldowns(name) {
  const s = readJSON(STATE(), {});
  if (name) delete (s.cooldowns ||= {})[name]; else s.cooldowns = {};
  writeJSON(STATE(), s);
}

export const modelKey = (name, model) => `${name}@${model || '(default)'}`;

// V8: a provider with maxParallel (agy: 1) runs that many calls at once across every sanchalak process on this machine
// (a slot file per call under the global folder); the rest wait their turn
const slots = new Map();
const STALE_SLOT_MS = 6 * 60 * 60 * 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function staleSlot(file) {
  try {
    const stat = fs.statSync(file);
    if (Date.now() - stat.mtimeMs > STALE_SLOT_MS) return true;
    const [pidText] = fs.readFileSync(file, 'utf8').trim().split(/\s+/);
    const pid = Number(pidText);
    if (!Number.isSafeInteger(pid) || pid <= 0) return true;
    try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
  } catch (e) { return e.code === 'ENOENT'; }
}

async function takeFileSlot(name, limit, onWait) {
  const safeName = String(name).replace(/[^a-zA-Z0-9._-]/g, '');
  const dir = path.join(GLOBAL_DIR, 'slots', safeName);
  fs.mkdirSync(dir, { recursive: true });
  let waiting = false;
  while (true) {
    for (let i = 0; i < limit; i++) {
      const file = path.join(dir, `slot-${i}`);
      try {
        fs.writeFileSync(file, `${process.pid} ${Date.now()}`, { flag: 'wx' });
        return file;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        if (staleSlot(file)) {
          try { fs.unlinkSync(file); } catch (removeError) { if (removeError.code !== 'ENOENT') throw removeError; }
          i--; // take the freed slot now rather than after the next wait
        }
      }
    }
    if (!waiting) { onWait?.(); waiting = true; }
    await sleep(1000);
  }
}

export async function withSlot(name, limit, fn, onWait) {
  if (!(limit > 0)) return fn();
  const s = slots.get(name) || { busy: 0, queue: [] };
  slots.set(name, s);
  let notified = false;
  if (s.busy >= limit) { onWait?.(); notified = true; await new Promise((resolve) => s.queue.push(resolve)); } else s.busy++;
  let file;
  try {
    file = await takeFileSlot(name, limit, () => { if (!notified) { onWait?.(); notified = true; } });
    return await fn();
  } finally {
    if (file) { try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
    const nextUp = s.queue.shift(); if (nextUp) nextUp(); else s.busy--;
  }
}
