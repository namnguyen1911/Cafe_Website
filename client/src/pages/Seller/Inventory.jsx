import { useEffect, useRef, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import toast from 'react-hot-toast';

const labels = { in: 'In stock', low: 'Low stock', out: 'Out of stock', uncounted: 'Not counted' };
const colors = { in: 'bg-emerald-50 text-emerald-800', low: 'bg-amber-50 text-amber-900', out: 'bg-red-50 text-red-800', uncounted: 'bg-stone-100 text-stone-700' };
const types = { opening: 'Opening count', restock: 'Restock', remove: 'Remove stock', correction: 'Correction' };
const card = 'min-w-0 rounded-xl border border-stone-200 bg-white p-4 shadow-sm';
const control = 'rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50';
const primary = control + ' !bg-emerald-800 !text-white';
const dates = new Intl.DateTimeFormat(undefined, { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' });
const date = (value) => value ? dates.format(new Date(value)) : '-';
const empty = { search: '', category: '', status: '', sort: 'az' };
const validCount = (value) => value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 2147483647;

function Badge({ status }) {
  return <span className={'whitespace-nowrap rounded-full px-2 py-1 text-xs ' + colors[status]}>{labels[status]}</span>;
}

function Thumbnail({ src, name }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? <img src={src} alt={name} loading="lazy" onError={() => setFailed(true)} className="size-11 shrink-0 rounded object-cover" />
    : <span aria-hidden="true" className="size-11 shrink-0 rounded bg-stone-100" />;
}

function Table({ headers, children, label }) {
  return <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
    <table className="w-full text-left text-sm">
      <thead className="whitespace-nowrap bg-stone-50 text-stone-600"><tr>{headers.map((header) => <th scope="col" key={header} className={'p-3 ' + (header === 'Stock' ? 'text-right' : '')}>{header}</th>)}</tr></thead>
      <tbody className="divide-y divide-stone-100">{children}</tbody>
    </table>
  </div>;
}

function MovementHistory({ axios, revision, productId }) {
  const [type, setType] = useState('');
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null);
  const key = JSON.stringify([revision, productId, type, retry]);
  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/seller/inventory/movements', { params: { productId, type: type || undefined }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ key, rows: data.movements }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key, error: true }); });
    return () => controller.abort();
  }, [axios, key, productId, type]);
  return <section className={card + ' space-y-3'}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">{productId ? 'Product movements' : 'Recent inventory movements'}</h2>
      <select aria-label="Movement type" className={control} value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">All movements</option>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    {result?.key !== key ? <p role="status">Loading movements...</p> : result.error ? <p role="alert">Could not load movements. <button className="underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>
      : result.rows.length === 0 ? <p className="text-sm text-stone-600">No movements match this view.</p>
        : <Table label="Inventory movements" headers={['Product / time', 'Movement', 'Change', 'Before', 'After', 'Reason']}>
          {result.rows.map((row) => <tr key={row.id}>
            <td className="p-3">{row.name}<div className="whitespace-nowrap text-xs text-stone-600">{date(row.createdAt)}</div></td>
            <td className="p-3">{types[row.type]}</td><td className={'p-3 tabular-nums ' + (row.change > 0 ? 'text-emerald-800' : row.change < 0 ? 'text-red-800' : '')}>{row.change == null ? '-' : row.change > 0 ? '+' + row.change : row.change}</td>
            <td className="p-3">{row.before ?? '-'}</td><td className="p-3">{row.after}</td>
            <td className="min-w-32 break-words p-3">{row.reason}{row.note && <div className="text-xs">{row.note}</div>}</td>
          </tr>)}
        </Table>}
  </section>;
}

