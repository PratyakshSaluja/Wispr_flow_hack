// Voice for Returns and exchanges: customer returns after delivery (RTO stays with Deliveries).
// parseReturns claims only its own sentences: anywhere when they name the module (return requests,
// exchanges, refunds...), and on /returns also the follow-ups ("only COD", "open the first one",
// "approve it"). runReturns answers from the same model and store the page uses.
import { PAGE_PATH, PAGE_SIZE, moneySpoken, productBySku } from '../query';
import type { ExecEnv, ModCommand, Outcome, ParseContext } from '../types';
import { ago, shortDate } from '../ui/format';
import { Words, takeCity, takePayment, takeProduct, takeRange } from '../voice/lexicon';
import { IN_PROGRESS, REASON_BECAUSE, REASON_LABEL, RESOLVED, shortName, type ReasonKey, type ReturnRequest, type ReturnStatus } from './data';
import {
  ACTIONS, breakdown, daysSince, daysWords, filterReturns, firstName, noun, pctWords, rChips, readRFilters, returnStats, returnsUrl,
  statusSentence, writeRFilters, type Action, type RFilters, type RKey,
} from './model';
import { act, findReturn, getReturns } from './store';

/** Sentences worth saying on this screen; shown as chips and in the help sheet. A demo sequence. */
export const RETURNS_EXAMPLES: readonly string[] = [
  'Show return requests',
  'Returns waiting for approval',
  'Open the first one',
  'Why did they return it?',
  'Approve it',
  'Exchanges this month',
  'How much do we owe in refunds?',
  'Why are people returning the rug?',
  'Which product gets returned most?',
  'Refund kitna pending hai?',
];

const cmd = (act: string, args: Record<string, string> = {}): ModCommand => ({ kind: 'mod', mod: 'returns', act, args });

// ---------------------------------------------------------------- vocabulary

/** Other screens' nouns: never ours, even on /returns. */
const FOREIGN =
  /\b(?:orders?|parcels?|shipments?|deliveries|packages?|tracking|couriers?|stock|inventory|restock|campaigns?|ads?|roas|marketing|report|summary|recap|overview|dashboard|journeys?|automations?|carts?|checkouts?|abandoned|rto|rtos|ndr|ndrs|whatsapp|broadcasts?)\b/;
/** Global controls: the engine handles these on every screen. */
const CONTROL =
  /^(?:help|help me|what can i (?:say|do|ask)|what (?:can|do) you do|clear|clear all|clear (?:all |the )?filters?|clear everything|reset|reset (?:all |the )?filters?|start over|start again|remove all(?: the)? filters|remove everything|go back|back|undo|take me back|close|close it|close this|close that|close (?:the )?(?:order|panel|drawer|order panel)|(?:switch to |turn on |enable |use |go )?(?:dark|light)(?: mode| theme)?(?: on)?|mute|unmute|stop talking|voice on|voice off|repeat|repeat that|read (?:that|it) again|say (?:that|it) again|(?:scroll )?(?:up|down))$|\b(?:export|download)\b/;
/** Names the module: enough to claim a sentence from any screen. */
const MODULE = new RegExp(
  [
    'return requests?', 'returns? requests?', 'customer returns?', 'customer return rate', 'returns? and (?:exchanges?|refunds?)',
    'exchanges?', 'exchange requests?', 'replacements?', 'refunds?', 'refund requests?',
    'returns? (?:page|module|screen|section|tab)', 'returns? (?:waiting|pending|awaiting|to approve|for approval)',
    'return reasons?', 'reasons? for returns?', '(?:people|customers) (?:are )?(?:returning|return|send(?:ing)? back)',
  ]
    .map((s) => `\\b${s}\\b`)
    .join('|'),
);
const REASON_WORD = /\b(?:damaged|broken|cracked|torn|defective|wrong item|wrong product|colou?r|quality|changed (?:their |his |her )?mind)\b/;
const RETURN_WORD = /\breturn(?:s|ed)?\b/;
const RID = /\b(?:return|request|r)(?: (?:number|no|id))? ?#? ?(?:r )?(\d{4})\b/;
const BARE_ID = /^(?:open|show|go to|pull up)?(?: me)?(?: the)? ?#?(\d{4})$/;
const ORDER_OF_OPEN = /^(?:open|show|see|view|go to|pull up)(?: me)? (?:the |their |this |that |its )?(?:original )?order$/;
const LOOKS = /^(?:show|list|see|view|which|what|whats|how|filter|only|just|give me|tell me|find|get)\b|\b(?:to approve|to reject|to review|needs? approv)/;

