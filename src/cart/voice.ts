// Voice for the cart analytics screen. Rule-based: parseCart claims only cart sentences (and, on /cart,
// short follow-ups such as "only mobile" or "what about last week"); runCart answers from the cart model.
import { money, moneySpoken } from '../query';
import type { ExecEnv, ModCommand, Outcome, ParseContext } from '../types';
import { takeAmounts, takeRange, Words } from '../voice/lexicon';
import type { Device, Source } from './data';
import {
  aov, biggestDrop, breakdown, cartConversion, cartUrl, couponRows, DEFAULT_RANGE, DROP_WORDS, isDevice, isSource, offerRows,
  pctWords, prevLabel, prevScope, readCart, scopeOf, tierRows, totals, VIEWS, whenWords, whereWords, abandonedList,
  type CartState, type CartView, type Totals,
} from './model';

/** Sentences worth saying on this screen; shown as chips and in the help sheet. */
export const CART_EXAMPLES: readonly string[] = [
  'How is my cart converting?',
  'Where are people dropping off?',
  'Is mobile or desktop converting better?',
  'Which source converts best?',
  'Which add-on works best?',
  'Abandoned carts above 2000',
  'How much did we recover from abandoned carts?',
  'Average order value this month',
  'Cart conversion kitna hai?',
];

type Ask =
  | 'overview' | 'conversion' | 'dropoff' | 'aov' | 'addons' | 'addon_best' | 'abandoned' | 'recovered' | 'gift' | 'coupons'
  | 'device_compare' | 'source_compare' | 'compare' | 'follow';
const ASKS: readonly Ask[] = [
  'overview', 'conversion', 'dropoff', 'aov', 'addons', 'addon_best', 'abandoned', 'recovered', 'gift', 'coupons',
  'device_compare', 'source_compare', 'compare', 'follow',
];

// ---------------------------------------------------------------- parse

/** Words that make a sentence about the cart anywhere in the app. */
const STRONG = /\b(?:carts?|checkouts?|add ?ons?|addons?|abandon\w*|drop ?offs?|dropping off|dropped off|drop off|funnel|free gift|gift tiers?|gift bar|aov|average order value|average order|avg order value|basket size)\b/;
/** Hinglish "where are people leaving": log kahan chhod rahe hain -> "log where chhod rahe". */
const HINGLISH_DROP = /\bchh?od(?:a|e|i|te|ti|ke|na)?\b|\bchhod \w+/;
/** Cart words that other screens also use; ours only when nothing else in the sentence belongs elsewhere. */
const WEAK = /\b(?:conver(?:sion|sions|t|ts|ting|ted)|recover(?:ed|y|ies)?|coupons?|free shipping)\b/;
const ELSEWHERE = /\b(?:campaigns?|ad spend|roas|broadcasts?|journeys?|refunds?|exchanges?|returns?|rto|couriers?|parcels?|deliver\w*|stock|inventory|order \d)\b/;
const ORDER_LOOKUP = /\border(?: number| no| id)? ?#?\d{3,}|#\s?\d{4,}/;
const REMOVE_START = /^(?:remove|without|forget|no more|take off|get rid of|drop the|drop)\b(?! ?offs?\b)/;

const DEVICE_WORDS: [RegExp, Device][] = [
  [/\b(?:mobiles?|phones?|smartphones?|mobile phones?)\b/, 'mobile'],
  [/\b(?:desktops?|laptops?|computers?|pcs?)\b/, 'desktop'],
];
const SOURCE_WORDS: [RegExp, Source][] = [
  [/\b(?:meta(?: ads?)?|facebook(?: ads?)?|fb)\b/, 'meta'],
  [/\b(?:google(?: ads?| search)?|search)\b/, 'google'],
  [/\b(?:instagram|insta|ig)\b/, 'instagram'],
  [/\bwhats ?app\b/, 'whatsapp'],
  [/\b(?:direct|typed in|bookmarks?)\b/, 'direct'],
];
const DEVICE_COMPARE =
  /\b(?:mobiles?|phones?)\b.*\b(?:or|vs|versus|and|against|compared (?:to|with))\b.*\b(?:desktops?|laptops?|computers?)\b|\b(?:desktops?|laptops?|computers?)\b.*\b(?:or|vs|versus|and|against|compared (?:to|with))\b.*\b(?:mobiles?|phones?)\b|\bwhich device|\bdevice ?wise\b|\bby device\b|\bdevices? (?:split|breakdown)\b/;
