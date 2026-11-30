// Shared vocabulary for the voice engine and the journey builder: normalise(), the consuming
// Words helper, and extractors built from the data module (couriers, cities, products, ranges,
// attempts, amounts). Pure, no I/O.
import type { Courier, Filters, Payment } from '../types';
import { CITIES, COURIERS, PRODUCTS } from '../data';
// ---------------------------------------------------------------- normalise

/** Hinglish phrase -> canonical English. Applied longest phrase first, on word boundaries. */
const HINGLISH: Record<string, string> = {
  'dikha do': 'show', 'dikhao': 'show', 'dikha': 'show', 'batao': 'show', 'bata do': 'show',
  'kitne': 'how many', 'kitna': 'how many', 'kitni': 'how many',
  'sirf': 'only', 'bas': 'only', 'keval': 'only', 'kewal': 'only',
  'aaj': 'today', 'kal': 'yesterday',
  'is hafte': 'this week', 'iss hafte': 'this week', 'pichle hafte': 'last week', 'pichhle hafte': 'last week',
  'is mahine': 'this month', 'iss mahine': 'this month', 'pichle mahine': 'last month', 'pichhle mahine': 'last month',
  'wapas jao': 'go back', 'peeche jao': 'go back', 'wapas chalo': 'go back',
  'wapas aa gaye': 'returned', 'wapas aaye': 'returned', 'wapas aaya': 'returned', 'wapas': 'returned', 'lautaye': 'returned',
  'atka hua': 'stuck', 'atke hue': 'stuck', 'atka': 'stuck', 'atke': 'stuck', 'ruka hua': 'stuck', 'ruke hue': 'stuck',
  'kahan hai': 'where is', 'kaha hai': 'where is', 'kahan': 'where', 'kyun': 'why', 'kyon': 'why', 'kyu': 'why',
  'sabse zyada': 'most', 'sabse jyada': 'most', 'sabse kam': 'least',
  'hata do': 'remove', 'hatao': 'remove', 'saaf karo': 'clear filters', 'khol do': 'open', 'kholo': 'open',
  'band karo': 'close', 'band kar do': 'close',
  'ship nahi hue': 'not shipped', 'ship nahi hua': 'not shipped', 'deliver nahi hue': 'not delivered', 'deliver nahi hua': 'not delivered',
  'deliver hue': 'delivered', 'deliver hua': 'delivered', 'deliver ho gaye': 'delivered',
  'fail hue': 'failed', 'fail hua': 'failed', 'fail ho gaye': 'failed', 'cancel hue': 'cancelled', 'cancel ho gaye': 'cancelled',
  'ship hue': 'shipped', 'ship ho gaye': 'shipped',
  'kis': 'which', 'kaunsa': 'which', 'kaunse': 'which', 'kaun sa': 'which', 'kaun se': 'which',
  'pehla': 'first', 'pehle': 'first', 'doosra': 'second', 'dusra': 'second', 'teesra': 'third', 'tisra': 'third', 'aakhri': 'last',
  'agla': 'next', 'agle': 'next', 'bache': 'left', 'bacha': 'left', 'bachi': 'left', 'khatam': 'out of stock',
  'mehenge': 'expensive', 'mehnge': 'expensive', 'mehnga': 'expensive', 'mehngi': 'expensive', 'saste': 'cheapest', 'sasta': 'cheapest',
  'purane': 'oldest', 'purana': 'oldest', 'naye': 'newest', 'naya': 'newest',
  'jab bhi': 'whenever', 'jab': 'when', 'agar': 'if', 'banao': 'create', 'bana do': 'create',
  'aur': 'also', 'upar': 'above', 'neeche': 'under',
};
const HINDI_NUM: Record<string, string> = { do: '2', teen: '3', char: '4', chaar: '4', paanch: '5', panch: '5', chhe: '6', saat: '7', aath: '8', nau: '9', das: '10' };

const UNITS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const NUMBER_WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

const FILLER = ['please', 'pls', 'plz', 'kindly', 'can you', 'could you', 'would you', 'mujhe', 'humein', 'hume', 'ke', 'ka', 'ki', 'ko', 'wale', 'wala', 'wali',
  'mein', 'me se', 'se', 'hai', 'hain', 'jo', 'kya', 'hue', 'hua', 'huye', 'hui', 'gaye', 'gaya', 'gayi', 'aaye', 'aaya', 'aayi', 'tha', 'karo', 'do na', 'na', 'yaar', 'bhai'];

export const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const byLengthDesc = (a: string, b: string) => b.length - a.length;
const wordRe = (phrases: string[]) => new RegExp(`\\b(?:${[...phrases].sort(byLengthDesc).map(esc).join('|')})\\b`, 'g');

const HINGLISH_RE = wordRe(Object.keys(HINGLISH));
const FILLER_RE = wordRe(FILLER);

