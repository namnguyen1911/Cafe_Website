const businessDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const defaultFilters = { search: '', payment: '', method: '', range: '', from: '', to: '', sort: 'newest' };
const shift = (day, days) => new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
export const customerName = (order) => [order.address?.firstName, order.address?.lastName].filter(Boolean).join(' ');
export const itemCount = (order) => order.items?.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

export function dateBounds(filters, now = new Date()) {
  const today = businessDate.format(now);
  switch (filters.range) {
    case 'today': return [today, today];
    case 'yesterday': return [shift(today, -1), shift(today, -1)];
    case 'week': return [shift(today, -6), today];
    case 'month30': return [shift(today, -29), today];
    case 'month': return [today.slice(0, 7) + '-01', today];
    case 'custom': {
      const valid = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && shift(value, 0) === value;
      return valid(filters.from) && valid(filters.to) && filters.from >= '1900-01-01'
        && filters.from <= filters.to && filters.to <= today ? [filters.from, filters.to] : null;
    }
    default: return [];
  }
}

export function filterOrders(orders, filters, bounds = dateBounds(filters)) {
  if (!bounds) return [];
  const search = filters.search.trim().toLowerCase();
  const phoneDigits = /^[+\d\s().-]+$/.test(search) ? search.replace(/\D/g, '') : '';
  const time = (order) => Date.parse(order.createdAt) || 0;
  const compare = {
    newest: (a, b) => time(b) - time(a),
    oldest: (a, b) => time(a) - time(b),
    highest: (a, b) => Number(b.amount) - Number(a.amount),
    lowest: (a, b) => Number(a.amount) - Number(b.amount),
  }[filters.sort];
  return orders.filter((order) => {
    const address = order.address;
    if (search && ![order.id, customerName(order), address?.email, address?.phone].some((value) =>
      String(value ?? '').toLowerCase().includes(search)) &&
      !(phoneDigits && String(address?.phone ?? '').replace(/\D/g, '').includes(phoneDigits))) return false;
    if (filters.payment && order.isPaid !== (filters.payment === 'paid')) return false;
    if (filters.method && order.paymentType !== filters.method) return false;
    if (bounds.length) {
      const timestamp = Date.parse(order.createdAt);
      if (!Number.isFinite(timestamp)) return false;
      const day = businessDate.format(timestamp);
      if (day < bounds[0] || day > bounds[1]) return false;
    }
    return true;
  }).sort((a, b) => compare(a, b) || String(a.id).localeCompare(String(b.id)));
}

export function ordersToCsv(orders) {
  const cell = (value) => {
    let text = String(value ?? '');
    if (/^(?:\s*[=+@-]|[\t\r\n])/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const rows = [['Order ID', 'Created at', 'Customer', 'Items', 'Total', 'Method', 'Payment']];
  for (const order of orders) {
    rows.push([order.id, order.createdAt, customerName(order), itemCount(order),
      order.amount == null ? '' : Number(order.amount).toFixed(2),
      order.paymentType === 'Online' ? 'Stripe' : order.paymentType,
      order.isPaid === true ? 'Paid' : order.isPaid === false ? 'Unpaid' : 'Unknown']);
  }
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
