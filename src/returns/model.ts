// Pure queries over return requests: URL <-> filters, rows, stats, breakdowns, and what each seller
// action changes. Used by the page, the voice module and the store alike, so they always agree.
import { CITIES, NOW } from '../data';
import { money, moneySpoken, PAGE_PATH, productBySku, rangeBounds, rangeLabel } from '../query';
import type { Payment, RangeKey } from '../types';
import {
  DELIVERED, IN_PROGRESS, MODE_TO, REASON_LABEL, REASONS, RESOLVED, STATUSES, STATUS_LABEL, shortName,
  type ReasonKey, type RefundMode, type ReturnEvent, type ReturnRequest, type ReturnStatus, type ReturnType,
} from './data';

const DAY = 24 * 3_600_000;
export const STALE_DAYS = 3;

// ---------------------------------------------------------------- filters <-> URL

export type RGroup = 'reason' | 'product' | 'city';
export interface RFilters {
  status?: ReturnStatus[];
  type?: ReturnType;
  reason?: ReasonKey;
  product?: string; // sku
  city?: string;
  pay?: Payment;
  range?: RangeKey; // on requestedAt
  waiting?: boolean; // needs a decision for STALE_DAYS+ days
  group?: RGroup;
}
export type RKey = keyof RFilters;
export const RKEYS: readonly RKey[] = ['status', 'type', 'reason', 'product', 'city', 'pay', 'range', 'waiting', 'group'];
const GROUPS: readonly RGroup[] = ['reason', 'product', 'city'];

export function readRFilters(p: URLSearchParams): RFilters {
  const f: RFilters = {};
  const status = p.get('status');
  if (status) {
    const list = [...new Set(status.split(','))].filter((s): s is ReturnStatus => (STATUSES as readonly string[]).includes(s));
    if (list.length) f.status = STATUSES.filter((s) => list.includes(s));
  }
  const type = p.get('type');
  if (type === 'refund' || type === 'exchange') f.type = type;
  const reason = p.get('reason');
  if (reason && (REASONS as readonly string[]).includes(reason)) f.reason = reason as ReasonKey;
  const product = p.get('product');
  if (product && productBySku(product)) f.product = product;
  const city = p.get('city');
  const c = city ? CITIES.find((x) => x.name.toLowerCase() === city.toLowerCase()) : undefined;
  if (c) f.city = c.name;
  const pay = p.get('pay');
  if (pay === 'cod' || pay === 'prepaid') f.pay = pay;
  const range = p.get('range');
  if (range && rangeBounds(range)) f.range = range;
  if (p.get('waiting') === '1') f.waiting = true;
  const group = p.get('group');
  if (group && (GROUPS as readonly string[]).includes(group)) f.group = group as RGroup;
  return f;
}

export function writeRFilters(f: RFilters): string {
  const parts: string[] = [];
  for (const k of RKEYS) {
    const v = f[k];
    if (v === undefined || v === false) continue;
    if (k === 'status') parts.push(`status=${(v as ReturnStatus[]).join(',')}`);
    else if (k === 'waiting') parts.push('waiting=1');
    else parts.push(`${k}=${encodeURIComponent(String(v))}`);
  }
  return parts.join('&');
}

/** '/returns?type=exchange&r=R-2041'. Paging and the open request go in `extra`. */
export function returnsUrl(f: RFilters, extra?: Record<string, string>): string {
  const q = writeRFilters(f);
  const parts = q ? [q] : [];
  for (const [k, v] of Object.entries(extra ?? {})) if (v) parts.push(`${k}=${encodeURIComponent(v)}`);
  return PAGE_PATH.returns + (parts.length ? `?${parts.join('&')}` : '');
}

// ---------------------------------------------------------------- labels

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function statusChip(list: readonly ReturnStatus[]): string {
  if (sameSet(list, IN_PROGRESS)) return 'In progress';
  if (sameSet(list, RESOLVED)) return 'Closed';
  if (sameSet(list, ['refunded', 'exchange_shipped'])) return 'Completed';
  return list.map((s) => STATUS_LABEL[s]).join(' or ');
}

