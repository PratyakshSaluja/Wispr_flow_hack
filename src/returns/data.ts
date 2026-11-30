// Customer returns and exchanges after delivery (not RTO: those parcels never reached the customer).
// Generated from ORDERS with a fixed seed, so every request points at a real delivered order and the
// numbers agree with the rest of the app. Dates are relative to NOW, like the rest of the demo data.
import { NOW, ORDERS, PRODUCTS } from '../data';
import { money } from '../query';
import type { Courier, Order, Payment } from '../types';

export type ReturnType = 'refund' | 'exchange';
export type ReturnStatus =
  | 'requested' // waiting for the seller's decision
  | 'approved'
  | 'pickup_scheduled'
  | 'picked_up'
  | 'received' // back at the warehouse, checked
  | 'refunded'
  | 'exchange_shipped'
  | 'rejected';
export type ReasonKey = 'damaged' | 'wrong_item' | 'colour' | 'quality' | 'changed_mind' | 'late';
export type RefundMode = 'original' | 'store_credit' | 'bank';

export interface ReturnEvent {
  at: string; // ISO
  text: string;
  place?: string;
}

export interface ReturnRequest {
  id: string; // 'R-2041'
  orderId: number;
  customer: string;
  city: string;
  payment: Payment;
  sku: string;
  product: string;
  qty: number;
  amount: number; // order value in rupees
  deliveredAt: string;
  requestedAt: string;
  type: ReturnType;
  reason: ReasonKey;
  status: ReturnStatus;
  courier: Courier; // reverse pickup partner
  awb: string | null; // reverse pickup AWB, once a pickup is booked
  refundAmount: number; // 0 for an exchange
  refundMode: RefundMode;
  replacement: { sku: string; name: string } | null; // what goes out for an exchange
  note: string; // what the customer wrote
  photo: boolean;
  events: ReturnEvent[]; // oldest first
  resolvedAt: string | null; // refunded, replacement shipped or rejected
}

export const STATUSES: readonly ReturnStatus[] = [
  'requested', 'approved', 'pickup_scheduled', 'picked_up', 'received', 'refunded', 'exchange_shipped', 'rejected',
];
/** Approved but not finished: the seller still owes a refund or a replacement. */
export const IN_PROGRESS: readonly ReturnStatus[] = ['approved', 'pickup_scheduled', 'picked_up', 'received'];
export const RESOLVED: readonly ReturnStatus[] = ['refunded', 'exchange_shipped', 'rejected'];

export const STATUS_LABEL: Record<ReturnStatus, string> = {
  requested: 'Needs decision',
  approved: 'Approved',
  pickup_scheduled: 'Pickup booked',
  picked_up: 'Picked up',
  received: 'Back at warehouse',
  refunded: 'Refunded',
  exchange_shipped: 'Replacement shipped',
  rejected: 'Rejected',
};

export const REASONS: readonly ReasonKey[] = ['damaged', 'wrong_item', 'colour', 'quality', 'changed_mind', 'late'];
export const REASON_LABEL: Record<ReasonKey, string> = {
  damaged: 'Arrived damaged',
  wrong_item: 'Wrong item sent',
  colour: 'Colour differs from photos',
  quality: 'Quality not as expected',
  changed_mind: 'Changed mind',
  late: 'Arrived late',
};
/** "...because <this>." */
export const REASON_BECAUSE: Record<ReasonKey, string> = {
  damaged: 'it arrived damaged',
  wrong_item: 'the wrong item was sent',
  colour: 'the colour differs from the photos',
  quality: 'the quality was not as expected',
  changed_mind: 'they changed their mind',
  late: 'it arrived late',
};

export const MODE_LABEL: Record<RefundMode, string> = {
  original: 'Original payment',
  store_credit: 'Store credit',
  bank: 'Bank transfer',
};
/** "...to <this>." */
export const MODE_TO: Record<RefundMode, string> = {
  original: 'the original payment',
  store_credit: 'store credit',
  bank: 'their bank account',
};

