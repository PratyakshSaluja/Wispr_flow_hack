// WhatsApp journeys (demo): the data model, words for each step, a spoken summary, and a preview
// against the demo orders. Nothing here sends anything.
import type { Courier, Order, Payment } from '../types';
import { NOW, ORDERS } from '../data';
import { isStuck, money, productBySku } from '../query';

export type JourneyEvent = 'delivery_failed' | 'order_placed' | 'out_for_delivery' | 'delivered' | 'returning' | 'stuck' | 'not_shipped';
/** Who a journey applies to. */
export interface Audience { pay?: Payment; courier?: Courier; city?: string; product?: string; attempts?: number; min?: number }
export type JourneyAction = 'call_list' | 'reattempt' | 'notify_team';
export type JourneyStep =
  | { id: string; kind: 'trigger'; event: JourneyEvent; audience: Audience }
  | { id: string; kind: 'wait'; minutes: number }
  /** WhatsApp text with {{name}}, {{order}}, {{product}}, {{courier}}, {{amount}} placeholders. `purpose` is a Purpose key. */
  | { id: string; kind: 'send'; purpose: string; message: string }
  | { id: string; kind: 'reply'; waitMinutes: number; ifReply: string; ifNoReply: JourneyAction | 'send_again' | 'end' }
  | { id: string; kind: 'action'; action: JourneyAction }
  | { id: string; kind: 'end' };
export interface Journey {
  id: string; name: string; status: 'draft' | 'live' | 'paused'; said: string; steps: JourneyStep[]; createdAt: string;
  /** true once the owner renamed it; until then the auto name follows audience edits. */
  named?: boolean;
}

// ---------------------------------------------------------------- messages

export type Purpose =
  | 'ask_time' | 'confirm_address' | 'confirm_cod' | 'apology' | 'ofd_heads_up' | 'thanks_review' | 'checking' | 'generic' | 'reminder';

/** Message variants per purpose: [standard, short, friendly]. */
export const MESSAGES: Record<Purpose, readonly [string, string, string]> = {
  ask_time: [
    'Hi {{name}}, {{courier}} could not deliver your order {{order}} ({{product}}) today. What time tomorrow works best for you? Reply with a time and we will send it again.',
    'Hi {{name}}, we missed you today. What time tomorrow suits you for order {{order}}?',
    'Hi {{name}}, so sorry we missed you! Your {{product}} is ready to come back to you. Just reply with a time tomorrow that works and we will plan the delivery around it.',
  ],
  confirm_address: [
    'Hi {{name}}, the courier had trouble finding your address for order {{order}}. Could you reply with your full address and a nearby landmark?',
    'Hi {{name}}, please reply with your full address and a landmark for order {{order}}.',
    'Hi {{name}}, we want your {{product}} to reach you without any trouble! Could you share your full address with a landmark nearby? Thank you!',
  ],
  confirm_cod: [
    'Hi {{name}}, thanks for your order {{order}}: {{product}}, {{amount}} cash on delivery. Reply YES to confirm and we will ship it today.',
    'Hi {{name}}, reply YES to confirm your COD order {{order}} ({{amount}}).',
    'Hi {{name}}, lovely choice! Your {{product}} ({{amount}}, cash on delivery) is almost ready to go. Just reply YES to confirm and we will pack it today.',
  ],
  apology: [
    'Hi {{name}}, sorry, your order {{order}} is taking longer than it should to ship. We are on it and will share tracking as soon as it leaves.',
    'Hi {{name}}, sorry for the delay on order {{order}}. It ships soon.',
    'Hi {{name}}, we are really sorry your {{product}} has not left us yet. It is our top priority now, and we will send tracking the moment it ships. Thank you for your patience!',
  ],
  ofd_heads_up: [
    'Hi {{name}}, your {{product}} is out for delivery today with {{courier}}. Please keep your phone handy so the delivery partner can reach you.',
    'Hi {{name}}, order {{order}} is out for delivery today.',
    'Hi {{name}}, good news! Your {{product}} is on its way to you today with {{courier}}. Keep your phone close so the delivery partner can reach you.',
  ],
  thanks_review: [
    'Hi {{name}}, your {{product}} has been delivered. Thank you for shopping with us! If you have a minute, we would love a quick review.',
    'Hi {{name}}, thanks for your order! Mind leaving a quick review?',
    'Hi {{name}}, we hope you love your new {{product}}! Thank you for choosing us. A short review would mean a lot to our small team.',
  ],
  checking: [
    'Hi {{name}}, your order {{order}} with {{courier}} has not moved for a few days. We are checking with the courier and will update you shortly.',
    'Hi {{name}}, we are checking on order {{order}} and will update you soon.',
    'Hi {{name}}, your {{product}} is taking a little longer than usual. Do not worry, we are on it with {{courier}} and will update you very soon.',
  ],
  generic: [
    'Hi {{name}}, a quick update on your order {{order}} ({{product}}). Reply here if you have any questions.',
    'Hi {{name}}, an update on order {{order}}.',
    'Hi {{name}}, just checking in about your {{product}}! Reply here anytime if you need anything, we are happy to help.',
  ],
  reminder: [
    'Hi {{name}}, just following up on our last message about order {{order}}. Could you reply when you get a moment?',
    'Hi {{name}}, a quick reminder about order {{order}}.',
    'Hi {{name}}, just a gentle nudge about your {{product}}! Whenever you get a moment, a quick reply helps us a lot.',
  ],
};

