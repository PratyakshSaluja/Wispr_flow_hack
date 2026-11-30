// WhatsApp campaigns (one-off broadcasts to a group of customers). Demo only: nothing is ever sent.
// The data model, the customer list derived from the demo orders, words for the page and the voice,
// message wording, and four seeded past campaigns so the page is never empty.
import type { Channel, Order, Payment, RangeKey } from '../types';
import { NOW, ORDERS } from '../data';
import { money, productBySku, rangeBounds, rangeLabel } from '../query';

export interface Segment {
  pay?: Payment; city?: string; product?: string /* sku */; channel?: Channel;
  range?: RangeKey; // ordered in this window, e.g. '30d', 'last_month'
  outcome?: 'delivered' | 'returned' | 'failed'; // what happened to their order
  min?: number; // spent at least this on an order
  repeat?: boolean; // ordered more than once
  /** Extra (win-back): their LAST order is older than `range` (default 60 days). */
  lapsed?: boolean;
}
export type Offer = { kind: 'percent'; value: number } | { kind: 'flat'; value: number } | { kind: 'free_shipping' } | null;
export type Goal = 'offer' | 'restock' | 'launch' | 'winback' | 'review' | 'festive' | 'update';
export interface BroadcastStats { sent: number; delivered: number; read: number; replied: number; orders: number; revenue: number }
export interface Broadcast {
  id: string; name: string; status: 'draft' | 'scheduled' | 'sent';
  said: string; segment: Segment; goal: Goal; offer: Offer; code?: string;
  message: string; // WhatsApp text with {{name}}, {{product}}, {{code}}, {{offer}} placeholders
  sendAt?: string; // ISO, when scheduled (and when it went out, once sent)
  createdAt: string; stats?: BroadcastStats;
  /** Extra: the product the message is about (sku), e.g. the launch or restock; not who bought it. */
  product?: string;
  /** Extra: the offer only applies to orders of at least this amount. */
  minOrder?: number;
  /** Extra: festival named in the description ("Diwali"), used in festive wording. */
  festival?: string;
  /** Extra: wording style: 0 standard, 1 short, 2 friendly, 3 festive. */
  variant?: 0 | 1 | 2 | 3;
  /** Extra: true once the owner renamed it; until then the auto name follows segment/goal/offer edits. */
  named?: boolean;
}
export interface Customer { key: string; name: string; city: string; orders: number; spent: number; last: Order }

export const GOAL_LABEL: Record<Goal, string> = {
  offer: 'Offer', restock: 'Back in stock', launch: 'New launch', winback: 'Win back', review: 'Review ask', festive: 'Festive', update: 'Update',
};

// ---------------------------------------------------------------- customers

let cache: readonly Customer[] | null = null;

/** Unique customers (name + city) from the demo orders. Cancelled orders do not count as spend. */
export function customers(): readonly Customer[] {
  if (cache) return cache;
  const map = new Map<string, Customer>();
  for (const o of ORDERS) {
    // ORDERS is newest first, so the first order seen is the customer's last one
    const key = `${o.customer}|${o.city}`;
    const c = map.get(key) ?? { key, name: o.customer, city: o.city, orders: 0, spent: 0, last: o };
    c.orders++;
    if (o.status !== 'cancelled') c.spent += o.amount;
    map.set(key, c);
  }
  cache = [...map.values()];
  return cache;
}

const OUTCOME: Record<NonNullable<Segment['outcome']>, (o: Order) => boolean> = {
  delivered: (o) => o.status === 'delivered',
  returned: (o) => o.status === 'rto' || o.status === 'rto_delivered',
  failed: (o) => o.status === 'ndr' || ((o.status === 'rto' || o.status === 'rto_delivered') && o.attempts > 0),
};

