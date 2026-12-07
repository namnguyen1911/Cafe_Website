import SalesPerformanceChart from './SalesPerformanceChart';
import { useEffect, useState } from 'react';
import { useAppContext } from '../../context/AppContext';

const presets = {
  today: 'Today', yesterday: 'Yesterday', last7: 'Last 7 days', last30: 'Last 30 days',
  thisMonth: 'This month', lastMonth: 'Last month', thisYear: 'This year', all: 'All time', custom: 'Custom',
};
const metrics = [
  ['totalOrderValue', 'Total order value', 'Eligible order totals, including unpaid COD. Not collected revenue.', '$'],
  ['totalOrders', 'Order records', 'Includes unpaid and failed online checkout attempts.', '#'],
  ['averageOrderValue', 'Average order value', 'Eligible order value divided by eligible order count.', '/'],
  ['totalBuyers', 'Unique buyers', 'Distinct customers with eligible orders.', '+'],
  ['totalUnitsOrdered', 'Units ordered', 'Item quantities on eligible orders, not fulfilled units.', '='],
  ['pendingFulfillment', 'Pending fulfillment', 'Fulfillment status is not tracked.', '-'],
];
const panel = 'min-w-0 rounded-xl border border-stone-200 bg-white p-4 shadow-sm md:p-5';
const qty = new Intl.NumberFormat();
const decimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const colors = ['#347861', '#b77631', '#557a9c', '#946377', '#81754a'];
const businessDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
const label = (value) => ({ Online: 'Stripe', COD: 'Cash on delivery', new: 'New buyers', returning: 'Returning buyers' })[value] ?? value;

function Breakdown({ title, note, rows, money }) {
  const values = rows.map((row) => Number(row.value ?? row.count));
  const total = values.reduce((sum, value) => sum + value, 0);
  let offset = 0;
  return <section className={panel}>
    <h2 className="font-semibold">{title}</h2>
    <p className="text-sm text-stone-600">{note}</p>
    {total === 0 ? <p className="py-6 text-sm">No data in this period.</p> :
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <svg viewBox="0 0 42 42" className="h-20 w-20 shrink-0" aria-hidden="true">
          {values.map((value, i) => {
            const length = value / total * 100;
            const start = offset;
            offset += length;
            return <circle key={rows[i].label} cx="21" cy="21" r="15.9155" fill="none" stroke={colors[i % colors.length]}
              strokeWidth="6" strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={-start} transform="rotate(-90 21 21)" />;
          })}
        </svg>
        <ul className="min-w-0 flex-1 space-y-1 text-sm">
          {rows.map((row, i) => <li key={row.label} className="flex justify-between gap-2">
            <span className="break-words"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: colors[i % colors.length] }} />{label(row.label)}</span>
            <span className="shrink-0 tabular-nums">{money ? money(row.value) : qty.format(row.count)} ({Math.round(values[i] / total * 100)}%)</span>
          </li>)}
        </ul>
      </div>}
  </section>;
}