/** What a person calls the product in a sentence: "the rug", "the cushion covers". */
const SHORT: Record<string, string> = {
  'RUG-JUTE-46': 'rug',
  'CUS-COT-5': 'cushion covers',
  'BED-BLK-Q': 'bedsheet',
  'CUR-LIN-2': 'curtains',
  'LMP-CANE': 'lamp',
  'THR-HND': 'throw',
  'PLT-CER-3': 'planters',
  'MIR-BRS-24': 'mirror',
};
export const shortName = (sku: string, name: string): string => SHORT[sku] ?? name.toLowerCase();

const WAREHOUSE = 'Bhiwandi warehouse, Maharashtra';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW_MS = NOW.getTime();

// ---------------------------------------------------------------- generation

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

function weighted<T>(items: readonly (readonly [T, number])[], r: number): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let x = r * total;
  for (const [v, w] of items) {
    x -= w;
    if (x < 0) return v;
  }
  return (items[items.length - 1] as readonly [T, number])[0];
}

/** How likely a delivered order of this product comes back. Rugs, lamps and mirrors travel badly. */
const RISK: Record<string, number> = {
  'RUG-JUTE-46': 1.7, 'CUS-COT-5': 0.55, 'BED-BLK-Q': 0.9, 'CUR-LIN-2': 0.8,
  'LMP-CANE': 1.45, 'THR-HND': 0.75, 'PLT-CER-3': 1.3, 'MIR-BRS-24': 1.6,
};
const FRAGILE = new Set(['LMP-CANE', 'PLT-CER-3', 'MIR-BRS-24']);
const TEXTILE = new Set(['RUG-JUTE-46', 'CUS-COT-5', 'BED-BLK-Q', 'CUR-LIN-2', 'THR-HND']);

function reasonWeights(sku: string): readonly (readonly [ReasonKey, number])[] {
  return [
    ['damaged', FRAGILE.has(sku) ? 46 : sku === 'RUG-JUTE-46' ? 22 : 10],
    ['wrong_item', 9],
    ['colour', TEXTILE.has(sku) ? 30 : 6],
    ['quality', TEXTILE.has(sku) ? 20 : 14],
    ['changed_mind', 15],
    ['late', 6],
  ];
}
const EXCHANGE_P: Record<ReasonKey, number> = { damaged: 0.5, wrong_item: 0.7, colour: 0.35, quality: 0.15, changed_mind: 0.1, late: 0.05 };
const PHOTO_P: Record<ReasonKey, number> = { damaged: 0.92, wrong_item: 0.75, colour: 0.6, quality: 0.4, changed_mind: 0.05, late: 0 };

const DAMAGE: Record<string, string> = {
  'RUG-JUTE-46': 'The rug came torn at one corner and the edge binding is coming off.',
  'CUS-COT-5': 'Two of the covers have the seam open along the zip.',
  'BED-BLK-Q': 'There is a tear in the middle of the bedsheet, right out of the packet.',
  'CUR-LIN-2': 'One curtain is torn near the rings.',
  'LMP-CANE': 'The box was crushed and the cane shade is broken on one side.',
  'THR-HND': 'The throw has a hole and a few pulled threads.',
  'PLT-CER-3': 'One of the three planters arrived cracked.',
  'MIR-BRS-24': 'The mirror glass is cracked across the bottom.',
};

function noteFor(reason: ReasonKey, sku: string, name: string, r: number): string {
  const s = shortName(sku, name);
  switch (reason) {
    case 'damaged':
      return DAMAGE[sku] ?? `The ${s} arrived damaged.`;
    case 'wrong_item':
      return r < 0.5 ? `I ordered the ${name} but got a different design.` : `Got the wrong size. This is not the ${s} I ordered.`;
    case 'colour':
      return r < 0.5 ? `The colour looks quite different from the photos on the site.` : `It is much darker than the pictures. Does not match my room at all.`;
    case 'quality':
      return r < 0.5 ? `Feels thinner and rougher than I expected for the price.` : `The finish is uneven and it does not look like the listing.`;
    case 'changed_mind':
      return r < 0.5 ? `It does not go with the room after all. I would like to send it back.` : `Bought it as a gift but the plan changed.`;
    case 'late':
      return `It came after the date I needed it for, so I do not need it any more.`;
  }
}

