// Rule-based, deterministic voice parser. No I/O.
// normalise() turns dictated text (Wispr Flow / browser mic, English or Hinglish) into a canonical
// lowercase sentence; parse() turns that into a Command. Rules run in a fixed order, first match wins.
// Inside the list query every extractor CONSUMES the words it matched, so "not delivered" can never
// also match "delivered", "rto delivered" never also matches "rto", and so on.

import type { Command, FilterKey, Filters, GroupKey, Page, ParseContext, SortKey, Status, Tag } from '../types';
import { CITY_LEX, PRODUCT_LEX, Words, byLengthDesc, esc, findProduct, normalise, takeAmounts, takeAttempts, takeCourier, takePayment, takeRange } from './lexicon';

import { buildJourney, parseEdit } from '../journeys/build';
import { buildBroadcast, parseBroadcastEdit, parseWhen } from '../broadcasts/build';

import { parseCart } from '../cart/voice';
import { parseReturns } from '../returns/voice';
export { normalise } from './lexicon';

const isListPage = (p: Page): p is 'orders' | 'deliveries' => p === 'orders' || p === 'deliveries';

// ---------------------------------------------------------------- 1. controls

const CONTROLS: [RegExp, Extract<Command, { kind: 'control' }>['what']][] = [
  [/^(?:help|help me|what can i (?:say|do|ask)|what (?:can|do) you do|show (?:me )?(?:the )?(?:help|examples|commands)|how does this work)$/, 'help'],
  [/^(?:clear|clear all|clear (?:all |the )?filters?|clear everything|reset|reset (?:all |the )?filters?|start over|start again|remove all(?: the)? filters|remove everything|clear filters)$/, 'clear'],
  [/^(?:go back|back|undo|go back 1 step|take me back)$/, 'back'],
  [/^(?:close|close it|close this|close that|close (?:the )?(?:order|panel|drawer|order panel)|hide (?:the )?(?:order|panel))$/, 'close'],
  [/^(?:switch to |turn on |enable |use |go )?dark(?: mode| theme)?(?: on)?$/, 'dark'],
  [/^(?:switch to |turn on |enable |use |go )?light(?: mode| theme)?(?: on)?$/, 'light'],
  [/\b(?:export|download)\b/, 'export'],
  [/^(?:read (?:that|it) again|read (?:that|it) out|repeat|repeat that|say (?:that|it) again|what did you say|come again)$/, 'repeat'],
  [/^(?:mute|stop talking|stop speaking|be quiet|quiet|shut up|voice off|turn off voice)$/, 'mute'],
  [/^(?:unmute|voice on|turn on voice|speak|talk to me|speak replies)$/, 'unmute'],
  [/^(?:scroll )?down$/, 'down'],
  [/^(?:scroll )?up$/, 'up'],
  [/^(?:next|next 1|next one|next page|next order|show more|more|go next)$/, 'next'],
  [/^(?:previous|prev|previous one|previous page|previous order|go to previous page)$/, 'prev'],
];

// ---------------------------------------------------------------- 2. tags

const TAG_LIST_WORDS: [RegExp, Tag][] = [
  [/\b(?:on |in )?(?:the )?call ?list\b|\bto call\b/, 'call'],
  [/\b(?:marked |tagged |flagged )?for reattempt\b|\breattempt list\b|\bmarked reattempt\b/, 'reattempt'],
];

function tagAction(s: string): Tag | null {
  if (/^(?:show|list|see|view|which|what|who|how many|count|open)\b/.test(s)) return null; // "show the call list" is a list query
  // Hinglish word order: "sabko reattempt karo", "inko call karo" ("karo" is already dropped as filler)
  const hi = /^(?:in |ye |yeh )?(?:sabko|sab|inko|inhe|inhein)(?: sabko| sab)? (reattempt|retry|call)$/.exec(s);
  if (hi) return hi[1] === 'call' ? 'call' : 'reattempt';
  if (/\b(?:mark|tag|flag|put|send|move)\b.*\b(?:reattempt|retry)\b/.test(s)) return 'reattempt';
  if (/^(?:reattempt|retry)(?: delivery| deliveries)?(?: for)?(?: these| them| all| all of them| this| this one| it| this order| that one)?(?: now)?$/.test(s)) return 'reattempt';
  if (/\bretry deliver(?:y|ies)\b/.test(s)) return 'reattempt';
  if (/\b(?:add|put|move)\b.*\bcall ?list\b/.test(s)) return 'call';
  if (/^call (?:these|them|this customer|the customer|these customers|this 1|this one|them all|all of them|him|her)\b/.test(s)) return 'call';
  return null;
}

