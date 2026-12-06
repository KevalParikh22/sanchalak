import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const components = fs.readFileSync(new URL('../src/ui/components.js', import.meta.url), 'utf8');
const icons = fs.readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/ui/components.css', import.meta.url), 'utf8');
const context = vm.createContext({});
vm.runInContext(`${icons}\n${components}`, context);
const call = (name, ...args) => vm.runInContext(`${name}(...${JSON.stringify(args)})`, context);

test('status pills whitelist statuses and escape labels', () => {
  assert.match(call('dsStatus', 'bogus', '<b>'), /ds-neutral/);
  assert.match(call('dsStatus', 'bogus', '<b>'), /&lt;b&gt;/);
  assert.match(call('dsStatus', 'running'), /ds-running/);
  assert.match(call('dsStatus', 'running'), /ds-pulse/);
});

test('sparklines handle values and empty input', () => {
  const svg = call('dsSpark', [1, 3, 2]);
  assert.match(svg, /<svg/);
  assert.match(svg, /<polyline[^>]*points="[^"]+"/);
  assert.equal((svg.match(/\d+(?:\.\d+)?,\d+(?:\.\d+)?/g) || []).length, 3);
  assert.equal(call('dsSpark', []), '');
  assert.equal(call('dsSpark', [1]), '');
});

test('progress clamps values and handles a zero maximum', () => {
  assert.match(call('dsProgress', 150, 100), /width:100%/);
  const zero = call('dsProgress', 5, 0);
  assert.match(zero, /width:0%/);
  assert.doesNotMatch(zero, /NaN/);
});

test('segmented bars omit zero parts', () => {
  const html = call('dsSegBar', [{ status: 'ok', n: 0, label: 'none' }, { status: 'bad', n: 2, label: 'failed' }]);
  assert.equal((html.match(/class="ds-seg ds-/g) || []).length, 1);
  assert.match(html, /title="2 failed"/);
});

test('empty action attributes allow data attributes only', () => {
  const html = call('dsEmpty', { title: 'Empty', text: 'Nothing here', action: { label: 'Open', attrs: { 'data-goto': 'runs', onclick: 'x' } } });
  assert.match(html, /data-goto="runs"/);
  assert.doesNotMatch(html, /onclick/);
});

test('drawer refuses invalid IDs', () => {
  assert.equal(call('dsDrawer', { id: 'bad id"', title: 'Drawer' }), '');
});

test('chip escapes its label and remove value', () => {
  const html = call('dsChip', 'a"b', { remove: 'a"b' });
  assert.match(html, /a&quot;b/);
  assert.match(html, /data-chip-remove="a&quot;b"/);
});

test('all ds classes referenced by components have CSS rules', () => {
  const used = new Set([...components.matchAll(/ds-[a-z-]+/g)].map((m) => m[0]).filter((name) => name !== 'ds-align-'));
  const defined = new Set([...css.matchAll(/\.((?:ds-)[a-z-]+)/g)].map((m) => m[1]));
  for (const name of used) assert.ok(defined.has(name), `missing CSS selector for ${name}`);
});
