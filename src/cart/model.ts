// Cart analytics: URL state <-> filters, and every number the page and the voice replies show.
import { rangeBounds, rangeLabel } from '../query';
import {
  ABANDONED, CART_DAYS, CART_ORDERS, COUPONS, DATA_START, DAY_STARTS, DEVICE_LABEL, DEVICES, GIFT_TIERS, OFFERS, offerName,
  SOURCE_LABEL, SOURCES, type AbandonedCart, type CartOrder, type Device, type Offer, type Source,
} from './data';

export type CartView = 'funnel' | 'abandoned' | 'addons';
export const VIEWS: readonly CartView[] = ['funnel', 'abandoned', 'addons'];
export const DEFAULT_RANGE = '7d';

/** Everything the cart screen shows lives in these URL params. */
export interface CartState {
  range: string;
  device?: Device;
  source?: Source;
  view: CartView;
  min?: number; // abandoned carts worth at least this
  compare: boolean;
}

export const isDevice = (v: string | null | undefined): v is Device => !!v && (DEVICES as readonly string[]).includes(v);
export const isSource = (v: string | null | undefined): v is Source => !!v && (SOURCES as readonly string[]).includes(v);

export function readCart(p: URLSearchParams): CartState {
  const range = p.get('range');
  const view = p.get('view');
  const min = Number(p.get('min'));
  const s: CartState = {
    range: range && rangeBounds(range) ? range : DEFAULT_RANGE,
    view: view && (VIEWS as readonly string[]).includes(view) ? (view as CartView) : 'funnel',
    compare: p.get('compare') === '1',
  };
  const device = p.get('device');
  if (isDevice(device)) s.device = device;
  const source = p.get('source');
  if (isSource(source)) s.source = source;
  if (p.get('min') && Number.isFinite(min) && min > 0) s.min = Math.round(min);
  return s;
}

/** '/cart' plus the params that differ from the defaults, in a stable order. */
export function cartUrl(s: CartState): string {
  const parts: string[] = [];
  if (s.range !== DEFAULT_RANGE) parts.push(`range=${encodeURIComponent(s.range)}`);
  if (s.device) parts.push(`device=${s.device}`);
  if (s.source) parts.push(`source=${s.source}`);
  if (s.view !== 'funnel') parts.push(`view=${s.view}`);
  if (s.min) parts.push(`min=${s.min}`);
  if (s.compare) parts.push('compare=1');
  return `/cart${parts.length ? `?${parts.join('&')}` : ''}`;
}

// ---------- scopes ----------

/** Day buckets [first, last] (indexes into DAY_STARTS, may fall outside the data) plus the device and source filters. */
export interface Scope {
  from: number; // ms, start of the first day
  days: number; // number of day buckets
  device?: Device;
  source?: Source;
}

const sod = (ms: number) => {
  const x = new Date(ms);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};
const shiftDays = (ms: number, n: number) => {
  const x = new Date(ms);
  x.setDate(x.getDate() + n);
  return x.getTime();
};
const daysBetween = (a: number, b: number) => Math.round((sod(b) - sod(a)) / 86_400_000);

export function scopeOf(s: Pick<CartState, 'range' | 'device' | 'source'>): Scope {
  const b = rangeBounds(s.range) ?? rangeBounds(DEFAULT_RANGE);
  const from = sod(b ? b.from.getTime() : DATA_START);
  const to = b ? b.to.getTime() : Date.now();
  const sc: Scope = { from, days: daysBetween(from, to) + 1 };
  if (s.device) sc.device = s.device;
  if (s.source) sc.source = s.source;
  return sc;
}

/** The period of equal length just before. Null when it reaches back past the start of the data. */
export function prevScope(sc: Scope): Scope | null {
  const from = shiftDays(sc.from, -sc.days);
  if (from < DATA_START) return null;
  return { ...sc, from };
}

/** 'yesterday' / 'the week before' / 'the previous 7 days' */
export function prevLabel(sc: Scope, range?: string): string {
  if (range === 'today') return 'yesterday';
  if (range === 'last_week') return 'the week before';
  return sc.days === 1 ? 'the day before' : `the previous ${sc.days} days`;
}

function dayIndexes(sc: Scope): Set<number> {
  const out = new Set<number>();
  const first = daysBetween(DATA_START, sc.from);
  for (let i = first; i < first + sc.days; i++) if (i >= 0 && i < DAY_STARTS.length) out.add(i);
  return out;
}
const inCell = (sc: Scope, x: { device: Device; source: Source }) => (!sc.device || x.device === sc.device) && (!sc.source || x.source === sc.source);

// ---------- totals ----------

export interface Totals {
  sessions: number;
  added: number;
  opened: number;
  checkout: number;
  orders: number;
  revenue: number; // order totals including add-ons
  addonRevenue: number;
  addonsBought: number;
  abandoned: number;
  abandonedValue: number;
  atCheckout: number; // abandoned after starting checkout
  recovered: number;
  recoveredValue: number;
  coupons: number;
}