export const PURPOSE_LABEL: Record<Purpose, string> = {
  ask_time: 'Ask for a delivery time',
  confirm_address: 'Confirm the address',
  confirm_cod: 'Confirm the COD order',
  apology: 'Apologise for the delay',
  ofd_heads_up: 'Out for delivery heads-up',
  thanks_review: 'Thank you and review ask',
  checking: 'Tell them we are checking',
  generic: 'Order update',
  reminder: 'Reminder',
};

const PURPOSE_CLAUSE: Record<Purpose, string> = {
  ask_time: 'asking what time works',
  confirm_address: 'asking them to confirm the address',
  confirm_cod: 'asking them to confirm the order',
  apology: 'apologising for the delay',
  ofd_heads_up: 'saying it is out for delivery',
  thanks_review: 'saying thank you and asking for a review',
  checking: 'saying we are checking',
  generic: 'with an update',
  reminder: 'as a reminder',
};

export const isPurpose = (p: string): p is Purpose => p in MESSAGES;

// ---------------------------------------------------------------- words

export function minuteWords(n: number): string {
  const unit = (v: number, w: string) => `${v} ${w}${v === 1 ? '' : 's'}`;
  if (n >= 1440 && n % 1440 === 0) return unit(n / 1440, 'day');
  if (n >= 60 && n % 60 === 0) return unit(n / 60, 'hour');
  if (n >= 60) return `${Math.round((n / 60) * 10) / 10} hours`;
  return unit(n, 'minute');
}

const PAY_WORD: Record<Payment, string> = { cod: 'COD', prepaid: 'prepaid' };
const ACTION_TITLE: Record<JourneyAction, string> = { call_list: 'Add to the call list', reattempt: 'Book a reattempt', notify_team: 'Tell the team' };
const ACTION_CLAUSE: Record<JourneyAction | 'send_again' | 'end', string> = {
  call_list: 'adds them to the call list', reattempt: 'books a reattempt', notify_team: 'tells the team', send_again: 'sends it again', end: 'ends',
};

/** "a COD delivery fails" / "an order is delivered" */
function eventPhrase(event: JourneyEvent, a: Audience): string {
  const pay = a.pay ? `${PAY_WORD[a.pay]} ` : '';
  const art = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
  const thing = (noun: string) => `${art(pay || noun)} ${pay}${noun}`;
  switch (event) {
    case 'delivery_failed': return `${thing('delivery')} fails`;
    case 'order_placed': return `${thing('order')} is placed`;
    case 'out_for_delivery': return `${thing('order')} is out for delivery`;
    case 'delivered': return `${thing('order')} is delivered`;
    case 'returning': return `${thing('parcel')} starts coming back`;
    case 'stuck': return `${thing('parcel')} is stuck for 3 or more days`;
    case 'not_shipped': return `${thing('order')} is not shipped yet`;
  }
}

function qualifiers(a: Audience): string[] {
  const q: string[] = [];
  if (a.courier) q.push(`with ${a.courier}`);
  if (a.city) q.push(`in ${a.city}`);
  if (a.product) q.push(`for ${productBySku(a.product)?.name ?? a.product}`);
  if (a.min !== undefined) q.push(`worth ${money(a.min)} or more`);
  if (a.attempts !== undefined) q.push(`after ${a.attempts} or more attempts`);
  return q;
}

const EVENT_NOUN: Record<JourneyEvent, string> = {
  delivery_failed: 'parcels', order_placed: 'orders', out_for_delivery: 'orders', delivered: 'orders', returning: 'parcels', stuck: 'parcels', not_shipped: 'orders',
};

/** "COD parcels, Delhivery, 2 or more attempts" */
export function audienceWords(event: JourneyEvent, a: Audience): string {
  const parts = [a.pay ? `${PAY_WORD[a.pay]} ${EVENT_NOUN[event]}` : `All ${EVENT_NOUN[event]}`];
  if (a.courier) parts.push(a.courier);
  if (a.city) parts.push(a.city);
  if (a.product) parts.push(productBySku(a.product)?.name ?? a.product);
  if (a.min !== undefined) parts.push(`${money(a.min)} or more`);
  if (a.attempts !== undefined) parts.push(`${a.attempts} or more attempts`);
  return parts.join(', ');
}

const NO_REPLY_DETAIL: Record<JourneyAction | 'send_again' | 'end', string> = {
  call_list: 'add to the call list', reattempt: 'book a reattempt', notify_team: 'tell the team', send_again: 'send it again', end: 'end',
};

