import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { customerName, itemCount } from './orderViewModel';

const button = 'rounded-md border border-stone-300 px-3 py-2 hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-emerald-700';
const section = 'space-y-2 border-b border-stone-200 pb-4';
const dates = new Intl.DateTimeFormat(undefined, { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' });
const cents = (value) => value != null && Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : null;

export default function OrderDetailsDrawer({ order, currency, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const date = Number.isFinite(Date.parse(order.createdAt)) ? dates.format(new Date(order.createdAt)) + ' (Los Angeles)' : 'Unavailable';
  const money = (value) => value == null ? 'Unavailable' : (currency || '') + (value / 100).toFixed(2);
  const address = order.address ?? {};
  const shipping = [address.street, [address.city, address.state, address.zipcode].filter(Boolean).join(' '), address.country].filter(Boolean);
  const items = (order.items ?? []).map((item) => {
    const regular = cents(item.price);
    const unit = cents(item.offerPrice) ?? regular;
    const quantity = Number(item.quantity);
    return { item, regular, unit, total: unit != null && Number.isInteger(quantity) && quantity > 0 ? unit * quantity : null };
  });
  const subtotal = items.length && items.every(({ total }) => total != null)
    ? items.reduce((sum, line) => sum + line.total, 0) : null;
  async function copy(value, label) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(label + ' copied');
    } catch {
      toast.error('Could not copy ' + label.toLowerCase());
    }
  }
  return <dialog ref={dialog} aria-labelledby="order-detail-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-white p-0 text-stone-800 shadow-xl backdrop:bg-stone-950/40 sm:w-[34rem]">
    <header className="sticky top-0 flex justify-between gap-3 border-b border-stone-200 bg-white p-5">
      <div className="min-w-0">
        <h2 id="order-detail-title" className="text-xl font-semibold">Order details</h2>
        <p className="break-all text-sm">#{order.id}</p><p className="text-sm">{date}</p>
      </div>
      <button type="button" className={button + ' self-start'} onClick={onClose}>Close</button>
    </header>
    <div className="space-y-5 p-5 text-sm">
      <section className={section}>
        <h3 className="font-semibold">Order summary</h3>
        <dl className="grid grid-cols-2 gap-3">
          {[
            ['Order total', money(cents(order.amount))],
            ['Total items', itemCount(order) ?? 'Unavailable'],
            ['Payment method', order.paymentType === 'Online' ? 'Stripe' : order.paymentType === 'COD' ? 'Cash on delivery' : order.paymentType || 'Unknown'],
            ['Payment status', order.isPaid === true ? 'Paid' : order.isPaid === false ? 'Unpaid' : 'Unknown'],
            ['Fulfillment', 'Not tracked'],
            ['Recorded order status', order.status || 'Unavailable'],
          ].map(([label, value]) => <div key={label}><dt className="text-stone-600">{label}</dt><dd className="font-medium">{value}</dd></div>)}
        </dl>
      </section>
      <section className={section}>
        <h3 className="font-semibold">Purchased products</h3>
        {items.length ? <ul className="divide-y divide-stone-100">
          {items.map(({ item, regular, unit, total }, index) => <li key={`${item.id}-${index}`} className="flex items-start gap-3 py-3">
            {item.image?.[0] && <img src={item.image[0]} alt="" loading="lazy" className="size-10 shrink-0 rounded object-cover" />}
            <div className="min-w-0 flex-1 break-words">
              <p className="font-medium">{item.name || 'Product name unavailable'}</p>
              <p className="text-stone-600">Qty {item.quantity ?? '-'} at {money(unit)}
                {regular != null && unit < regular && ` (regular: ${money(regular)})`}</p>
            </div>
            <p className="font-medium">{money(total)}</p>
          </li>)}
        </ul> : <p>No item details available.</p>}
        <dl>
          <div className="flex justify-between gap-3"><dt>Merchandise subtotal</dt><dd>{money(subtotal)}</dd></div>
          <div className="flex justify-between gap-3 font-semibold"><dt>Stored order total</dt><dd>{money(cents(order.amount))}</dd></div>
        </dl>
        <p className="text-xs text-stone-600">Tax and delivery are not available as separate stored amounts.</p>
      </section>
      <section className={section}>
        <h3 className="font-semibold">Shipping contact</h3>
        <p>{customerName(order) || 'Name unavailable'}</p>
        {address.email && <p className="break-all">{address.email}</p>}
        {address.phone && <div className="flex flex-wrap items-center gap-2">{address.phone}
          <button type="button" className={button} onClick={() => copy(address.phone, 'Phone number')}>Copy phone</button>
        </div>}
        {shipping.length ? <div className="flex flex-wrap items-start gap-2">
          <address className="not-italic">{shipping.map((line, index) => <div key={index}>{line}</div>)}</address>
          <button type="button" className={button} onClick={() => copy(shipping.join('\n'), 'Shipping address')}>Copy address</button>
        </div> : <p>Shipping address unavailable.</p>}
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Activity</h3>
        {date !== 'Unavailable' && <p>Order record created: {date}</p>}
        <p className="text-stone-600">Detailed activity and payment timestamps are not available.</p>
      </section>
    </div>
  </dialog>;
}