const SOURCE_COMPARE =
  /\bwhich (?:source|channel|traffic)|\b(?:best|top|worst) (?:source|channel|traffic)|\bsources? (?:convert|work|perform)|\bby source\b|\bsource ?wise\b|\bsources? (?:split|breakdown)\b|\bwhere do (?:the )?(?:best )?(?:buyers|shoppers|orders) come from\b/;

/** Short words that carry no meaning of their own in a follow-up ("what about desktop", "sirf mobile pe"). */
const FILLER =
  /\b(?:show|shows|me|us|the|only|just|what|whats|about|how|hows|is|are|was|were|my|our|on|for|from|in|with|and|also|now|then|of|to|a|an|it|that|this|those|these|switch|go|take|see|view|let|look|at|instead|same|data|numbers|stats|analytics|traffic|users|visitors|people|customers|shoppers|log|pe|par|do|does|did|we|i|you|can|tell|give|get|lets|please|ok|okay|yes|right|one|ones|side|wise|via|through|by|traffic|coming|came|come|use|using|used|device|source|filter|period|again)\b/g;

const RANGE_IN_COMPARE =
  /\bcompare(?:d)?(?: it| this| that| these)?(?: (?:with|to|against|vs|versus))?(?: the)? (?:previous|last|prior|earlier|pichhle|pichle|before) ?(?:period|week|month|days?|time|one)?\b/;

