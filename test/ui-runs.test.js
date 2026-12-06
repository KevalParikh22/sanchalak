import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8');
const js = read('pages/runs.js'), css = read('pages/runs.css');

test('Runs: a filterable table, and the run opens in a drawer instead of a page', () => {
  for (const name of ['dsTable', 'dsSegmented', 'openDrawer', 'runPill', 'syncRunDrawer']) assert.ok(js.includes(name), name);
  assert.ok(!/function runPage\b/.test(js), 'the old run page is gone');
  for (const id of ['#mw-import', '#mw-copy', '#run-recheck', '#runs-recheck']) assert.ok(js.includes(id.slice(1)), id);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![-\w])/i, 'only tokens, no raw colours');
});

test('Runs: with the drawer open, Role, Cost and Plan hide and Result stays (section 9)', () => {
  const rule = css.match(/\.runs-narrow[^{]*\{\s*display:\s*none/)[0];
  for (const n of [2, 6, 7]) assert.ok(rule.includes(`nth-child(${n})`), `column ${n}`);
  assert.ok(!rule.includes('nth-child(4)'), 'Result (column 4) is never hidden with the drawer open');
});

test('Runs: the state filters pick the right runs', () => {
  const ctx = { esc: (s) => String(s) };
  vm.createContext(ctx);
  vm.runInContext(`${js.slice(js.indexOf('const runsFilter'), js.indexOf('Object.assign(views'))}; this.f = runsFilter; this.list = runsShownList;`, ctx);
  const runs = [{ id: 'a', state: 'done', merged: true, task: 'Alpha' }, { id: 'b', state: 'done', task: 'Beta' }, { id: 'c', state: 'partial' }, { id: 'd', state: 'running' }, { id: 'e', state: 'stopped' }];
  const ids = (state, q = '') => { ctx.f.state = state; ctx.f.q = q; return ctx.list(runs).map((r) => r.id).join(''); };
  assert.equal(ids('all'), 'abcde');
  assert.equal(ids('review'), 'bc');
  assert.equal(ids('running'), 'd');
  assert.equal(ids('done'), 'ab');
  assert.equal(ids('failed'), 'e');
  assert.equal(ids('all', 'beta'), 'b');
});
