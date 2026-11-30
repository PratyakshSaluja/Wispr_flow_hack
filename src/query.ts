// Pure queries over the demo data: URL <-> filters, list rows, summaries, inventory, reports, money.
import { CAMPAIGNS, CITIES, COURIERS, NOW, ORDERS, PRODUCTS, STATUS_LABEL } from './data';
import type {
  AdChannel, Campaign, Channel, FilterKey, Filters, GroupKey, ListPage, Order, Page, Payment, Product,
  RangeKey, SortKey, Status, Tag,
} from './types';

export const PAGE_SIZE = 25;

export const PAGE_PATH: Record<Page, string> = {
  overview: '/app',
  orders: '/orders',
  deliveries: '/deliveries',
  inventory: '/inventory',
  campaigns: '/campaigns',
  report: '/report',
  journeys: '/journeys',
  returns: '/returns',
  cart: '/cart',
};

export function pageFromPath(pathname: string): Page {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const hit = (Object.keys(PAGE_PATH) as Page[]).find((p) => PAGE_PATH[p] === clean);
  return hit ?? 'overview';
}

// ---------- filters <-> URL ----------

const STATUSES = Object.keys(STATUS_LABEL) as Status[];
const SORTS: readonly SortKey[] = ['date.desc', 'date.asc', 'amount.desc', 'amount.asc', 'attempts.desc'];
const GROUPS: readonly GroupKey[] = ['city', 'courier', 'product', 'payment', 'status'];
const NAMED_RANGES = ['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month'];
/** Stable key order used by writeFilters and the filter chips. */
const KEY_ORDER: readonly FilterKey[] = [
  'status', 'courier', 'pay', 'channel', 'city', 'product', 'range', 'attempts', 'min', 'max', 'stuck', 'tag', 'sort', 'group',
];

