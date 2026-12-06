import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { uiScript } from './helpers.js';

// The Overview page's markup and styles (D3 replaces these checks with the redesigned page's)
test('Overview activity and reference cards use full-width rows with compact fixed tables', () => {
  const js = uiScript();
  const css = fs.readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');
  const overview = js.slice(js.indexOf('  overview() {'), js.indexOf('  batches() {'));
  assert.match(overview, /class="activity-row \$\{live\.length \? '' : 'single'\}"/);
  assert.match(overview, /class="reference-row"/);
  assert.match(overview, /class="overview-table"/);
  assert.match(css, /\.activity-row\s*\{[^}]*grid-template-columns:\s*1fr/);
  assert.match(css, /\.reference-row\s*\{[^}]*align-items:\s*start/);
  assert.match(css, /\.overview-table\s*\{[^}]*table-layout:\s*fixed/);
  assert.match(css, /\.overview-table col\.task\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table col\.result\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table col\.worker\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table col\.time\s*\{\s*width:\s*\d+%/);
  assert.match(css, /\.overview-table th\.time,\s*\.overview-table td\.time\s*\{\s*text-align:\s*right/);
  assert.match(css, /\.overview-table th,\s*\.overview-table td\s*\{[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /@media \(max-width: 960px\)\s*\{[^}]*\.activity-row,\s*\.reference-row\s*\{\s*grid-template-columns:\s*1fr/);
});