// ---------------------------------------------------------------- shared extractors


const STATUS_RULES: [RegExp, Status[]][] = [
  [/\b(?:out for delivery|ofd)\b/, ['out_for_delivery']],
  [/\b(?:rto delivered|rto received|back at (?:the )?warehouse|back in (?:the )?warehouse|returned to (?:the )?warehouse|received back)\b/, ['rto_delivered']],
  [/\b(?:returning|on the way back|in rto)\b/, ['rto']],
  [/\b(?:rto|rtos|returned|returns|return|came back|coming back|come back|return to origin)\b/, ['rto', 'rto_delivered']],
  [/\b(?:ndr|ndrs|failed deliver(?:y|ies)|deliver(?:y|ies) failed|failed attempts?|failed|failures)\b/, ['ndr']],
  [/\b(?:not delivered|undelivered|still open|open|pending deliver(?:y|ies))\b/, ['in_transit', 'out_for_delivery', 'ndr']],
  [/\b(?:not shipped|not yet shipped|unshipped|unfulfilled|to be shipped|yet to ship|not dispatched|pending)\b/, ['pending']],
  [/\b(?:in transit|on the way|shipped|dispatched)\b/, ['in_transit']],
  [/\b(?:delivered|successful deliver(?:y|ies))\b/, ['delivered']],
  [/\b(?:cancelled|canceled|cancellations?)\b/, ['cancelled']],
];

const GROUP_WORDS: [string, GroupKey][] = [
  ['cities', 'city'], ['city', 'city'], ['locations', 'city'], ['location', 'city'], ['states', 'city'],
  ['couriers', 'courier'], ['courier', 'courier'], ['courier partner', 'courier'], ['partners', 'courier'],
  ['products', 'product'], ['product', 'product'], ['items', 'product'], ['item', 'product'], ['skus', 'product'], ['sku', 'product'],
  ['payment type', 'payment'], ['payment mode', 'payment'], ['payment method', 'payment'], ['payments', 'payment'], ['payment', 'payment'],
  ['statuses', 'status'], ['status', 'status'],
];
const GK = `(${GROUP_WORDS.map(([w]) => esc(w)).sort(byLengthDesc).join('|')})`;
const GROUP_RES = [
  new RegExp(`\\b(?:by|per|each|every|across|for each) ${GK}\\b`),
  new RegExp(`\\b${GK} ?wise\\b`),
  new RegExp(`\\b(?:which|what|top|best|worst) ${GK}\\b`),
  new RegExp(`\\b(?:best|top|most) (?:selling|sold) ${GK}\\b`),
  new RegExp(`\\b${GK} (?:breakdown|split)\\b|\\b(?:break(?: it)? ?down|split(?: it)?) by ${GK}\\b`),
];

function takeGroup(w: Words): GroupKey | undefined {
  for (const re of GROUP_RES) {
    const m = w.take(re);
    if (m) {
      const word = m[1] ?? '';
      const key = GROUP_WORDS.find(([gw]) => gw === word)?.[1];
      // the superlative belongs to the group question, not to a sort
      w.take(/\b(?:has|have|had|gets?|got|with)?(?: the)? (?:most|highest|maximum|max|biggest|largest|lowest|least)\b/);
      if (key) return key;
    }
  }
  if (w.take(/\bwhere (?:are|do|did|is|were) (?:the )?most\b/)) return 'city';
  return undefined;
}

// ---------------------------------------------------------------- parse

