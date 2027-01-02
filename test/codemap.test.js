import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileDefs, fileImports, loadMap, testsFor } from '../src/codemap.js';
import { makeRepo } from './helpers.js';

test('definitions include brace and Python ranges and methods', () => {
  assert.deepEqual(fileDefs('export function a() {\n  if (x) {\n    return 1;\n  }\n}\nconst b = 2;\n', 'a.js')[0], { name: 'a', kind: 'function', start: 1, end: 5 });
  assert.equal(fileDefs('function f() {\n const s = "{";\n}\n', 'a.js')[0].end, 3);
  assert.ok(fileDefs('class Class {\n  async work() {\n    return 1;\n  }\n}', 'a.js').some((d) => d.name === 'Class.work' && d.kind === 'method' && d.start === 2 && d.end === 4));
  const py = fileDefs('class C:\n  def m(self):\n    x = 1\n    return x\n\ndef f():\n  return 1\n', 'a.py');
  assert.ok(py.some((d) => d.name === 'f' && d.end === 7));
  assert.ok(py.some((d) => d.name === 'C.m' && d.end === 4));
});

test('relative imports resolve to existing repository files', () => {
  assert.deepEqual(fileImports("import { x } from './util.js';\nimport fs from 'node:fs';", 'src/a.js', (p) => p === 'src/util.js'), ['src/util.js']);
});

test('map incrementally reparses changed files, drops deleted files, and rebuilds corrupt data', () => {
  const { dir } = makeRepo({ files: { 'src/a.js': 'export const a = 1;', 'src/b.js': 'export const b = 2;' } });
  loadMap(dir);
  const mapPath = path.join(dir, '.sanchalak/cache/map.json');
  const before = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'export const a = 22;');
  fs.unlinkSync(path.join(dir, 'src/b.js'));
  const next = loadMap(dir);
  assert.deepEqual(Object.keys(next.files), ['src/a.js']);
  assert.notEqual(next.files['src/a.js'].mtimeMs, before.files['src/a.js'].mtimeMs);
  assert.deepEqual(next.files['src/a.js'].defs.map((d) => d.name), ['a']);
  fs.writeFileSync(mapPath, '{broken');
  assert.doesNotThrow(() => loadMap(dir));
});

test('testsFor returns test files importing the requested file', () => {
  const { dir } = makeRepo({ files: { 'src/util.js': 'export const x = 1;', 'test/util.test.js': "import { x } from '../src/util.js';" } });
  assert.deepEqual(testsFor(loadMap(dir), 'src/util.js'), ['test/util.test.js']);
});

test('a one-line statement ends on its own line, and export lists are not definitions', () => {
  const defs = fileDefs('export const a = 1;\nexport function b() {\n  return 1;\n}\nexport { b as c };\n', 'a.js');
  assert.deepEqual(defs.map((d) => [d.name, d.start, d.end]), [['a', 1, 1], ['b', 2, 4]]);
  // a call spread over lines still ends at its semicolon, and an object literal at its closing brace
  assert.deepEqual(fileDefs('export const x = f(\n  1,\n);\nexport const o = {\n  k: 1,\n};\n', 'a.js').map((d) => d.end), [3, 6]);
});

test('an unchanged file is not parsed again', () => {
  const { dir } = makeRepo({ files: { 'src/a.js': 'export const a = 1;' } });
  loadMap(dir);
  const mapPath = path.join(dir, '.sanchalak/cache/map.json');
  const stored = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  stored.files['src/a.js'].defs = [{ name: 'kept', kind: 'const', start: 1, end: 1 }];
  fs.writeFileSync(mapPath, JSON.stringify(stored));
  assert.deepEqual(loadMap(dir).files['src/a.js'].defs.map((d) => d.name), ['kept']);
});

test("quotes and braces inside comments don't change a range", () => {
  const text = "/**\n * the worker's {reply\n */\nexport function a() {\n  return 1; // it's {\n}\nexport function b() {\n}\n";
  assert.deepEqual(fileDefs(text, 'a.js').map((d) => [d.name, d.start, d.end]), [['a', 4, 6], ['b', 7, 8]]);
});
