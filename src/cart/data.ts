// Brik Cart demo data: the slide-out cart on the storefront, day by day for the same 45 days as ORDERS.
// The bottom of the funnel is the real storefront orders (ORDERS with channel 'shopify'); every step
// above it is generated from seeded ratios. Seeded PRNG with a fixed seed, so it is stable within a day.
import { CITIES, NOW, ORDERS, PRODUCTS } from '../data';
import type { Order } from '../types';

export type Device = 'mobile' | 'desktop';
export type Source = 'meta' | 'google' | 'instagram' | 'whatsapp' | 'direct';

export const DEVICES: readonly Device[] = ['mobile', 'desktop'];
export const SOURCES: readonly Source[] = ['meta', 'google', 'instagram', 'whatsapp', 'direct'];
export const DEVICE_LABEL: Record<Device, string> = { mobile: 'Mobile', desktop: 'Desktop' };
export const SOURCE_LABEL: Record<Source, string> = {
  meta: 'Meta ads', google: 'Google', instagram: 'Instagram', whatsapp: 'WhatsApp', direct: 'Direct',
};

/** Days of data, oldest first: index 0 is 44 days ago, index 44 is today. */
export const DAYS = 45;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(31102026);
const between = (lo: number, hi: number) => lo + rng() * (hi - lo);
/** Stochastic rounding: unbiased for the small numbers of one device, source and day. */
const sround = (x: number) => Math.floor(Math.max(0, x) + rng());
function weighted<T>(items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [v, w] of items) {
    r -= w;
    if (r < 0) return v;
  }
  return (items[items.length - 1] as readonly [T, number])[0];
}

function dayStart(daysAgo: number): number {
  const x = new Date(NOW);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - daysAgo);
  return x.getTime();
}
/** Start of each day bucket, oldest first. */
export const DAY_STARTS: readonly number[] = Array.from({ length: DAYS }, (_, i) => dayStart(DAYS - 1 - i));
export const DATA_START = DAY_STARTS[0] ?? 0;
const DAY_INDEX = new Map(DAY_STARTS.map((t, i) => [t, i]));
const bucketOf = (ms: number): number => {
  const x = new Date(ms);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};

// ---------- funnel ratios ----------

const DEVICE_SHARE: Record<Device, number> = { mobile: 0.8, desktop: 0.2 };
const SOURCE_SHARE: Record<Source, number> = { meta: 0.34, google: 0.23, instagram: 0.19, whatsapp: 0.08, direct: 0.16 };
/** Step-to-step rates: visit -> add to cart -> open the cart -> start checkout -> order. */
const RATES: Record<Device, { add: number; open: number; checkout: number; order: number }> = {
  mobile: { add: 0.082, open: 0.84, checkout: 0.47, order: 0.63 },
  desktop: { add: 0.105, open: 0.9, checkout: 0.58, order: 0.71 },
};
/** Traffic quality: multiplies the add-to-cart rate, and a little of the checkout-to-order rate. */
const SOURCE_INTENT: Record<Source, number> = { meta: 0.85, google: 1.12, instagram: 0.78, whatsapp: 1.45, direct: 1.25 };
const SOURCE_CLOSE: Record<Source, number> = { meta: 0.95, google: 1.02, instagram: 0.92, whatsapp: 1.1, direct: 1.05 };

const CELLS: readonly { device: Device; source: Source }[] = DEVICES.flatMap((device) => SOURCES.map((source) => ({ device, source })));
const cellConv = (d: Device, s: Source) => {
  const r = RATES[d];
  return r.add * SOURCE_INTENT[s] * r.open * r.checkout * Math.min(0.95, r.order * SOURCE_CLOSE[s]);
};
const cellWeight = (d: Device, s: Source) => DEVICE_SHARE[d] * SOURCE_SHARE[s] * cellConv(d, s);
const BLENDED_CONV = CELLS.reduce((sum, c) => sum + cellWeight(c.device, c.source), 0);

// ---------- cart features ----------