/** Matching customers, biggest spenders first. */
export function audience(seg: Segment): Customer[] {
  const window = rangeBounds(seg.range ?? (seg.lapsed ? '60d' : ''));
  const ordersOf = new Map<string, Order[]>();
  for (const o of ORDERS) {
    const key = `${o.customer}|${o.city}`;
    const list = ordersOf.get(key);
    if (list) list.push(o);
    else ordersOf.set(key, [o]);
  }
  const orderMatches = (o: Order) =>
    (!seg.pay || o.payment === seg.pay) && (!seg.product || o.sku === seg.product) && (!seg.channel || o.channel === seg.channel) &&
    (!seg.outcome || OUTCOME[seg.outcome](o)) && (seg.min === undefined || o.amount >= seg.min) &&
    (seg.lapsed || !window || (Date.parse(o.placedAt) >= window.from.getTime() && Date.parse(o.placedAt) <= window.to.getTime()));
  return customers()
    .filter((c) => {
      if (seg.city && c.city !== seg.city) return false;
      if (seg.repeat && c.orders < 2) return false;
      if (seg.lapsed && window && Date.parse(c.last.placedAt) >= window.from.getTime()) return false;
      return (ordersOf.get(c.key) ?? []).some(orderMatches);
    })
    .sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- words

const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
const productName = (sku: string | undefined) => (sku ? productBySku(sku)?.name ?? sku : undefined);

function rangePhrase(r: RangeKey): string {
  const label = rangeLabel(r);
  return /^last \d+ days$/.test(label) ? `in the ${label}` : label;
}

/** "Customers who bought a Jute Area Rug in the last 30 days, Jaipur" */
export function segmentWords(seg: Segment): string {
  const lead = [seg.repeat ? 'repeat' : '', seg.pay === 'cod' ? 'COD' : seg.pay === 'prepaid' ? 'prepaid' : '', 'customers'].filter(Boolean).join(' ');
  const s = lead.charAt(0).toUpperCase() + lead.slice(1);
  const clauses: string[] = [];
  if (seg.lapsed) clauses.push(`who have not ordered ${rangePhrase(seg.range ?? '60d')}`);
  else {
    const name = productName(seg.product);
    const verb = name ? `who bought ${article(name)} ${name}` : seg.outcome || seg.range || seg.min !== undefined || seg.channel ? 'who ordered' : '';
    if (verb) clauses.push(verb);
    if (seg.channel) clauses.push(seg.channel === 'amazon' ? 'on Amazon' : 'on the website');
    if (seg.min !== undefined) clauses.push(`${money(seg.min)} or more`);
    if (seg.range) clauses.push(rangePhrase(seg.range));
    if (seg.outcome === 'delivered') clauses.push('and got it delivered');
    if (seg.outcome === 'returned') clauses.push('and sent it back');
    if (seg.outcome === 'failed') clauses.push('and missed the delivery');
  }
  const body = [s, ...clauses].join(' ');
  if (body === 'Customers' && !seg.city) return 'All customers';
  return seg.city ? `${body}, ${seg.city}` : body;
}

/** "10% off", "₹200 off", "free shipping", '' */
export function offerWords(o: Offer): string {
  if (!o) return '';
  if (o.kind === 'percent') return `${o.value}% off`;
  if (o.kind === 'flat') return `${money(o.value)} off`;
  return 'free shipping';
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function clock(d: Date): string {
  const h = d.getHours();
  const m = d.getMinutes();
  const h12 = h % 12 || 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** "today at 6 pm", "tomorrow at 10 am", "yesterday at 9 am", "Sat 29 Nov, 6 pm" */
export function whenWords(iso: string): string {
  const d = new Date(iso);
  const day0 = new Date(NOW);
  day0.setHours(0, 0, 0, 0);
  const dd = new Date(d);
  dd.setHours(0, 0, 0, 0);
  const diff = Math.round((dd.getTime() - day0.getTime()) / 86_400_000);
  if (diff === 0) return `today at ${clock(d)}`;
  if (diff === 1) return `tomorrow at ${clock(d)}`;
  if (diff === -1) return `yesterday at ${clock(d)}`;
  return `${DAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}, ${clock(d)}`;
}

// ---------------------------------------------------------------- messages

export const STORE_NAME = 'Brik Demo Store';
type Variant = 0 | 1 | 2 | 3;

/**
 * Opening lines per goal: [standard, short, friendly]. Every one is a complete WhatsApp line that says
 * who it is from. {festival} is filled at compose time; {{...}} placeholders at render time.
 */
const OPENING: Record<Goal, readonly [string, string, string]> = {
  offer: [
    `Hi {{name}}, a little thank you from ${STORE_NAME} for shopping with us.`,
    `Hi {{name}}, a little treat from all of us at ${STORE_NAME}.`,
    `Hi {{name}}, we have saved something special for you at ${STORE_NAME}!`,
  ],
  restock: [
    `Hi {{name}}, good news from ${STORE_NAME}: the {{product}} is back in stock. It sold out fast last time, so grab yours soon.`,
    `Hi {{name}}, the {{product}} is back in stock at ${STORE_NAME}.`,
    `Hi {{name}}, it is back! The {{product}} is in stock again at ${STORE_NAME}, and we wanted you to be the first to know.`,
  ],
  launch: [
    `Hi {{name}}, something new just landed at ${STORE_NAME}: the {{product}}. Have a look before it sells out.`,
    `Hi {{name}}, new at ${STORE_NAME}: the {{product}}.`,
    `Hi {{name}}, we are so excited to share our newest piece at ${STORE_NAME}, the {{product}}! You are among the very first to see it.`,
  ],
  winback: [
    `Hi {{name}}, it has been a while and everyone at ${STORE_NAME} misses you!`,
    `Hi {{name}}, we miss you at ${STORE_NAME}. Come back and have a look!`,
    `Hi {{name}}, your favourite little home store, ${STORE_NAME}, misses you! We would love to see you back.`,
  ],
  review: [
    `Hi {{name}}, hope you are enjoying your {{product}}! Could you leave a quick review? It really helps a small brand like ${STORE_NAME}.`,
    `Hi {{name}}, how is your {{product}}? A quick review would help ${STORE_NAME} a lot.`,
    `Hi {{name}}, we hope your {{product}} already feels like home! If you have a minute, a short review would make our day at ${STORE_NAME}.`,
  ],
  festive: [
    `Hi {{name}}, wishing you and your family a very happy {festival} from ${STORE_NAME}! Make your home festive with our handmade collection.`,
    `Hi {{name}}, happy {festival} from all of us at ${STORE_NAME}!`,
    `Hi {{name}}, happy {festival}! May your home be full of light, laughter and a little bit of handmade cheer from ${STORE_NAME}.`,
  ],
  update: [
    `Hi {{name}}, a quick update from ${STORE_NAME}. Reply here if you have any questions, we are happy to help.`,
    `Hi {{name}}, a quick update from ${STORE_NAME}. Reply here with any questions.`,
    `Hi {{name}}, just checking in from ${STORE_NAME}! Reply here anytime, we are always happy to help.`,
  ],
};

/** "your next order" / "on orders above ₹2,000"; free shipping reads "on your next order". */
function offerScope(offer: NonNullable<Offer>, minOrder: number | undefined): string {
  if (minOrder) return ` on orders above ${money(minOrder)}`;
  return offer.kind === 'free_shipping' ? ' on your next order' : ' your next order';
}

/** The offer sentence per variant; without a code it still names the offer. */
function offerLine(v: 0 | 1 | 2, scope: string, hasCode: boolean): string {
  if (!hasCode) return [`Enjoy {{offer}}${scope}, for a few days only.`, `Enjoy {{offer}}${scope}.`, `Enjoy {{offer}}${scope}, just for you. Happy shopping!`][v]!;
  return [
    `Enjoy {{offer}}${scope} with code {{code}}, valid for a few days only.`,
    `Get {{offer}}${scope} with code {{code}}.`,
    `Just use code {{code}} for {{offer}}${scope}. Happy shopping!`,
  ][v]!;
}

/** Message text for a campaign, with placeholders. Variant 3 = festive wording of the friendly one. */
export function composeMessage(b: Pick<Broadcast, 'goal' | 'offer' | 'minOrder' | 'festival' | 'variant' | 'code'>): string {
  const v: Variant = b.variant ?? 0;
  const base = v === 3 ? 2 : v;
  const festival = b.festival ?? 'festive season';
  let open = OPENING[b.goal][base];
  if (b.goal === 'offer' && base === 1 && b.offer) {
    // short offer: the offer is the message
    open = `Hi {{name}}, {{offer}}${offerScope(b.offer, b.minOrder)} at ${STORE_NAME}.`;
  }
  let text = open;
  if (b.offer) {
    const line = b.goal === 'offer' && base === 1
      ? (b.code ? 'Use code {{code}}.' : 'Just reply here to claim it.')
      : offerLine(base, offerScope(b.offer, b.minOrder), Boolean(b.code));
    text = `${open} ${line}`;
  }
  if (v === 3) {
    text = /^Hi \{\{name\}\}, happy \{festival\}! /.test(text)
      ? text.replace(/^Hi \{\{name\}\}, happy \{festival\}! /, 'Happy {festival}, {{name}}! ')
      : text.replace(/^Hi \{\{name\}\}, (\w)/, (_m, c: string) => `Happy {festival}, {{name}}! ${c.toUpperCase()}`);
  }
  return text.replace(/\{festival\}/g, festival);
}

/** Placeholders filled for one customer. */
export function renderBroadcast(b: Broadcast, c: Customer): string {
  const values: Record<string, string> = {
    name: c.name.split(' ')[0] ?? c.name,
    product: productName(b.product) ?? productName(b.segment.product) ?? c.last.product,
    code: b.code ?? '',
    offer: offerWords(b.offer),
  };
  return b.message.replace(/\{\{(\w+)\}\}/g, (m, k: string) => values[k] ?? m);
}

const GOAL_CLAUSE: Record<Goal, (b: Broadcast) => string> = {
  offer: () => 'get',
  restock: (b) => `hear the ${productName(b.product) ?? 'product'} is back in stock`,
  launch: (b) => `hear about the ${productName(b.product) ?? 'new'} launch`,
  winback: () => 'get a we-miss-you message',
  review: () => 'get asked for a review',
  festive: (b) => `get ${b.festival ?? 'festive'} wishes`,
  update: () => 'get an update',
};

/** One spoken sentence: "42 customers who bought a Jute Area Rug last month get 10% off with code RUG10." */
export function broadcastSummary(b: Broadcast): string {
  const n = b.stats?.sent ?? audience(b.segment).length;
  // spoken form puts the city after "customers": "25 customers in Jaipur who ordered…"
  const who = segmentWords({ ...b.segment, city: undefined });
  const lower = who === 'All customers' ? 'customers' : who.startsWith('COD') ? who : `${who.charAt(0).toLowerCase()}${who.slice(1)}`;
  const people = `${n} ${b.segment.city ? lower.replace(/\bcustomers\b/, `customers in ${b.segment.city}`) : lower}`;
  const offer = b.offer ? `${offerWords(b.offer)}${b.minOrder ? ` on orders above ${money(b.minOrder)}` : ''}${b.code ? ` with code ${b.code}` : ''}` : '';
  let what: string;
  if (b.goal === 'offer') what = `get ${offer}`;
  else what = `${GOAL_CLAUSE[b.goal](b)}${offer ? `, plus ${offer}` : ''}`;
  const head = `${people.replace(/^1 customers/, '1 customer')} ${what}`;
  if (b.status === 'sent' && b.stats) {
    const result = b.goal === 'review' ? `${b.stats.replied} replied` : `${b.stats.orders} ordered`;
    return `Sent ${whenWords(b.sendAt ?? b.createdAt)}: ${head}. ${b.stats.read} read it and ${result}.`;
  }
  if (b.status === 'scheduled' && b.sendAt) return `${head}, going out ${whenWords(b.sendAt)}.`;
  return `${head}.`;
}

// ---------------------------------------------------------------- simulated results

/** Believable, deterministic results for a demo send to `seg`. */
export function simulateStats(b: Pick<Broadcast, 'segment' | 'offer' | 'goal'>): BroadcastStats {
  const people = audience(b.segment);
  const sent = people.length;
  const delivered = Math.round(sent * 0.96);
  const read = Math.round(delivered * 0.74);
  const replied = Math.round(read * (b.goal === 'review' ? 0.22 : 0.09));
  const rate = b.goal === 'review' ? 0 : b.offer ? 0.07 : 0.03;
  const orders = Math.round(read * rate);
  const avg = sent ? people.reduce((s, c) => s + c.spent / c.orders, 0) / sent : 0;
  return { sent, delivered, read, replied, orders, revenue: Math.round((orders * avg) / 10) * 10 };
}

// ---------------------------------------------------------------- seeded past campaigns

const daysAgo = (n: number, hour: number) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - n);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

function seeded(id: string, name: string, said: string, partial: Omit<Broadcast, 'id' | 'name' | 'said' | 'status' | 'message' | 'createdAt'>, ago: number): Broadcast {
  const b: Broadcast = { id, name, said, status: 'sent', message: '', createdAt: daysAgo(ago + 1, 16), sendAt: daysAgo(ago, 11), ...partial };
  b.message = composeMessage(b);
  b.stats = simulateStats(b);
  return b;
}

/** Four past campaigns (status 'sent') so the page is never empty. Dates are relative to today. */
export const SEEDED: readonly Broadcast[] = [
  seeded('seed-festive', 'Diwali: 15% off', 'Diwali offer for everyone who ordered in the last 45 days, 15% off',
    { segment: { range: '45d' }, goal: 'festive', offer: { kind: 'percent', value: 15 }, code: 'DIWALI15', festival: 'Diwali' }, 4),
  seeded('seed-review', 'Rug buyers: review ask', 'Ask rug buyers whose order was delivered for a review',
    { segment: { product: 'RUG-JUTE-46', outcome: 'delivered' }, goal: 'review', offer: null, product: 'RUG-JUTE-46' }, 9),
  seeded('seed-winback', 'Win back: free shipping', 'Win back customers who have not ordered in 30 days with free shipping',
    { segment: { range: '30d', lapsed: true }, goal: 'winback', offer: { kind: 'free_shipping' }, code: 'COMEBACK' }, 16),
  seeded('seed-launch', 'Cane Table Lamp launch', 'Tell everyone who ordered in the last 30 days about the new cane lamp',
    { segment: { range: '30d' }, goal: 'launch', offer: null, product: 'LMP-CANE' }, 24),
];