export function normalise(raw: string): string {
  let s = raw.toLowerCase();
  s = s.replace(/₹/g, ' rs ');
  s = s.replace(/(\d),(?=\d)/g, '$1'); // 1,24,300 -> 124300
  s = s.replace(/['’`]/g, ''); // didn't -> didnt
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, ' '); // dots, except inside numbers
  s = s.replace(/[^a-z0-9#%.\s]/g, ' ');
  // spelled-out acronyms from dictation: "R T O", "N D R", "C O D", "O F D"
  s = s.replace(/\br t o\b/g, 'rto').replace(/\bn d r\b/g, 'ndr').replace(/\bc o d\b/g, 'cod').replace(/\bo f d\b/g, 'ofd');
  s = s.replace(/\bcash on delivery\b/g, 'cod').replace(/\bre attempt/g, 'reattempt');
  // Hindi numbers only where unambiguous ("do baar", "pichle saat din")
  s = s.replace(/\b(do|teen|char|chaar|paanch|panch|chhe|saat|aath|nau|das|\d+) (baar|din)\b/g, (_m, n: string, unit: string) =>
    `${HINDI_NUM[n] ?? n} ${unit === 'baar' ? 'times' : 'days'}`);
  s = s.replace(/\bpichh?le (\d+) days\b/g, 'last $1 days');
  s = s.replace(HINGLISH_RE, (m) => HINGLISH[m] ?? m);
  // English number words
  s = s.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?: (one|two|three|four|five|six|seven|eight|nine))?\b/g,
    (_m, t: string, u: string | undefined) => String((TENS[t] ?? 0) + (u ? UNITS[u] ?? 0 : 0)));
  s = s.replace(wordRe(Object.keys(NUMBER_WORDS)), (m) => String(NUMBER_WORDS[m] ?? m));
  s = s.replace(/\bone (hundred|thousand|lakh)\b/g, '1 $1');
  s = s.replace(/\btwice\b/g, '2 times').replace(/\bthrice\b/g, '3 times').replace(/\bonce\b/g, '1 times');
  s = s.replace(FILLER_RE, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- lexicon (built from the data module)

/** "Shiprocket" matches "shiprocket" and "ship rocket": an optional space between any two letters. */
const COURIER_LEX: { re: RegExp; courier: Courier }[] = COURIERS.map((c) => ({
  courier: c,
  re: new RegExp(`\\b${[...c.toLowerCase()].map(esc).join(' ?')}\\b`),
}));
const HAS_DELHIVERY = COURIERS.includes('Delhivery');
/** Dictation often writes Delhivery as "delivery". Only read it as the courier in a courier-ish context. */
const DELIVERY_AS_COURIER = /\b(?:by|with|via|through|using|courier|from courier) delivery\b|\bdelivery (?:courier|partner|ke|wale)\b/;

export const CITY_LEX: { term: string; re: RegExp; city: string }[] = CITIES.flatMap((c) =>
  [c.name.toLowerCase(), ...c.aliases].map((term) => ({ term, city: c.name, re: new RegExp(`\\b${esc(term)}\\b`) })),
).sort((a, b) => byLengthDesc(a.term, b.term));

export const PRODUCT_LEX: { term: string; re: RegExp; sku: string }[] = PRODUCTS.flatMap((p) =>
  p.keywords.map((term) => ({ term, sku: p.sku, re: new RegExp(`\\b${esc(term)}\\b`) })),
).sort((a, b) => byLengthDesc(a.term, b.term));

export function findProduct(s: string): string | undefined {
  return PRODUCT_LEX.find((p) => p.re.test(s))?.sku;
}

// ---------------------------------------------------------------- consuming text

/** A sentence that patterns are taken out of, so a later pattern cannot re-match the same words. */
export class Words {
  s: string;
  constructor(s: string) {
    this.s = ` ${s} `;
  }
  has(re: RegExp): boolean {
    return re.test(this.s);
  }
  /** Remove the first match (replaced by `keep`, default a space) and return it. */
  take(re: RegExp, keep = ' '): RegExpMatchArray | null {
    const m = this.s.match(re);
    if (!m || m.index === undefined) return null;
    this.s = `${this.s.slice(0, m.index)} ${keep} ${this.s.slice(m.index + m[0].length)}`;
    return m;
  }
}


// ---------------------------------------------------------------- extractors

/** Range phrases. Returns 'all' for "all time". Consumes what it matched. */
export function takeRange(w: Words): string | 'all' | undefined {
  if (w.take(/\b(?:all time|any time|ever)\b/)) return 'all';
  let m = w.take(/\b(?:last|past|previous|in the last) (\d+) days?\b/);
  if (m) return `${m[1]}d`;
  m = w.take(/\b(?:last|past|previous) (\d+) weeks?\b/);
  if (m) return `${Number(m[1]) * 7}d`;
  if (w.take(/\bpast week\b|\blast 7 days\b/)) return '7d';
  if (w.take(/\b(?:today|todays|so far today|aaj)\b/)) return 'today';
  if (w.take(/\byesterday(?:s)?\b/)) return 'yesterday';
  if (w.take(/\bthis week\b/)) return 'this_week';
  if (w.take(/\b(?:last|previous) week\b/)) return 'last_week';
  if (w.take(/\bthis month\b/)) return 'this_month';
  if (w.take(/\b(?:last|previous) month\b/)) return 'last_month';
  return undefined;
}

export function takeCourier(w: Words): Courier | undefined {
  if (HAS_DELHIVERY && w.take(DELIVERY_AS_COURIER)) return 'Delhivery';
  for (const { re, courier } of COURIER_LEX) if (w.take(re)) return courier;
  return undefined;
}

export function amountValue(n: string, unit: string | undefined): number {
  const mult = unit === 'k' || unit === 'thousand' ? 1000 : unit === 'lakh' ? 100000 : unit === 'hundred' ? 100 : 1;
  return Math.round(Number(n) * mult);
}
export const AMT = `(?:rs ?)?(\\d+(?:\\.\\d+)?) ?(k|thousand|lakh|hundred)?(?: ?(?:rs|rupees))?(?! ?(?:attempts?|times|tries|days?|weeks?))\\b`;


/** Minimum attempts: "more than 2 attempts" -> 3, "2 attempts", "at least 3", "failed twice". Keeps "failed" for the status rule. */
export function takeAttempts(w: Words): number | undefined {
  let n: number | undefined;
  let m = w.take(/\bmore than (\d+) (?:(failed) )?(?:delivery )?(?:attempts?|times|tries)\b/);
  if (m) n = Number(m[1]) + 1;
  else {
    m = w.take(/\b(?:at least |minimum )?(\d+)(?: or more)? (?:(failed) )?(?:delivery )?(?:attempts?|times|tries)(?: or more)?\b/);
    if (!m) m = w.take(/\b(?:at least|minimum) ([1-9]|10)(?! ?(?:\d|k|rs|rupees|thousand|lakh|hundred))\b/);
    if (m && Number(m[1]) <= 10) n = Number(m[1]);
  }
  if (m?.[2]) w.s += ' failed ';
  if (w.take(/\b(?:multiple|repeated|many) attempts\b|\bmore than 1 times\b/)) n = 2;
  return n;
}

/** Amount bounds into `set`: "above 2k", "under rs 1000", "between 1000 and 3000", "high value". */
export function takeAmounts(w: Words, set: Pick<Filters, 'min' | 'max'>): void {
  let m = w.take(new RegExp(`\\bbetween ${AMT} and ${AMT}`));
  if (m) {
    set.min = amountValue(m[1] ?? '0', m[2]);
    set.max = amountValue(m[3] ?? '0', m[4]);
  }
  m = w.take(new RegExp(`\\b(?:above|over|more than|greater than|at least|worth more than|minimum|min) ${AMT}`));
  if (m) set.min = amountValue(m[1] ?? '0', m[2]);
  m = w.take(new RegExp(`\\b(?:under|below|less than|within|upto|up to|maximum|max|cheaper than) ${AMT}`));
  if (m) set.max = amountValue(m[1] ?? '0', m[2]);
  if (w.take(/\b(?:high value|high ticket|big ticket|big orders)\b/)) set.min = 3000;
}

export function takePayment(w: Words): Payment | undefined {
  if (w.take(/\b(?:cod|cash)\b/)) return 'cod';
  if (w.take(/\b(?:prepaid|pre paid|paid online|online paid|online payment|upi|card)\b/)) return 'prepaid';
  return undefined;
}

export function takeCity(w: Words): string | undefined {
  return CITY_LEX.find((c) => w.take(c.re))?.city;
}

export function takeProduct(w: Words): string | undefined {
  return PRODUCT_LEX.find((p) => w.take(p.re))?.sku;
}

/** Who a sentence is about (journey audience): payment, courier, city, product, attempts, minimum amount. */
export function takeAudience(w: Words): { pay?: Payment; courier?: Courier; city?: string; product?: string; attempts?: number; min?: number } {
  const a: { pay?: Payment; courier?: Courier; city?: string; product?: string; attempts?: number; min?: number } = {};
  const attempts = takeAttempts(w);
  if (attempts !== undefined) a.attempts = attempts;
  const amt: Pick<Filters, 'min' | 'max'> = {};
  takeAmounts(w, amt);
  if (amt.min !== undefined) a.min = amt.min;
  const courier = takeCourier(w);
  if (courier) a.courier = courier;
  const pay = takePayment(w);
  if (pay) a.pay = pay;
  const city = takeCity(w);
  if (city) a.city = city;
  const product = takeProduct(w);
  if (product) a.product = product;
  return a;
}