const ACT_RULES: [RegExp, Action][] = [
  [/\b(?:reject|decline|deny|refuse|disapprove)\b|\b(?:dont|do not) (?:approve|accept)\b|\bmana kar do\b/, 'reject'],
  [
    /\b(?:offer|give|suggest|propose|send|do|make (?:it|this)|change (?:it |this )?(?:to|into)|convert (?:it |this )?(?:to|into)|switch (?:it |this )?(?:to|into)|turn (?:it|this) into)(?: (?:them|her|him|it|an?|the))* (?:exchange|replacement)\b|\b(?:exchange|replacement) instead\b|\binstead of (?:a |the )?refund\b|^(?:exchange|replace) (?:it|this|this one|kar do|kardo|de do|karo)$/,
    'exchange',
  ],
  [/\b(?:give|offer|issue|make (?:it|this)|convert|switch|change|turn|do|send|refund (?:as|in|to|via))\b.*\b(?:store credit|credit note|wallet)\b|\bstore credit(?: instead| de do| dedo| kar do)?$/, 'credit'],
  [
    /\bmark(?:ed)?(?: it| this| this one| as)* (?:as )?(?:refunded|refund done)\b|\b(?:issue|process|send|release|complete)(?: the| a| her| him| them)? refund\b|\brefund (?:it|her|him|them|this|now|kar do|kardo|de do|dedo|ho gaya|bhej do)$|\bpay (?:them|her|him) back\b/,
    'refunded',
  ],
  [/\b(?:approve|accept|manzoor|go ahead)\b|^(?:ok|okay|yes) (?:it|this|approve)$/, 'approve'],
];

const BULK = /^(?:approve|accept) (?:all|every|everything|these|those|them all)\b(?: (?:of )?(?:them|these|those))?(.*)$/;
const NEXT = /^(?:next|next 1|next one|the next one|open the next one|next request|next return|go next|show next)$/;
const PREV = /^(?:previous|prev|previous one|the previous one|open the previous one|previous request|previous return|go to previous)$/;
const NEXT_PAGE = /^(?:next page|show more|more)$/;
const PREV_PAGE = /^(?:previous page|go to previous page)$/;
const ORDINALS: Record<string, number> = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5,
  sixth: 6, '6th': 6, seventh: 7, '7th': 7, eighth: 8, '8th': 8, ninth: 9, '9th': 9, tenth: 10, '10th': 10, last: -1, top: 1, bottom: -1,
};
const NTH = new RegExp(
  `^(?:open|show|select|pick|go to|click(?: on)?|view|see)?(?: me)?(?: the)? ?(${Object.keys(ORDINALS).join('|')}|number \\d+|row \\d+|\\d+(?:st|nd|rd|th))(?: 1| one| request| return| row| item| entry)?(?: (?:on|in) the list)?$`,
);
const CLOSE_MINE = /^close (?:the |this )?(?:return|request|return request)$/;

const WHY = /\bwhy\b|^(?:what is |whats )?(?:the )?reason(?: for (?:it|this|the return))?$|\bwhat (?:is|was|went) wrong\b|\bwhat did (?:they|she|he|the customer) (?:say|write)\b|\b(?:customer )?note\b/;
const WHERE = /\b(?:where|track|awb)\b|^(?:(?:the |its )?status|pickup|when is (?:the )?pickup|pickup (?:status|kab|when))$/;
const DETAILS = /^(?:details|show details|tell me (?:about it|more)|what is (?:this|it)|read it(?: out)?)$/;
/** A why that is about many returns, not the one open. */
const GENERAL = /\b(?:people|customers|so many|most|top|main|common|usually|all|returns)\b/;

const FOLLOW_UP = /\b(?:only|just|also|same for|what about|how about|of these|of those|among (?:them|these|those)|instead|narrow(?: it)?(?: down)?|and now)\b/;
/** A sentence that names what it is about starts fresh; one without (or with "only", "what about") narrows the screen. */
const NOUN = /\b(?:returns?|returned|returning|requests?|exchanges?|refunds?)\b/;
const FRESH = /\b(?:return requests?|returns? requests?|customer returns?|returns? and (?:exchanges?|refunds?)|returns? (?:page|module|screen|section|tab)|all (?:the )?(?:returns|requests))\b/;