const LEADING = /^(?:ok(?:ay)? |now |so |and |hey brik |hey |brik |hi )+/;
const VERB = /^(?:show|list|give|get|find|display|pull up|bring up|see|view|tell|go to|take me to|open|filter(?: by| to)?|what are|whats|what is|i want|i need|let me see|can i see|check)(?: me| us)?(?: the)?\b/;
const FOLLOW_UP = /\b(?:only|just|also|same for|what about|how about|of these|of those|among (?:them|these|those)|instead|narrow(?: it)?(?: down)?|filter (?:it|these|them)|and now)\b/;
const DELIVERIES_NOUN = /\b(?:parcels?|shipments?|deliveries|packages?|tracking|awbs?)\b/;
const ORDERS_NOUN = /\b(?:orders|sales)\b/;

export function parse(raw: string, ctx: ParseContext): Command {
  const text = normalise(raw).replace(LEADING, '').trim();
  if (!text) return { kind: 'unknown' };

  // 0. Journeys: a described automation, a change to the open journey, or the journeys screen
  const journey = parseJourney(text, raw, ctx);
  if (journey) return journey;
  // 0b. WhatsApp campaigns: a one-off send to a group, or a change to the open campaign
  const broadcast = parseBroadcast(text, raw, ctx);
  if (broadcast) return broadcast;

  // 0c. Returns and exchanges, then cart analytics: each module claims only its own sentences
  const mod = parseReturns(text, raw, ctx) ?? parseCart(text, raw, ctx);
  if (mod) return mod;

  // 1. Controls
  for (const [re, what] of CONTROLS) if (re.test(text)) return { kind: 'control', what };

  // 2. Tag actions
  const tag = tagAction(text);
  if (tag) return { kind: 'tag', tag };

  // 3. Remove
  const remove = parseRemove(text);
  if (remove) return remove;

  // 4. Order lookup
  const order = parseOrder(text, ctx);
  if (order) return order;

  // 5. Nth row
  const nth = parseNth(text);
  if (nth !== null) return { kind: 'nth', n: nth };

  // 6-9. Other screens
  const nav = parseInventory(text) ?? parseCampaigns(text) ?? parseReport(text) ?? parseOverview(text);
  if (nav) return nav;

  // 10. List query
  return parseList(text, ctx);
}

// 0. ------------------------------------------------ journeys

/** "When…", "Whenever…", "Jab bhi…", "If an order…", "2 hours after…", "For COD orders…", "Make a journey…" */
const JOURNEY_START =
  /^(?:when(?:ever)?\b(?! (?:did|was|is|will|were|are|does|do|has|had|can|should|would)\b)|if (?:an?|any|the|my|someone|somebody|koi)\b|\d+ (?:minutes?|hours?|days?) after\b|an? (?:hour|day) after\b|for (?:every|all|any|cod|prepaid|each)\b|(?:make|create|build|set up|add|start)(?: me)?(?: a| an| new)* (?:whatsapp )?(?:journey|automation|flow)\b|(?:ek |a )?journey create\b)/;
/** A journey has to DO something; "for COD orders in Jaipur" is a list question, not a journey. */
const JOURNEY_DOES = /\b(?:whatsapp|message|msg|send|text|ask|remind|thank|tell|notify|alert|call ?list|reattempt|retry|apolog\w*|journey|automation)\b/;
const JOURNEY_LIVE = /^(?:turn (?:it |this )?on|turn on (?:it|this|the journey)|make (?:it|this) live|go live|switch (?:it |this )?on|start (?:it|this)|activate(?: it| this)?|(?:isko |ise |is |yeh |ye )?chalu(?: kar do| kardo)?|launch(?: it)?|publish(?: it)?|enable(?: it| this)?)$/;
const JOURNEY_PAUSE = /^(?:pause(?: it| this| the journey)?|turn (?:it |this )?off|stop (?:it|this)|disable(?: it| this)?|switch (?:it |this )?off|rok do|roko)$/;
const JOURNEY_DELETE = /^(?:delete|discard|trash|remove) (?:it|this|this journey|the journey)$|^delete$|^delete (?:isko |ise )?kar do$/;
const JOURNEY_PREVIEW = /\b(?:who would get (?:this|it)|who gets (?:this|it)|who will get (?:this|it)|preview(?: it| this)?|how many (?:people|customers) (?:would|will) get (?:this|it)|kisko jayega|kis ko jayega|test it)\b/;