/** "Frequently bought together" offers shown in the cart when it holds the trigger product. */
export interface Offer {
  id: string;
  trigger: string; // sku in the cart
  addon: string; // sku offered
  price: number; // offer price of the add-on
  addRate: number; // share of carts that see it and add it
  buyRate: number; // share of orders with the trigger that bought it
}
export const OFFERS: readonly Offer[] = [
  { id: 'fbt-1', trigger: 'RUG-JUTE-46', addon: 'CUS-COT-5', price: 699, addRate: 0.27, buyRate: 0.42 },
  { id: 'fbt-2', trigger: 'BED-BLK-Q', addon: 'THR-HND', price: 1499, addRate: 0.19, buyRate: 0.3 },
  { id: 'fbt-3', trigger: 'LMP-CANE', addon: 'PLT-CER-3', price: 1099, addRate: 0.2, buyRate: 0.3 },
  { id: 'fbt-4', trigger: 'THR-HND', addon: 'CUS-COT-5', price: 699, addRate: 0.18, buyRate: 0.28 },
  { id: 'fbt-5', trigger: 'CUR-LIN-2', addon: 'CUS-COT-5', price: 699, addRate: 0.15, buyRate: 0.24 },
  { id: 'fbt-6', trigger: 'PLT-CER-3', addon: 'CUS-COT-5', price: 699, addRate: 0.13, buyRate: 0.2 },
  { id: 'fbt-7', trigger: 'CUS-COT-5', addon: 'BED-BLK-Q', price: 1349, addRate: 0.11, buyRate: 0.18 },
  { id: 'fbt-8', trigger: 'MIR-BRS-24', addon: 'LMP-CANE', price: 1899, addRate: 0.1, buyRate: 0.16 },
];
const productName = (sku: string) => PRODUCTS.find((p) => p.sku === sku)?.name ?? sku;
export const offerName = (o: Offer): string => `${productName(o.addon)} with the ${productName(o.trigger)}`;

/** The free-gift progress bar in the cart. */
export interface GiftTier {
  id: string;
  label: string;
  at: number; // cart value that unlocks it
}
export const GIFT_TIERS: readonly GiftTier[] = [
  { id: 'ship', label: 'Free shipping', at: 999 },
  { id: 'gift', label: 'Free gift', at: 2499 },
  { id: 'off', label: '10% off', at: 3999 },
];

export const COUPONS: readonly (readonly [string, number])[] = [['WELCOME10', 5], ['FESTIVE15', 3], ['BRIK200', 2]];

// ---------- storefront orders, with what the cart knows about them ----------

export interface CartOrder {
  id: number;
  day: number; // index into DAY_STARTS
  device: Device;
  source: Source;
  amount: number; // the order's own amount, as in ORDERS
  addon?: { offer: string; price: number };
  total: number; // amount plus the add-on
  coupon?: string;
  /** Set when a WhatsApp reminder brought this shopper back to an abandoned cart. */
  recoveredFrom?: string;
}

const HOUR = 3_600_000;
const storefront: Order[] = ORDERS.filter((o) => o.channel === 'shopify' && DAY_INDEX.has(bucketOf(Date.parse(o.placedAt))))
  .slice()
  .sort((a, b) => Date.parse(a.placedAt) - Date.parse(b.placedAt) || a.id - b.id);

const productShare = new Map<string, number>();
for (const o of storefront) productShare.set(o.sku, (productShare.get(o.sku) ?? 0) + 1);
for (const [k, v] of productShare) productShare.set(k, v / Math.max(1, storefront.length));
const PRODUCT_WEIGHTS = PRODUCTS.map((p) => [p, productShare.get(p.sku) ?? 0.05] as const);

interface Link { order: Order; at: number; device: Device; source: Source }
const recoveredLinks: Link[] = [];