export const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

function ordersIn(sc: Scope): CartOrder[] {
  const days = dayIndexes(sc);
  return CART_ORDERS.filter((o) => days.has(o.day) && inCell(sc, o));
}
function abandonedIn(sc: Scope): AbandonedCart[] {
  const days = dayIndexes(sc);
  return ABANDONED.filter((a) => days.has(a.day) && inCell(sc, a));
}

export function totals(sc: Scope): Totals {
  const days = dayIndexes(sc);
  const t: Totals = {
    sessions: 0, added: 0, opened: 0, checkout: 0, orders: 0, revenue: 0, addonRevenue: 0, addonsBought: 0,
    abandoned: 0, abandonedValue: 0, atCheckout: 0, recovered: 0, recoveredValue: 0, coupons: 0,
  };
  for (const c of CART_DAYS) {
    if (!days.has(c.day) || !inCell(sc, c)) continue;
    t.sessions += c.sessions;
    t.added += c.added;
    t.opened += c.opened;
    t.checkout += c.checkout;
  }
  for (const o of ordersIn(sc)) {
    t.orders++;
    t.revenue += o.total;
    if (o.addon) {
      t.addonsBought++;
      t.addonRevenue += o.addon.price;
    }
    if (o.coupon) t.coupons++;
  }
  for (const a of abandonedIn(sc)) {
    t.abandoned++;
    t.abandonedValue += a.value;
    if (a.step === 'checkout') t.atCheckout++;
    if (a.reminder === 'recovered') {
      t.recovered++;
      t.recoveredValue += a.value;
    }
  }
  return t;
}

/** Cart conversion: orders out of opened carts. */
export const cartConversion = (t: Totals) => ratio(t.orders, t.opened);
export const aov = (t: Totals) => ratio(t.revenue, t.orders);

// ---------- funnel ----------

export type StepKey = 'sessions' | 'added' | 'opened' | 'checkout' | 'orders';
export const STEPS: readonly { key: StepKey; label: string; short: string }[] = [
  { key: 'sessions', label: 'Store visits', short: 'visits' },
  { key: 'added', label: 'Added to cart', short: 'added to cart' },
  { key: 'opened', label: 'Opened the cart', short: 'opened the cart' },
  { key: 'checkout', label: 'Started checkout', short: 'started checkout' },
  { key: 'orders', label: 'Placed an order', short: 'placed an order' },
];
/** How each drop is said out loud, keyed by the step people did NOT reach. */
export const DROP_WORDS: Record<Exclude<StepKey, 'sessions'>, string> = {
  added: 'between visiting the store and adding to cart',
  opened: 'between adding to cart and opening the cart',
  checkout: 'between opening the cart and starting checkout',
  orders: 'between starting checkout and placing the order',
};

export interface Drop {
  key: Exclude<StepKey, 'sessions'>;
  from: number;
  to: number;
  lost: number;
  rate: number; // share of the previous step that did not go on
}

/** Every step after the first, with the share that left. */
export function drops(t: Totals): Drop[] {
  const out: Drop[] = [];
  for (let i = 1; i < STEPS.length; i++) {
    const a = STEPS[i - 1];
    const b = STEPS[i];
    if (!a || !b || b.key === 'sessions') continue;
    const from = t[a.key];
    const to = t[b.key];
    out.push({ key: b.key, from, to, lost: from - to, rate: from > 0 ? (from - to) / from : 0 });
  }
  return out;
}

/** The biggest drop inside the cart (from adding to cart onward). Browsing without adding is normal and left out. */
export function biggestDrop(t: Totals): Drop | null {
  const inside = drops(t).filter((d) => d.key !== 'added' && d.from > 0);
  return inside.reduce<Drop | null>((best, d) => (!best || d.rate > best.rate ? d : best), null);
}

// ---------- daily trend ----------

export interface DayPoint {
  start: number;
  sessions: number;
  opened: number;
  orders: number;
  rate: number | null;
  inRange: boolean;
}

/** The range's days; ranges under a week show the 7 days ending on the range's last day. */
export function dailySeries(sc: Scope): DayPoint[] {
  const len = Math.max(7, sc.days);
  const lastDay = shiftDays(sc.from, sc.days - 1);
  const first = shiftDays(lastDay, -(len - 1));
  const out: DayPoint[] = [];
  for (let i = 0; i < len; i++) {
    const start = shiftDays(first, i);
    const t = totals({ ...sc, from: start, days: 1 });
    out.push({
      start, sessions: t.sessions, opened: t.opened, orders: t.orders, rate: ratio(t.orders, t.opened),
      inRange: start >= sc.from && start <= lastDay,
    });
  }
  return out;
}