/** Chips for the filters on screen, with the key each one removes. */
export function rChips(f: RFilters): { key: RKey; label: string }[] {
  const out: { key: RKey; label: string }[] = [];
  if (f.waiting) out.push({ key: 'waiting', label: `Waiting ${STALE_DAYS}+ days` });
  else if (f.status) {
    const refundsOwed = f.type === 'refund' && sameSet(f.status, IN_PROGRESS);
    out.push({ key: 'status', label: refundsOwed ? 'Refund pending' : statusChip(f.status) });
  }
  if (f.type) out.push({ key: 'type', label: f.type === 'refund' ? 'Refunds' : 'Exchanges' });
  if (f.reason) out.push({ key: 'reason', label: REASON_LABEL[f.reason] });
  if (f.product) out.push({ key: 'product', label: productBySku(f.product)?.name ?? f.product });
  if (f.city) out.push({ key: 'city', label: f.city });
  if (f.pay) out.push({ key: 'pay', label: f.pay === 'cod' ? 'COD' : 'Prepaid' });
  if (f.range) out.push({ key: 'range', label: rangeLabel(f.range) });
  if (f.group) out.push({ key: 'group', label: `By ${f.group}` });
  return out;
}

/** Spoken form of the filters: "exchanges, Jaipur, this week". */
export function rPhrase(f: RFilters): string {
  return rChips(f)
    .filter((c) => c.key !== 'group')
    .map((c) => (c.key === 'reason' || c.key === 'status' ? c.label.toLowerCase() : c.label))
    .join(', ');
}

export function noun(f: Pick<RFilters, 'type'>, n: number): string {
  const one = f.type === 'exchange' ? 'exchange' : f.type === 'refund' ? 'refund request' : 'return request';
  return `${n} ${n === 1 ? one : `${one}s`}`;
}

// ---------------------------------------------------------------- rows

export const daysSince = (iso: string, now: Date = NOW): number => (now.getTime() - Date.parse(iso)) / DAY;
export const isStale = (r: ReturnRequest, now: Date = NOW): boolean => r.status === 'requested' && daysSince(r.requestedAt, now) >= STALE_DAYS;

function inRange(iso: string, range: RangeKey | undefined): boolean {
  if (!range) return true;
  const b = rangeBounds(range);
  if (!b) return true;
  const t = Date.parse(iso);
  return t >= b.from.getTime() && t <= b.to.getTime();
}

/** Filtered rows, newest request first. `skip` leaves out filters (for breakdowns that show context). */
export function filterReturns(list: readonly ReturnRequest[], f: RFilters, skip: readonly RKey[] = []): ReturnRequest[] {
  const on = (k: RKey) => !skip.includes(k) && f[k] !== undefined;
  return list
    .filter(
      (r) =>
        (!on('status') || (f.status ?? []).includes(r.status)) &&
        (!on('waiting') || isStale(r)) &&
        (!on('type') || r.type === f.type) &&
        (!on('reason') || r.reason === f.reason) &&
        (!on('product') || r.sku === f.product) &&
        (!on('city') || r.city === f.city) &&
        (!on('pay') || r.payment === f.pay) &&
        (!on('range') || inRange(r.requestedAt, f.range)),
    )
    .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));
}

// ---------------------------------------------------------------- stats

export interface RStats {
  requests: number;
  delivered: number;
  rate: number | null; // requests / delivered orders, same city, product, payment and dates
  waiting: number; // needs a decision
  stale: number; // waited STALE_DAYS+ days
  oldestWait: number | null; // days
  owed: number; // refunds approved and not paid yet, rupees
  owedCount: number;
  kept: number; // order value kept by exchanges (not rejected)
  keptCount: number;
  avgDays: number | null; // request to resolution, closed requests only
  resolved: number;
}

/** The scope of the stat tiles: who and when, not which status or type (those are what the tiles count). */
export const SCOPE_SKIP: readonly RKey[] = ['status', 'waiting', 'type', 'reason', 'group'];