export const CART_ORDERS: readonly CartOrder[] = storefront.map((o) => {
  const day = DAY_INDEX.get(bucketOf(Date.parse(o.placedAt))) ?? 0;
  const cell = weighted(CELLS.map((c) => [c, cellWeight(c.device, c.source)] as const));
  const offer = OFFERS.find((x) => x.trigger === o.sku);
  const addonRoll = rng();
  const couponRoll = rng();
  const code = weighted(COUPONS);
  const recRoll = rng();
  const gap = between(2, 26) * HOUR;
  const co: CartOrder = { id: o.id, day, device: cell.device, source: cell.source, amount: o.amount, total: o.amount };
  if (offer && addonRoll < offer.buyRate) {
    co.addon = { offer: offer.id, price: offer.price };
    co.total += offer.price;
  }
  if (couponRoll < 0.3) co.coupon = code;
  const at = Date.parse(o.placedAt) - gap;
  if (recRoll < 0.1 && at >= DATA_START) {
    co.recoveredFrom = `C${o.id}`;
    recoveredLinks.push({ order: o, at, device: cell.device, source: cell.source });
  }
  return co;
});

// ---------- the funnel, per day, device and source ----------

export interface CartDay {
  day: number;
  device: Device;
  source: Source;
  sessions: number;
  added: number;
  opened: number;
  checkout: number;
  orders: number;
  offerShown: number[]; // per OFFERS index
  offerAdded: number[];
}

const key = (day: number, d: Device, s: Source) => `${day}|${d}|${s}`;
const ordersByCell = new Map<string, number>();
for (const o of CART_ORDERS) ordersByCell.set(key(o.day, o.device, o.source), (ordersByCell.get(key(o.day, o.device, o.source)) ?? 0) + 1);
const linksByCell = new Map<string, Link[]>();
for (const l of recoveredLinks) {
  const k = key(DAY_INDEX.get(bucketOf(l.at)) ?? 0, l.device, l.source);
  linksByCell.set(k, [...(linksByCell.get(k) ?? []), l]);
}
const boughtByCell = new Map<string, number>();
for (const o of CART_ORDERS) {
  if (!o.addon) continue;
  const k = `${key(o.day, o.device, o.source)}|${o.addon.offer}`;
  boughtByCell.set(k, (boughtByCell.get(k) ?? 0) + 1);
}
const ordersPerDay = Array.from({ length: DAYS }, () => 0);
for (const o of CART_ORDERS) ordersPerDay[o.day] = (ordersPerDay[o.day] ?? 0) + 1;

export const CART_DAYS: readonly CartDay[] = DAY_STARTS.flatMap((_, day) => {
  const visits = (Math.max(ordersPerDay[day] ?? 0, 0.6) / BLENDED_CONV) * between(0.93, 1.07);
  return CELLS.map(({ device, source }): CartDay => {
    const r = RATES[device];
    const orders = ordersByCell.get(key(day, device, source)) ?? 0;
    const links = linksByCell.get(key(day, device, source))?.length ?? 0;
    // expected size of every step for this cell, from the visits
    const eS = visits * DEVICE_SHARE[device] * SOURCE_SHARE[source] * between(0.88, 1.12);
    const eA = eS * r.add * SOURCE_INTENT[source];
    const eO = eA * r.open;
    const eC = eO * r.checkout;
    const eP = eC * Math.min(0.95, r.order * SOURCE_CLOSE[source]);
    // built up from the real orders, so every step clears the one below it and the ratios stay unbiased
    const checkout = orders + Math.max(links, sround((eC - eP) * between(0.85, 1.15)));
    const opened = checkout + sround((eO - eC) * between(0.9, 1.1));
    const added = opened + sround((eA - eO) * between(0.85, 1.15));
    const sessions = added + sround((eS - eA) * between(0.95, 1.05));
    const offerShown: number[] = [];
    const offerAdded: number[] = [];
    OFFERS.forEach((o) => {
      const bought = boughtByCell.get(`${key(day, device, source)}|${o.id}`) ?? 0;
      const shown = Math.max(bought, sround(opened * (productShare.get(o.trigger) ?? 0) * between(0.85, 1.15)));
      offerShown.push(shown);
      offerAdded.push(Math.min(shown, Math.max(bought, sround(shown * o.addRate))));
    });
    return { day, device, source, sessions, added, opened, checkout, orders, offerShown, offerAdded };
  });
});