const STATUS_RULES: [RegExp, ReturnStatus[] | 'waiting' | 'owed'][] = [
  [/\b(?:waiting|pending|open|stuck)(?: for)? (?:too long|long|more than \d+ days|over \d+ days|\d+ days(?: or more)?)\b|\boverdue\b|\btoo long\b|\bstale\b|\bstuck\b/, 'waiting'],
  [/\brefunds? (?:pending|due|owed|outstanding|to (?:pay|send|give))\b|\b(?:pending|due|unpaid|outstanding) refunds?\b|\brefunds? (?:still )?not (?:paid|sent|done)\b/, 'owed'],
  [/\b(?:pickup (?:booked|scheduled|pending)|awaiting pickup|waiting for (?:the )?pickup|to be picked up|not picked up(?: yet)?)\b/, ['pickup_scheduled']],
  [/\b(?:waiting for (?:approval|a decision|decision|your decision|my decision|review|me)|awaiting (?:approval|decision|review)|pending (?:approval|decision|review)|need(?:s|ing)? (?:a |my |your )?(?:decision|approval|attention)|to (?:approve|review|decide)|not (?:yet )?(?:approved|reviewed)|new requests?|undecided|unapproved|waiting|pending)\b/, ['requested']],
  [/\b(?:picked up|in transit back|on (?:the|their|its) way back|coming back)\b/, ['picked_up']],
  [/\b(?:received|back at (?:the )?warehouse|back in (?:the )?warehouse|at (?:the )?warehouse|arrived back)\b/, ['received']],
  [/\b(?:refunded|refunds? (?:done|sent|paid|completed)|paid back)\b/, ['refunded']],
  [/\b(?:exchanged|replacements? (?:shipped|sent)|exchanges? (?:shipped|sent|done|completed))\b/, ['exchange_shipped']],
  [/\b(?:rejected|declined|denied|refused)\b/, ['rejected']],
  [/\b(?:closed|resolved|done|completed|finished|sorted)\b/, [...RESOLVED]],
  [/\b(?:in progress|ongoing|active|open|approved|underway)\b/, [...IN_PROGRESS]],
];

const REASON_RULES: [RegExp, ReasonKey][] = [
  [/\b(?:damaged|damage|broken|cracked|torn|defective|dented)\b/, 'damaged'],
  [/\b(?:wrong (?:item|product|size|design|one|thing)s?|incorrect (?:item|product)s?|different (?:item|product)s?|wrong)\b/, 'wrong_item'],
  [/\b(?:colou?rs?|looks? different|not as (?:shown|pictured)|different from (?:the )?(?:photos?|pictures?))\b/, 'colour'],
  [/\b(?:quality|poor finish|flimsy)\b/, 'quality'],
  [/\b(?:changed? (?:their |his |her |my )?minds?|change of mind|(?:dont|do not|didnt|no longer) (?:want|need|like) (?:it|them)|not needed)\b/, 'changed_mind'],
  [/\b(?:late|delayed|delay|came late|arrived late)\b/, 'late'],
];

const GROUP_RULES: [RegExp, 'reason' | 'product' | 'city'][] = [
  [/\b(?:by|per|each) reasons?\b|\breasons? ?wise\b|\bbreak(?: it)? ?down by reasons?\b/, 'reason'],
  [/\b(?:by|per|each) (?:products?|items?)\b|\bproducts? ?wise\b|\bbreak(?: it)? ?down by products?\b/, 'product'],
  [/\b(?:by|per|each) (?:city|cities)\b|\bcity ?wise\b|\bbreak(?: it)? ?down by city\b/, 'city'],
];

// ---------------------------------------------------------------- parse

interface Extracted {
  set: Record<string, string>;
  unset: RKey[];
  ask?: string;
  fresh: boolean;
}

function extract(body: string): Extracted {
  const w = new Words(body);
  const set: Record<string, string> = {};
  const unset: RKey[] = [];
  let ask: string | undefined;
  const fresh = !!w.take(FRESH);

  // breakdowns, then questions, so their words are not read as filters
  for (const [re, g] of GROUP_RULES) if (w.take(re)) set.group = g;
  if (w.take(/\b(?:customer )?(?:return|returns|refund) (?:rate|percent(?:age)?|%)|\brate of returns?\b|\bhow often (?:do |does )?(?:people |customers )?(?:return|send (?:it |them )?back)\b/)) ask = 'rate';
  else if (w.take(/\bhow (?:much|many)\b.*\b(?:owe|owed|pending|due)\b|\b(?:do we |we )?owe\b|\bowed\b/)) ask = 'owed';
  else if (w.take(/\bhow much\b.*\b(?:kept|keep|saved|save)\b|\b(?:revenue|money|sales) (?:kept|saved)\b/)) ask = 'kept';
  else if (w.take(/\b(?:which|what) (?:city|cities)\b|\bwhere\b.*\bmost\b/)) {
    ask = 'top';
    set.group = 'city';
  } else if (w.take(/\b(?:which|what|top) (?:products?|items?)\b|\bmost returned\b|\breturned (?:the )?most\b/)) {
    ask = 'top';
    set.group = 'product';
  } else if (w.take(/\bwhy\b|\b(?:top|main|most common|biggest|common|usual|leading) (?:return )?reasons?\b|\breasons? (?:for|behind)\b|\breasons?\b(?! ?wise)/)) {
    ask = 'reasons';
    set.group = 'reason';
  } else if (w.take(/\bhow long\b|\baverage (?:days|time)\b|\bdays to (?:resolve|close)\b/)) ask = 'avg';

  const range = takeRange(w);
  if (range === 'all') unset.push('range');
  else if (range) set.range = range;

  if (w.take(/\b(?:all|any|every) (?:products?|items?)\b/)) unset.push('product');
  if (w.take(/\b(?:all|any|every) (?:cities|city|locations?)\b|\beverywhere\b/)) unset.push('city');
  if (w.take(/\b(?:all|any|every) reasons?\b/)) unset.push('reason');
  if (w.take(/\b(?:all|any|every) status(?:es)?\b/)) unset.push('status', 'waiting');
  if (w.take(/\b(?:refunds? and exchanges?|exchanges? and refunds?|both types|any type|all types)\b/)) unset.push('type');
  if (w.take(/\b(?:cod and prepaid|prepaid and cod|both payments?|all payments?|any payment)\b/)) unset.push('pay');

  for (const [re, st] of STATUS_RULES) {
    if (!w.take(re)) continue;
    if (st === 'waiting') set.waiting = '1';
    else if (st === 'owed') {
      set.type = 'refund';
      set.status = IN_PROGRESS.join(',');
      ask ??= 'owed';
    } else set.status = st.join(',');
    break;
  }
  if (ask === 'owed') {
    set.type = 'refund';
    set.status = IN_PROGRESS.join(',');
  }
  if (ask === 'kept') set.type = 'exchange';

  if (w.take(/\b(?:exchanges?|exchange requests?|replacements?|swaps?)\b/)) set.type ??= 'exchange';
  if (w.take(/\b(?:refunds?|refund requests?|money back)\b/)) set.type ??= 'refund';

  for (const [re, reason] of REASON_RULES) {
    if (w.take(re)) {
      set.reason = reason;
      break;
    }
  }
  const product = takeProduct(w);
  if (product) set.product = product;
  const city = takeCity(w);
  if (city) set.city = city;
  const pay = takePayment(w);
  if (pay) set.pay = pay;

  if (!ask && w.has(/\bhow many\b|\bcount\b|\bnumber of\b/)) ask = 'count';
  return { set, unset, ...(ask ? { ask } : {}), fresh };
}

