import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../bench/oss/select.mjs';

const file = (filename, additions = 0, deletions = 0) => ({ filename, additions, deletions });
const tests = [file('test/a.test.js')];

test('keeps a small source change with a test', () => {
  assert.deepEqual(classify({}, [file('src/a.js', 7, 3), ...tests]), {
    keep: true, reason: null, src: ['src/a.js'], tests: ['test/a.test.js'], srcLines: 10,
  });
});

test('rejects changes without tests', () => {
  assert.equal(classify({}, [file('src/a.js', 10)]).reason, 'no tests');
});

test('rejects source changes over 200 lines', () => {
  assert.equal(classify({}, [file('src/a.js', 201), ...tests]).reason, 'too big');
});

test('rejects source changes under 10 lines, including zero', () => {
  assert.equal(classify({}, [file('src/a.js', 9), ...tests]).reason, 'too small');
  assert.equal(classify({}, [file('src/a.js', 0), ...tests]).reason, 'too small');
});

test('rejects more than four source files', () => {
  const files = Array.from({ length: 5 }, (_, i) => file(`src/${i}.ts`, 2));
  assert.equal(classify({}, [...files, ...tests]).reason, 'too many files');
});

test('rejects documentation and config only changes', () => {
  const result = classify({}, [file('docs/guide.md', 20), file('config/build.js', 20), ...tests]);
  assert.deepEqual(result, { keep: false, reason: 'docs or config only', src: [], tests: ['test/a.test.js'], srcLines: 0 });
});

test('recognizes test directories and test/spec extensions, excluding them from source', () => {
  const result = classify({}, [file('src/a.ts', 10), file('__tests__/a.js', 1), file('src/a.spec.mjs', 2)]);
  assert.deepEqual(result, { keep: true, reason: null, src: ['src/a.ts'], tests: ['__tests__/a.js', 'src/a.spec.mjs'], srcLines: 10 });
});

test('counts additions and deletions across only source files', () => {
  const result = classify({}, [file('src/a.cjs', 6, 4), file('README.md', 500), file('tests/a.ts', 100)]);
  assert.equal(result.srcLines, 10);
  assert.equal(result.keep, true);
});
