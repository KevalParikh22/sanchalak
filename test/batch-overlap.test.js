import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedByFiles } from '../src/batch.js';

test('batch starts tasks together when their file lists do not overlap', () => {
  assert.equal(blockedByFiles({ id: 'T2', files: ['src/b.js'] }, [
    { id: 'T1', files: ['src/a.js'] },
  ]), null);
});

test('batch waits for a running task that lists the same file', () => {
  assert.deepEqual(blockedByFiles({ id: 'T2', files: ['src/shared.js'] }, [
    { id: 'T1', files: ['src/shared.js', 'src/a.js'] },
  ]), { id: 'T1', file: 'src/shared.js' });
});

test('batch reports the first shared file and blocker in running order', () => {
  assert.deepEqual(blockedByFiles({ id: 'T3', files: ['src/a.js', 'src/b.js'] }, [
    { id: 'T1', files: ['src/b.js'] },
    { id: 'T2', files: ['src/a.js'] },
  ]), { id: 'T1', file: 'src/b.js' });
});

test('the progress line says which file a waiting task shares', async () => {
  const { stepText } = await import('../src/progress.js');
  assert.equal(stepText({ type: 'wait', reason: 'shares src/a.js with T1' }), 'waiting: shares src/a.js with T1');
  assert.match(stepText({ type: 'wait', provider: 'codex-cli' }), /waiting for codex-cli/);
});