export function returnStats(list: readonly ReturnRequest[], f: RFilters): RStats {
  const rows = filterReturns(list, f, SCOPE_SKIP);
  const delivered = DELIVERED.filter(
    (o) => (!f.product || o.sku === f.product) && (!f.city || o.city === f.city) && (!f.pay || o.payment === f.pay) && inRange(o.lastScanAt, f.range),
  ).length;
  const waiting = rows.filter((r) => r.status === 'requested');
  const owed = rows.filter((r) => r.type === 'refund' && IN_PROGRESS.includes(r.status));
  const kept = rows.filter((r) => r.type === 'exchange' && r.status !== 'rejected' && r.status !== 'requested');
  const closed = rows.filter((r) => r.resolvedAt);
  const days = closed.map((r) => (Date.parse(r.resolvedAt ?? r.requestedAt) - Date.parse(r.requestedAt)) / DAY);
  return {
    requests: rows.length,
    delivered,
    rate: delivered ? rows.length / delivered : null,
    waiting: waiting.length,
    stale: waiting.filter((r) => isStale(r)).length,
    oldestWait: waiting.length ? Math.max(...waiting.map((r) => daysSince(r.requestedAt))) : null,
    owed: owed.reduce((s, r) => s + r.refundAmount, 0),
    owedCount: owed.length,
    kept: kept.reduce((s, r) => s + r.amount, 0),
    keptCount: kept.length,
    avgDays: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null,
    resolved: closed.length,
  };
}

export interface Bucket {
  key: string;
  label: string;
  count: number;
  amount: number;
  rate?: number | null; // products: requests / delivered orders of that product
}

