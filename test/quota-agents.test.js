import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolateHome } from './helpers.js';

isolateHome(); // load app code only with a throwaway settings folder
const { agentUsage } = await import('../src/quota.js');

const now = Date.parse('2026-12-02T12:00:00Z');
const H = 3600e3, D = 86400e3;
const entry = (provider, ago, extra = {}) => ({ provider, ts: new Date(now - ago).toISOString(), ...extra });
const cfg = (...providers) => ({ providers: Object.fromEntries(providers) });

test('agent usage counts runs in the 5-hour and weekly windows and rounds weekly minutes', () => {
  const usage = [
    entry('codex', 1 * H, { seconds: 90 }),   // both windows
    entry('codex', 4 * H, { seconds: 30 }),   // both windows
    entry('codex', 6 * H, { seconds: 30 }),   // week only
    entry('codex', 6 * D, { seconds: 0 }),    // week only
    entry('codex', 8 * D, { seconds: 600 }),  // outside both windows
    entry('codex', -1 * H, { seconds: 600 }), // in the future: not a run yet
  ];
  const u = agentUsage(cfg(['codex', { enabled: true, type: 'cli' }]), { now, usage }).codex;
  assert.equal(u.runs5h, 2);
  assert.equal(u.runsWeek, 4);
  assert.equal(u.minutesWeek, 3); // (90 + 30 + 30) / 60 = 2.5, rounded
  assert.equal(u.lastLimited, null);
});

test('a disabled agent and an API provider are left out', () => {
  const usage = [entry('off', H), entry('api', H)];
  const agents = agentUsage(cfg(
    ['codex', { enabled: true, type: 'cli' }],
    ['off', { enabled: false, type: 'cli' }],
    ['api', { enabled: true, type: 'openai' }],
  ), { now, usage });
  assert.deepEqual(Object.keys(agents), ['codex']);
  assert.deepEqual(agents.codex, { runs5h: 0, runsWeek: 0, minutesWeek: 0, lastLimited: null });
});

test('kind: saving entries are ignored', () => {
  const usage = [
    entry('codex', 1 * H, { seconds: 60 }),
    entry('codex', 2 * H, { kind: 'saving', seconds: 3600, tokens: 4000 }),
  ];
  const u = agentUsage(cfg(['codex', { enabled: true, type: 'cli' }]), { now, usage }).codex;
  assert.equal(u.runs5h, 1);
  assert.equal(u.runsWeek, 1);
  assert.equal(u.minutesWeek, 1);
});

test('lastLimited picks the newest limit hit and only keeps a reset still in the future', () => {
  const c = cfg(['codex', { enabled: true, type: 'cli' }]);
  const usage = [
    entry('codex', 2 * D, { rateLimit: { requestsLeft: 0, resetsInMs: 30 * 60e3 } }), // older rateLimit
    entry('codex', 3 * H, { ok: false, reason: 'rate limit 429' }),                  // older failure reason
    entry('codex', 1 * H, { rateLimit: { requestsLeft: 0, resetsInMs: 2 * H } }),     // newest: resets in 1h
    entry('codex', 30 * 60e3, { kind: 'saving' }),                                    // ignored
  ];
  assert.deepEqual(agentUsage(c, { now, usage }).codex.lastLimited, { at: new Date(now - H).toISOString(), resetsInMs: H });

  // a failure reason mentioning quota counts too
  const reason = [entry('codex', 4 * H, { ok: false, reason: 'quota exceeded' })];
  assert.deepEqual(agentUsage(c, { now, usage: reason }).codex.lastLimited, { at: new Date(now - 4 * H).toISOString() });

  // the entry named a reset that has already passed: show the hit, not a stale countdown
  const stale = [entry('codex', 2 * H, { rateLimit: { requestsLeft: 0, resetsInMs: 60e3 } })];
  assert.deepEqual(agentUsage(c, { now, usage: stale }).codex.lastLimited, { at: new Date(now - 2 * H).toISOString() });
});