const REMOVE = /^(?:remove|drop|without|forget|no more|take off|get rid of|clear) (.+)$|^(.+) remove$/;
const DIMENSIONS: [RegExp, RKey[]][] = [
  [/\b(?:city|cities|location)\b/, ['city']],
  [/\b(?:product|products|item|items)\b/, ['product']],
  [/\b(?:reason|reasons)\b/, ['reason']],
  [/\b(?:type|refunds?|exchanges?)\b/, ['type']],
  [/\b(?:status|statuses|waiting|pending|decision)\b/, ['status', 'waiting']],
  [/\b(?:payment|payments|pay|cod|prepaid|cash)\b/, ['pay']],
  [/\b(?:date|dates|time|range|period|days)\b/, ['range']],
  [/\b(?:group|grouping|breakdown)\b/, ['group']],
];

function removeKeys(text: string): RKey[] | null {
  const m = REMOVE.exec(text);
  if (!m) return null;
  const w = new Words(m[1] ?? m[2] ?? '');
  const keys = new Set<RKey>();
  for (const [re, ks] of DIMENSIONS) if (w.take(re)) ks.forEach((k) => keys.add(k));
  if (takeRange(w)) keys.add('range');
  if (takeCity(w)) keys.add('city');
  if (takeProduct(w)) keys.add('product');
  if (REASON_RULES.some(([re]) => w.take(re))) keys.add('reason');
  return [...keys];
}

function nthOf(text: string): number | null {
  const m = NTH.exec(text);
  if (!m) return null;
  const word = m[1] ?? '';
  const n = ORDINALS[word] ?? Number(word.replace(/\D/g, ''));
  return n === -1 || n >= 1 ? n : null;
}