function Ranking({ title, rows, headers, render }) {
  return <section className={panel}>
    <h2 className="mb-3 font-semibold">{title}</h2>
    {rows.length ? <div className="overflow-x-auto" tabIndex={0} aria-label={title}>
      <table className="w-full whitespace-nowrap text-left text-sm">
        <thead className="bg-stone-50"><tr>{headers.map((name) => <th key={name} scope="col" className="p-2">{name}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.id} className="border-t border-stone-100">
          {render(row, index).map((value, column) => <td key={headers[column]} className="p-2">{value}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : <p className="text-sm">No results in this period.</p>}
  </section>;
}

export default function Dashboard() {
  const { axios, currency } = useAppContext();
  const [filters, setFilters] = useState({ preset: 'last30', compare: true, startDate: '', endDate: '' });
  const [request, setRequest] = useState({ preset: 'last30', compare: true });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const money = (value) => `${currency || '$'}${decimal.format(value)}`;

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/seller/dashboard', { params: request, signal: controller.signal })
      .then(({ data }) => {
        if (!data.success || !data.dashboard) throw new Error('Invalid dashboard response');
        if (!controller.signal.aborted) setResult(data.dashboard);
      }).catch((err) => {
        if (!controller.signal.aborted) setError(err.response?.data?.message || 'Could not load analytics. Try again.');
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [axios, request]);

  function load(params) {
    setError('');
    setLoading(true);
    setRequest({ ...params });
  }
  const today = businessDay.format(new Date());
  const validRange = ({ startDate, endDate }) => Boolean(startDate && endDate && startDate >= '1900-01-01'
    && startDate <= endDate && endDate <= today);

  function changeFilters(changes) {
    const next = { ...filters, ...changes };
    setFilters(next);
    const { preset, compare, startDate, endDate } = next;
    if (preset === 'custom' && !validRange(next)) return;
    const params = preset === 'custom' ? { preset, compare, startDate, endDate } : { preset, compare: preset !== 'all' && compare };
    if (Object.keys(params).length !== Object.keys(request).length
      || Object.entries(params).some(([key, value]) => request[key] !== value)) load(params);
  }
  const thumb = (row) => <span className="flex items-center gap-2">
    {row.image && <img src={row.image} alt="" loading="lazy" className="h-8 w-8 rounded object-cover" />}{row.name}
  </span>;
  const periodFormat = result && new Intl.DateTimeFormat(undefined, {
    timeZone: result.timezone, dateStyle: 'medium', timeStyle: 'short',
  });
  const formatRange = (period) => `${period.startAt ? periodFormat.format(new Date(period.startAt)) : 'All recorded history'} to ${periodFormat.format(new Date(period.endAtExclusive))} (end excluded)`;
  const field = 'rounded-md border border-stone-300 bg-white px-2 py-2';
  return <main className="min-w-0 flex-1 bg-stone-50 p-3 text-stone-800 md:p-8">
    <div className="mx-auto max-w-7xl space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-800">Seller / Reporting</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Business analytics</h1>
        <p className="mt-1 text-sm text-stone-600">Order activity and product performance, in Los Angeles business time.</p>
      </header>
      <div role="group" aria-label="Report date controls" className={`${panel} sticky top-0 z-30 flex flex-wrap items-end gap-3 text-sm`}>
        <label className="grid gap-1">Date range
          <select className={field} value={filters.preset} onChange={(e) => changeFilters({ preset: e.target.value })}>
            {Object.entries(presets).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        {filters.preset === 'custom' && ['startDate', 'endDate'].map((key, index) => <label className="grid gap-1" key={key}>
          {index ? 'Through' : 'From'}
          <input className={field} type="date" min="1900-01-01" max={today} value={filters[key]}
            onChange={(e) => changeFilters({ [key]: e.target.value })} />
        </label>)}
        <label className="flex items-center gap-2 py-2">
          <input type="checkbox" checked={filters.preset !== 'all' && filters.compare} disabled={filters.preset === 'all'}
            onChange={(e) => changeFilters({ compare: e.target.checked })} /> Compare to previous period
        </label>
        <button type="button" className={field} disabled={filters.preset === 'custom' && !validRange(filters)} onClick={() => load(request)}>Refresh</button>
        {filters.preset === 'custom' && !validRange(filters) && <p role="status" className="w-full text-stone-600">
          Choose a start and end date in order, no later than today. The report still shows the last applied range.
        </p>}
      </div>
      {loading && <div role="status"><p className="mb-2 text-sm">Loading analytics...</p><div className="grid gap-3 sm:grid-cols-3">
        {metrics.map(([key]) => <div key={key} className="h-24 rounded-xl bg-stone-200 motion-safe:animate-pulse" aria-hidden="true" />)}
      </div></div>}
      {error && <div className={panel} role="alert">{error} <button type="button" className="ml-2 underline" onClick={() => load(request)}>Retry</button></div>}
      {!loading && !error && result && <>
        <div className="text-sm text-stone-600">
          <p>{formatRange(result.periods.current)}{result.partial ? ' - In progress' : ''}</p>
          {result.periods.previous && <p>Compared with {formatRange(result.periods.previous)}</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {metrics.map(([key, name, note, icon]) => {
            const value = result.summary.current[key];
            const change = result.comparison[key];
            return <section className={panel} key={key}>
              <h2 className="text-sm font-medium"><span aria-hidden="true" className="mr-2 rounded bg-emerald-50 px-2 py-1 text-emerald-800">{icon}</span>{name}</h2>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{value === null ? 'Not tracked' : key.endsWith('Value') ? money(value) : qty.format(value)}</p>
              {change && <p className={`text-sm ${key === 'totalOrders' || !change.percentageChange ? 'text-stone-600' : change.percentageChange > 0 ? 'text-emerald-800' : 'text-red-700'}`}>
                {change.isNew ? 'New' : change.percentageChange === null ? 'N/A' : `${percent.format(change.percentageChange)}%`} vs previous
              </p>}
              <p className="mt-1 text-xs text-stone-600">{note}</p>
            </section>;
          })}
        </div>
        <SalesPerformanceChart report={result} money={money} />
        <div className="grid gap-4 lg:grid-cols-2">
          <Breakdown title="Recorded order status" note="Payment and placement states, not fulfillment." rows={result.ordersByStatus} />
          <Breakdown title="Payment methods" note="Checkout selection, not a count of payments collected." rows={result.paymentMethods} />
          <Breakdown title="Buyer distribution" note="Based on each buyer's first eligible order in retained history." rows={result.customerDistribution} />
          <Breakdown title="Merchandise value by category" note="Saved item prices grouped by current catalog category." rows={result.salesByCategory} money={money} />
          <Ranking title="Top 5 products by units" rows={result.bestSellingProducts} headers={['Rank', 'Product', 'Units', 'Merchandise']}
            render={(row, index) => [index + 1, thumb(row), qty.format(row.units), money(row.value)]} />
          <Ranking title="Bottom 5 listed products" rows={result.lowestSellingProducts} headers={['Product', 'Units', 'Merchandise', 'Availability']}
            render={(row) => [thumb(row), qty.format(row.units), money(row.value), row.inStock ? 'In stock' : 'Out of stock']} />
        </div>
        <Ranking title="Top 5 customers by order value" rows={result.topCustomers} headers={['Rank', 'Customer', 'Orders', 'Order value', 'Average', 'Last order']}
          render={(row, index) => [index + 1, row.name, qty.format(row.orderCount), money(row.orderValue), money(row.averageOrderValue),
            new Date(row.lastOrderAt).toLocaleDateString(undefined, { timeZone: result.timezone })]} />
      </>}
    </div>
  </main>;
}
