import assert from 'node:assert/strict';
import test from 'node:test';
import doclinks from './doclinks.mjs';

function rewrite(source, url) {
  const tree = { type: 'root', children: [{ type: 'link', url }] };
  doclinks({ base: '/sanchalak' })(tree, { history: [source] });
  return tree.children[0].url;
}

test('rewrites case-insensitive links within docs and keeps anchors', () => {
  assert.equal(rewrite('/repo/docs/GUIDE.md', 'GUIDE.md#setup'), '/sanchalak/docs/guide/#setup');
});

test('resolves parent-relative links within docs', () => {
  assert.equal(rewrite('/repo/docs/providers/groq.md', '../PROVIDERS.md'), '/sanchalak/docs/providers/');
});

test('sends markdown files outside docs to the phase2 GitHub branch', () => {
  assert.equal(rewrite('/repo/docs/GUIDE.md', '../README.md'), 'https://github.com/KevalParikh22/sanchalak/blob/phase2/README.md');
});

test('external links stay; other repository files go to GitHub (blob for files, tree for folders)', () => {
  assert.equal(rewrite('/repo/docs/GUIDE.md', 'https://example.com'), 'https://example.com');
  assert.equal(rewrite('/repo/docs/GUIDE.md', 'ci/sanchalak-fix.yml'), 'https://github.com/KevalParikh22/sanchalak/blob/phase2/docs/ci/sanchalak-fix.yml');
  assert.equal(rewrite('/repo/docs/BENCHMARK.md', '../bench/b2/'), 'https://github.com/KevalParikh22/sanchalak/tree/phase2/bench/b2');
});

test('a file at the repository root (CHANGELOG.md) links into docs/ and to other root files', () => {
  assert.equal(rewrite('/repo/CHANGELOG.md', 'docs/GUIDE.md#6-controllers'), '/sanchalak/docs/guide/#6-controllers');
  assert.equal(rewrite('/repo/CHANGELOG.md', '.github/SECURITY.md'), 'https://github.com/KevalParikh22/sanchalak/blob/phase2/.github/SECURITY.md');
  assert.equal(rewrite('/repo/docs/providers/groq.md', '../GUIDE.md'), '/sanchalak/docs/guide/');
});