// ---------- abandoned carts ----------

export type Reminder = 'recovered' | 'sent' | 'waiting' | 'none';
export interface AbandonedCart {
  id: string;
  at: string; // ISO, last seen
  day: number;
  device: Device;
  source: Source;
  step: 'cart' | 'checkout'; // where they stopped
  items: { sku: string; name: string; price: number }[];
  value: number;
  name?: string; // first name, when known
  city?: string;
  reminder: Reminder;
  orderId?: number; // the order a recovered cart turned into
}

const FIRST = [
  'Aditi', 'Kabir', 'Ishita', 'Rohit', 'Sana', 'Yash', 'Mitali', 'Arnav', 'Pallavi', 'Dev', 'Ira', 'Naveen', 'Ruchi', 'Tarun',
  'Zoya', 'Abhishek', 'Komal', 'Vivek', 'Shalini', 'Parth', 'Esha', 'Rajat', 'Megha', 'Sameer', 'Juhi', 'Anil', 'Prerna', 'Kunal',
];
const CITY_NAMES = CITIES.map((c) => c.name);

function cartItems(): { sku: string; name: string; price: number }[] {
  const roll = rng();
  const n = roll < 0.7 ? 1 : roll < 0.95 ? 2 : 3;
  const out: { sku: string; name: string; price: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const p = weighted(PRODUCT_WEIGHTS); // fixed number of draws
    if (i < n && !out.some((x) => x.sku === p.sku)) out.push({ sku: p.sku, name: p.name, price: p.price });
  }
  return out;
}

function timeIn(day: number): number {
  const start = DAY_STARTS[day] ?? DATA_START;
  const f = rng();
  if (day === DAYS - 1) return start + f * Math.max(60_000, NOW.getTime() - start - 4 * 60_000);
  return start + 7 * HOUR + f * 17 * HOUR;
}

const abandoned: AbandonedCart[] = [];
let seq = 0;
for (const c of CART_DAYS) {
  const links = linksByCell.get(key(c.day, c.device, c.source)) ?? [];
  for (const l of links) {
    const [first] = l.order.customer.split(' ');
    abandoned.push({
      id: `C${l.order.id}`, at: new Date(l.at).toISOString(), day: c.day, device: c.device, source: c.source, step: 'checkout',
      items: [{ sku: l.order.sku, name: l.order.product, price: l.order.amount }], value: l.order.amount,
      name: first, city: l.order.city, reminder: 'recovered', orderId: l.order.id,
    });
  }
  const atCheckout = c.checkout - c.orders - links.length;
  const atCart = c.opened - c.checkout;
  for (let i = 0; i < atCheckout + atCart; i++) {
    const step = i < atCheckout ? 'checkout' : 'cart';
    const items = cartItems();
    const at = timeIn(c.day);
    const known = rng() < (step === 'checkout' ? 0.9 : 0.25);
    const name = FIRST[Math.floor(rng() * FIRST.length)] ?? 'Guest';
    const city = CITY_NAMES[Math.floor(rng() * CITY_NAMES.length)] ?? 'Delhi';
    const cart: AbandonedCart = {
      id: `A${String(++seq).padStart(4, '0')}`, at: new Date(at).toISOString(), day: c.day, device: c.device, source: c.source, step,
      items, value: items.reduce((s, x) => s + x.price, 0),
      reminder: !known ? 'none' : NOW.getTime() - at < HOUR ? 'waiting' : 'sent',
    };
    if (known) {
      cart.name = name;
      cart.city = city;
    }
    abandoned.push(cart);
  }
}

/** Carts opened (or taken to checkout) that did not turn into an order in that visit. Newest first. */
export const ABANDONED: readonly AbandonedCart[] = abandoned.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
