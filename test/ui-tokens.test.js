import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');

function block(source, selector) {
  const start = source.indexOf(selector);
  assert.notEqual(start, -1, `missing ${selector}`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  assert.fail(`unclosed ${selector}`);
}

function variables(text) {
  return Object.fromEntries([...text.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
function hex(vars, name) {
  assert.match(vars[name] || '', /^#[\da-f]{6}$/i, `${name} must be a six-digit hex colour`);
  return vars[name].slice(1).match(/../g).map((x) => parseInt(x, 16) / 255);
}
function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}
const light = variables(block(css, ':root {'));
const dark = variables(block(css, ':root[data-theme="dark"]'));

for (const [theme, vars] of [['light', light], ['dark', dark]]) {
  test(`${theme} theme token contrast meets WCAG AA`, () => {
    for (const foreground of ['--text', '--muted']) {
      for (const background of ['--bg', '--panel']) {
        assert.ok(contrast(hex(vars, foreground), hex(vars, background)) >= 4.5, `${theme} ${foreground} on ${background}`);
      }
    }
    for (const foreground of ['--ok', '--bad', '--warn', '--running', '--accent']) {
      assert.ok(contrast(hex(vars, foreground), hex(vars, '--panel')) >= 4.5, `${theme} ${foreground} on --panel (light status colour contrast)`);
    }
    assert.ok(contrast(hex(vars, '--primary-ink'), hex(vars, '--primary')) >= 4.5, `${theme} --primary-ink on --primary`);
  });
}

test('light and dark blocks define the requested scale', () => {
  const expectedLight = {
    '--running': '#4453C9', '--running-soft': '#ECEEFB', '--t-label': '12px', '--t-meta': '13px', '--t-body': '14px',
    '--t-title': '16px', '--t-page': '20px', '--t-stat': '28px', '--dur-fast': '120ms', '--dur-slide': '180ms',
    '--ease-out': 'cubic-bezier(.16, 1, .3, 1)', '--r-drawer': '14px', '--drawer-w': '440px', '--side-w-collapsed': '56px',
  };
  const expectedDark = { ...expectedLight, '--running': '#8F9BFF', '--running-soft': '#1D2140' };
  for (const [name, value] of Object.entries(expectedLight)) assert.equal(light[name], value, `light ${name}`);
  for (const [name, value] of Object.entries(expectedDark)) assert.equal(dark[name], value, `dark ${name}`);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{[^}]*--dur-fast:\s*0ms;[^}]*--dur-slide:\s*0ms;[^}]*--dur:\s*0ms;/);
});

test('dark media-query tokens match explicit dark-theme tokens', () => {
  const mediaStart = css.indexOf('@media (prefers-color-scheme: dark)');
  const media = block(css.slice(mediaStart), ':root:not([data-theme="light"])');
  assert.deepEqual(variables(media), dark);
});

test('stylesheet order is tokens, app, then components', () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"\s*\/?>/g)].map((m) => m[1]);
  const order = ['tokens.css', 'app.css', 'components.css'];
  assert.deepEqual(links.filter((href) => order.includes(href)), order);
});
