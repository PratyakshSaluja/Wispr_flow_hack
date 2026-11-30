// Rule-based WhatsApp campaign builder: a spoken description (English or Hinglish) -> a draft
// broadcast, spoken follow-up edits, and spoken send times. No network; nothing is ever sent.
import { PRODUCT_LEX, Words, normalise, takeCity, takePayment, takeRange } from '../voice/lexicon';
import { NOW } from '../data';
import { productBySku } from '../query';
import {
  GOAL_LABEL, audience, composeMessage, offerWords, segmentWords, simulateStats, whenWords,
  type Broadcast, type Goal, type Offer, type Segment,
} from './model';

// ---------------------------------------------------------------- Hinglish

const PREMAP: [RegExp, string][] = [
  [/\bjin (?:customers|logon|logo|grahakon) ne\b/g, 'customers who'],
  [/\bjinhone\b/g, 'who'],
  [/\border (?:kiya|kiye|kiyaa|kari|kare)\b/g, 'ordered'],
  [/\b(?:kharida|kharide|kharidi)\b/g, 'bought'],
  [/\b(?:sabko|sab ko|sabhi ko|sab customers ko)\b/g, 'everyone'],
  [/\b(?:unko|unhe|unhein|inko|inhe)\b/g, 'them'],
  [/\b(?:wapas stock (?:mein|me)|stock (?:mein|me) wapas|wapas aa gaya|wapas aa gayi)\b/g, 'back in stock'],
  [/\breview (?:maango|mango|maangna|maang lo)\b/g, 'ask for a review'],
  [/\b(?:naya|nayi|naye)\b/g, 'new'],
  [/\bchhoot\b/g, 'off'],
  [/\b(?:bhejo|bhej do|bhejna|bhej de)\b/g, 'send'],
];