function reverseAwb(c: Courier, d: string): string {
  switch (c) {
    case 'Delhivery':
      return `15${d.slice(0, 11)}`;
    case 'Shiprocket':
      return `19052${d.slice(0, 7)}`;
    case 'Shadowfax':
      return `SFR${d.slice(0, 9)}`;
    case 'ElasticRun':
      return `ERR${d.slice(0, 9)}`;
  }
}

function statusByAge(ageDays: number, r: number): ReturnStatus | 'done' {
  if (ageDays < 1) return weighted([['requested', 85], ['approved', 15]] as const, r);
  if (ageDays < 3) return weighted([['requested', 34], ['approved', 18], ['pickup_scheduled', 32], ['picked_up', 10], ['rejected', 6]] as const, r);
  if (ageDays < 6) return weighted([['requested', 16], ['pickup_scheduled', 14], ['picked_up', 30], ['received', 22], ['rejected', 6], ['done', 12]] as const, r);
  return weighted([['received', 10], ['done', 78], ['rejected', 9], ['requested', 3]] as const, r);
}

const REJECT_WHY: Partial<Record<ReasonKey, string>> = {
  changed_mind: 'Asked after the 7 day return window',
  quality: 'Product shows use, not eligible for return',
  colour: 'Colour matches the listing photos',
};

interface Step {
  off: number; // days after the request
  status: ReturnStatus;
  text: string;
  place?: string;
}

function stepsFor(x: Omit<ReturnRequest, 'id' | 'events' | 'resolvedAt'>): Step[] {
  const steps: Step[] = [
    { off: 0, status: 'requested', text: `Customer asked for ${x.type === 'refund' ? 'a refund' : 'an exchange'}: ${REASON_LABEL[x.reason].toLowerCase()}`, place: x.city },
  ];
  if (x.status === 'rejected') {
    steps.push({ off: 1.1, status: 'rejected', text: `Rejected: ${REJECT_WHY[x.reason] ?? 'not eligible for return'}`, place: 'Brik Demo Store' });
    return steps;
  }
  steps.push(
    { off: 0.5, status: 'approved', text: 'Approved', place: 'Brik Demo Store' },
    { off: 0.9, status: 'pickup_scheduled', text: `Reverse pickup booked with ${x.courier}`, place: x.city },
    { off: 1.7, status: 'picked_up', text: 'Out for pickup', place: x.city },
    { off: 1.9, status: 'picked_up', text: 'Picked up from customer', place: x.city },
    { off: 2.6, status: 'picked_up', text: 'Return in transit', place: `${x.city} hub` },
    { off: 3.8, status: 'received', text: 'Received at warehouse', place: WAREHOUSE },
    { off: 3.95, status: 'received', text: 'Quality check passed', place: WAREHOUSE },
  );
  if (x.type === 'refund') {
    steps.push({ off: 4.4, status: 'refunded', text: `Refund of ${money(x.refundAmount)} sent to ${MODE_TO[x.refundMode]}`, place: 'Brik Demo Store' });
  } else {
    steps.push({ off: 4.2, status: 'exchange_shipped', text: `Replacement ${x.replacement?.name ?? x.product} shipped with ${x.courier}`, place: WAREHOUSE });
  }
  return steps;
}