/** `text` is normalised (lowercase, Hinglish mapped, leading "hey brik" stripped); `raw` is what was said. Return null for anything this module does not own. */
export function parseReturns(text: string, _raw: string, ctx: ParseContext): ModCommand | null {
  const t = text.trim();
  if (!t) return null;
  const on = ctx.page === 'returns';
  const params = ctx.params ?? new URLSearchParams();
  const open = on ? params.get('r') : null;

  if (on && CONTROL.test(t)) return null;
  if (open && ORDER_OF_OPEN.test(t)) return cmd('order');
  if (FOREIGN.test(t)) return null;

  const idm = RID.exec(t) ?? (on ? BARE_ID.exec(t) : null);
  const id = idm ? `R-${idm[1]}` : undefined;
  const mine = on || id !== undefined || MODULE.test(t) || (REASON_WORD.test(t) && RETURN_WORD.test(t));
  if (!mine) return null;

  if (on) {
    const bulk = BULK.exec(t);
    if (bulk) {
      const x = extract(bulk[1] ?? '');
      return cmd('bulk', x.set);
    }
  }

  if (!LOOKS.test(t) && (id || on)) {
    const action = ACT_RULES.find(([re]) => re.test(t))?.[1];
    if (action) return cmd('act', { action, ...(id ? { id } : {}) });
  }

  const specific = !GENERAL.test(t) && !takeProduct(new Words(t));
  const about = !specific ? undefined : WHY.test(t) ? 'why' : WHERE.test(t) ? 'where' : DETAILS.test(t) ? 'details' : undefined;
  if (id) return cmd('open', { id, ...(about ? { ask: about } : {}) });

  if (on) {
    if (NEXT.test(t)) return cmd('step', { dir: '1' });
    if (PREV.test(t)) return cmd('step', { dir: '-1' });
    if (NEXT_PAGE.test(t)) return cmd('step', { dir: '1', unit: 'page' });
    if (PREV_PAGE.test(t)) return cmd('step', { dir: '-1', unit: 'page' });
    const n = nthOf(t);
    if (n !== null) return cmd('open', { n: String(n) });
    if (CLOSE_MINE.test(t)) return cmd('close');
    const keys = removeKeys(t);
    if (keys) return keys.length ? cmd('remove', { keys: keys.join(',') }) : null;
    if (about) return cmd('about', { ask: about });
  }

  const x = extract(t);
  const any = x.fresh || Object.keys(x.set).length > 0 || x.unset.length > 0 || x.ask !== undefined;
  if (!any && on) return null;
  const merge = on && (FOLLOW_UP.test(t) || !NOUN.test(t));
  return cmd('show', {
    ...x.set,
    mode: merge ? 'merge' : 'replace',
    ...(x.unset.length ? { unset: x.unset.join(',') } : {}),
    ...(x.ask ? { ask: x.ask } : {}),
  });
}

// ---------------------------------------------------------------- run

const fail = (reply: string): Outcome => ({ ok: false, reply });
const META = new Set(['mode', 'unset', 'ask']);
const sum = (rows: readonly ReturnRequest[], f: (r: ReturnRequest) => number) => rows.reduce((s, r) => s + f(r), 0);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function argsFilters(args: Record<string, string>): RFilters {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) if (!META.has(k)) p.set(k, v);
  return readRFilters(p);
}

function dropKey(f: RFilters, k: RKey): void {
  delete (f as Record<string, unknown>)[k];
}

/** The filters in words, leaving out the type when the noun already says it. */
function phrase(f: RFilters, withType = false): string {
  return rChips(f)
    .filter((c) => c.key !== 'group' && (withType || c.key !== 'type'))
    .map((c) => {
      if (c.key === 'status') return f.status?.length === 1 && f.status[0] === 'requested' ? 'waiting for your decision' : lower(c.label);
      if (c.key === 'reason' || c.key === 'waiting') return lower(c.label);
      return c.label;
    })
    .join(', ');
}

/** "for the Jute Area Rug in Jaipur this month" */
function scopeWords(f: RFilters): string {
  const parts: string[] = [];
  if (f.product) parts.push(`the ${productBySku(f.product)?.name ?? f.product}`);
  if (f.pay) parts.push(f.pay === 'cod' ? 'COD orders' : 'prepaid orders');
  const where = f.city ? ` in ${f.city}` : '';
  const when = f.range ? ` ${rChips({ range: f.range })[0]?.label ?? ''}` : '';
  const who = parts.join(' and ');
  return `${who ? ` for ${who}` : ''}${where}${when}`;
}

function listReply(f: RFilters, rows: readonly ReturnRequest[]): string {
  const p = phrase(f);
  if (rows.length === 0) return `No ${noun(f, 2).replace(/^2 /, '')} match${p ? ` that: ${p}` : ''}.`;
  const head = `${noun(f, rows.length)}${p ? `: ${p}` : ''}.`;
  const waiting = rows.filter((r) => r.status === 'requested');
  if (f.waiting || (f.status?.length === 1 && f.status[0] === 'requested')) {
    return `${head} The oldest has waited ${daysWords(Math.max(...waiting.map((r) => daysSince(r.requestedAt))))}.`;
  }
  const owed = rows.filter((r) => r.type === 'refund' && IN_PROGRESS.includes(r.status));
  if (f.type === 'refund' && f.status && f.status.every((s) => IN_PROGRESS.includes(s))) return `${head} ${moneySpoken(sum(owed, (r) => r.refundAmount))} still to refund.`;
  if (waiting.length) return `${head} ${waiting.length} ${waiting.length === 1 ? 'is' : 'are'} waiting for your decision.`;
  if (f.type === 'exchange') return `${head} They keep ${moneySpoken(sum(rows, (r) => r.amount))} in sales.`;
  return `${head} Worth ${moneySpoken(sum(rows, (r) => r.amount))}.`;
}