export function parseCart(text: string, _raw: string, ctx: ParseContext): ModCommand | null {
  const t = text.trim();
  if (!t || ORDER_LOOKUP.test(t)) return null;
  const onPage = ctx.page === 'cart';
  const strong = STRONG.test(t) || (HINGLISH_DROP.test(t) && /\b(?:log|people|customers|shoppers|where|kahan|kaha)\b/.test(t));
  const weak = !strong && WEAK.test(t) && !ELSEWHERE.test(t);
  if (!onPage && !strong && !weak) return null;

  const w = new Words(t);
  const args: Record<string, string> = { mode: onPage ? 'merge' : 'replace' };
  const unset: string[] = [];
  let ask: Ask | undefined;

  // remove a filter on screen: "remove the device", "drop Meta", "mobile hatao"
  const removing = REMOVE_START.test(t) || /\bremove$/.test(t);
  if (removing) {
    if (!onPage) return null;
    w.take(REMOVE_START);
    w.take(/\bremove\b/);
    if (w.take(/\b(?:device|devices)\b/) || DEVICE_WORDS.some(([re]) => w.take(re))) unset.push('device');
    if (w.take(/\b(?:source|sources|traffic source|channel|channels)\b/) || SOURCE_WORDS.some(([re]) => w.take(re))) unset.push('source');
    if (w.take(/\b(?:amount|value|minimum|min|price|cart value|above \d+|over \d+)\b/)) unset.push('min');
    if (w.take(/\b(?:date|dates|range|time|period|days)\b/)) unset.push('range');
    if (w.take(/\bcompar\w*\b/)) unset.push('compare');
    if (!unset.length) return null;
    if (leftover(w)) return null;
    args.unset = unset.join(',');
    args.ask = 'follow';
    return { kind: 'mod', mod: 'cart', act: 'show', args };
  }

  // questions, most specific first
  if (DEVICE_COMPARE.test(t)) {
    ask = 'device_compare';
    unset.push('device');
    DEVICE_WORDS.forEach(([re]) => {
      while (w.take(re));
    });
    while (w.take(/\b(?:or|vs|versus|against|compared (?:to|with)|which device|device ?wise|by device|devices?|split|breakdown)\b/));
  } else if (SOURCE_COMPARE.test(t)) {
    ask = 'source_compare';
    unset.push('source');
    w.take(SOURCE_COMPARE);
  } else if (/\b(?:which|best|top|what) add ?ons?\b|\badd ?ons? (?:works?|working|performs?|sells?|does) (?:the )?best\b|\bbest (?:performing )?add ?ons?\b|\btop add ?on\b/.test(t)) ask = 'addon_best';
  else if (/\badd ?ons?\b|\bfrequently bought\b|\bbought together\b/.test(t)) ask = 'addons';
  else if (/\brecover/.test(t)) ask = 'recovered';
  else if (/\babandon\w*|\bleft in (?:the )?carts?\b|\bcarts? left\b/.test(t)) ask = 'abandoned';
  else if (/\bfree gift|\bgift (?:tiers?|bar)\b|\bfree shipping\b|\breached (?:the )?(?:free )?(?:gift|shipping|tier)/.test(t)) ask = 'gift';
  else if (/\bcoupons?\b|\bdiscount codes?\b|\bpromo codes?\b/.test(t)) ask = 'coupons';
  else if (/\bdrop ?offs?\b|\bdropping off\b|\bdropped off\b|\bdrop off\b|\bwhere (?:are|do|did) (?:we|people|shoppers|customers|they) (?:leave|leaving|lose|losing|quit|stop)|\bbiggest (?:drop|leak)|\bleaking\b/.test(t) || (HINGLISH_DROP.test(t) && strong)) ask = 'dropoff';
  else if (/\baov\b|\baverage order(?: value)?\b|\bavg order value\b|\bbasket size\b|\border value\b/.test(t)) ask = 'aov';
  else if (/\bconver(?:sion|sions|t|ts|ting|ted)\b/.test(t)) ask = 'conversion';

  // compare with the previous period ("compare with last week" compares; it does not jump to last week)
  if (w.take(RANGE_IN_COMPARE) || w.take(/\bcompar(?:e|ed|ing|ison)\b|\bversus (?:the )?(?:previous|last|before)\b|\bvs (?:the )?(?:previous|last|before)\b/)) {
    if (/\b(?:stop|no|hide|without|off)\b/.test(t)) {
      unset.push('compare');
      w.take(/\b(?:stop|no|hide|without|off)\b/);
      ask = ask ?? 'follow';
    } else {
      args.compare = '1';
      ask = ask ?? 'compare';
    }
  }

  const range = takeRange(w);
  if (range === 'all') args.range = '45d';
  else if (range) args.range = range;

  if (w.take(/\b(?:all|any|both|every) devices?\b/)) unset.push('device');
  if (w.take(/\b(?:all|any|every) (?:sources?|channels?|traffic)\b/)) unset.push('source');
  if (!unset.includes('device')) for (const [re, d] of DEVICE_WORDS) if (w.take(re)) { args.device = d; break; }
  if (!unset.includes('source')) for (const [re, s] of SOURCE_WORDS) if (w.take(re)) { args.source = s; break; }

  const amt: { min?: number; max?: number } = {};
  takeAmounts(w, amt);
  if (amt.min !== undefined && amt.min > 0) args.min = String(amt.min);
  if (w.take(/\b(?:any value|any amount|all values?)\b/)) unset.push('min');

  // views
  if (w.take(/\b(?:back to (?:the )?funnel|(?:the )?funnel)\b/)) args.view = 'funnel';
  else if (w.take(/\b(?:abandoned carts?|abandoned)\b/) || ask === 'abandoned' || ask === 'recovered' || args.min) args.view = 'abandoned';
  else if (w.take(/\badd ?ons?\b/) || ask === 'addons' || ask === 'addon_best' || ask === 'gift' || ask === 'coupons') args.view = 'addons';

  const extracted = Object.keys(args).length > 1 || unset.length > 0;
  if (!strong && !weak) {
    // a short follow-up on /cart: everything said has to be understood
    if (!extracted || leftover(w)) return null;
  }
  if (!ask) ask = strong || weak ? 'overview' : 'follow';
  args.ask = ask;
  if (unset.length) args.unset = [...new Set(unset)].join(',');
  return { kind: 'mod', mod: 'cart', act: 'show', args };
}