function build(): ReturnRequest[] {
  const rng = mulberry32(20261130);
  const delivered = ORDERS.filter((o) => o.status === 'delivered').slice().sort((a, b) => a.id - b.id);
  const drafts: Omit<ReturnRequest, 'id' | 'events' | 'resolvedAt'>[] = [];

  for (const o of delivered) {
    // always the same number of draws per order, so one change never reshuffles the rest
    const r = Array.from({ length: 9 }, () => rng());
    const digits = Array.from({ length: 12 }, () => Math.floor(rng() * 10)).join('');
    const deliveredMs = Date.parse(o.lastScanAt);
    const since = NOW_MS - deliveredMs;
    if (since < 8 * HOUR) continue;
    // the last two days of deliveries have had less time to come back, so they are weighted up a little
    const p = 0.075 * (RISK[o.sku] ?? 1) * (o.payment === 'cod' ? 1.15 : 0.9) * (since < 2 * DAY ? 2.5 : 1);
    if ((r[0] ?? 1) >= p) continue;

    // people who complain do it soon after the parcel arrives; recent deliveries get today's requests
    const delay = since < 3 * DAY ? 0.1 + (r[1] ?? 0) * 0.9 : 0.15 + (r[1] ?? 0) * 3.2;
    const requested = deliveredMs + Math.min(since * 0.85, delay * DAY);
    const age = (NOW_MS - requested) / DAY;
    const reason = weighted(reasonWeights(o.sku), r[2] ?? 0);
    const type: ReturnType = (r[3] ?? 1) < EXCHANGE_P[reason] ? 'exchange' : 'refund';
    let status = statusByAge(age, r[4] ?? 0);
    if (status === 'rejected' && !REJECT_WHY[reason]) status = 'done';
    const final: ReturnStatus = status === 'done' ? (type === 'refund' ? 'refunded' : 'exchange_shipped') : status;
    const credit = (r[5] ?? 1) < (o.payment === 'cod' ? 0.25 : 0.15);
    drafts.push({
      orderId: o.id,
      customer: o.customer,
      city: o.city,
      payment: o.payment,
      sku: o.sku,
      product: o.product,
      qty: o.qty,
      amount: o.amount,
      deliveredAt: o.lastScanAt,
      requestedAt: new Date(requested).toISOString(),
      type,
      reason,
      status: final,
      courier: o.courier,
      awb: reverseAwb(o.courier, digits),
      refundAmount: type === 'refund' ? o.amount - (reason === 'changed_mind' ? 149 : 0) : 0,
      refundMode: credit ? 'store_credit' : o.payment === 'cod' ? 'bank' : 'original',
      replacement: type === 'exchange' ? { sku: o.sku, name: o.product } : null,
      note: noteFor(reason, o.sku, o.product, r[6] ?? 0),
      photo: (r[7] ?? 1) < PHOTO_P[reason],
    });
  }

  // A seller always has a few decisions waiting, and some of them have waited too long.
  const ageOf = (d: (typeof drafts)[number]) => (NOW_MS - Date.parse(d.requestedAt)) / DAY;
  const stale = () => drafts.filter((d) => d.status === 'requested' && ageOf(d) >= 3).length;
  for (const d of drafts) {
    if (stale() >= 3) break;
    const a = ageOf(d);
    if (a >= 3 && a < 8 && d.status !== 'requested' && d.status !== 'rejected') d.status = 'requested';
  }
  for (const d of [...drafts].sort((a, b) => ageOf(a) - ageOf(b))) {
    if (drafts.filter((x) => x.status === 'requested').length >= 7) break;
    if (ageOf(d) < 3 && d.status !== 'requested') d.status = 'requested';
  }

  drafts.sort((a, b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt));
  return drafts
    .map((d, i): ReturnRequest => {
      const ageDays = (NOW_MS - Date.parse(d.requestedAt)) / DAY;
      // the trail is in status order, so the steps reached are those up to the current status
      const done = stepsFor(d).filter((s) => STATUSES.indexOf(s.status) <= STATUSES.indexOf(d.status));
      const end = done[done.length - 1]?.off ?? 0;
      // squeeze the trail so the last step happened at least an hour ago
      const k = end > 0 ? Math.min(1, Math.max(0, ageDays - 1 / 24) / end) : 1;
      const t0 = Date.parse(d.requestedAt);
      const events = done.map((s) => ({ at: new Date(t0 + s.off * k * DAY).toISOString(), text: s.text, ...(s.place ? { place: s.place } : {}) }));
      const resolved = (RESOLVED as readonly string[]).includes(d.status) ? events[events.length - 1]?.at ?? null : null;
      const booked = STATUSES.indexOf(d.status) >= STATUSES.indexOf('pickup_scheduled') && d.status !== 'rejected';
      return { ...d, id: `R-${2018 + i}`, awb: booked ? d.awb : null, events, resolvedAt: resolved };
    })
    .reverse(); // newest first
}

/** Every return request, newest first, before any change the seller made in this browser. */
export const RETURNS_SEED: readonly ReturnRequest[] = build();

/** Delivered orders, the denominator of the return rate. */
export const DELIVERED: readonly Order[] = ORDERS.filter((o) => o.status === 'delivered');

export function productName(sku: string): string | undefined {
  return PRODUCTS.find((p) => p.sku === sku)?.name;
}