function groupReply(f: RFilters, rows: readonly ReturnRequest[], by: 'reason' | 'product' | 'city'): string {
  const b = breakdown(rows, by);
  const [a, c, d] = b;
  if (!a) return `No return requests${scopeWords(f)}.`;
  const name = (x: (typeof b)[number]) => (by === 'reason' ? lower(x.label) : x.label);
  const rest = [c, d].filter((x): x is (typeof b)[number] => !!x).map((x) => `${name(x)} ${x.count}`);
  return `${by === 'reason' ? cap(name(a)) : name(a)} leads with ${a.count}${rest.length ? `, then ${rest.join(' and ')}` : ''}.`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function answer(ask: string | undefined, f: RFilters, list: readonly ReturnRequest[]): string {
  const rows = filterReturns(list, f);
  const s = returnStats(list, f);
  switch (ask) {
    case 'rate': {
      const scope = scopeWords(f);
      if (!s.delivered) return `No delivered orders${scope} yet, so there is no return rate.`;
      const head = `Return rate${scope} is ${pctWords(s.rate)}: ${s.requests} return ${s.requests === 1 ? 'request' : 'requests'} on ${s.delivered} delivered orders.`;
      if (!f.product && !f.city && !f.pay && !f.range) return head;
      return `${head} Across the store it is ${pctWords(returnStats(list, {}).rate)}.`;
    }
    case 'reasons': {
      const base = filterReturns(list, f, ['reason', 'group']);
      const b = breakdown(base, 'reason');
      const [a, c] = b;
      if (!a) return `No return requests${scopeWords(f)} yet.`;
      const next = c ? ` Next is ${lower(c.label)}, ${c.count}.` : '';
      if (f.product) {
        const p = productBySku(f.product);
        const thing = p ? shortName(p.sku, p.name) : 'it';
        return `People return the ${thing} mostly because ${REASON_BECAUSE[a.key as ReasonKey]}: ${a.count} of ${base.length} requests.${next}`;
      }
      return `Top return reason${scopeWords(f)} is ${lower(a.label)}: ${a.count} of ${base.length} requests.${next}`;
    }
    case 'top': {
      const by = f.group ?? 'product';
      const base = filterReturns(list, f, [by === 'reason' ? 'reason' : by, 'group']);
      const b = breakdown(base, by);
      const [a, c] = b;
      if (!a) return `No return requests${scopeWords(f)} yet.`;
      const next = c ? ` Next is ${c.label} with ${c.count}.` : '';
      if (by === 'product') return `${a.label} gets returned most: ${a.count} requests, ${pctWords(a.rate ?? null)} of its deliveries.${next}`;
      return `${a.label} has the most returns: ${a.count}.${next}`;
    }
    case 'owed': {
      const scope = scopeWords(f);
      if (!s.owedCount) return `No refunds pending${scope}. You are all caught up.`;
      const owed = filterReturns(list, { ...f, type: 'refund', status: [...IN_PROGRESS] });
      const back = owed.filter((r) => r.status === 'received').length;
      return `You owe ${moneySpoken(s.owed)} across ${s.owedCount} ${s.owedCount === 1 ? 'refund' : 'refunds'}${scope}.${back ? ` ${back} of those ${back === 1 ? 'parcel is' : 'parcels are'} already back at the warehouse.` : ''}`;
    }
    case 'kept':
      return s.keptCount
        ? `Exchanges kept ${moneySpoken(s.kept)} in sales${scopeWords(f)}, across ${s.keptCount} requests.`
        : `No exchanges${scopeWords(f)} yet.`;
    case 'avg':
      return s.avgDays === null
        ? `No requests${scopeWords(f)} are closed yet.`
        : `Requests${scopeWords(f)} take ${s.avgDays.toFixed(1)} days to close on average, across ${s.resolved} closed ones.`;
    case 'count': {
      const p = phrase(f);
      const head = `${noun(f, rows.length)}${p ? `: ${p}` : ''}.`;
      if (!rows.length) return head;
      if (f.type === 'exchange') return `${head} They keep ${moneySpoken(sum(rows, (r) => r.amount))} in sales.`;
      if (f.type === 'refund') return `${head} Worth ${moneySpoken(sum(rows, (r) => r.refundAmount || r.amount))}.`;
      return head;
    }
    default:
      return f.group ? groupReply(f, rows, f.group) : listReply(f, rows);
  }
}

/** "R-2041, Kavya Shah from Jaipur: refund on the Jute Area Rug, 2,499 rupees, because it arrived damaged. Waiting 4 days for your decision." */
export function openLine(r: ReturnRequest): string {
  return `${r.id}, ${r.customer} from ${r.city}: ${r.type} on the ${r.product}, ${moneySpoken(r.amount)}, because ${REASON_BECAUSE[r.reason]}. ${statusSentence(r)}`;
}

function whereLine(r: ReturnRequest): string {
  const last = r.events[r.events.length - 1];
  const when = last ? ago(last.at) : '';
  switch (r.status) {
    case 'requested':
      return 'No pickup yet. It is waiting for your decision.';
    case 'approved':
      return `Approved, but the ${r.courier} pickup is not booked yet.`;
    case 'pickup_scheduled':
      return `${r.courier} pickup is booked${r.awb ? `, AWB ending ${r.awb.slice(-4)}` : ''}. Booked ${when}, not picked up yet.`;
    case 'picked_up':
      return `Last scan: ${last?.text ?? 'picked up'}${last?.place ? ` at ${last.place}` : ''}, ${when}.`;
    case 'received':
      return `Back at the warehouse since ${last ? shortDate(last.at) : 'recently'}. ${r.type === 'refund' ? 'Refund not sent yet.' : 'Replacement not shipped yet.'}`;
    case 'refunded':
    case 'exchange_shipped':
      return `All done. ${statusSentence(r)}`;
    case 'rejected':
      return 'There is no pickup. You rejected this request.';
  }
}

function aboutLine(r: ReturnRequest, ask: string | undefined): string {
  if (ask === 'why') return `${REASON_LABEL[r.reason]}${r.photo ? ', with photos' : ''}. ${firstName(r)} wrote: ${r.note}`;
  if (ask === 'where') return whereLine(r);
  return openLine(r);
}

function withParams(params: URLSearchParams, set: Record<string, string | null>): string {
  const p = new URLSearchParams(params);
  for (const [k, v] of Object.entries(set)) {
    if (v === null) p.delete(k);
    else p.set(k, v);
  }
  const q = p.toString().replace(/%2C/gi, ',');
  return PAGE_PATH.returns + (q ? `?${q}` : '');
}

/** Runs a command made by parseReturns. env.params is the query string on screen; reply is spoken aloud. */
export function runReturns(c: ModCommand, env: ExecEnv): Outcome {
  const on = env.page === 'returns';
  const params = on ? env.params : new URLSearchParams();
  const list = getReturns();
  const cur = readRFilters(params);
  const rows = filterReturns(list, cur);
  const openId = params.get('r');
  const open = openId ? findReturn(openId) : undefined;
  const args = c.args;

  switch (c.act) {
    case 'show': {
      const set = argsFilters(args);
      const f: RFilters = args.mode === 'merge' ? { ...cur, ...set } : { ...set };
      if (set.status && !set.waiting) dropKey(f, 'waiting');
      if (set.waiting) dropKey(f, 'status');
      for (const k of (args.unset ?? '').split(',')) if (k) dropKey(f, k as RKey);
      return { ok: true, url: returnsUrl(f), reply: answer(args.ask, f, list) };
    }

    case 'open': {
      let found: ReturnRequest | undefined;
      let page = Math.max(1, Number(params.get('p')) || 1);
      if (args.id) {
        found = findReturn(args.id);
        if (!found) return fail(`I can't find return ${args.id}.`);
      } else {
        const n = Number(args.n);
        const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
        if (!shown.length) return fail('There are no requests on screen to open.');
        found = n === -1 ? shown[shown.length - 1] : shown[n - 1];
        if (!found) return fail(`There ${shown.length === 1 ? 'is only 1 request' : `are only ${shown.length} requests`} on screen.`);
      }
      const r = found;
      const i = rows.findIndex((x) => x.id === r.id);
      if (i >= 0) page = Math.floor(i / PAGE_SIZE) + 1;
      // a request that the filters on screen hide opens on the full list, so next and previous work
      const url = on && i >= 0 ? withParams(params, { r: r.id, order: null, p: page > 1 ? String(page) : null }) : returnsUrl({}, { r: r.id });
      return { ok: true, url, reply: aboutLine(r, args.ask ?? 'details') };
    }

    case 'step': {
      const dir = args.dir === '-1' ? -1 : 1;
      if (open && args.unit !== 'page') {
        const i = rows.findIndex((x) => x.id === open.id);
        if (i < 0) return fail('This request is not in the list on screen.');
        const target = rows[i + dir];
        if (!target) return fail(dir === 1 ? 'That was the last one.' : 'That was the first one.');
        const page = Math.floor((i + dir) / PAGE_SIZE) + 1;
        return { ok: true, url: withParams(params, { r: target.id, order: null, p: page > 1 ? String(page) : null }), reply: openLine(target) };
      }
      const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
      const curPage = Math.min(pages, Math.max(1, Number(params.get('p')) || 1));
      if (args.unit !== 'page' && dir === 1 && pages === 1) {
        const first = rows[0];
        if (!first) return fail('There are no requests on screen.');
        return { ok: true, url: withParams(params, { r: first.id }), reply: openLine(first) };
      }
      const next = Math.min(Math.max(1, curPage + dir), pages);
      if (next === curPage) return { ok: true, reply: dir === 1 ? 'You are on the last page.' : 'You are on the first page.' };
      return { ok: true, url: withParams(params, { p: next > 1 ? String(next) : null, r: null }), reply: `Page ${next} of ${pages}.` };
    }

    case 'act': {
      const action = args.action as Action;
      if (!ACTIONS.includes(action)) return fail("I didn't catch that.");
      const id = args.id ?? openId;
      if (!id) return fail('Open a request first. Say open the first one.');
      const res = act(id, action);
      const target = findReturn(id);
      const url = !target ? undefined : on ? (openId === target.id ? undefined : withParams(params, { r: target.id })) : returnsUrl({}, { r: target.id });
      return { ok: res.ok, reply: res.reply, ...(url ? { url } : {}) };
    }

    case 'bulk': {
      const f: RFilters = { ...cur, ...argsFilters(args) };
      dropKey(f, 'group');
      const todo = filterReturns(list, f).filter((r) => r.status === 'requested');
      if (!todo.length) return fail('Nothing on this list is waiting for a decision.');
      if (todo.length > 30) return fail(`That is ${todo.length} requests. Narrow it down first.`);
      todo.forEach((r) => act(r.id, 'approve'));
      const owed = sum(todo.filter((r) => r.type === 'refund'), (r) => r.refundAmount);
      const view: RFilters = { ...f };
      dropKey(view, 'status');
      dropKey(view, 'waiting');
      const p = phrase(f);
      return {
        ok: true,
        url: returnsUrl(view),
        reply: `Approved ${noun(f, todo.length)}${p && p !== 'waiting for your decision' ? `: ${p}` : ''}.${owed ? ` That is ${moneySpoken(owed)} to refund once they are back.` : ' Pickups get booked next.'}`,
      };
    }

    case 'about': {
      if (!open) return fail('Open a request first. Say open the first one.');
      return { ok: true, reply: aboutLine(open, args.ask) };
    }

    case 'order': {
      if (!open) return fail('Open a request first.');
      return {
        ok: true,
        url: withParams(params, { order: String(open.orderId) }),
        reply: `Order ${open.orderId}: ${open.product}, delivered ${shortDate(open.deliveredAt)} in ${open.city}.`,
      };
    }

    case 'close':
      if (!open) return { ok: true, reply: 'Nothing is open.' };
      return { ok: true, url: withParams(params, { r: null }), reply: 'Closed.' };

    case 'remove': {
      if (!on) return fail('There are no filters on this screen.');
      const keys = (args.keys ?? '').split(',').filter(Boolean) as RKey[];
      const present = keys.filter((k) => cur[k] !== undefined);
      if (!present.length) return fail(`There is no ${keys[0] === 'pay' ? 'payment' : keys[0] === 'range' ? 'date' : keys[0] ?? ''} filter on.`);
      const f: RFilters = { ...cur };
      keys.forEach((k) => dropKey(f, k));
      return { ok: true, url: returnsUrl(f), reply: answer(undefined, f, list) };
    }
  }
  return fail("I didn't catch that. Try: show return requests.");
}

/** True when the command writes saved data; such commands need the wake word in always-listening mode. */
export function returnsChangesData(c: ModCommand): boolean {
  return c.act === 'act' || c.act === 'bulk';
}

/** Chips under the voice bar on this screen. Every one must parse. */
export function returnsSuggestions(params: URLSearchParams): string[] {
  const list = getReturns();
  const f = readRFilters(params);
  const rows = filterReturns(list, f);
  const id = params.get('r');
  const r = id ? findReturn(id) : undefined;
  if (r) {
    const i = rows.findIndex((x) => x.id === r.id);
    const next = i >= 0 && rows[i + 1] ? ['next one'] : [];
    if (r.status === 'requested') {
      return ['approve it', r.type === 'refund' ? 'offer an exchange instead' : 'give store credit', 'why did they return it', 'reject it', ...next];
    }
    if (IN_PROGRESS.includes(r.status)) {
      return [
        ...(r.type === 'refund' ? ['mark it refunded'] : []),
        'where is the pickup',
        ...(r.type === 'refund' && r.refundMode !== 'store_credit' ? ['give store credit'] : []),
        ...(r.type === 'refund' ? [] : ['why did they return it']),
        'open the order',
        ...next,
      ];
    }
    return ['why did they return it', 'where is the pickup', 'open the order', ...next];
  }
  const top = breakdown(filterReturns(list, {}), 'product')[0];
  const p = top ? productBySku(top.key) : undefined;
  const kw = p ? shortName(p.sku, p.name) : 'rug';
  if (writeRFilters(f)) {
    return [
      f.type === 'exchange' ? 'only refunds' : 'only exchanges',
      'what about last month',
      ...(rows.length ? ['open the first one'] : []),
      f.group === 'reason' ? 'by product' : 'by reason',
      'how much do we owe in refunds',
    ];
  }
  return [
    'returns waiting for approval',
    `why are people returning the ${kw}`,
    'how much do we owe in refunds',
    'which product gets returned most',
    'exchanges this month',
    ...(rows.length ? ['open the first one'] : []),
  ];
}
