import test from 'node:test';
import assert from 'node:assert/strict';
import { compareRmaNumbers, parseRmaSortKey } from '../../src/utils/rmaHelpers.js';

test('compareRmaNumbers sorts highest numeric RMA sequence first in descending order regardless of created_at date', () => {
  const records = [
    { id: 999, rma_number: 'RMA-2026-00009-NEWDT', created_at: '2026-12-18T12:00:00Z' },
    { id: 100, rma_number: 'RMA-2026-00268-OLDDT', created_at: '2026-12-10T08:00:00Z' },
    { id: 250, rma_number: 'RMA-2026-0149-LEG4D', created_at: '2026-12-12T08:00:00Z' },
    { id: 251, rma_number: 'RMA-2026-00150-FIVE5', created_at: '2026-12-11T08:00:00Z' }
  ];

  const desc = [...records].sort((a, b) => -compareRmaNumbers(a, b)).map((r) => r.rma_number);
  assert.deepEqual(desc, [
    'RMA-2026-00268-OLDDT',
    'RMA-2026-00150-FIVE5',
    'RMA-2026-0149-LEG4D',
    'RMA-2026-00009-NEWDT'
  ]);

  const asc = [...records].sort(compareRmaNumbers).map((r) => r.rma_number);
  assert.deepEqual(asc, [
    'RMA-2026-00009-NEWDT',
    'RMA-2026-0149-LEG4D',
    'RMA-2026-00150-FIVE5',
    'RMA-2026-00268-OLDDT'
  ]);
});

test('compareRmaNumbers handles Test Mode (RMA-TEST-YYYY-NNNNN) and year rollover accurately', () => {
  const records = [
    { rma_number: 'RMA-TEST-2026-00009-AAA11' },
    { rma_number: 'RMA-TEST-2026-00268-BBB22' },
    { rma_number: 'RMA-TEST-2025-99999-CCC33' },
    { rma_number: 'RMA-TEST-2026-00099-DDD44' }
  ];

  const key = parseRmaSortKey('RMA-TEST-2026-00268-BBB22');
  assert.equal(key.matched, true);
  assert.equal(key.isTest, 1);
  assert.equal(key.year, 2026);
  assert.equal(key.seq, 268);

  const desc = [...records].sort((a, b) => -compareRmaNumbers(a, b)).map((r) => r.rma_number);
  assert.deepEqual(desc, [
    'RMA-TEST-2026-00268-BBB22',
    'RMA-TEST-2026-00099-DDD44',
    'RMA-TEST-2026-00009-AAA11',
    'RMA-TEST-2025-99999-CCC33'
  ]);
});

test('compareRmaNumbers keeps valid RMAs above blank or malformed rma_number records in descending order', () => {
  const records = [
    { rma_number: '' },
    { rma_number: 'RMA-2026-00009-AAA11' },
    { rma_number: null },
    { rma_number: 'RMA-2026-00268-BBB22' }
  ];

  const desc = [...records].sort((a, b) => -compareRmaNumbers(a, b)).map((r) => r.rma_number || '');
  assert.deepEqual(desc, [
    'RMA-2026-00268-BBB22',
    'RMA-2026-00009-AAA11',
    '',
    ''
  ]);
});