/** The same number of days as dailySeries(sc), just before it (for the comparison line). Null past the data. */
export function prevSeries(sc: Scope): DayPoint[] | null {
  const len = Math.max(7, sc.days);
  const lastDay = shiftDays(sc.from, sc.days - 1);
  const from = shiftDays(lastDay, -(2 * len - 1));
  if (from < DATA_START) return null;
  return dailySeries({ ...sc, from, days: len }).map((d) => ({ ...d, inRange: true }));
}

// ---------- breakdowns ----------

export interface Breakdown {
  key: string;
  label: string;
  sessions: number;
  opened: number;
  orders: number;
  conversion: number | null; // orders / opened carts
  visitConversion: number | null; // orders / visits
  aov: number | null;
  orderShare: number | null;
}

export function breakdown(sc: Scope, by: 'device' | 'source'): Breakdown[] {
  const keys: readonly string[] = by === 'device' ? DEVICES : SOURCES;
  const all = totals(by === 'device' ? { ...sc, device: undefined } : { ...sc, source: undefined });
  return keys.map((k) => {
    const t = totals(by === 'device' ? { ...sc, device: k as Device } : { ...sc, source: k as Source });
    return {
      key: k,
      label: by === 'device' ? DEVICE_LABEL[k as Device] : SOURCE_LABEL[k as Source],
      sessions: t.sessions, opened: t.opened, orders: t.orders,
      conversion: ratio(t.orders, t.opened), visitConversion: ratio(t.orders, t.sessions), aov: aov(t),
      orderShare: ratio(t.orders, all.orders),
    };
  });
}

// ---------- add-ons, gift tiers, coupons ----------

export interface OfferRow {
  offer: Offer;
  name: string;
  shown: number;
  added: number;
  bought: number;
  revenue: number;
  addRate: number | null;
}

/** Sorted by revenue, highest first. */
export function offerRows(sc: Scope): OfferRow[] {
  const days = dayIndexes(sc);
  const orders = ordersIn(sc);
  return OFFERS.map((offer, i) => {
    let shown = 0;
    let added = 0;
    for (const c of CART_DAYS) {
      if (!days.has(c.day) || !inCell(sc, c)) continue;
      shown += c.offerShown[i] ?? 0;
      added += c.offerAdded[i] ?? 0;
    }
    const sold = orders.filter((o) => o.addon?.offer === offer.id);
    const revenue = sold.reduce((s, o) => s + (o.addon?.price ?? 0), 0);
    return { offer, name: offerName(offer), shown, added, bought: sold.length, revenue, addRate: ratio(added, shown) };
  }).sort((a, b) => b.revenue - a.revenue || b.bought - a.bought);
}

export interface TierRow {
  id: string;
  label: string;
  at: number;
  carts: number; // opened carts (ordered or abandoned) whose value reached the tier
  cartShare: number | null;
  orders: number;
  pushed: number; // orders an add-on carried over the line
  lift: number | null; // average order value above versus below the tier
}

export function tierRows(sc: Scope): TierRow[] {
  const orders = ordersIn(sc);
  const left = abandonedIn(sc);
  const opened = orders.length + left.length;
  return GIFT_TIERS.map((g) => {
    const above = orders.filter((o) => o.total >= g.at);
    const below = orders.filter((o) => o.total < g.at);
    const avg = (xs: CartOrder[]) => (xs.length ? xs.reduce((s, o) => s + o.total, 0) / xs.length : null);
    const a = avg(above);
    const b = avg(below);
    const carts = above.length + left.filter((x) => x.value >= g.at).length;
    return {
      id: g.id, label: g.label, at: g.at, carts, cartShare: ratio(carts, opened), orders: above.length,
      pushed: above.filter((o) => o.amount < g.at).length, lift: a !== null && b !== null ? a - b : null,
    };
  });
}

export function couponRows(sc: Scope): { code: string; uses: number }[] {
  const orders = ordersIn(sc);
  return COUPONS.map(([code]) => ({ code, uses: orders.filter((o) => o.coupon === code).length })).sort((a, b) => b.uses - a.uses);
}

// ---------- abandoned list ----------

export function abandonedList(sc: Scope, min?: number): AbandonedCart[] {
  return abandonedIn(sc).filter((a) => min === undefined || a.value >= min);
}

// ---------- words ----------

/** 'today', 'this week', 'in the last 7 days' */
export function whenWords(range: string): string {
  const l = rangeLabel(range);
  return /^last \d+ days$/.test(l) ? `in the ${l}` : l;
}

/** ' on mobile from Meta ads' */
export function whereWords(s: Pick<CartState, 'device' | 'source'>): string {
  return `${s.device ? ` on ${s.device}` : ''}${s.source ? ` from ${SOURCE_LABEL[s.source]}` : ''}`;
}

export const pctWords = (r: number | null): string => (r === null ? 'no' : `${(r * 100).toFixed(1).replace(/\.0$/, '')}%`);