function Details({ product, axios, currency, revision, refresh, close, loading, savingAvailability, onToggleAvailability }) {
  const dialog = useRef(null);
  const retry = useRef(null);
  const [type, setType] = useState(product.quantity === null ? 'opening' : 'restock');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const path = '/api/seller/inventory/' + encodeURIComponent(product.id);
  const mode = product.quantity === null ? 'opening' : type === 'opening' ? 'restock' : type;
  const next = mode === 'restock' ? product.quantity + Number(quantity) : mode === 'remove' ? product.quantity - Number(quantity) : Number(quantity);
  const valid = validCount(quantity) && reason.trim() && next >= 0 && next <= 2147483647
    && (!['restock', 'remove'].includes(mode) || Number(quantity) > 0);
  async function save(event) {
    event.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    setError('');
    try {
      const body = { type: mode, quantity: Number(quantity), reason, note,
          ...(mode === 'correction' ? { expectedQuantity: product.quantity } : {}) };
      const key = JSON.stringify(body);
      if (retry.current?.key !== key) retry.current = { key, id: crypto.randomUUID() };
      await axios.post(path + '/adjust', { ...body, requestId: retry.current.id });
      retry.current = null;
      setQuantity('');
      setReason('');
      setNote('');
      toast.success('Stock adjustment recorded');
      refresh();
    } catch (failure) {
      setError(failure.response?.data?.message || 'Could not save inventory. Try again.');
    } finally { setBusy(false); }
  }
  return <dialog ref={dialog} aria-labelledby="inventory-product-title" onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}
    className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-stone-50 p-0 text-stone-800 backdrop:bg-stone-950/40 sm:w-[36rem]">
    <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-stone-200 bg-white p-4">
      <div className="flex min-w-0 items-start gap-3">
        <Thumbnail key={product.image} src={product.image} name={product.name} />
        <div><h2 id="inventory-product-title" className="break-words text-xl font-semibold">{product.name}</h2>
          <p className="text-sm">{product.category} / {currency}{Number(product.price).toFixed(2)}</p></div>
      </div>
      <button className={control} disabled={busy} onClick={close}>Close</button>
    </header>
    <div className="space-y-4 p-4">
      <section className={card + ' space-y-2 text-sm'}>
        <Badge status={product.status} />
        <p>Stock: {product.quantity ?? 'Not counted'}</p>
        <label className="flex w-fit items-center gap-2 font-medium">
          <input type="checkbox" className="size-4 accent-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-700"
            checked={product.quantity !== 0 && product.salesEnabled}
            disabled={loading || busy || savingAvailability || !(product.quantity > 0)}
            aria-describedby="inventory-availability-help"
            onChange={() => onToggleAvailability(product)} />
          Item Availability
        </label>
        <p id="inventory-availability-help" className="text-xs text-stone-600">
          {savingAvailability ? 'Saving availability...' : loading ? 'Refreshing stock...' :
            product.quantity === 0 ? 'Save a restock above zero before enabling sales.' :
              product.quantity === null ? 'Record a positive opening count to enable this checkbox.' :
                'Check to make this item available for sale.'}
        </p>
        <p>Inventory updated: {date(product.updatedAt)}</p>
      </section>
      {error && <p className="text-sm text-red-800" role="alert">{error} <button className="underline" onClick={refresh}>Refresh inventory</button></p>}
      <form className={card + ' grid gap-3 text-sm'} onSubmit={save}>
        <h3 className="font-semibold">Adjust inventory</h3>
        <label className="grid gap-1">Adjustment type<select className={control} value={mode} onChange={(event) => setType(event.target.value)}>
          {Object.entries(types).filter(([value]) => product.quantity === null ? value === 'opening' : value !== 'opening')
            .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="grid gap-1">{['opening', 'correction'].includes(mode) ? 'Counted stock' : 'Quantity'}
          <input type="number" required min={['opening', 'correction'].includes(mode) ? 0 : 1} max="2147483647" step="1" className={control} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </label>
        <label className="grid gap-1">Reason<input className={control} required maxLength={100} placeholder="e.g. Supplier delivery" value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <label className="grid gap-1">Note (optional)<textarea className={control} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        <p aria-live="polite">New stock: {quantity !== '' && next >= 0 && next <= 2147483647 ? next : '-'}</p>
        {quantity !== '' && next < 0 && <p className="text-red-800">Cannot remove more than the available stock.</p>}
        <button className={primary} disabled={busy || loading || savingAvailability || !valid}>Confirm adjustment</button>
      </form>
      <MovementHistory axios={axios} revision={revision} productId={product.id} />
    </div>
  </dialog>;
}