function isRange(r: string): boolean {
  if (NAMED_RANGES.includes(r)) return true;
  const m = /^(\d{1,3})d$/.exec(r);
  return !!m && Number(m[1]) >= 1 && Number(m[1]) <= 365;
}
function cityName(v: string): string | undefined {
  const q = v.trim().toLowerCase();
  return CITIES.find((c) => c.name.toLowerCase() === q || c.aliases.includes(q))?.name;
}
function num(v: string | null): number | undefined {
  if (v === null || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function readFilters(params: URLSearchParams): Filters {
  const f: Filters = {};
  const status = params.get('status');
  if (status) {
    const list = [...new Set(status.split(',').map((s) => s.trim()))].filter((s): s is Status => STATUSES.includes(s as Status));
    if (list.length) f.status = list;
  }
  const courier = params.get('courier');
  if (courier) {
    const c = COURIERS.find((x) => x.toLowerCase() === courier.trim().toLowerCase());
    if (c) f.courier = c;
  }
  const pay = params.get('pay');
  if (pay === 'cod' || pay === 'prepaid') f.pay = pay;
  const channel = params.get('channel');
  if (channel === 'shopify' || channel === 'amazon') f.channel = channel;
  const city = params.get('city');
  if (city) {
    const c = cityName(city);
    if (c) f.city = c;
  }
  const product = params.get('product');
  if (product) {
    const p = productBySku(product);
    if (p) f.product = p.sku;
  }
  const range = params.get('range');
  if (range && isRange(range)) f.range = range;
  const attempts = num(params.get('attempts'));
  if (attempts !== undefined && Number.isInteger(attempts) && attempts >= 1 && attempts <= 10) f.attempts = attempts;
  const min = num(params.get('min'));
  if (min !== undefined) f.min = min;
  const max = num(params.get('max'));
  if (max !== undefined) f.max = max;
  const stuck = params.get('stuck');
  if (stuck === '1' || stuck === 'true') f.stuck = true;
  const tag = params.get('tag');
  if (tag === 'reattempt' || tag === 'call') f.tag = tag;
  const sort = params.get('sort');
  if (sort && SORTS.includes(sort as SortKey)) f.sort = sort as SortKey;
  const group = params.get('group');
  if (group && GROUPS.includes(group as GroupKey)) f.group = group as GroupKey;
  return f;
}

function filterValue(f: Filters, k: FilterKey): string | undefined {
  const v = f[k];
  if (v === undefined || v === null) return undefined;
  if (k === 'status') return Array.isArray(v) && v.length ? v.join(',') : undefined;
  if (k === 'stuck') return v === true ? '1' : undefined;
  return String(v);
}

export function writeFilters(f: Filters): string {
  const parts: string[] = [];
  for (const k of KEY_ORDER) {
    const v = filterValue(f, k);
    if (v !== undefined && v !== '') parts.push(`${k}=${k === 'status' ? v : encodeURIComponent(v)}`);
  }
  return parts.join('&');
}

export function listUrl(page: ListPage, f: Filters, extra?: Record<string, string>): string {
  const parts = writeFilters(f) ? [writeFilters(f)] : [];
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (v !== '') parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }
  return PAGE_PATH[page] + (parts.length ? `?${parts.join('&')}` : '');
}

// ---------- dates ----------

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Inclusive bounds on placedAt. Weeks start on Monday. 'Nd' = the last N days including today. */
export function rangeBounds(range: RangeKey, now: Date = NOW): { from: Date; to: Date } | null {
  const sod = startOfDay(now);
  const endOf = (start: Date) => new Date(start.getTime() - 1);
  const monday = addDays(sod, -((sod.getDay() + 6) % 7));
  const firstOfMonth = new Date(sod.getFullYear(), sod.getMonth(), 1);
  switch (range) {
    case 'today':
      return { from: sod, to: now };
    case 'yesterday':
      return { from: addDays(sod, -1), to: endOf(sod) };
    case 'this_week':
      return { from: monday, to: now };
    case 'last_week':
      return { from: addDays(monday, -7), to: endOf(monday) };
    case 'this_month':
      return { from: firstOfMonth, to: now };
    case 'last_month':
      return { from: new Date(sod.getFullYear(), sod.getMonth() - 1, 1), to: endOf(firstOfMonth) };
  }
  const m = /^(\d{1,3})d$/.exec(range);
  if (!m || !isRange(range)) return null;
  return { from: addDays(sod, -(Number(m[1]) - 1)), to: now };
}

export function rangeLabel(range: RangeKey): string {
  const named: Record<string, string> = {
    today: 'today', yesterday: 'yesterday', this_week: 'this week', last_week: 'last week',
    this_month: 'this month', last_month: 'last month',
  };
  if (named[range]) return named[range];
  const m = /^(\d{1,3})d$/.exec(range);
  if (m) return m[1] === '1' ? 'today' : `last ${m[1]} days`;
  return range;
}

const OPEN: ReadonlySet<Status> = new Set(['in_transit', 'out_for_delivery', 'ndr']);
/** An open parcel (in transit, out for delivery or failed delivery) with no scan for 3+ days. */
export function isStuck(o: Order, now: Date = NOW): boolean {
  return OPEN.has(o.status) && now.getTime() - Date.parse(o.lastScanAt) >= 3 * 24 * 3_600_000;
}

// ---------- rows ----------

function inRange(o: Order, b: { from: Date; to: Date } | null): boolean {
  if (!b) return true;
  const t = Date.parse(o.placedAt);
  return t >= b.from.getTime() && t <= b.to.getTime();
}

/** Rows of a list page: deliveries hides pending and cancelled. Filtered, then sorted (default date.desc). */
export function rowsFor(page: ListPage, f: Filters, tags: ReadonlyMap<number, Tag>): Order[] {
  const bounds = f.range ? rangeBounds(f.range) : null;
  const rows = ORDERS.filter(
    (o) =>
      (page === 'orders' || (o.status !== 'pending' && o.status !== 'cancelled')) &&
      (!f.status?.length || f.status.includes(o.status)) &&
      (!f.courier || o.courier === f.courier) &&
      (!f.pay || o.payment === f.pay) &&
      (!f.channel || o.channel === f.channel) &&
      (!f.city || o.city === f.city) &&
      (!f.product || o.sku === f.product) &&
      inRange(o, bounds) &&
      (f.attempts === undefined || o.attempts >= f.attempts) &&
      (f.min === undefined || o.amount >= f.min) &&
      (f.max === undefined || o.amount <= f.max) &&
      (!f.stuck || isStuck(o)) &&
      (!f.tag || tags.get(o.id) === f.tag),
  );
  const byDate = (a: Order, b: Order) => Date.parse(b.placedAt) - Date.parse(a.placedAt) || b.id - a.id;
  const cmp: Record<SortKey, (a: Order, b: Order) => number> = {
    'date.desc': byDate,
    'date.asc': (a, b) => -byDate(a, b),
    'amount.desc': (a, b) => b.amount - a.amount || byDate(a, b),
    'amount.asc': (a, b) => a.amount - b.amount || byDate(a, b),
    'attempts.desc': (a, b) => b.attempts - a.attempts || byDate(a, b),
  };
  return rows.sort(cmp[f.sort ?? 'date.desc']);
}

/** revenue leaves out cancelled orders; rtoRate = rto / (delivered + rto), rto includes rto_delivered. */
export interface Summary { count: number; revenue: number; delivered: number; rto: number; ndr: number; rtoRate: number | null }

const worth = (o: Order) => (o.status === 'cancelled' ? 0 : o.amount);
const isRto = (s: Status) => s === 'rto' || s === 'rto_delivered';

export function summarise(rows: readonly Order[]): Summary {
  let revenue = 0, delivered = 0, rto = 0, ndr = 0;
  for (const o of rows) {
    revenue += worth(o);
    if (o.status === 'delivered') delivered++;
    else if (isRto(o.status)) rto++;
    else if (o.status === 'ndr') ndr++;
  }
  return { count: rows.length, revenue, delivered, rto, ndr, rtoRate: delivered + rto ? rto / (delivered + rto) : null };
}

const PAY_LABEL: Record<Payment, string> = { cod: 'COD', prepaid: 'Prepaid' };
const CHANNEL_LABEL: Record<Channel, string> = { shopify: 'Website', amazon: 'Amazon' };

export function groupRows(rows: readonly Order[], by: GroupKey): { key: string; label: string; count: number; revenue: number }[] {
  const map = new Map<string, { key: string; label: string; count: number; revenue: number }>();
  for (const o of rows) {
    const key = by === 'city' ? o.city : by === 'courier' ? o.courier : by === 'product' ? o.sku : by === 'payment' ? o.payment : o.status;
    const label =
      by === 'product' ? o.product : by === 'payment' ? PAY_LABEL[o.payment] : by === 'status' ? STATUS_LABEL[o.status] : key;
    const g = map.get(key) ?? { key, label, count: 0, revenue: 0 };
    g.count++;
    g.revenue += worth(o);
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.revenue - a.revenue || a.label.localeCompare(b.label));
}

// ---------- chips ----------

const SORT_LABEL: Record<SortKey, string> = {
  'date.desc': 'Newest first', 'date.asc': 'Oldest first', 'amount.desc': 'Highest amount',
  'amount.asc': 'Lowest amount', 'attempts.desc': 'Most attempts',
};
const GROUP_LABEL: Record<GroupKey, string> = {
  city: 'By city', courier: 'By courier', product: 'By product', payment: 'By payment', status: 'By status',
};

function sameSet(a: readonly Status[], b: readonly Status[]): boolean {
  return a.length === b.length && a.every((s) => b.includes(s));
}
function statusLabel(list: readonly Status[]): string {
  if (sameSet(list, ['rto', 'rto_delivered'])) return 'Returns';
  if (sameSet(list, ['in_transit', 'out_for_delivery', 'ndr'])) return 'Not delivered';
  return list.map((s) => STATUS_LABEL[s]).join(' or ');
}

function chipLabel(f: Filters, k: FilterKey): string | undefined {
  switch (k) {
    case 'status': return f.status?.length ? statusLabel(f.status) : undefined;
    case 'courier': return f.courier;
    case 'pay': return f.pay ? PAY_LABEL[f.pay] : undefined;
    case 'channel': return f.channel ? CHANNEL_LABEL[f.channel] : undefined;
    case 'city': return f.city;
    case 'product': return f.product ? (productBySku(f.product)?.name ?? f.product) : undefined;
    case 'range': return f.range ? rangeLabel(f.range) : undefined;
    case 'attempts': return f.attempts !== undefined ? `${f.attempts}+ attempts` : undefined;
    case 'min': return f.min !== undefined ? `At least ${money(f.min)}` : undefined;
    case 'max': return f.max !== undefined ? `Up to ${money(f.max)}` : undefined;
    case 'stuck': return f.stuck ? 'Stuck 3+ days' : undefined;
    case 'tag': return f.tag === 'reattempt' ? 'Marked for reattempt' : f.tag === 'call' ? 'Call list' : undefined;
    case 'sort': return f.sort && f.sort !== 'date.desc' ? SORT_LABEL[f.sort] : undefined;
    case 'group': return f.group ? GROUP_LABEL[f.group] : undefined;
  }
}

/** Chips with the filter key each one removes. Default sort (newest first) is not shown. */
export function filterChips(f: Filters): { key: FilterKey; label: string }[] {
  const out: { key: FilterKey; label: string }[] = [];
  for (const key of KEY_ORDER) {
    const label = chipLabel(f, key);
    if (label) out.push({ key, label });
  }
  return out;
}

export function describeFilters(f: Filters): string[] {
  return filterChips(f).map((c) => c.label);
}

// ---------- lookups ----------

const ORDER_BY_ID = new Map(ORDERS.map((o) => [o.id, o]));
export function findOrder(id: number): Order | undefined {
  return ORDER_BY_ID.get(id);
}
export function productBySku(sku: string): Product | undefined {
  const q = sku.trim().toUpperCase();
  return PRODUCTS.find((p) => p.sku === q);
}

// ---------- inventory ----------

/** low = cover under 10 days */
export interface StockRow { product: Product; sold7: number; perDay: number; daysCover: number | null; low: boolean }

export function inventoryRows(): StockRow[] {
  const b = rangeBounds('7d');
  return PRODUCTS.map((product) => {
    const sold7 = ORDERS.filter((o) => o.sku === product.sku && o.status !== 'cancelled' && inRange(o, b)).reduce((s, o) => s + o.qty, 0);
    const perDay = Math.round((sold7 / 7) * 10) / 10;
    const daysCover = sold7 > 0 ? Math.round(product.stock / (sold7 / 7)) : null;
    return { product, sold7, perDay, daysCover, low: daysCover !== null && daysCover < 10 };
  }).sort((a, b) => (a.daysCover ?? Infinity) - (b.daysCover ?? Infinity));
}

// ---------- campaigns ----------

type CampaignMetric = 'roas' | 'spend' | 'revenue' | 'orders';

/** sort: 'roas.desc' default; metric roas|spend|revenue|orders, direction asc|desc. roas rounded to 2 decimals. */
export function campaignRows(channel?: AdChannel, sort?: string): (Campaign & { roas: number })[] {
  const m = /^(roas|spend|revenue|orders)\.(asc|desc)$/.exec(sort ?? '');
  const metric = (m?.[1] ?? 'roas') as CampaignMetric;
  const dir = m?.[2] === 'asc' ? 1 : -1;
  return CAMPAIGNS.filter((c) => !channel || c.channel === channel)
    .map((c) => ({ ...c, roas: Math.round((c.revenue / c.spend) * 100) / 100 }))
    .sort((a, b) => dir * (a[metric] - b[metric]) || b.revenue - a.revenue);
}

// ---------- report ----------

export interface DayReport { range: RangeKey; orders: number; revenue: number; shipped: number; delivered: number; ndr: number; rto: number; stuck: number; cod: number; prepaid: number }

/** Orders placed in the range (unknown ranges fall back to today); stuck = stuck right now. */
export function reportFor(range: RangeKey): DayReport {
  const b = rangeBounds(range) ?? rangeBounds('today');
  const rows = ORDERS.filter((o) => inRange(o, b));
  const s = summarise(rows);
  return {
    range,
    orders: rows.length,
    revenue: s.revenue,
    shipped: rows.filter((o) => o.status !== 'pending' && o.status !== 'cancelled').length,
    delivered: s.delivered,
    ndr: s.ndr,
    rto: s.rto,
    stuck: ORDERS.filter((o) => isStuck(o)).length,
    cod: rows.filter((o) => o.payment === 'cod').length,
    prepaid: rows.filter((o) => o.payment === 'prepaid').length,
  };
}

// ---------- money ----------

/** Indian digit grouping without relying on Intl data: 124300 -> '1,24,300'. */
function groupIndian(n: number): string {
  const s = String(Math.round(Math.abs(n)));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return (n < 0 && Math.round(Math.abs(n)) !== 0 ? '-' : '') + grouped;
}

export function money(n: number): string {
  const g = groupIndian(n);
  return g.startsWith('-') ? `-₹${g.slice(1)}` : `₹${g}`;
}

export function moneySpoken(n: number): string {
  const v = Math.round(n);
  const trim = (x: number) => x.toFixed(2).replace(/\.?0+$/, '');
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e7 || Number(trim(abs / 1e5)) >= 100) return `${sign}${trim(abs / 1e7)} crore rupees`;
  if (abs >= 1e5) return `${sign}${trim(abs / 1e5)} lakh rupees`;
  return `${groupIndian(v)} rupees`;
}