export function breakdown(rows: readonly ReturnRequest[], by: RGroup): Bucket[] {
  const m = new Map<string, Bucket>();
  for (const r of rows) {
    const key = by === 'reason' ? r.reason : by === 'product' ? r.sku : r.city;
    const label = by === 'reason' ? REASON_LABEL[r.reason] : by === 'product' ? r.product : r.city;
    const b = m.get(key) ?? { key, label, count: 0, amount: 0 };
    b.count += 1;
    b.amount += r.amount;
    m.set(key, b);
  }
  const out = [...m.values()];
  if (by === 'product') {
    for (const b of out) {
      const n = DELIVERED.filter((o) => o.sku === b.key).length;
      b.rate = n ? b.count / n : null;
    }
  }
  return out.sort((a, b) => b.count - a.count || b.amount - a.amount || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------- words

export const pctWords = (r: number | null): string => (r === null ? 'not known' : `${(r * 100).toFixed(1)}%`);
export const daysWords = (d: number): string => {
  const n = Math.max(1, Math.floor(d));
  return n === 1 ? '1 day' : `${n} days`;
};
export const firstName = (r: ReturnRequest): string => r.customer.split(' ')[0] ?? r.customer;

/** One spoken sentence on where a request stands. */
export function statusSentence(r: ReturnRequest): string {
  switch (r.status) {
    case 'requested':
      return `Waiting ${daysWords(daysSince(r.requestedAt))} for your decision.`;
    case 'approved':
      return `Approved, pickup not booked yet.`;
    case 'pickup_scheduled':
      return `${r.courier} pickup is booked.`;
    case 'picked_up':
      return `Picked up, on its way back to the warehouse.`;
    case 'received':
      return `Back at the warehouse. ${r.type === 'refund' ? `${moneySpoken(r.refundAmount)} still to refund.` : 'Replacement not shipped yet.'}`;
    case 'refunded':
      return `Refunded ${moneySpoken(r.refundAmount)} to ${MODE_TO[r.refundMode]}.`;
    case 'exchange_shipped':
      return `Replacement shipped.`;
    case 'rejected':
      return `You rejected it.`;
  }
}

// ---------------------------------------------------------------- seller actions

export type Action = 'approve' | 'reject' | 'exchange' | 'credit' | 'refunded';
export const ACTIONS: readonly Action[] = ['approve', 'reject', 'exchange', 'credit', 'refunded'];

/** What an action changes, stored as an override on top of the generated request. */
export interface Patch {
  status?: ReturnStatus;
  type?: ReturnType;
  refundMode?: RefundMode;
  refundAmount?: number;
  replacement?: { sku: string; name: string } | null;
  resolvedAt?: string | null;
  events?: ReturnEvent[]; // added after the generated ones
}

export type Decision = { ok: true; patch: Patch; reply: string } | { ok: false; reply: string };

const closed = (r: ReturnRequest) => (RESOLVED as readonly string[]).includes(r.status);
const closedReply = (r: ReturnRequest): Decision => ({
  ok: false,
  reply: `${r.id} is already closed: ${STATUS_LABEL[r.status].toLowerCase()}.`,
});

/** The one place that decides what approve, reject, exchange, store credit and refunded do. */
export function decide(r: ReturnRequest, action: Action, at: Date = new Date()): Decision {
  const iso = at.toISOString();
  const ev = (text: string, place = 'Brik Demo Store'): ReturnEvent => ({ at: iso, text, place });
  const thing = shortName(r.sku, r.product);
  switch (action) {
    case 'approve': {
      if (r.status !== 'requested') {
        if (closed(r)) return closedReply(r);
        return { ok: false, reply: `${r.id} is already approved. ${statusSentence(r)}` };
      }
      const then = r.type === 'refund' ? `then you refund ${moneySpoken(r.refundAmount)}` : `then a new one ships`;
      return {
        ok: true,
        patch: { status: 'approved', events: [ev('Approved by you')] },
        reply: `Approved ${r.id}. ${r.courier} picks up the ${thing} in ${r.city} next, ${then}.`,
      };
    }
    case 'reject': {
      if (closed(r)) return closedReply(r);
      if (r.status !== 'requested' && r.status !== 'approved') {
        return { ok: false, reply: `${r.id} is already ${STATUS_LABEL[r.status].toLowerCase()}, so it is too late to reject it.` };
      }
      return {
        ok: true,
        patch: { status: 'rejected', resolvedAt: iso, events: [ev('Rejected by you')] },
        reply: `Rejected ${r.id}. ${firstName(r)} keeps the ${thing} and gets no ${r.type === 'refund' ? 'refund' : 'replacement'}.`,
      };
    }
    case 'exchange': {
      if (closed(r)) return closedReply(r);
      if (r.type === 'exchange') return { ok: false, reply: `${r.id} is already an exchange.` };
      const events = [...(r.status === 'requested' ? [ev('Approved by you')] : []), ev(`Changed to an exchange: a new ${r.product} ships after pickup`)];
      return {
        ok: true,
        patch: {
          type: 'exchange',
          replacement: { sku: r.sku, name: r.product },
          refundAmount: 0,
          ...(r.status === 'requested' ? { status: 'approved' as const } : {}),
          events,
        },
        reply: `${r.id} is now an exchange. A new ${r.product} ships after pickup, so you keep ${moneySpoken(r.amount)}.`,
      };
    }
    case 'credit': {
      if (closed(r)) return closedReply(r);
      if (r.type === 'refund' && r.refundMode === 'store_credit') return { ok: false, reply: `${r.id} is already set to store credit.` };
      const amount = r.type === 'refund' ? r.refundAmount : r.amount;
      const events = [...(r.status === 'requested' ? [ev('Approved by you')] : []), ev(`Refund changed to ${money(amount)} store credit`)];
      return {
        ok: true,
        patch: {
          type: 'refund',
          refundMode: 'store_credit',
          refundAmount: amount,
          replacement: null,
          ...(r.status === 'requested' ? { status: 'approved' as const } : {}),
          events,
        },
        reply: `${r.id} now gets ${moneySpoken(amount)} as store credit, so the money stays in your store.`,
      };
    }
    case 'refunded': {
      if (closed(r)) return closedReply(r);
      if (r.type === 'exchange') {
        return { ok: false, reply: `${r.id} is an exchange, so there is no refund. Say give store credit to turn it into one.` };
      }
      if (r.status === 'requested') return { ok: false, reply: `Approve ${r.id} first.` };
      return {
        ok: true,
        patch: { status: 'refunded', resolvedAt: iso, events: [ev(`Refund of ${money(r.refundAmount)} sent to ${MODE_TO[r.refundMode]}`)] },
        reply: `Marked ${r.id} refunded: ${moneySpoken(r.refundAmount)} to ${MODE_TO[r.refundMode]}.`,
      };
    }
  }
}

/** A request with the seller's saved changes on top. */
export function applyPatch(r: ReturnRequest, p: Patch | undefined): ReturnRequest {
  if (!p) return r;
  const { events, ...rest } = p;
  return { ...r, ...rest, events: events?.length ? [...r.events, ...events] : r.events };
}

/** Two patches in a row become one. */
export function mergePatch(a: Patch | undefined, b: Patch): Patch {
  return { ...a, ...b, events: [...(a?.events ?? []), ...(b.events ?? [])] };
}