function parseJourney(text: string, raw: string, ctx: ParseContext): Command | null {
  if (JOURNEY_START.test(text) && JOURNEY_DOES.test(text) && buildJourney(raw)) return { kind: 'journey_create', said: raw.trim() };
  if (ctx.page === 'journeys') {
    if (JOURNEY_PREVIEW.test(text)) return { kind: 'journey_preview' };
    if (ctx.journeyId) {
      if (JOURNEY_LIVE.test(text)) return { kind: 'journey_status', status: 'live' };
      // "band karo" means pause here (normalise reads it as "close" everywhere else)
      if (JOURNEY_PAUSE.test(text) || /^\s*band (?:karo|kar do|kardo)\W*$/i.test(raw)) return { kind: 'journey_status', status: 'paused' };
      if (JOURNEY_DELETE.test(text)) return { kind: 'journey_status', status: 'deleted' };
      if (parseEdit(raw).length) return { kind: 'journey_edit', said: raw.trim() };
    }
  }
  if (/\b(?:journeys?|automations?)\b/.test(text)) {
    const name = text
      .replace(/\b(?:show|open|list|go to|take me to|see|view|my|all|the|me|our|mera|mere|meri|hamare|hamari|saare|sab|journeys?|automations?|page|create|a|ek)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { kind: 'journey_open', name };
  }
  return null;
}

// 0b. ------------------------------------------------ WhatsApp campaigns (broadcasts)
// Journeys run first: "when/whenever/jab … send a WhatsApp" is an event-triggered journey. A campaign is
// a one-off send to a group ("send a WhatsApp to everyone in Jaipur…", "win back…", "unko … bhejo").

const BROADCAST_PREVIEW = /\b(?:who gets (?:this|it)|who will get (?:this|it)|who would get (?:this|it)|how many people|how many customers(?: get| will get| would get)?|preview(?: it| this)?|kisko jayega|kis ko jayega|kitne logon)\b/;
const BROADCAST_DELETE = /^(?:delete|discard|trash|remove|hata)(?: (?:it|this|this campaign|the campaign|isko|ise|ye|yeh))?(?: kar do| kardo| do)?$/;
/** A full new-campaign sentence, as opposed to a short follow-up edit of the open one. */
const NEW_CAMPAIGN = /^(?:create|make|start|build|set up|new|draft|launch)\b.*\b(?:campaign|broadcast|blast)\b|^send (?:a |an )?(?:whatsapp|message|msg|text|broadcast|campaign)\b.*\bto\b|^(?:whatsapp|message|text|broadcast|ask|tell|remind|inform|wish) (?:all |our |the )?(?:everyone|everybody|customers|buyers|people|repeat|cod|prepaid|amazon)\b|^win ?back\b|^(?:whatsapp )?campaign for\b|^jin\b|^(?:sabko|inko|unko)\b/;
const BROADCAST_DRAFT = /^(?:unschedule(?: it| this)?|back to drafts?|make it a draft|move it (?:back )?to drafts?|cancel the schedule|dont send it yet|do not send it yet)$/;
const BROADCAST_NOW = /^(?:(?:ok |okay |yes |go ahead and )*send (?:it|this)(?: out)?(?: now| right now| right away)?|send now|send it out now|abhi send|abhi bhejo|abhi bhej do|blast it)$/;
const BROADCAST_LIST = /\b(?:my (?:whatsapp )?campaigns|our (?:whatsapp )?campaigns|whatsapp campaigns|broadcasts?|whatsapp blasts?|mere campaigns)\b/;
const AD_WORDS = /\b(?:meta|facebook|fb|instagram|insta|amazon|ads?|roas|best|worst|top|spend)\b/;

function parseBroadcast(text: string, raw: string, ctx: ParseContext): Command | null {
  // a full new-campaign sentence creates a new one even while another is open (edits are short follow-ups)
  const isNew = NEW_CAMPAIGN.test(text) || text.split(' ').length > 9;
  if (isNew && buildBroadcast(raw)) return { kind: 'broadcast_create', said: raw.trim() };
  if (ctx.page === 'campaigns' && ctx.broadcastId) {
    const low = raw.toLowerCase().replace(/[^a-z0-9:\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (BROADCAST_NOW.test(text) || BROADCAST_NOW.test(low)) return { kind: 'broadcast_status', status: 'sent' };
    if (BROADCAST_DRAFT.test(text)) return { kind: 'broadcast_status', status: 'draft' };
    if (BROADCAST_DELETE.test(text) || BROADCAST_DELETE.test(low)) return { kind: 'broadcast_status', status: 'deleted' };
    if (/\b(?:send|schedule|bhejo|bhej|go out|goes out|set it for)\b/.test(low)) {
      const at = parseWhen(raw);
      if (at) return { kind: 'broadcast_status', status: 'scheduled', sendAt: at.toISOString() };
    }
    if (BROADCAST_PREVIEW.test(text)) return { kind: 'broadcast_preview' };
    if (parseBroadcastEdit(raw).length) return { kind: 'broadcast_edit', said: raw.trim() };
  }
  if (ctx.page === 'campaigns' && BROADCAST_PREVIEW.test(text)) return { kind: 'broadcast_preview' };
  if (buildBroadcast(raw)) return { kind: 'broadcast_create', said: raw.trim() };
  if (BROADCAST_LIST.test(text)) return { kind: 'broadcast_open', name: '' };
  const named = /^(?:open|show|go to|pull up)(?: me)? (?:the |my )?(.+?) (?:whatsapp )?(?:campaign|broadcast)$/.exec(text);
  if (named?.[1] && !AD_WORDS.test(named[1])) return { kind: 'broadcast_open', name: named[1] };
  return null;
}

// 3. ------------------------------------------------ remove

const REMOVE_START = /^(?:remove|drop|without|forget|no more|take off|get rid of|clear|undo)\b/;
const DIMENSIONS: [RegExp, FilterKey[]][] = [
  [/\b(?:city|cities|location)\b/, ['city']],
  [/\b(?:courier|couriers|partner)\b/, ['courier']],
  [/\b(?:payment|payments|pay|payment type|payment mode)\b/, ['pay']],
  [/\b(?:date|dates|time|range|period|days|date range|time range)\b/, ['range']],
  [/\b(?:status|statuses)\b/, ['status']],
  [/\b(?:product|products|item)\b/, ['product']],
  [/\b(?:channel|channels|source)\b/, ['channel']],
  [/\b(?:amount|price|value|min|max|minimum|maximum|money)\b/, ['min', 'max']],
  [/\b(?:attempts?|attempt filter)\b/, ['attempts']],
  [/\b(?:stuck|stale)\b/, ['stuck']],
  [/\b(?:sort|sorting|order by|ordering)\b/, ['sort']],
  [/\b(?:group|grouping|breakdown)\b/, ['group']],
  [/\b(?:tag|tags|call list|reattempt)\b/, ['tag']],
];

function parseRemove(text: string): Command | null {
  const atStart = REMOVE_START.test(text);
  const atEnd = /\bremove$/.test(text); // Hinglish word order: "jaipur hatao" -> "jaipur remove"
  if (!atStart && !atEnd) return null;
  const w = new Words(text.replace(REMOVE_START, '').replace(/\bremove$/, ''));
  const keys = new Set<FilterKey>();
  for (const [re, ks] of DIMENSIONS) if (w.take(re)) ks.forEach((k) => keys.add(k));
  // entities name their own dimension: "remove jaipur" -> city
  const range = takeRange(w);
  if (range) keys.add('range');
  if (w.take(/\bhigh value\b/)) keys.add('min');
  if (takeCourier(w)) keys.add('courier');
  if (w.take(/\b(?:cod|cash|prepaid|paid online|upi)\b/)) keys.add('pay');
  if (w.take(/\b(?:amazon|shopify|website)\b/)) keys.add('channel');
  if (STATUS_RULES.some(([re]) => w.take(re))) keys.add('status');
  if (CITY_LEX.some((c) => w.take(c.re))) keys.add('city');
  if (PRODUCT_LEX.some((p) => w.take(p.re))) keys.add('product');
  if (keys.size === 0) return { kind: 'unknown' };
  return { kind: 'remove', keys: [...keys] };
}

// 4. ------------------------------------------------ order lookup

const WHY = /\b(?:why|came back|come back|coming back|returned|reason|what happened|what went wrong)\b/;
const WHERE = /\b(?:where|stuck|status|track|tracking|last scan|location)\b/;

/**
 * Convention: when an order panel is open (ctx.drawerOpen) and the user asks a why / where question
 * without naming an order ("why did it come back", "where is it"), parse returns
 * `{ kind: 'order', id: -1, ask }`. The parser has no access to the open order's id; execute() resolves
 * id -1 to the open order from `env.params.get('order')`.
 */
function parseOrder(text: string, ctx: ParseContext): Command | null {
  const ask = WHY.test(text) ? 'why' : WHERE.test(text) ? 'where' : undefined;
  const id = findOrderId(text);
  if (id !== null) return ask ? { kind: 'order', id, ask } : { kind: 'order', id };
  if (ctx.drawerOpen && ask) {
    const aboutOpenOrder =
      /^(?:why|where|track|what happened|what went wrong|whats the status|what is the status)\b/.test(text) ||
      /\b(?:it|this|that|this order|this one|this parcel|that one|the order|the parcel)\b/.test(text);
    if (aboutOpenOrder) return { kind: 'order', id: -1, ask };
  }
  return null;
}

function findOrderId(text: string): number | null {
  const m = text.match(/\border(?: (?:number|no|num|id))?\s*#?\s*(\d+)(?: (\d{1,4})\b)?/);
  if (m) {
    const joined = `${m[1] ?? ''}${m[2] ?? ''}`; // "order number 10 234"
    if (/^\d{4,6}$/.test(joined)) return Number(joined);
    if (/^\d{4,6}$/.test(m[1] ?? '')) return Number(m[1]);
  }
  const hash = text.match(/#\s?(\d{4,6})\b/);
  if (hash) return Number(hash[1]);
  // a bare 5-digit number, unless it is an amount
  const bare = text.match(/(?<!(?:above|over|than|under|below|least|most|rs|between|and|upto|up to|min|max) )\b(\d{5})\b(?! ?(?:k|rs|rupees|thousand|lakh|days?|attempts?|times))/);
  if (bare) return Number(bare[1]);
  return null;
}

// 5. ------------------------------------------------ nth row

const ORDINALS: Record<string, number> = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5,
  sixth: 6, '6th': 6, seventh: 7, '7th': 7, eighth: 8, '8th': 8, ninth: 9, '9th': 9, tenth: 10, '10th': 10,
  last: -1, top: 1, bottom: -1,
};
const NTH_RE = new RegExp(
  `^(?:open|show|select|pick|go to|click(?: on)?|view|see)?(?: me)?(?: the)? ?(${Object.keys(ORDINALS).join('|')}|number \\d+|row \\d+|\\d+(?:st|nd|rd|th))(?: 1| one| row| order| parcel| result| item| entry| shipment)?(?: (?:on|in) the list)?(?: open| show)?$`,
);

function parseNth(text: string): number | null {
  const m = text.match(NTH_RE);
  if (!m) return null;
  const word = m[1] ?? '';
  const fromWord = ORDINALS[word];
  if (fromWord !== undefined) return fromWord;
  const n = Number(word.replace(/\D/g, ''));
  return n >= 1 ? n : null;
}

// 6. ------------------------------------------------ inventory

function parseInventory(text: string): Command | null {
  const product = findProduct(text);
  const inv =
    /\b(?:inventory|stock|stocks|restock|restocking|running out|running low|low stock|out of stock|units left|in stock|left in stock)\b/.test(text) ||
    (product !== undefined && /\b(?:left|remaining)\b/.test(text));
  if (!inv) return null;
  const params: Record<string, string> = {};
  if (/\b(?:low|running|restock|restocking|out of stock)\b/.test(text)) params.low = '1';
  if (product) params.product = product;
  return { kind: 'nav', page: 'inventory', params };
}

// 7. ------------------------------------------------ campaigns

function parseCampaigns(text: string): Command | null {
  const adsWord = /\b(?:campaigns?|ads|ad|adverts?|advertising|ad spend|roas|spend|spent|marketing)\b/.test(text);
  const meta = /\b(?:meta|facebook|fb|instagram|insta)\b/.test(text);
  const whatsapp = /\bwhats ?app\b/.test(text);
  if (!adsWord && !meta && !whatsapp) return null;
  const params: Record<string, string> = {};
  if (meta) params.channel = 'meta';
  else if (whatsapp) params.channel = 'whatsapp';
  else if (/\bamazon\b/.test(text)) params.channel = 'amazon';
  const metric = /\b(?:spend|spent|spending|cost)\b/.test(text) && !/\broas\b/.test(text) ? 'spend'
    : /\b(?:revenue|sales|earned|made)\b/.test(text) ? 'revenue'
    : /\b(?:orders|conversions)\b/.test(text) ? 'orders'
    : /\broas\b/.test(text) ? 'roas' : undefined;
  const dir = /\b(?:worst|lowest|least|poorest|bottom)\b/.test(text) ? 'asc'
    : /\b(?:best|top|highest|most|biggest)\b/.test(text) ? 'desc' : undefined;
  if (metric || dir) params.sort = `${metric ?? 'roas'}.${dir ?? 'desc'}`;
  return { kind: 'nav', page: 'campaigns', params };
}

// 8-9. ------------------------------------------------ report and overview

function rangeParam(text: string): Record<string, string> {
  const r = takeRange(new Words(text));
  return r && r !== 'all' ? { range: r } : {};
}

function parseReport(text: string): Command | null {
  if (!/\b(?:report|summary|summarise|summarize|recap|how did we do|what happened|end of day)\b/.test(text)) return null;
  return { kind: 'nav', page: 'report', params: { range: 'today', ...rangeParam(text) } };
}

function parseOverview(text: string): Command | null {
  if (!/\b(?:overview|dashboard|home|home page|how are we doing|how is business|hows business|kaisa chal raha)\b/.test(text)) return null;
  return { kind: 'nav', page: 'overview', params: rangeParam(text) };
}

// 10. ------------------------------------------------ list query

function parseList(text: string, ctx: ParseContext): Command {
  const marker = FOLLOW_UP.test(text);
  const body = text.replace(VERB, '').trim();
  const hasDeliveriesNoun = DELIVERIES_NOUN.test(body);
  const hasOrdersNoun = ORDERS_NOUN.test(body) && !hasDeliveriesNoun;
  const w = new Words(body);
  const set: Filters = {};
  const unset: FilterKey[] = [];
  let ask: Extract<Command, { kind: 'list' }>['ask'];
  let explicitList = false;

  // RTO rate first, so "rto" in it is not read as a status
  if (w.take(/\b(?:rto|return|returns) (?:rate|percent|percentage|%)|\brto%/)) ask = 'rto_rate';

  // "most attempts" is a sort, before attempts and group can claim it
  if (w.take(/\b(?:most|max(?:imum)?|highest) attempts\b|\bby attempts\b/)) set.sort = 'attempts.desc';

  const group = takeGroup(w);
  if (group) {
    set.group = group;
    ask = 'top';
  }

  const attempts = takeAttempts(w);
  if (attempts !== undefined) set.attempts = attempts;

  const range = takeRange(w);
  if (range === 'all') unset.push('range');
  else if (range) set.range = range;

  takeAmounts(w, set);

  // "show the call list", "marked for reattempt"
  for (const [re, tag] of TAG_LIST_WORDS) {
    if (w.take(re)) {
      set.tag = tag;
      explicitList = true;
      break;
    }
  }

  // unsets: "all cities", "any courier"
  if (w.take(/\b(?:all|any|every) (?:cities|city|locations?)\b|\beverywhere\b/)) unset.push('city');
  if (w.take(/\b(?:all|any|every) couriers?\b/)) unset.push('courier');
  if (w.take(/\b(?:all|any|both) payments?(?: types| modes)?\b|\bcod and prepaid\b|\bprepaid and cod\b/)) unset.push('pay');
  if (w.take(/\b(?:all|any|every) products?\b/)) unset.push('product');
  if (w.take(/\b(?:all|any|both) channels?\b/)) unset.push('channel');
  if (w.take(/\b(?:all|any|every) status(?:es)?\b/)) unset.push('status');

  const courier = takeCourier(w);
  if (courier) set.courier = courier;

  if (w.take(/\bamazon\b/)) set.channel = 'amazon';
  else if (w.take(/\b(?:shopify|website|web store|online store|our store|our site|site|d2c)\b/)) set.channel = 'shopify';

  const pay = takePayment(w);
  if (pay) set.pay = pay;

  const statuses = new Set<Status>();
  for (const [re, sts] of STATUS_RULES) if (w.take(re)) sts.forEach((st) => statuses.add(st));
  if (statuses.size) set.status = [...statuses];

  if (w.take(/\b(?:stuck|stale|no movement|not moving|no scan|no scans|no update|no updates)\b/)) set.stuck = true;

  const city = CITY_LEX.find((c) => w.take(c.re));
  if (city) set.city = city.city;
  const product = PRODUCT_LEX.find((p) => w.take(p.re));
  if (product) set.product = product.sku;

  const sort: [RegExp, SortKey][] = [
    [/\b(?:highest|biggest|largest|most expensive|costliest|by amount|by value|top value|expensive)\b/, 'amount.desc'],
    [/\b(?:cheapest|smallest|lowest value|lowest amount|least expensive)\b/, 'amount.asc'],
    [/\b(?:oldest|earliest)\b/, 'date.asc'],
    [/\b(?:newest|latest|most recent|recent)\b/, 'date.desc'],
  ];
  if (!set.sort) for (const [re, key] of sort) if (w.take(re)) { set.sort = key; break; }

  if (!ask) {
    if (w.has(/\b(?:how many|count|number of)\b/)) ask = 'count';
    else if (w.has(/\b(?:how much|total|revenue|worth|value)\b/)) ask = 'revenue';
  }

  const extracted = Object.keys(set).length > 0 || unset.length > 0 || ask !== undefined;
  if (!extracted && !hasDeliveriesNoun && !hasOrdersNoun) return { kind: 'unknown' };

  // page
  const st = set.status ?? [];
  const onList = isListPage(ctx.page);
  const hasNoun = hasDeliveriesNoun || hasOrdersNoun || explicitList;
  const deliveryish =
    st.some((x) => x !== 'delivered' && x !== 'pending' && x !== 'cancelled') ||
    set.courier !== undefined || set.stuck === true || set.attempts !== undefined || set.tag === 'reattempt' || ask === 'rto_rate';
  let page: 'orders' | 'deliveries';
  if (st.includes('pending') || st.includes('cancelled')) page = 'orders';
  else if (hasDeliveriesNoun) page = 'deliveries';
  else if (hasOrdersNoun) page = 'orders';
  else if (onList && (marker || !hasNoun)) page = ctx.page as 'orders' | 'deliveries';
  else page = deliveryish ? 'deliveries' : 'orders';

  const mode = onList && (marker || !hasNoun) ? 'merge' : 'replace';
  const cmd: Command = { kind: 'list', page, set, unset, mode };
  if (ask) cmd.ask = ask;
  return cmd;
}
