import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignBuckets, bucketChange, bucketsToCsv } from '../src/pages/Seller/salesPerformanceData.js';

test('aligns by chronological position and preserves repeated DST hours and missing buckets', () => {
  const previous = { period: 'previous', bucket_at: '2026-10-31T08:00:00Z', value: '0.00' };
  const first = { period: 'current', bucket_at: '2026-11-01T01:00:00-07:00', value: '12.00' };
  const second = { period: 'current', bucket_at: '2026-11-01T01:00:00-08:00', value: '0.00' };
  assert.deepEqual(alignBuckets([second, previous, first]), [
    { current: first, previous }, { current: second, previous: null },
  ]);
  assert.deepEqual(alignBuckets([]), []);
});

test('reports differences without dividing by zero or replacing missing data with zero', () => {
  assert.deepEqual(bucketChange({ value: '12.00' }, { value: '0.00' }), { difference: 12, percent: null });
  assert.deepEqual(bucketChange({ value: '30.00' }, { value: '20.00' }), { difference: 10, percent: 50 });
  assert.equal(bucketChange({ value: '12.00' }, null), null);
});

test('exports original timestamps, numbers, and blank comparison cells', () => {
  const csv = bucketsToCsv([{ current: { bucket_at: '2026-11-01T01:00:00-07:00', value: '0.00' }, previous: null }], 'America/Los_Angeles');
  assert.equal(csv.split('\r\n')[1], '"1","America/Los_Angeles","2026-11-01T01:00:00-07:00","0.00","","","",""');
});
