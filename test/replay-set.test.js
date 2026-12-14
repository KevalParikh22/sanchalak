import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSet } from '../src/replay.js';

test('parseSet parses JSON values and preserves strings', () => {
  assert.deepEqual(parseSet(['packet=false', 'packetBytes=1200', 'contextPack=auto', 'smartSelect=null']), { packet: false, packetBytes: 1200, contextPack: 'auto', smartSelect: null });
});

test('parseSet refuses keys outside learning settings and names allowed keys', () => {
  assert.throws(() => parseSet(['provider=evil']), /allowed: packet, packetBytes, contextPack, contextPackBytes, workerTokenBudget, promptOptimizer, smartSelect, learnedRouting/);
});