/** Is anything meaningful left once our own words and the filler are gone? */
function leftover(w: Words): boolean {
  const rest = w.s
    .replace(STRONG, ' ')
    .replace(/\b(?:rs|rupees|k|carts?|value|values|worth|better|best|worse|more|less|least|most|much|many|did|earn|earned|reached|reach|abandoned|recovered)\b/g, ' ')
    .replace(FILLER, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return rest.length > 0;
}

// ---------------------------------------------------------------- run

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

function nextState(cmd: ModCommand, env: ExecEnv): CartState {
  const a = cmd.args;
  const merge = a.mode === 'merge' && env.page === 'cart';
  const s: CartState = merge ? readCart(env.params) : { range: DEFAULT_RANGE, view: 'funnel', compare: false };
  for (const k of (a.unset ?? '').split(',')) {
    if (k === 'device') delete s.device;
    else if (k === 'source') delete s.source;
    else if (k === 'min') delete s.min;
    else if (k === 'range') s.range = DEFAULT_RANGE;
    else if (k === 'compare') s.compare = false;
  }
  if (a.range && scopeOf({ range: a.range }).days > 0) s.range = readCart(new URLSearchParams({ range: a.range })).range;
  if (isDevice(a.device)) s.device = a.device;
  if (isSource(a.source)) s.source = a.source;
  if (a.min && Number(a.min) > 0) s.min = Math.round(Number(a.min));
  if (a.compare === '1') s.compare = true;
  if (a.view && (VIEWS as readonly string[]).includes(a.view)) s.view = a.view as CartView;
  return s;
}

/** Runs a command made by parseCart. env.params is the query string on screen; reply is spoken aloud. */
export function runCart(cmd: ModCommand, env: ExecEnv): Outcome {
  const s = nextState(cmd, env);
  const askArg = cmd.args.ask as Ask | undefined;
  const ask: Ask = askArg && ASKS.includes(askArg) ? askArg : 'overview';
  const url = cartUrl(s);

  if (cmd.args.unset && ask === 'follow' && env.page === 'cart') {
    const before = readCart(env.params);
    const had = cmd.args.unset.split(',').some((k) =>
      k === 'device' ? !!before.device : k === 'source' ? !!before.source : k === 'min' ? before.min !== undefined : k === 'range' ? before.range !== DEFAULT_RANGE : before.compare);
    if (!had) {
      const what = cmd.args.unset.split(',')[0];
      return { ok: false, reply: `There is no ${what === 'min' ? 'amount' : what === 'range' ? 'date' : what === 'compare' ? 'comparison' : what} filter on.` };
    }
  }

  return { ok: true, url, reply: reply(ask, s) };
}

function reply(ask: Ask, s: CartState): string {
  const sc = scopeOf(s);
  const t = totals(sc);
  const when = whenWords(s.range);
  const where = whereWords(s);
  const scope = `${when}${where}`;
  const prev = prevScope(sc);
  const p = prev ? totals(prev) : null;

  const effective = ask === 'follow' ? (s.compare ? 'compare' : s.view === 'abandoned' ? 'abandoned' : s.view === 'addons' ? 'addons' : 'conversion') : ask;
  if (t.opened === 0 && effective !== 'abandoned' && effective !== 'recovered') return `No carts were opened ${scope} yet, so there is nothing to measure.`;

  switch (effective) {
    case 'overview': {
      const drop = biggestDrop(t);
      return `${cap(scope)}, ${pctWords(cartConversion(t))} of opened carts became orders, at ${moneySpoken(aov(t) ?? 0)} an order.` +
        (drop ? ` The biggest drop is ${DROP_WORDS[drop.key]}: ${pctWords(drop.rate)} stop there.` : '');
    }
    case 'conversion': {
      const r = cartConversion(t);
      const head = `Cart conversion is ${pctWords(r)} ${scope}: ${plural(t.orders, 'order')} from ${plural(t.opened, 'opened cart')}.`;
      return `${head}${changeWords(r, p ? cartConversion(p) : null, prev ? prevLabel(prev, s.range) : '', 'points')}`;
    }
    case 'dropoff': {
      const d = biggestDrop(t);
      if (!d) return `Not enough carts ${scope} to see where people leave.`;
      const head = `The biggest drop is ${DROP_WORDS[d.key]}: ${pctWords(d.rate)} of carts, ${d.lost.toLocaleString('en-IN')} of ${d.from.toLocaleString('en-IN')}, stop there ${scope}.`;
      if (s.device) return head;
      const m = stepRate(totals({ ...sc, device: 'mobile' }), d.key);
      const dt = stepRate(totals({ ...sc, device: 'desktop' }), d.key);
      return m !== null && dt !== null ? `${head} Mobile loses ${pctWords(m)} there, desktop ${pctWords(dt)}.` : head;
    }
    case 'aov': {
      const v = aov(t);
      const head = `Average order value is ${moneySpoken(v ?? 0)} ${scope}, across ${plural(t.orders, 'order')}.`;
      return `${head}${changeWords(v, p ? aov(p) : null, prev ? prevLabel(prev, s.range) : '', 'money')}`;
    }
    case 'addons': {
      const rows = offerRows(sc);
      const top = rows[0];
      const shown = rows.reduce((x, r) => x + r.shown, 0);
      if (!top || top.revenue === 0) return `No add-ons were bought ${scope}. They were shown ${plural(shown, 'time')}.`;
      return `Add-ons earned ${moneySpoken(t.addonRevenue)} ${scope}: ${plural(t.addonsBought, 'add-on')} bought out of ${plural(shown, 'time')} shown. ${top.name} earns the most.`;
    }
    case 'addon_best': {
      const top = offerRows(sc)[0];
      if (!top || top.shown === 0) return `No add-on offers were shown ${scope}.`;
      return `${top.name} works best: ${pctWords(top.addRate)} of shoppers who see it add it, and it earned ${moneySpoken(top.revenue)} ${scope}.`;
    }
    case 'abandoned': {
      const list = abandonedList(sc, s.min);
      const value = list.reduce((x, a) => x + a.value, 0);
      if (s.min !== undefined) {
        if (!list.length) return `No abandoned carts above ${moneySpoken(s.min)} ${scope}.`;
        const big = list.reduce((b, a) => (a.value > b.value ? a : b));
        const who = big.name ? `${big.name}${big.city ? ` from ${big.city}` : ''}` : `a guest on ${big.device}`;
        return `${plural(list.length, 'abandoned cart')} above ${moneySpoken(s.min)} ${scope}, worth ${moneySpoken(value)}. The biggest is ${who} at ${money(big.value)}.`;
      }
      if (!list.length) return `No carts were abandoned ${scope}.`;
      const verb = list.length === 1 ? 'cart was' : 'carts were';
      return `${list.length.toLocaleString('en-IN')} ${verb} abandoned ${scope}, worth ${moneySpoken(value)}. ${t.atCheckout.toLocaleString('en-IN')} of them reached checkout.`;
    }
    case 'recovered': {
      if (t.recovered === 0) return `No abandoned carts were recovered ${scope} yet. Reminders went to ${plural(t.abandoned, 'cart')}.`;
      return `WhatsApp reminders recovered ${plural(t.recovered, 'cart')} worth ${moneySpoken(t.recoveredValue)} ${scope}. That is ${pctWords(t.abandoned ? t.recovered / t.abandoned : null)} of abandoned carts.`;
    }
    case 'gift': {
      const [ship, gift] = tierRows(sc);
      if (!ship || !gift) return 'No gift tiers are set up.';
      const lift = gift.lift !== null && gift.lift > 0 ? ` Orders that reached the gift were worth ${moneySpoken(gift.lift)} more on average.` : '';
      return `${cap(scope)}, ${plural(gift.carts, 'cart')} reached the free gift at ${moneySpoken(gift.at)}, and ${plural(ship.carts, 'cart')} reached free shipping.${lift}`;
    }
    case 'coupons': {
      const top = couponRows(sc)[0];
      const share = pctWords(t.orders ? t.coupons / t.orders : null);
      if (!top || top.uses === 0) return `No coupons were used ${scope}.`;
      return `${plural(t.coupons, 'order')} of ${t.orders.toLocaleString('en-IN')} used a coupon ${scope}, ${share}. ${top.code} is used the most, ${plural(top.uses, 'time')}.`;
    }
    case 'device_compare': {
      const rows = breakdown(sc, 'device').filter((r) => r.conversion !== null);
      const [a, b] = [...rows].sort((x, y) => (y.conversion ?? 0) - (x.conversion ?? 0));
      if (!a || !b) return `Not enough carts ${scope} to compare devices.`;
      const mobile = rows.find((r) => r.key === 'mobile');
      const tail = mobile?.orderShare !== null && mobile?.orderShare !== undefined ? ` Mobile still brings ${pctWords(mobile.orderShare)} of orders.` : '';
      return `${a.label} converts better ${when}: ${pctWords(a.conversion)} of opened carts order, against ${pctWords(b.conversion)} on ${b.label.toLowerCase()}.${a.key === 'desktop' ? tail : ''}`;
    }
    case 'source_compare': {
      const rows = breakdown(sc, 'source').filter((r) => r.opened >= 5 && r.conversion !== null);
      const sorted = [...rows].sort((x, y) => (y.conversion ?? 0) - (x.conversion ?? 0));
      const best = sorted[0];
      const worst = sorted[sorted.length - 1];
      if (!best || !worst || best === worst) return `Not enough carts ${scope} to compare sources.`;
      return `${best.label} converts best ${when}: ${pctWords(best.conversion)} of opened carts order. ${worst.label} is lowest at ${pctWords(worst.conversion)}.`;
    }
    case 'compare': {
      if (!prev || !p) return `There is no earlier data to compare ${scope} with.`;
      return `Against ${prevLabel(prev, s.range)}: cart conversion ${pctWords(cartConversion(t))} versus ${pctWords(cartConversion(p))}, and average order ${moneySpoken(aov(t) ?? 0)} versus ${moneySpoken(aov(p) ?? 0)}.`;
    }
  }
}

function stepRate(t: Totals, key: keyof typeof DROP_WORDS): number | null {
  const order = ['sessions', 'added', 'opened', 'checkout', 'orders'] as const;
  const i = order.indexOf(key);
  const before = order[i - 1];
  if (!before || t[before] === 0) return null;
  return (t[before] - t[key]) / t[before];
}

/** ' Up 2.1 points on the previous 7 days.' or '' when there is nothing to compare with. */
function changeWords(cur: number | null, prev: number | null, label: string, kind: 'points' | 'money'): string {
  if (cur === null || prev === null || !label) return '';
  if (kind === 'points') {
    const d = (cur - prev) * 100;
    if (Math.abs(d) < 0.05) return ` Same as ${label}.`;
    return ` ${d > 0 ? 'Up' : 'Down'} ${Math.abs(d).toFixed(1)} points on ${label}.`;
  }
  if (prev === 0) return '';
  const pc = ((cur - prev) / prev) * 100;
  if (Math.abs(pc) < 0.5) return ` Same as ${label}.`;
  return ` ${pc > 0 ? 'Up' : 'Down'} ${Math.abs(pc).toFixed(0)}% on ${label}.`;
}

/** True when the command writes saved data. The cart screen only reads. */
export function cartChangesData(_cmd: ModCommand): boolean {
  return false;
}

/** Chips under the voice bar on this screen. Every one parses on /cart. */
export function cartSuggestions(params: URLSearchParams): string[] {
  const s = readCart(params);
  const device = s.device ? (s.device === 'mobile' ? 'what about desktop' : 'what about mobile') : 'only mobile';
  if (s.view === 'abandoned') {
    return [s.min ? 'remove the amount' : 'abandoned carts above 2000', 'how much did we recover', device, 'what about yesterday', 'back to the funnel'];
  }
  if (s.view === 'addons') {
    return ['which add-on works best', 'how many people reached the free gift', 'how many orders used a coupon', 'average order value this month', 'back to the funnel'];
  }
  return [
    'where are people dropping off',
    device,
    s.source ? 'remove the source' : 'which source converts best',
    s.compare ? 'what about last 30 days' : 'compare with the previous period',
    'show abandoned carts',
    'show add-ons',
  ];
}
