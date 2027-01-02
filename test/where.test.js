import { test } from 'node:test';
import assert from 'node:assert/strict';
import { where, formatWhere } from '../src/where.js';
import { makeRepo } from './helpers.js';

test('ranks definitions and splits camel case query terms, with importing tests', () => {
  const { dir } = makeRepo({ files: {
    'src/price.js': 'export function formatPrice(value) {\n  return `$${value}`;\n}\n',
    'test/price.test.js': "import { formatPrice } from '../src/price.js';\n"
  } });
  const exact = where(dir, 'formatPrice')[0];
  assert.deepEqual([exact.file, exact.start, exact.end, exact.tests], ['src/price.js', 1, 3, ['test/price.test.js']]);
  assert.equal(where(dir, 'format price')[0].name, 'formatPrice');
});

test('body content hits are credited to their enclosing definition', () => {
  const { dir } = makeRepo({ files: { 'src/a.js': 'export function calculate() {\n  return rareNeedle;\n}\n' } });
  const result = where(dir, 'rareNeedle')[0];
  assert.deepEqual([result.name, result.start, result.end], ['calculate', 1, 3]);
});

test('over budget results retain locations and omit snippets', () => {
  const { dir } = makeRepo({ files: {
    'src/a.js': 'export function alpha() {\n  return 1;\n}\nexport function beta() {\n  return 2;\n}\n'
  } });
  const results = where(dir, 'alpha beta', { budget: 1 });
  assert.ok(results.length);
  assert.ok(results.every((r) => r.file && r.start && r.end && r.snippet === ''));
});

test('formats empty result with the query hint', () => {
  assert.equal(formatWhere([], 'zzz'), 'Nothing found for "zzz". Try a function or file name.');
});

test('ranking: words run together, more words matched, one credit per word, plurals, question words', () => {
  const body = Array.from({ length: 40 }, () => '  run(); run(); verify();').join('\n');
  const { dir } = makeRepo({ files: {
    'src/prices.js': 'export const CATALOG = {\n  claude: 1, price: 2, claudes: 3,\n};\nexport function claudePrice(m) {\n  return m;\n}\n',
    'src/verify.js': 'export function run() {\n  return 1;\n}\nexport function runVerify(cmd) {\n  return cmd;\n}\n',
    'src/big.js': `export function big() {\n${body}\n}\n`,
    'src/lessons.js': 'export function promoteLesson(id) {\n  return id;\n}\n',
  } });
  assert.equal(where(dir, 'claude price')[0].name, 'claudePrice');
  assert.equal(where(dir, 'where is the verify command run')[0].name, 'runVerify');
  assert.equal(where(dir, 'lessons promote')[0].name, 'promoteLesson');
  assert.deepEqual(where(dir, 'where is the'), []);
});
