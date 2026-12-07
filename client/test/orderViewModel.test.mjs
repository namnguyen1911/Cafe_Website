import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateBounds, defaultFilters, filterOrders, ordersToCsv } from '../src/pages/Seller/orderViewModel.js';

const orders = [
  { id: 'a', createdAt: '2026-11-01T07:00:00Z', amount: 10, isPaid: true, paymentType: 'Online',
    address: { firstName: 'Ada', lastName: 'Lee', email: 'ada@example.test', phone: '555-0123' }, items: [{ quantity: 3 }] },
  { id: 'b', createdAt: '2026-11-02T07:59:59Z', amount: 25, isPaid: false, paymentType: 'COD' },
  { id: 'c', createdAt: '2026-11-02T08:00:00Z', amount: 15, isPaid: false, paymentType: 'COD' },
];

test('custom date filters respect Los Angeles boundaries on the fall DST day', () => {
  const filters = { ...defaultFilters, range: 'custom', from: '2026-11-01', to: '2026-11-01' };
  const now = new Date('2026-11-03T00:00:00Z');
  assert.deepEqual(filterOrders(orders, filters, dateBounds(filters, now)).map((order) => order.id), ['b', 'a']);
  assert.equal(dateBounds({ ...filters, from: '2026-02-30' }, now), null);
  assert.equal(dateBounds({ ...filters, to: '2026-11-03' }, now), null);
});

test('combines search and payment filters and sorts without mutating the source', () => {
  const filters = { ...defaultFilters, search: '(555) 0123', payment: 'paid', method: 'Online' };
  assert.deepEqual(filterOrders(orders, filters).map((order) => order.id), ['a']);
  assert.deepEqual(filterOrders(orders, { ...filters, search: 'ADA@EXAMPLE.TEST', payment: 'unpaid' }), []);
  assert.deepEqual(filterOrders(orders, { ...defaultFilters, sort: 'highest' }).map((order) => order.id), ['b', 'c', 'a']);
  assert.equal(orders[0].id, 'a');
});

test('CSV escapes formula-like names and excludes contact details', () => {
  const csv = ordersToCsv([{ ...orders[0], address: { ...orders[0].address, firstName: '=1+"x"' } }]);
  assert.ok(csv.includes(`"'=1+""x"" Lee","3","10.00","Stripe","Paid"`));
  assert.ok(!csv.includes('example.test') && !csv.includes('555-0123'));
});