export default function Inventory() {
  const { axios, currency, fetchProducts } = useAppContext();
  const [filters, setFilters] = useState(empty);
  const [thumbnail, setThumbnail] = useState(false);
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [savingAvailability, setSavingAvailability] = useState({});
  const trigger = useRef(null);
  const heading = useRef(null);
  const refresh = () => setRevision((value) => value + 1);
  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/seller/inventory', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ revision, ...data }); })
      .catch((error) => { if (!controller.signal.aborted) setResult({ revision, error: error.response?.data?.message || 'Could not load inventory.' }); });
    return () => controller.abort();
  }, [axios, revision]);
  const products = result?.products ?? [];
  const summary = result?.summary;
  const loading = result?.revision !== revision;
  const categories = [...new Set(products.map((product) => product.category))].sort();
  const query = filters.search.trim().toLowerCase();
  const matching = products.filter((p) => (!query || [p.id, p.name, p.category].some((value) => value.toLowerCase().includes(query)))
    && (!filters.category || p.category === filters.category) && (!filters.status || (filters.status === 'attention' ? ['low', 'out'].includes(p.status) : p.status === filters.status)))
    .sort((a, b) => {
      const name = a.name.localeCompare(b.name);
      if (filters.sort === 'za') return -name;
      if (filters.sort === 'recent') return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || name;
      if (['low', 'high'].includes(filters.sort)) {
        if (a.quantity === null || b.quantity === null) return Number(a.quantity === null) - Number(b.quantity === null) || name;
        return (a.quantity - b.quantity) * (filters.sort === 'low' ? 1 : -1) || name;
      }
      return name;
    });
  const pages = Math.max(1, Math.ceil(matching.length / size));
  const visible = Math.min(pages, page);
  const first = (visible - 1) * size;
  const product = products.find((row) => row.id === selected);
  function filter(key, value) { setFilters({ ...filters, [key]: value }); setPage(1); }
  async function toggleAvailability(product) {
    const { id, salesEnabled } = product;
    const enabled = !salesEnabled;
    setSavingAvailability((previous) => ({ ...previous, [id]: true }));
    try {
      const { data } = await axios.post('/api/product/stock', { id, inStock: enabled });
      if (!data.success) throw new Error(data.message || 'Could not update sales availability.');
      setResult((previous) => previous?.products ? {
        ...previous,
        products: previous.products.map((row) => row.id === id ? { ...row, salesEnabled: enabled } : row),
      } : previous);
      toast.success(enabled ? 'Product enabled for sale' : 'Product disabled for sale');
      void fetchProducts();
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Could not update sales availability.');
    } finally {
      setSavingAvailability((previous) => ({ ...previous, [id]: false }));
    }
  }
  function exportCsv() {
    const cell = (value) => {
      const text = String(value ?? '');
      return '"' + (/^(?:\s*[=+@-]|[\t\r\n])/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
    };
    const rows = [['Product', 'ID', 'Category', 'Stock', 'Status', 'Sales enabled', 'Updated at'],
      ...matching.map((p) => [p.name, p.id, p.category, p.quantity, labels[p.status], p.salesEnabled, p.updatedAt])];
    const url = URL.createObjectURL(new Blob([rows.map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'inventory.csv' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const active = Object.keys(empty).filter((key) => filters[key] !== empty[key]);
  const attention = (summary?.low ?? 0) + (summary?.out ?? 0);
  return <main className="min-w-0 flex-1 bg-stone-50 p-3 text-stone-800 md:p-8">
    <div className="mx-auto max-w-7xl space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-800">Seller / Operations</p>
          <h1 ref={heading} tabIndex={-1} className="text-3xl font-semibold">Inventory Management</h1>
          <p className="text-sm text-stone-600">Monitor stock levels and manage product inventory.</p></div>
        <div className="flex gap-2"><button className={control} disabled={loading} onClick={refresh}>Refresh</button>
          <button className={control} disabled={loading || Boolean(result?.error) || !matching.length} onClick={exportCsv}>Export CSV</button></div>
      </header>
      <p className="text-sm text-stone-600">Zero stock disables sales. Restocking does not turn sales back on. Checkout does not deduct stock.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[
        ['Total products', summary?.total, ''], ['Units in counted stock', summary?.units, null],
        ['Low-stock products', summary?.low, 'low'], ['Out-of-stock products', summary?.out, 'out'],
      ].map(([label, value, status]) => {
        const content = <><span className="block text-sm">{label}</span><span className="text-2xl font-semibold tabular-nums">{loading ? '...' : value ?? '-'}</span></>;
        return status === null ? <div key={label} className={card}>{content}</div> : <button key={label} type="button"
          aria-pressed={filters.status === status} className={card + ' text-left hover:bg-emerald-50 ' + (filters.status === status ? 'ring-1 ring-emerald-700' : '')}
          onClick={() => filter('status', status)}>{content}</button>;
      })}</div>
      {!loading && attention > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
        <p><strong>{attention} products need attention.</strong> {summary.low} low stock, {summary.out} out of stock.</p>
        <button className={control} onClick={() => filter('status', 'attention')}>Review inventory</button>
      </div>}
      <section className={card + ' space-y-2'} aria-label="Inventory filters">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 gap-1 text-sm">Search products<input className={control} type="search" placeholder="Name, ID, or category"
            value={filters.search} onChange={(event) => filter('search', event.target.value)} /></label>
          {filters.search && <button className={control} onClick={() => filter('search', '')}>Clear search</button>}
          {[
            ['category', 'Category', [['', 'All categories'], ...categories.map((name) => [name, name])]],
            ['status', 'Stock status', [['', 'All products'], ...Object.entries(labels), ['attention', 'Needs attention']]],
            ['sort', 'Sort', [['az', 'Name: A-Z'], ['za', 'Name: Z-A'], ['low', 'Lowest stock'], ['high', 'Highest stock'], ['recent', 'Recently updated']]],
          ].map(([key, label, options]) => <label key={key} className="grid gap-1 text-sm">{label}
            <select className={control} value={filters[key]} onChange={(event) => filter(key, event.target.value)}>
              {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select></label>)}
          <div className="flex gap-1" role="group" aria-label="Display mode">{['List', 'Thumbnails'].map((mode, index) =>
            <button key={mode} className={control + (thumbnail === Boolean(index) ? ' !bg-emerald-50 text-emerald-800' : '')}
              aria-pressed={thumbnail === Boolean(index)} onClick={() => setThumbnail(Boolean(index))}>{mode}</button>)}</div>
          {active.length > 0 && <button className={control} onClick={() => { setFilters(empty); setPage(1); }}>Clear filters</button>}
        </div>
        {active.length > 0 && <ul aria-label="Active inventory filters" className="flex flex-wrap gap-2 text-xs text-stone-700">
          {active.map((key) => <li key={key} className="max-w-full break-words rounded-full bg-stone-100 px-2 py-1">
            {({ search: 'Search', category: 'Category', status: 'Status', sort: 'Sort' })[key]}: {
              key === 'status' ? labels[filters.status] ?? 'Needs attention'
                : key === 'sort' ? ({ za: 'Name: Z-A', low: 'Lowest stock', high: 'Highest stock', recent: 'Recently updated' })[filters.sort]
                  : filters[key]}
          </li>)}
        </ul>}
      </section>
      {loading ? <div className={card + ' space-y-3'} role="status"><span>Loading inventory...</span>
        {[1, 2, 3].map((id) => <div key={id} className="h-8 rounded bg-stone-100 motion-safe:animate-pulse" />)}</div>
        : result.error ? <p className={card} role="alert">{result.error} <button className="underline" onClick={refresh}>Retry</button></p>
          : !matching.length ? <p className={card}>{products.length ? 'No products match your filters.' : 'No products yet.'}</p>
            : <section className={card + ' space-y-3'}>
              <Table label="Product inventory" headers={['Product', 'Category', 'Stock', 'Status', 'Sales availability', 'Updated (Los Angeles)']}>
                {matching.slice(first, first + size).map((p) => <tr key={p.id} className="hover:bg-stone-50">
                  <th scope="row" className="p-3"><button type="button" aria-haspopup="dialog"
                    className="flex min-w-36 items-center gap-2 text-left font-medium text-emerald-900 hover:underline focus-visible:outline-2"
                    onClick={(event) => { trigger.current = event.currentTarget; setSelected(p.id); }}>
                    {thumbnail && <Thumbnail key={p.image} src={p.image} name={p.name} />}{p.name}
                  </button></th>
                  <td className="p-3">{p.category}</td><td className="p-3 text-right tabular-nums">{p.quantity ?? '-'}</td>
                  <td className="p-3"><Badge status={p.status} /></td>
                  <td className="p-3">
                    <button type="button" role="switch" aria-checked={p.salesEnabled}
                      aria-label={`Sales availability for ${p.name}`} disabled={savingAvailability[p.id] || p.quantity === 0}
                      title={p.quantity === 0 ? "Restock before enabling sales" : undefined}
                      className={control + ' inline-flex items-center gap-2 whitespace-nowrap'}
                      onClick={() => toggleAvailability(p)}>
                      <span aria-hidden="true" className={`relative h-5 w-9 rounded-full ${p.salesEnabled ? 'bg-emerald-700' : 'bg-stone-400'}`}>
                        <span className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white motion-safe:transition-transform ${p.salesEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
                      </span>
                      {savingAvailability[p.id] ? 'Saving...' : p.salesEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </td><td className="whitespace-nowrap p-3">{date(p.updatedAt)}</td>
                </tr>)}
              </Table>
              <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Inventory pagination">
                <p className="mr-auto" role="status">Showing {first + 1}-{Math.min(first + size, matching.length)} of {matching.length}</p>
                <label>Rows <select className={control} value={size} onChange={(event) => { setSize(Number(event.target.value)); setPage(1); }}>
                  {[10, 25, 50].map((count) => <option key={count}>{count}</option>)}</select></label>
                <button className={control} disabled={visible === 1} onClick={() => setPage(visible - 1)}>Previous</button>
                <span>{visible} / {pages}</span>
                <button className={control} disabled={visible === pages} onClick={() => setPage(visible + 1)}>Next</button>
              </nav>
            </section>}
      <MovementHistory axios={axios} revision={revision} />
    </div>
    {product && <Details key={product.id} product={product} axios={axios} currency={currency} revision={revision}
      loading={loading} savingAvailability={savingAvailability[product.id]} onToggleAvailability={toggleAvailability}
      refresh={refresh} close={() => {
        setSelected(null);
        requestAnimationFrame(() => (trigger.current?.isConnected ? trigger.current : heading.current)?.focus());
      }} />}
  </main>;
}
