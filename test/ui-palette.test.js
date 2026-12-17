import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { uiScript } from './helpers.js';

test('palette builds Runs, Actions and Pages sections with the requested actions and matching runs', () => {
  const source = uiScript();
  assert.match(source, /section: 'Runs'/);
  assert.match(source, /section: 'Actions'/);
  assert.match(source, /section: 'Pages'/);
  assert.match(source, /\['Run a task'/);
  assert.match(source, /\['New batch'/);
  assert.match(source, /\['Add provider'/);
  assert.match(source, /Check failed runs again/);
  assert.match(source, /Switch light \/ dark theme/);
  assert.match(source, /Show notifications/);
  assert.match(source, /Open the user guide/);
  assert.match(source, /\.slice\(0, 5\)/);
  assert.match(source, /String\(r\.task \|\| ''\)\.slice\(0, 60\)/);
  assert.match(source, /aria-activedescendant/);
  assert.match(source, /ArrowDown/);
  assert.match(source, /palRun\(palSel\)/);
});

test('G shortcut map has exactly the nine page letters; only Ctrl/Meta K is bound globally', () => {
  const source = uiScript();
  assert.match(source, /const PAGE_KEYS = \{ overview: 'o', runs: 'r', batches: 'b', playground: 'y', providers: 'p', routing: 't', skills: 'k', lessons: 'l', settings: 's' \}/);
  assert.match(source, /if \(\(e\.ctrlKey \|\| e\.metaKey\) && e\.key\.toLowerCase\(\) === 'k'\)/);
  assert.doesNotMatch(source, /e\.(?:ctrlKey|metaKey) &&[^\n]*===\s*'[a-jl-z]'/);
  assert.match(source, /setTimeout\(\(\) => \{ gTimer = null; \}, 1000\)/);
});

test('drawer host and drawer lifecycle provide Escape, Tab trapping and focus restoration', () => {
  const source = uiScript();
  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="drawer-host"/);
  assert.match(source, /function openDrawer\(html, \{ onClose \} = \{\}\)/);
  assert.match(source, /function closeDrawer\(\)/);
  assert.match(source, /e\.key === 'Escape'[\s\S]*?closeDrawer\(\)/);
  assert.match(source, /e\.key === 'Tab'[\s\S]*?els\.at\(-1\)\.focus\(\)/);
  assert.match(source, /focus\?\.focus\(\)/);
  assert.match(source, /done\?\.\(\)/);
});


test('G then a letter looks the page up by its letter (PAGE_KEYS maps page → letter)', () => {
  const js = uiScript();
  assert.doesNotMatch(js, /PAGE_KEYS\[key\]/, 'PAGE_KEYS is keyed by page, not by letter');
  assert.match(js, /Object\.keys\(PAGE_KEYS\)\.find\(\(k\) => PAGE_KEYS\[k\] === key\)/);
});