export function stepWords(step: JourneyStep): { title: string; detail: string } {
  switch (step.kind) {
    case 'trigger': return { title: `When ${eventPhrase(step.event, {})}`, detail: audienceWords(step.event, step.audience) };
    case 'wait': return { title: 'Wait', detail: minuteWords(step.minutes) };
    case 'send': return { title: `WhatsApp: ${isPurpose(step.purpose) ? PURPOSE_LABEL[step.purpose] : step.purpose}`, detail: step.message };
    case 'reply':
      return {
        title: 'Wait for a reply',
        detail: `Up to ${minuteWords(step.waitMinutes)}. If they reply: ${step.ifReply}. If not: ${NO_REPLY_DETAIL[step.ifNoReply]}.`,
      };
    case 'action': return { title: ACTION_TITLE[step.action], detail: step.action === 'notify_team' ? 'A note goes to the team inbox' : step.action === 'call_list' ? 'The customer shows up on the call list' : 'The courier gets a reattempt request' };
    case 'end': return { title: 'End', detail: 'The journey is complete' };
  }
}

/** One spoken sentence describing the whole journey. */
export function journeySummary(j: Journey): string {
  const trigger = j.steps.find((s): s is Extract<JourneyStep, { kind: 'trigger' }> => s.kind === 'trigger');
  if (!trigger) return `${j.name} has no trigger yet.`;
  const when = [eventPhrase(trigger.event, trigger.audience), ...qualifiers(trigger.audience)].join(' ');
  const clauses: string[] = [];
  for (const s of j.steps) {
    if (s.kind === 'wait') clauses.push(`waits ${minuteWords(s.minutes)}`);
    else if (s.kind === 'send') clauses.push(s.purpose === 'reminder' ? 'sends a reminder' : `sends a WhatsApp ${isPurpose(s.purpose) ? PURPOSE_CLAUSE[s.purpose] : ''}`.trim());
    else if (s.kind === 'reply') {
      clauses.push(`waits up to ${minuteWords(s.waitMinutes)} for a reply`);
      if (s.ifNoReply !== 'end') clauses.push(`${ACTION_CLAUSE[s.ifNoReply]} if there is none`);
    } else if (s.kind === 'action') clauses.push(ACTION_CLAUSE[s.action]);
  }
  if (clauses.length === 0) return `When ${when}, Brik does nothing yet.`;
  const list = clauses.length === 1 ? clauses[0] : `${clauses.slice(0, -1).join(', ')} and ${clauses[clauses.length - 1]}`;
  return `When ${when}, Brik ${list}.`;
}

// ---------------------------------------------------------------- preview

const WEEK_MS = 7 * 86_400_000;
const reachedOfd = (o: Order) => o.scans.some((s) => /out for delivery/i.test(s.text));

function entered(o: Order, event: JourneyEvent): boolean {
  switch (event) {
    case 'delivery_failed': return o.status === 'ndr' || o.status === 'rto' || o.status === 'rto_delivered';
    case 'order_placed': return true;
    case 'out_for_delivery': return reachedOfd(o);
    case 'delivered': return o.status === 'delivered';
    case 'returning': return o.status === 'rto' || o.status === 'rto_delivered';
    case 'stuck': return isStuck(o);
    case 'not_shipped': return o.status === 'pending';
  }
}

function inAudience(o: Order, a: Audience): boolean {
  return (!a.pay || o.payment === a.pay) && (!a.courier || o.courier === a.courier) && (!a.city || o.city === a.city) &&
    (!a.product || o.sku === a.product) && (a.attempts === undefined || o.attempts >= a.attempts) && (a.min === undefined || o.amount >= a.min);
}

/** Fill the placeholders for one order. */
export function renderMessage(message: string, o: Order): string {
  const values: Record<string, string> = {
    name: o.customer.split(' ')[0] ?? o.customer, order: String(o.id), product: o.product, courier: o.courier, amount: money(o.amount),
  };
  return message.replace(/\{\{(\w+)\}\}/g, (m, k: string) => values[k] ?? m);
}

/**
 * Demo orders active in the last 7 days (placed or scanned) that would have entered the journey.
 * 'stuck' looks at parcels stuck right now, whatever their age. Up to 3 rendered first messages.
 */
export function preview(j: Journey): { matched: number; sample: { order: Order; message: string }[] } {
  const trigger = j.steps.find((s): s is Extract<JourneyStep, { kind: 'trigger' }> => s.kind === 'trigger');
  if (!trigger) return { matched: 0, sample: [] };
  const since = NOW.getTime() - WEEK_MS;
  const recent = (o: Order) => Date.parse(o.placedAt) >= since || Date.parse(o.lastScanAt) >= since;
  const rows = ORDERS.filter((o) => (trigger.event === 'stuck' || recent(o)) && entered(o, trigger.event) && inAudience(o, trigger.audience));
  const send = j.steps.find((s): s is Extract<JourneyStep, { kind: 'send' }> => s.kind === 'send');
  return { matched: rows.length, sample: send ? rows.slice(0, 3).map((order) => ({ order, message: renderMessage(send.message, order) })) : [] };
}
