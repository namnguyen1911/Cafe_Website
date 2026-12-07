import { useEffect, useRef, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import { customerName, dateBounds, defaultFilters, filterOrders, itemCount, ordersToCsv } from './orderViewModel';

import OrderDetailsDrawer from './OrderDetailsDrawer';

const date = new Intl.DateTimeFormat(undefined, {
  timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short',
});
const amount = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const overview = ['Total orders', 'New orders', 'Preparing', 'Shipped', 'Delivered', 'Cancelled'];
const columns = ['Order ID', 'Date (Los Angeles)', 'Customer', 'Items', 'Total', 'Method', 'Payment', 'Fulfillment', 'Actions'];
const panel = 'rounded-xl border border-stone-200 bg-white shadow-sm';
const control = 'rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50';
const ranges = { '': 'All time', today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days', month30: 'Last 30 days', month: 'This month', custom: 'Custom range' };
const selects = [
  ['payment', 'Payment status', { '': 'All statuses', paid: 'Paid', unpaid: 'Unpaid' }],
  ['method', 'Payment method', { '': 'All methods', COD: 'Cash on delivery', Online: 'Stripe' }],
  ['range', 'Date range', ranges],
  ['sort', 'Sort', { newest: 'Newest first', oldest: 'Oldest first', highest: 'Highest total', lowest: 'Lowest total' }],
];

function PaymentBadge({ paid }) {
  const color = paid === true ? 'bg-emerald-50 text-emerald-800' : paid === false ? 'bg-amber-50 text-amber-900' : 'bg-stone-100 text-stone-700';
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${color}`}>
    {paid === true ? 'Paid' : paid === false ? 'Unpaid' : 'Unknown'}
  </span>;
}

function OrderTable({ orders, currency, onOpen }) {
  return (
    <div className={`${panel} overflow-x-auto focus-visible:outline-2 focus-visible:outline-emerald-700`} tabIndex={0}
      role="region" aria-label="Orders table, scroll horizontally for more columns">
      <table className="w-full whitespace-nowrap text-left text-sm">
        <thead className="bg-stone-50 text-xs text-stone-600">
          <tr>{columns.map((column) => <th key={column} scope="col"
            className={`px-4 py-3 font-semibold ${column === 'Total' || column === 'Items' ? 'text-right' : ''}`}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const name = customerName(order) || 'Unavailable';
            const items = itemCount(order);
            const createdAt = order.createdAt && new Date(order.createdAt);
            const method = order.paymentType === 'Online' ? 'Stripe' : order.paymentType === 'COD' ? 'COD' : order.paymentType || 'Unknown';
            return <tr key={order.id} className="border-t border-stone-100 hover:bg-stone-50">
              <th scope="row" className="px-4 py-3 text-left font-medium text-emerald-900" ><button type="button" aria-haspopup="dialog" className="hover:underline focus-visible:outline-2" onClick={(event) => onOpen(order, event.currentTarget)}>#{order.id}</button></th>
              <td className="px-4 py-3 text-stone-600">{createdAt && Number.isFinite(createdAt.getTime()) ? date.format(createdAt) : 'Unavailable'}</td>
              <td className="px-4 py-3">{name}</td>
              <td className="px-4 py-3 text-right tabular-nums">{items ?? '-'}</td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums">{order.amount != null && Number.isFinite(Number(order.amount)) ? `${currency || ''}${amount.format(order.amount)}` : 'Unavailable'}</td>
              <td className="px-4 py-3">{method}</td>
              <td className="px-4 py-3"><PaymentBadge paid={order.isPaid} /></td>
              <td className="px-4 py-3 text-xs text-stone-600">Not tracked</td>
              <td className="px-4 py-3"><button type="button" className={control} aria-haspopup="dialog" onClick={(event) => onOpen(order, event.currentTarget)}>View details</button></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function Orders() {
  const { currency, axios } = useAppContext();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const trigger = useRef(null);
  function openOrder(order, button) {
    trigger.current = button;
    setSelectedOrder(order);
  }
  function closeOrder() {
    setSelectedOrder(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  const bounds = dateBounds(filters);
  const matching = filterOrders(orders, filters, bounds);
  const pages = Math.max(1, Math.ceil(matching.length / pageSize));
  const visiblePage = Math.min(page, pages);
  const first = (visiblePage - 1) * pageSize;
  const active = [
    filters.search.trim() && `Search: ${filters.search.trim()}`,
    ...selects.filter(([key]) => filters[key] !== defaultFilters[key]).map(([key, label, options]) => `${label}: ${options[filters[key]]}`),
  ].filter(Boolean);

  function changeFilters(next) {
    setFilters((previous) => ({ ...previous, ...next }));
    setPage(1);
  }

  function clearFilters() {
    setFilters(defaultFilters);
    setPage(1);
  }

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([ordersToCsv(matching)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'filtered-orders.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/order/seller', { signal: controller.signal })
      .then(({ data }) => {
        if (!data.success || !Array.isArray(data.orders)) throw new Error(data.message || 'Invalid order response.');
        if (!controller.signal.aborted) setOrders(data.orders);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.response?.data?.message || failure.message || 'Could not load orders.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [axios, revision]);

  function refresh() {
    setError('');
    setLoading(true);
    setRevision((previous) => previous + 1);
  }

  return <main className="min-w-0 flex-1 bg-stone-50 p-3 text-stone-800 md:p-8" aria-busy={loading}>
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-800">Seller / Operations</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Orders</h1>
          <p className="mt-1 text-sm text-stone-600">Manage and track customer orders</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={control} onClick={refresh} disabled={loading}>{loading ? 'Loading orders...' : 'Refresh'}</button>
          <button type="button" className={control} onClick={exportCsv} disabled={loading || Boolean(error) || !matching.length}>Export CSV</button>
        </div>
      </header>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {overview.map((label, index) => <div key={label} className={`${panel} min-w-0 p-3`}>
          <dt className="text-sm text-stone-600">{index === 0 ?
            <button type="button" className="font-medium text-emerald-800 hover:underline" aria-pressed={!active.length}
              onClick={clearFilters}>{label}</button> : label}</dt>
          <dd className={`mt-2 ${index === 0 ? 'text-2xl font-semibold text-emerald-900' : 'text-sm text-stone-600'}`}>
            {loading ? <span className="block h-6 w-12 rounded bg-stone-100 motion-safe:animate-pulse" aria-label="Loading" /> :
              index === 0 ? (error ? 'Unavailable' : orders.length.toLocaleString()) : 'Unavailable'}
          </dd>
        </div>)}
      </dl>
      <p className="text-xs text-stone-600">Fulfillment is not tracked. Payment status is shown separately.</p>
      <nav aria-label="Order status filters" className="flex gap-2 overflow-x-auto whitespace-nowrap pb-1">
        <button type="button" className={control + (!active.length ? ' border-b-2 border-b-emerald-700 text-emerald-900' : '')}
          onClick={clearFilters}>All orders{!loading && !error ? ` (${orders.length})` : ''}</button>
        {['New', 'Confirmed', ...overview.slice(2)].map((status) => <button type="button" key={status} className={control}
          disabled title="Fulfillment status is not tracked">{status}<span className="sr-only"> (unavailable)</span></button>)}
      </nav>
      <section aria-label="Filter and sort orders" className={`${panel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-0 gap-1 text-sm">Search
            <input type="search" className={control + ' w-full'} placeholder="Order ID, name, email, phone" value={filters.search}
              onChange={(event) => changeFilters({ search: event.target.value })} />
          </label>
          {filters.search && <button type="button" className={control} onClick={() => changeFilters({ search: '' })}>Clear search</button>}
          {selects.map(([key, label, options]) => <label key={key} className="grid gap-1 text-sm">{label}
            <select className={control} value={filters[key]} onChange={(event) => changeFilters({ [key]: event.target.value })}>
              {Object.entries(options).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>)}
          {filters.range === 'custom' && ['from', 'to'].map((key) => <label key={key} className="grid gap-1 text-sm">
            {key === 'from' ? 'From' : 'Through'}
            <input type="date" className={control} value={filters[key]} onChange={(event) => changeFilters({ [key]: event.target.value })} />
          </label>)}
          {active.length > 0 && <button type="button" className={control} onClick={clearFilters}>Clear filters</button>}
        </div>
        {active.length > 0 && <ul aria-label="Active filters" className="flex flex-wrap gap-2 text-xs">
          {active.map((label) => <li key={label} className="max-w-full break-all rounded-full bg-stone-100 px-3 py-1">{label}</li>)}
        </ul>}
        {!bounds && <p role="status" className="text-sm text-stone-600">Choose both dates, in order and no later than today in Los Angeles.</p>}
      </section>
      {loading ? <div className={`${panel} space-y-4 p-4`} role="status">
        <span className="sr-only">Loading order list</span>
        {Array.from({ length: 5 }, (_, index) => <div key={index} aria-hidden="true" className="h-9 rounded bg-stone-100 motion-safe:animate-pulse" />)}
      </div> : error ? <div className={`${panel} p-5`} role="alert">
        <p className="font-semibold text-red-800">Could not load orders</p>
        <p className="mt-1 text-sm text-stone-600">{error}</p>
        <button type="button" onClick={refresh} className="mt-3 text-sm font-semibold text-emerald-800 underline">Retry</button>
      </div> : orders.length === 0 ? <div className={`${panel} p-6`} role="status">
        <h2 className="font-semibold">No orders yet</h2>
        <p className="mt-1 text-sm text-stone-600">Customer orders will appear here.</p>
      </div> : !bounds ? null : matching.length === 0 ? <div className={`${panel} p-6`} role="status">
        <h2 className="font-semibold">No orders match these filters</h2>
        <button type="button" className="mt-2 text-sm font-semibold text-emerald-800 underline" onClick={clearFilters}>Clear filters</button>
      </div> : <>
        <OrderTable orders={matching.slice(first, first + pageSize)} currency={currency} onOpen={openOrder} />
        <nav aria-label="Order pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p role="status">Showing {first + 1}-{Math.min(first + pageSize, matching.length)} of {matching.length.toLocaleString()} matching orders</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">Rows per page
              <select className={control} value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
                {[10, 25, 50].map((size) => <option key={size}>{size}</option>)}
              </select>
            </label>
            <button type="button" className={control} disabled={visiblePage <= 1} onClick={() => setPage(visiblePage - 1)}>Previous</button>
            <span>Page {visiblePage} of {pages}</span>
            <button type="button" className={control} disabled={visiblePage >= pages} onClick={() => setPage(visiblePage + 1)}>Next</button>
          </div>
        </nav>
      </>}
    </div>
  {selectedOrder && <OrderDetailsDrawer order={selectedOrder} currency={currency} onClose={closeOrder} />}
  </main>;
}