function prepare(said: string): string {
  let s = said.toLowerCase().replace(/[’']/g, '');
  for (const [re, to] of PREMAP) s = s.replace(re, to);
  // "inko bata do" (tell them) is a campaign; "mujhe batao" (tell me) is a question
  if (/\b(?:them|everyone)\b/.test(s)) s = s.replace(/\b(?:bata do|batao|bata dena)\b/g, 'tell');
  return normalise(s).replace(/\b(?:tell|show|give) (?:me|us)\b/g, 'show');
}

// ---------------------------------------------------------------- send times

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const WEEKDAYS: [RegExp, number][] = [
  [/\b(?:sunday|sun|ravivar|itvaar|itwar)\b/, 0], [/\b(?:monday|mon|somvar|somwar)\b/, 1], [/\b(?:tuesday|tue|tues|mangalvar|mangalwar)\b/, 2],
  [/\b(?:wednesday|wed|budhvar|budhwar)\b/, 3], [/\b(?:thursday|thu|thurs|guruvar|guruwar|brihaspativar)\b/, 4],
  [/\b(?:friday|fri|shukravar|shukrawar)\b/, 5], [/\b(?:saturday|sat|shanivar|shaniwar)\b/, 6],
];

/**
 * A spoken send time -> Date, relative to `now`: "tomorrow at 10 am", "Saturday 6 pm", "kal subah 10 baje",
 * "in 2 hours", "tonight at 8". A bare hour without am/pm reads 8-11 as morning and 12-7 as afternoon/evening.
 * With no day said, a time already past today moves to tomorrow. null when no time is said.
 */
export function parseWhen(said: string, now: Date = NOW): Date | null {
  let s = said.toLowerCase().replace(/[^a-z0-9:\s]/g, ' ');
  s = s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (m) => String(NUM[m] ?? m));
  s = s.replace(/\bparso\b/g, 'day after tomorrow').replace(/\bkal\b/g, 'tomorrow').replace(/\baaj\b/g, 'today')
    .replace(/\bsubah\b/g, 'morning').replace(/\b(?:shaam|sham)\b/g, 'evening').replace(/\braat\b/g, 'night').replace(/\bdopahar\b/g, 'afternoon')
    .replace(/\s+/g, ' ');

  const rel = /\bin (\d+|an?|half an?) (minutes?|mins?|hours?|hrs?)\b/.exec(s);
  if (rel) {
    const n = rel[1]?.startsWith('half') ? 0.5 : /^an?$/.test(rel[1] ?? '') ? 1 : Number(rel[1]);
    const mins = /^(?:hour|hr)/.test(rel[2] ?? '') ? n * 60 : n;
    const d = new Date(now.getTime() + mins * 60_000);
    d.setSeconds(0, 0);
    return d;
  }

  let dayOffset: number | null = null;
  if (/\bday after tomorrow\b/.test(s)) dayOffset = 2;
  else if (/\btomorrow\b/.test(s)) dayOffset = 1;
  else if (/\b(?:today|tonight)\b/.test(s)) dayOffset = 0;
  else {
    const inDays = /\bin (\d+) days?\b/.exec(s);
    if (inDays) dayOffset = Number(inDays[1]);
    else {
      const wd = WEEKDAYS.find(([re]) => re.test(s));
      if (wd) dayOffset = (wd[1] - now.getDay() + 7) % 7 || 7;
    }
  }

  const period = /\b(?:morning|am)\b/.test(s) ? 'am' : /\b(?:evening|night|tonight|afternoon|pm)\b/.test(s) ? 'pm' : null;
  const t = /\b(?:at|by|around|for)? ?(\d{1,2})(?::(\d{2}))? ?(am|pm|a m|p m|o ?clock|baje)?\b/g;
  let hour: number | null = null;
  let minute = 0;
  for (let m = t.exec(s); m; m = t.exec(s)) {
    const explicit = m[3];
    const after = /\b(?:at|by|around)\b/.test(s.slice(Math.max(0, m.index - 7), m.index + 3));
    if (!explicit && !after && !period) continue;
    const h = Number(m[1]);
    if (h > 23) continue;
    if (/^\d+ days?/.test(s.slice(m.index).trim())) continue;
    const ampm = explicit === 'am' || explicit === 'a m' ? 'am' : explicit === 'pm' || explicit === 'p m' ? 'pm' : period;
    hour = ampm === 'am' ? h % 12 : ampm === 'pm' ? (h % 12) + 12 : h >= 8 && h <= 11 ? h : h === 12 ? 12 : h <= 7 ? h + 12 : h;
    minute = Number(m[2] ?? 0);
    break;
  }
  if (hour === null && period) {
    hour = /\bmorning\b/.test(s) ? 10 : /\bafternoon\b/.test(s) ? 14 : /\b(?:night|tonight)\b/.test(s) ? 20 : /\bevening\b/.test(s) ? 18 : null;
  }
  if (dayOffset === null && hour === null) return null;

  const d = new Date(now);
  d.setSeconds(0, 0);
  d.setDate(d.getDate() + (dayOffset ?? 0));
  d.setHours(hour ?? (/\btonight\b/.test(s) ? 20 : 10), minute, 0, 0);
  if (dayOffset === null && d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

// ---------------------------------------------------------------- pieces

const CUE = /\b(?:whatsapp|broadcast|campaign|blast|message|msg|text|tell|ask|remind|inform|send|win ?back|notify|announce|offer|wish)\b/;
const PEOPLE = /\b(?:customers?|everyone|everybody|all|buyers?|people|those|them|users|shoppers|whoever|who|whose)\b/;
const AD_QUESTION = /\b(?:roas|ad spend|ads|meta|facebook|fb|instagram|insta|best|worst|top|which|how much|how many)\b/;
const CREATE = /\b(?:create|make|start|set up|launch|send|new|build|draft|win ?back|tell|ask|message|wish)\b/;
const FESTIVALS = ['diwali', 'holi', 'eid', 'christmas', 'new year', 'navratri', 'rakhi', 'raksha bandhan', 'dussehra', 'onam', 'pongal', 'lohri', 'durga puja', 'bhai dooj', 'independence day'];
const FESTIVAL_RE = new RegExp(`\\b(${FESTIVALS.join('|')})\\b`);

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

function takeOffer(w: Words): { offer: Offer; minOrder?: number } {
  let offer: Offer = null;
  let m = w.take(/\b(\d+(?:\.\d+)?) ?(?:%|percent\b|per cent\b)(?: off\b| discount\b)?/);
  if (m) offer = { kind: 'percent', value: Number(m[1]) };
  else if ((m = w.take(/\b(?:flat )?(?:rs ?)?(\d+) ?(k)? (?:rs |rupees )?(?:off|discount|flat off)\b/))) offer = { kind: 'flat', value: Number(m[1]) * (m[2] ? 1000 : 1) };
  else if (w.take(/\bfree (?:shipping|delivery)\b/)) offer = { kind: 'free_shipping' };
  const min = offer ? w.take(/\bon (?:all )?orders? (?:above|over|of|more than|worth|from) (?:rs ?)?(\d+) ?(k)?\b/) : null;
  return min ? { offer, minOrder: Number(min[1]) * (min[2] ? 1000 : 1) } : { offer };
}

/** The sku and the words that named it, if a product is mentioned. */
function productMention(n: string): { sku: string; term: string } | undefined {
  const p = PRODUCT_LEX.find((x) => x.re.test(n));
  return p ? { sku: p.sku, term: p.term } : undefined;
}

function codeFor(offer: Offer, b: { festival?: string; product?: string; segment: Segment; goal: Goal }): string | undefined {
  if (!offer) return undefined;
  const sku = b.product ?? b.segment.product;
  const word = sku ? (productBySku(sku)?.name.split(' ').pop() ?? 'BRIK') : '';
  const prefix = b.festival ? b.festival.replace(/\s+/g, '') : word ? word : b.goal === 'winback' ? 'COMEBACK' : b.segment.repeat ? 'LOYAL' : 'BRIK';
  const suffix = offer.kind === 'free_shipping' ? (prefix === 'COMEBACK' ? '' : 'SHIP') : String(offer.value);
  return `${prefix}${suffix}`.toUpperCase();
}

function autoName(b: Pick<Broadcast, 'goal' | 'offer' | 'segment' | 'product' | 'festival'>): string {
  const product = productBySku(b.product ?? b.segment.product ?? '')?.name;
  const seg = b.segment;
  const segLabel = seg.lapsed ? 'Win back'
    : seg.product ? `${productBySku(seg.product)?.name.split(' ').pop() ?? 'Product'} buyers`
    : seg.repeat ? 'Repeat customers'
    : seg.city ? `${seg.city} customers`
    : seg.outcome === 'delivered' ? 'Recent deliveries'
    : seg.pay === 'cod' ? 'COD customers'
    : 'All customers';
  const offer = offerWords(b.offer);
  if (b.goal === 'restock') return `${product ?? 'Product'} back in stock`;
  if (b.goal === 'launch') return `${product ?? 'New product'} launch`;
  if (b.goal === 'review') return `${segLabel}: review ask`;
  if (b.goal === 'festive') return `${b.festival ?? 'Festive'}: ${offer || 'wishes'}`;
  return `${segLabel}: ${offer || GOAL_LABEL[b.goal].toLowerCase()}`;
}

let seq = 0;
const newId = () => `c-${Date.now().toString(36)}${(seq++).toString(36)}`;

// ---------------------------------------------------------------- build

/** null when the sentence is not a campaign description (or is an ads question, or an event-triggered journey). */
export function buildBroadcast(said: string): Broadcast | null {
  const n = prepare(said);
  if (!n || !CUE.test(n) || !PEOPLE.test(n)) return null;
  if (/^(?:when|whenever|if an?|if the|jab)\b/.test(n)) return null; // event-triggered: that is a journey
  if (AD_QUESTION.test(n) && !CREATE.test(n)) return null;
  if (/\b(?:roas|ad spend|ads)\b/.test(n)) return null;

  const w = new Words(n);
  const seg: Segment = {};
  let goal: Goal | undefined;

  // goal words that would otherwise read as segment words ("back in stock" is not "returned")
  if (w.take(/\bback in stock\b|\brestock(?:ed)?\b|\bavailable again\b/)) goal = 'restock';
  if (w.take(/\b(?:for |leave |write |give )?(?:a |us a )?(?:review|feedback|rating)s?\b/)) goal ??= 'review';

  const lapsed = w.take(/\b(?:who )?(?:havent|have not|hasnt|has not|didnt|did not|not) (?:ordered|bought|shopped|purchased)(?: anything| from us)?(?: (?:in|for) (?:the )?(?:last |past )?(\d+) (days?|weeks?|months?))?/);
  if (lapsed || /\b(?:win ?back|lapsed|inactive|been a while|dormant)\b/.test(n)) {
    seg.lapsed = true;
    goal ??= 'winback';
    if (lapsed?.[1]) {
      const unit = lapsed[2] ?? 'days';
      seg.range = `${Number(lapsed[1]) * (/^week/.test(unit) ? 7 : /^month/.test(unit) ? 30 : 1)}d`;
    }
  }

  const { offer, minOrder } = takeOffer(w);

  const spent = w.take(/\b(?:who )?spent (?:at least|over|more than|above) (?:rs ?)?(\d+) ?(k)?\b/);
  if (spent) seg.min = Number(spent[1]) * (spent[2] ? 1000 : 1);
  else if (w.take(/\b(?:big spenders|high value customers|top customers)\b/)) seg.min = 3000;

  if (!seg.range) {
    const r = takeRange(w);
    if (r && r !== 'all') seg.range = r;
    else {
      const m = w.take(/\b(?:in|within) (?:the )?(?:last |past )?(\d+) days?\b/);
      if (m) seg.range = `${m[1]}d`;
    }
  }
  if (w.take(/\b(?:repeat|loyal|regular|returning) (?:customers|buyers|shoppers)\b|\b(?:ordered|bought) more than once\b/)) seg.repeat = true;

  if (w.take(/\b(?:whose )?(?:orders? )?(?:was |were |got |have been |has been )?delivered\b|\breceived (?:their|the|an?) (?:order|parcel)\b/)) seg.outcome = 'delivered';
  else if (w.take(/\b(?:returned|rto|sent (?:it )?back)\b/)) seg.outcome = 'returned';
  else if (w.take(/\b(?:failed|missed (?:the |their )?delivery|ndr)\b/)) seg.outcome = 'failed';

  const city = takeCity(w);
  if (city) seg.city = city;
  const pay = takePayment(w);
  if (pay) seg.pay = pay;
  if (w.take(/\bamazon\b/)) seg.channel = 'amazon';
  else if (w.take(/\b(?:website|our site|online store)\b/)) seg.channel = 'shopify';

  // product: who bought it (segment) or what the message is about (featured)
  let product: string | undefined;
  const pm = productMention(n);
  if (pm) {
    const t = pm.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const bought = new RegExp(`\\b(?:bought|ordered|purchased|buyers? of|owners? of)\\b(?: \\w+){0,3}? ${t}\\b|\\b${t} (?:buyers|customers|owners)\\b`).test(n);
    if (bought) seg.product = pm.sku;
    if (!bought || goal === 'review') product = pm.sku;
  }

  const fest = FESTIVAL_RE.exec(n);
  const festival = fest?.[1] ? titleCase(fest[1]) : undefined;
  if (!goal && (/\b(?:launch|launching|new arrivals?|new collection|introducing|just dropped|new (?:\w+ )?(?:product|range|design|collection))\b/.test(n) || (pm && /\bnew\b/.test(n)))) goal = 'launch';
  if (!goal && (festival || /\b(?:festive|festival|sale season)\b/.test(n))) goal = 'festive';
  if (!goal && offer) goal = 'offer';
  goal ??= 'update';
  if (goal === 'launch' && !product && pm) product = pm.sku;

  const draft: Broadcast = {
    id: newId(),
    name: '',
    status: 'draft',
    said: said.trim(),
    segment: seg,
    goal,
    offer,
    message: '',
    createdAt: new Date().toISOString(),
    variant: 0,
  };
  if (product) draft.product = product;
  if (minOrder) draft.minOrder = minOrder;
  if (festival) draft.festival = festival;
  const code = codeFor(offer, draft);
  if (code) draft.code = code;
  draft.message = composeMessage(draft);
  draft.name = autoName(draft);
  return draft;
}

// ---------------------------------------------------------------- edit

export type BroadcastEdit =
  | { op: 'segment'; segment: Segment }
  | { op: 'everyone' }
  | { op: 'offer'; offer: Offer; minOrder?: number }
  | { op: 'variant'; which: 0 | 1 | 2 | 3 }
  | { op: 'code'; code: string }
  | { op: 'rename'; name: string }
  | { op: 'message'; text: string }
  | { op: 'schedule'; at: string }
  | { op: 'send_now' }
  | { op: 'draft' };

const SEND_NOW = /^(?:(?:ok |okay |yes |go ahead and |please )*send (?:it|this)(?: out)?(?: now| right now| right away)?|send now|send it out now|abhi send|abhi bhejo|abhi bhej do|blast it)$/;
const TO_DRAFT = /^(?:unschedule(?: it| this)?|back to drafts?|make it a draft|move it (?:back )?to drafts?|cancel the schedule|dont send it yet|do not send it yet)$/;

/** The edits a follow-up sentence asks for; [] when it is not a campaign edit. Pure. */
export function parseBroadcastEdit(said: string, now: Date = NOW): BroadcastEdit[] {
  const raw = said.trim().replace(/[.!?]+$/, '');
  const rename = /\b(?:rename (?:it|this|the campaign|this campaign) (?:to|as)|call (?:it|this campaign)|name it)\s+["“']?(.+?)["”']?$/i.exec(raw);
  if (rename?.[1]) return [{ op: 'rename', name: rename[1].trim() }];
  const msg = /\b(?:change|set|update) the message to\s+["“']?(.+?)["”']?$/i.exec(raw);
  if (msg?.[1]) return [{ op: 'message', text: msg[1].trim() }];
  const code = /\b(?:change|set|make|update) the (?:coupon |discount |offer )?code to\s+([a-z0-9]+)\b|\buse (?:the )?code\s+([a-z0-9]+)\b/i.exec(raw);
  if (code) return [{ op: 'code', code: (code[1] ?? code[2] ?? '').toUpperCase() }];

  const lowRaw = raw.toLowerCase();
  const n = prepare(raw);
  if (SEND_NOW.test(n) || SEND_NOW.test(lowRaw)) return [{ op: 'send_now' }];
  if (TO_DRAFT.test(n)) return [{ op: 'draft' }];
  if (/\b(?:send|schedule|bhejo|bhej|go out|goes out|set it for|move it to)\b/.test(lowRaw)) {
    const at = parseWhen(raw, now);
    if (at) return [{ op: 'schedule', at: at.toISOString() }];
  }

  const edits: BroadcastEdit[] = [];
  const w = new Words(n);
  if (w.take(/\b(?:no offer|remove the offer|without (?:an? )?(?:offer|discount)|drop the (?:offer|discount)|no discount)\b/)) edits.push({ op: 'offer', offer: null });
  else {
    const o = takeOffer(w);
    if (o.offer) edits.push(o.minOrder ? { op: 'offer', offer: o.offer, minOrder: o.minOrder } : { op: 'offer', offer: o.offer });
  }

  if (/\b(?:more festive|festive)\b/.test(w.s)) edits.push({ op: 'variant', which: 3 });
  else if (/\b(?:shorter|short|brief|briefer|concise|crisp|chhota|chota|chhote|chote)\b/.test(w.s)) edits.push({ op: 'variant', which: 1 });
  else if (/\b(?:friendlier|friendly|warmer|warm|nicer|softer|sweeter)\b/.test(w.s)) edits.push({ op: 'variant', which: 2 });
  else if (/\b(?:more formal|formal|original wording|standard wording)\b/.test(w.s)) edits.push({ op: 'variant', which: 0 });

  const t = w.s.trim();
  if (/\b(?:everyone|everybody|all customers|all of them|anyone)\b/.test(t) && /\b(?:for|to|make it|send)\b/.test(t)) edits.push({ op: 'everyone' });
  else if (/^(?:only|just)\b|\bonly$|^make it (?:for|only)\b|^(?:limit|narrow) (?:it )?to\b|^for\b/.test(t)) {
    const seg: Segment = {};
    if (w.take(/\b(?:repeat|loyal|regular) (?:customers|buyers)\b/)) seg.repeat = true;
    const city = takeCity(w);
    if (city) seg.city = city;
    const pay = takePayment(w);
    if (pay) seg.pay = pay;
    const pm = PRODUCT_LEX.find((p) => w.take(p.re));
    if (pm) seg.product = pm.sku;
    const r = takeRange(w);
    if (r && r !== 'all') seg.range = r;
    if (w.take(/\bamazon\b/)) seg.channel = 'amazon';
    if (Object.keys(seg).length) edits.push({ op: 'segment', segment: seg });
  }
  return edits;
}

const VARIANT_WORDS = ['back to the standard wording', 'shorter', 'friendlier', 'more festive'];

/** Apply a spoken follow-up. null when the sentence is not an edit this campaign understands. */
export function editBroadcast(b: Broadcast, said: string): { broadcast: Broadcast; reply: string } | null {
  const edits = parseBroadcastEdit(said);
  if (edits.length === 0) return null;
  if (b.status === 'sent') return { broadcast: b, reply: 'That campaign has already gone out, so it cannot change. Say "create a WhatsApp campaign" for a new one.' };
  let next: Broadcast = { ...b, segment: { ...b.segment } };
  const replies: string[] = [];
  let recompose = false;
  for (const e of edits) {
    switch (e.op) {
      case 'segment':
      case 'everyone': {
        next.segment = e.op === 'everyone' ? (b.segment.lapsed ? { lapsed: true, ...(b.segment.range ? { range: b.segment.range } : {}) } : {}) : { ...next.segment, ...e.segment };
        const who = segmentWords(next.segment);
        const n = audience(next.segment).length;
        replies.push(`Now going to ${n} ${who === 'All customers' ? 'customers' : who.startsWith('COD') ? who : who.charAt(0).toLowerCase() + who.slice(1)}.`);
        break;
      }
      case 'offer': {
        next.offer = e.offer;
        if (e.minOrder) next.minOrder = e.minOrder;
        if (!e.offer) {
          delete next.code;
          delete next.minOrder;
          if (next.goal === 'offer') next.goal = 'update';
        } else {
          if (next.goal === 'update') next.goal = 'offer';
          next.code = codeFor(e.offer, next);
        }
        recompose = true;
        replies.push(e.offer ? `Now ${offerWords(e.offer)} with code ${next.code}.` : 'Removed the offer.');
        break;
      }
      case 'variant':
        next.variant = e.which;
        recompose = true;
        replies.push(`Made the message ${VARIANT_WORDS[e.which]}.`);
        break;
      case 'code':
        next.code = e.code;
        replies.push(`The code is now ${e.code}.`);
        break;
      case 'rename':
        next.name = e.name.charAt(0).toUpperCase() + e.name.slice(1);
        next.named = true;
        replies.push(`Renamed it to ${next.name}.`);
        break;
      case 'message':
        next.message = e.text;
        replies.push('Changed the message.');
        break;
      case 'schedule':
        next = { ...next, status: 'scheduled', sendAt: e.at };
        replies.push(`Scheduled for ${whenWords(e.at)}.`);
        break;
      case 'send_now': {
        const stats = simulateStats(next);
        next = { ...next, status: 'sent', sendAt: NOW.toISOString(), stats };
        replies.push(`Sent to ${stats.sent} customers. This is a demo, so nothing actually went out.`);
        break;
      }
      case 'draft': {
        next = { ...next, status: 'draft' };
        delete next.sendAt;
        replies.push('Back to draft. It will not go out until you schedule or send it.');
        break;
      }
    }
  }
  if (recompose) next.message = composeMessage(next);
  // the auto name follows the campaign until the owner names it
  if (!next.named && edits.some((e) => e.op === 'segment' || e.op === 'everyone' || e.op === 'offer')) next.name = autoName(next);
  return { broadcast: next, reply: replies.join(' ') };
}

// ---------------------------------------------------------------- recipes

export const BROADCAST_RECIPES: readonly { id: string; name: string; say: string }[] = [
  { id: 'rug-offer', name: 'Rug buyers: 10% off', say: 'Create a WhatsApp campaign for customers who bought rugs last month with 10% off.' },
  { id: 'lamp-launch', name: 'Lamp launch in Jaipur', say: 'Send a WhatsApp to everyone in Jaipur who ordered in the last 30 days about the new lamp launch.' },
  { id: 'winback', name: 'Win back with free shipping', say: "Win back customers who haven't ordered in 30 days with free shipping." },
  { id: 'review', name: 'Review ask', say: 'Ask everyone whose order was delivered in the last 7 days for a review.' },
  { id: 'restock', name: 'Back in stock', say: 'Tell customers the Jute Area Rug is back in stock.' },
];
