// Generated demo data for "Brik Demo Store", an Indian online home-and-living brand.
// Seeded PRNG with a fixed seed; every date is relative to the start of today, so the data
// is stable within a day. Nothing here is real.
import type { Campaign, Channel, Courier, Order, Payment, Product, Scan, Status } from './types';

export const NOW: Date = new Date();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW_MS = NOW.getTime();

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
const rng = mulberry32(20261127);

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)] as T;
}
function weighted<T>(items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [v, w] of items) {
    r -= w;
    if (r < 0) return v;
  }
  return (items[items.length - 1] as readonly [T, number])[0];
}
function digits(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += Math.floor(rng() * 10);
  return s;
}
function dayStart(daysAgo: number): number {
  const x = new Date(NOW);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - daysAgo);
  return x.getTime();
}

// ---------- reference data ----------

export const COURIERS: readonly Courier[] = ['Delhivery', 'Shiprocket', 'Shadowfax', 'ElasticRun'];

export const STATUS_LABEL: Record<Status, string> = {
  pending: 'Not shipped',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  ndr: 'Failed delivery',
  rto: 'Returning',
  rto_delivered: 'Returned',
  cancelled: 'Cancelled',
};

export const NDR_REASONS: readonly string[] = [
  'Customer not available',
  'Customer refused delivery',
  'Incomplete or wrong address',
  'Phone not reachable',
  'Customer asked to reschedule',
  'COD amount not ready',
  'Entry restricted at society gate',
];

type Region = 'north' | 'south' | 'east' | 'west' | 'local';
interface CityInfo {
  name: string;
  state: string;
  aliases: string[];
  weight: number; // share of orders
  cod: number; // probability an order is COD
  risk: number; // multiplier on failed deliveries and returns
  region: Region;
  areas: string[];
}

const CITY_INFO: readonly CityInfo[] = [
  { name: 'Delhi', state: 'Delhi', aliases: ['new delhi', 'dilli', 'delhi ncr'], weight: 14, cod: 0.47, risk: 1.4, region: 'north', areas: ['Lajpat Nagar', 'Dwarka', 'Rohini'] },
  { name: 'Mumbai', state: 'Maharashtra', aliases: ['bombay', 'bambai'], weight: 13, cod: 0.38, risk: 0.6, region: 'local', areas: ['Andheri', 'Powai', 'Borivali'] },
  { name: 'Bengaluru', state: 'Karnataka', aliases: ['bangalore', 'blr', 'bengalooru'], weight: 13, cod: 0.33, risk: 0.6, region: 'south', areas: ['Koramangala', 'Whitefield', 'Indiranagar'] },
  { name: 'Hyderabad', state: 'Telangana', aliases: ['hyd', 'hyderbad'], weight: 9, cod: 0.45, risk: 1.0, region: 'south', areas: ['Gachibowli', 'Kukatpally', 'Banjara Hills'] },
  { name: 'Pune', state: 'Maharashtra', aliases: ['poona'], weight: 8, cod: 0.36, risk: 0.8, region: 'local', areas: ['Kothrud', 'Baner', 'Hadapsar'] },
  { name: 'Chennai', state: 'Tamil Nadu', aliases: ['madras'], weight: 7, cod: 0.4, risk: 0.8, region: 'south', areas: ['Velachery', 'Anna Nagar', 'Adyar'] },
  { name: 'Kolkata', state: 'West Bengal', aliases: ['calcutta'], weight: 6, cod: 0.52, risk: 1.3, region: 'east', areas: ['Salt Lake', 'Behala', 'Ballygunge'] },
  { name: 'Ahmedabad', state: 'Gujarat', aliases: ['amdavad', 'ahmadabad'], weight: 6, cod: 0.45, risk: 1.0, region: 'west', areas: ['Satellite', 'Navrangpura', 'Bopal'] },
  { name: 'Jaipur', state: 'Rajasthan', aliases: ['pink city'], weight: 6, cod: 0.56, risk: 1.8, region: 'north', areas: ['Mansarovar', 'Vaishali Nagar', 'Malviya Nagar'] },
  { name: 'Lucknow', state: 'Uttar Pradesh', aliases: ['lko'], weight: 5, cod: 0.62, risk: 1.8, region: 'north', areas: ['Gomti Nagar', 'Aliganj', 'Indira Nagar'] },
  { name: 'Indore', state: 'Madhya Pradesh', aliases: ['indor'], weight: 4, cod: 0.55, risk: 1.3, region: 'west', areas: ['Vijay Nagar', 'Palasia', 'Rau'] },
  { name: 'Chandigarh', state: 'Chandigarh', aliases: ['chd', 'tricity'], weight: 3, cod: 0.42, risk: 0.9, region: 'north', areas: ['Sector 17', 'Sector 35', 'Manimajra'] },
  { name: 'Kochi', state: 'Kerala', aliases: ['cochin', 'ernakulam'], weight: 3, cod: 0.35, risk: 0.7, region: 'south', areas: ['Kakkanad', 'Edappally', 'Vyttila'] },
  { name: 'Surat', state: 'Gujarat', aliases: ['surat city'], weight: 3, cod: 0.5, risk: 1.1, region: 'west', areas: ['Adajan', 'Vesu', 'Varachha'] },
];

export const CITIES: readonly { name: string; state: string; aliases: string[] }[] = CITY_INFO.map(
  ({ name, state, aliases }) => ({ name, state, aliases }),
);

interface ProductSeed extends Omit<Product, 'stock'> {
  weight: number;
  coverDays: number; // target days of stock cover, used to set stock from recent sales
}
const PRODUCT_SEEDS: readonly ProductSeed[] = [
  { sku: 'RUG-JUTE-46', name: 'Jute Area Rug', price: 2499, weight: 18, coverDays: 4, keywords: ['rug', 'rugs', 'jute', 'jute rug', 'area rug', 'carpet', 'dari'] },
  { sku: 'CUS-COT-5', name: 'Cotton Cushion Covers', price: 799, weight: 16, coverDays: 24, keywords: ['cushion', 'cushions', 'cushion cover', 'cushion covers', 'pillow cover', 'pillow covers'] },
  { sku: 'BED-BLK-Q', name: 'Block Print Bedsheet', price: 1499, weight: 15, coverDays: 31, keywords: ['bedsheet', 'bedsheets', 'bed sheet', 'bed sheets', 'chadar', 'block print'] },
  { sku: 'CUR-LIN-2', name: 'Linen Curtains', price: 1899, weight: 12, coverDays: 45, keywords: ['curtain', 'curtains', 'parda', 'parde', 'linen curtains'] },
  { sku: 'LMP-CANE', name: 'Cane Table Lamp', price: 2199, weight: 12, coverDays: 7, keywords: ['lamp', 'lamps', 'table lamp', 'cane lamp'] },
  { sku: 'THR-HND', name: 'Handloom Throw', price: 1799, weight: 10, coverDays: 18, keywords: ['throw', 'throws', 'blanket', 'blankets', 'handloom'] },
  { sku: 'PLT-CER-3', name: 'Ceramic Planter Set', price: 1299, weight: 10, coverDays: 8, keywords: ['planter', 'planters', 'plant pot', 'plant pots', 'gamla', 'gamle'] },
  { sku: 'MIR-BRS-24', name: 'Brass Wall Mirror', price: 4299, weight: 7, coverDays: 60, keywords: ['mirror', 'mirrors', 'wall mirror', 'brass mirror', 'aaina'] },
];

const FIRST = [
  'Aarav', 'Priya', 'Rohan', 'Ananya', 'Vikram', 'Sneha', 'Arjun', 'Kavya', 'Rahul', 'Meera', 'Aditya', 'Pooja',
  'Karan', 'Nisha', 'Siddharth', 'Divya', 'Manish', 'Ritika', 'Harsh', 'Shreya', 'Deepak', 'Aishwarya', 'Nikhil',
  'Tanvi', 'Gaurav', 'Neha', 'Varun', 'Swati', 'Amit', 'Lakshmi', 'Suresh', 'Farah', 'Imran', 'Simran', 'Gurpreet',
  'Joseph', 'Anjali', 'Rakesh', 'Bhavna', 'Kiran',
];
const LAST = [
  'Sharma', 'Verma', 'Iyer', 'Reddy', 'Nair', 'Patel', 'Shah', 'Gupta', 'Mehta', 'Singh', 'Kulkarni', 'Joshi',
  'Agarwal', 'Banerjee', 'Das', 'Menon', 'Rao', 'Pillai', 'Chopra', 'Malhotra', 'Desai', 'Khan', 'Qureshi',
  'Bose', 'Mishra', 'Yadav', 'Saxena', 'Kapoor', 'Fernandes', 'Gill',
];

// ---------- orders ----------

const STATUSES: readonly Status[] = ['pending', 'in_transit', 'out_for_delivery', 'delivered', 'ndr', 'rto', 'rto_delivered', 'cancelled'];
// weights in STATUSES order, by age of the order in days
const STATUS_BY_AGE: readonly (readonly [number, readonly number[]])[] = [
  [0, [82, 14, 0, 0, 0, 0, 0, 4]],
  [1, [14, 62, 18, 0, 0, 0, 0, 6]],
  [3, [2, 28, 16, 30, 20, 0, 0, 6]],
  [7, [0, 8, 5, 62, 13, 6, 1, 5]],
  [14, [0, 0, 0, 74, 4, 6, 6, 5]],
  [999, [0, 0, 0, 82, 0, 1, 9, 5]],
];
const FAILURE_IDX = new Set([4, 5, 6]);

function pickStatus(d: number, risk: number): Status {
  const row = (STATUS_BY_AGE.find(([max]) => d <= max) ?? STATUS_BY_AGE[STATUS_BY_AGE.length - 1]) as readonly [number, readonly number[]];
  return weighted(STATUSES.map((s, i) => [s, (row[1][i] ?? 0) * (FAILURE_IDX.has(i) ? risk : 1)] as const));
}

function pickReason(payment: Payment): string {
  return payment === 'cod'
    ? weighted([
        ['Customer not available', 24], ['Customer refused delivery', 26], ['Incomplete or wrong address', 9],
        ['Phone not reachable', 15], ['Customer asked to reschedule', 8], ['COD amount not ready', 13],
        ['Entry restricted at society gate', 5],
      ])
    : weighted([
        ['Customer not available', 36], ['Customer refused delivery', 5], ['Incomplete or wrong address', 20],
        ['Phone not reachable', 18], ['Customer asked to reschedule', 13], ['Entry restricted at society gate', 8],
      ]);
}

interface Draft {
  placed: number;
  d: number;
  customer: string;
  city: CityInfo;
  area: string;
  payment: Payment;
  channel: Channel;
  product: ProductSeed;
  qty: number;
  status: Status;
  courier: Courier;
  attempts: number;
  reasons: string[]; // three drawn reasons; the first `attempts`-ish are used
  fails: string[]; // reason of each failed attempt, oldest first
  stuck: boolean;
}

function draftsForDay(d: number): Draft[] {
  const base = 9 + (44 - d) * 0.12 + rng() * 5;
  const n = Math.round(d === 0 ? base * 0.6 : base);
  const start = dayStart(d);
  const out: Draft[] = [];
  for (let i = 0; i < n; i++) {
    const f = rng();
    // today: spread across the part of the day that has passed; earlier days: 7am to midnight
    const placed = d === 0 ? start + f * Math.max(0, NOW_MS - start - 5 * 60_000) : start + 7 * HOUR + f * 17 * HOUR;
    const city = weighted(CITY_INFO.map((c) => [c, c.weight] as const));
    const channel: Channel = rng() < 0.26 ? 'amazon' : 'shopify';
    const payment: Payment = rng() < city.cod * (channel === 'amazon' ? 0.7 : 1.05) ? 'cod' : 'prepaid';
    const product = weighted(PRODUCT_SEEDS.map((p) => [p, p.weight] as const));
    const qtyRoll = rng();
    const qty = product.price < 1500 && qtyRoll < 0.2 ? (qtyRoll < 0.04 ? 3 : 2) : 1;
    const courier = weighted<Courier>([['Delhivery', 40], ['Shiprocket', 25], ['Shadowfax', 20], ['ElasticRun', 15]]);
    const risk = (payment === 'cod' ? 2 : 0.4) * city.risk;
    const status = pickStatus(d, risk);
    const aRoll = rng();
    let attempts = 0;
    if (status === 'out_for_delivery') attempts = aRoll < 0.3 && d >= 2 ? 1 : 0;
    else if (status === 'delivered') attempts = aRoll < 0.03 ? 3 : aRoll < 0.15 ? 2 : 1;
    else if (status === 'ndr') attempts = Math.min(aRoll < 0.45 ? 1 : aRoll < 0.8 ? 2 : 3, Math.max(1, d - 1));
    else if (status === 'rto' || status === 'rto_delivered') attempts = aRoll < 0.35 ? 1 : aRoll < 0.6 ? 2 : 3;
    const failCount = status === 'delivered' ? attempts - 1 : status === 'out_for_delivery' || status === 'ndr' || status === 'rto' || status === 'rto_delivered' ? attempts : 0;
    const reasons = [pickReason(payment), pickReason(payment), pickReason(payment)]; // fixed number of draws
    out.push({
      placed, d, customer: `${pick(FIRST)} ${pick(LAST)}`, city, area: pick(city.areas), payment, channel, product, qty,
      status, courier, attempts, reasons, fails: reasons.slice(0, failCount), stuck: false,
    });
  }
  return out;
}

const drafts: Draft[] = [];
for (let d = 44; d >= 0; d--) drafts.push(...draftsForDay(d));
drafts.sort((a, b) => a.placed - b.placed);

// A few old parcels that stopped moving: no scan for 4+ days.
{
  const candidates = drafts.filter((x) => x.d >= 6 && x.d <= 20 && x.status === 'delivered');
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j] as Draft, candidates[i] as Draft];
  }
  candidates.slice(0, 11).forEach((x, i) => {
    x.stuck = true;
    if (i < 7) {
      x.status = 'in_transit';
      x.attempts = 0;
      x.fails = [];
    } else {
      x.status = 'ndr';
      x.attempts = i < 9 ? 1 : 2;
      x.fails = x.reasons.slice(0, x.attempts);
    }
  });
}

// Every city has at least one live failed delivery (attempted in the last couple of days).
for (const c of CITY_INFO) {
  if (drafts.some((x) => x.city === c && x.status === 'ndr' && !x.stuck)) continue;
  const x = drafts.find((y) => y.city === c && y.status === 'delivered' && !y.stuck && y.d >= 3 && y.d <= 9);
  if (!x) continue;
  x.status = 'ndr';
  x.attempts = x.payment === 'cod' ? 2 : 1;
  x.fails = x.reasons.slice(0, x.attempts);
}

// Make sure every status shows up with every courier, so any voice question has an answer.
for (const s of STATUSES) {
  for (const c of COURIERS) {
    const same = drafts.filter((x) => x.status === s);
    if (same.some((x) => x.courier === c)) continue;
    const counts = new Map<Courier, number>();
    for (const x of same) counts.set(x.courier, (counts.get(x.courier) ?? 0) + 1);
    const donor = same.find((x) => (counts.get(x.courier) ?? 0) > 1);
    if (donor) donor.courier = c;
  }
}

// ---------- AWBs and scan trails ----------

function awbFor(c: Courier): string {
  const body = digits(12); // always draw the same amount
  switch (c) {
    case 'Delhivery':
      return `14${body.slice(0, 11)}`; // 13 digits
    case 'Shiprocket':
      return `19041${body.slice(0, 7)}`; // 12 digits
    case 'Shadowfax':
      return `SF${body.slice(0, 9)}FPL`;
    case 'ElasticRun':
      return `ER${body.slice(0, 10)}`;
  }
}

const GATEWAY: Record<Exclude<Region, 'local'>, { city: string; delhivery: string }> = {
  north: { city: 'Delhi', delhivery: 'Bilaspur gateway, Haryana' },
  south: { city: 'Bengaluru', delhivery: 'Nelamangala gateway, Bengaluru' },
  east: { city: 'Kolkata', delhivery: 'Dankuni gateway, Kolkata' },
  west: { city: 'Ahmedabad', delhivery: 'Changodar gateway, Ahmedabad' },
};
const WAREHOUSE = 'Bhiwandi warehouse, Maharashtra';

function placesFor(x: Draft): { oh: string; gw: string | null; dh: string; dc: string } {
  const oh = x.courier === 'Delhivery' ? 'Mankoli hub, Bhiwandi' : x.courier === 'Shadowfax' ? 'Bhiwandi FC' : 'Bhiwandi hub';
  let gw: string | null = null;
  if (x.city.region !== 'local') {
    const g = GATEWAY[x.city.region];
    if (g.city !== x.city.name) gw = x.courier === 'Delhivery' ? g.delhivery : `${g.city} gateway`;
  }
  return { oh, gw, dh: `${x.city.name} hub`, dc: `${x.area}, ${x.city.name}` };
}

type Step = [text: string, place: string, weight: number];

function buildScans(x: Draft): { scans: Scan[]; lastScan: number } {
  const p = x.placed;
  const placedScan: Scan = { at: new Date(p).toISOString(), text: 'Order placed', place: 'Brik Demo Store' };
  // draws used below, always taken in the same number
  const r1 = rng();
  const r2 = rng();
  const jitter = Array.from({ length: 24 }, () => 0.6 + rng() * 0.8);

  if (x.status === 'pending') return { scans: [placedScan], lastScan: p };
  if (x.status === 'cancelled') {
    const t = Math.max(p + 60_000, Math.min(p + (1 + r1 * 10) * HOUR, NOW_MS - 60_000));
    return { scans: [placedScan, { at: new Date(t).toISOString(), text: 'Order cancelled', place: 'Brik Demo Store' }], lastScan: t };
  }

  const pl = placesFor(x);
  const transit: Step[] = [
    ['Shipment manifested', WAREHOUSE, 1.5],
    ['Picked up from seller', WAREHOUSE, 4],
    ['Received at origin hub', pl.oh, 1.5],
    ['Departed from origin hub', pl.oh, 1.5],
  ];
  if (pl.gw) transit.push(['In transit', pl.gw, 6]);
  transit.push(['Arrived at destination hub', pl.dh, pl.gw ? 6 : 2]);

  const steps: Step[] = [];
  const attemptCycle = (reason: string, first: boolean) => {
    steps.push(['Out for delivery', pl.dc, first ? 3 : 5], [`Undelivered: ${reason}`, pl.dc, 1]);
  };
  let end: number;
  const stuckEnd = () => NOW_MS - (4 + r1 * (Math.min(x.d - 1.5, 8) - 4)) * DAY;

  switch (x.status) {
    case 'in_transit': {
      let k: number;
      if (x.stuck) k = transit.length - (r2 < 0.5 ? 1 : 0);
      else if (x.d === 0) k = 2 + Math.floor(r2 * 2);
      else if (x.d === 1) k = 3 + Math.floor(r2 * 2);
      else k = transit.length;
      steps.push(...transit.slice(0, Math.min(k, transit.length)));
      end = x.stuck ? stuckEnd() : Math.max(NOW_MS - (2 + r1 * 30) * HOUR, p + (NOW_MS - p) * 0.5);
      break;
    }
    case 'out_for_delivery':
      steps.push(...transit);
      x.fails.forEach((r, i) => attemptCycle(r, i === 0));
      steps.push(['Out for delivery', pl.dc, x.fails.length ? 5 : 3]);
      end = Math.max(NOW_MS - (0.5 + r1 * 4) * HOUR, p + (NOW_MS - p) * 0.7);
      break;
    case 'ndr':
      steps.push(...transit);
      x.fails.forEach((r, i) => attemptCycle(r, i === 0));
      end = x.stuck ? stuckEnd() : Math.max(NOW_MS - (3 + r1 * 36) * HOUR, p + (NOW_MS - p) * 0.7);
      break;
    case 'delivered':
      steps.push(...transit);
      x.fails.forEach((r, i) => attemptCycle(r, i === 0));
      steps.push(['Out for delivery', pl.dc, x.fails.length ? 5 : 3], ['Delivered', pl.dc, 1]);
      end = Math.max(Math.min(p + (1.5 + r1 * 3 + x.fails.length) * DAY, NOW_MS - HOUR), p + (NOW_MS - p) * 0.6);
      break;
    case 'rto':
    case 'rto_delivered':
      steps.push(...transit);
      x.fails.forEach((r, i) => attemptCycle(r, i === 0));
      steps.push(['RTO initiated: returning to seller', pl.dh, 4], ['Return in transit', pl.gw ?? pl.oh, 8]);
      if (x.status === 'rto_delivered') {
        steps.push(['Return received at origin hub', pl.oh, 8], ['Returned to seller', WAREHOUSE, 3]);
        end = Math.max(Math.min(p + (7 + r1 * 5) * DAY, NOW_MS - 3 * HOUR), p + (NOW_MS - p) * 0.8);
      } else {
        end = Math.max(NOW_MS - (6 + r1 * 60) * HOUR, p + (NOW_MS - p) * 0.7);
      }
      break;
  }

  const weights = steps.map((s, i) => s[2] * (jitter[i % jitter.length] ?? 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  const scans: Scan[] = [placedScan];
  steps.forEach((s, i) => {
    acc += weights[i] ?? 0;
    const t = p + ((end - p) * acc) / total;
    scans.push({ at: new Date(t).toISOString(), text: s[0], place: s[1] });
  });
  return { scans, lastScan: end };
}

export const ORDERS: readonly Order[] = drafts
  .map((x, i): Order => {
    const awb = awbFor(x.courier);
    const { scans, lastScan } = buildScans(x);
    const failed = x.status === 'ndr' || x.status === 'rto' || x.status === 'rto_delivered';
    const o: Order = {
      id: 10001 + i,
      placedAt: new Date(x.placed).toISOString(),
      customer: x.customer,
      city: x.city.name,
      state: x.city.state,
      payment: x.payment,
      channel: x.channel,
      sku: x.product.sku,
      product: x.product.name,
      qty: x.qty,
      amount: x.product.price * x.qty,
      status: x.status,
      courier: x.courier,
      awb,
      attempts: x.attempts,
      lastScanAt: new Date(lastScan).toISOString(),
      scans,
    };
    const reason = x.fails[x.fails.length - 1];
    if (failed && reason) o.reason = reason;
    return o;
  })
  .reverse();

// ---------- products: stock set from the last 7 days of sales ----------

const sevenDaysFrom = dayStart(6);
export const PRODUCTS: readonly Product[] = PRODUCT_SEEDS.map(({ sku, name, price, keywords, coverDays }) => {
  const sold7 = ORDERS.filter((o) => o.sku === sku && o.status !== 'cancelled' && Date.parse(o.placedAt) >= sevenDaysFrom).reduce(
    (s, o) => s + o.qty,
    0,
  );
  const stock = sold7 > 0 ? Math.max(2, Math.round((sold7 / 7) * coverDays)) : 40;
  return { sku, name, price, stock, keywords };
});

// ---------- ad campaigns ----------

export const CAMPAIGNS: readonly Campaign[] = [
  { id: 'cmp-01', channel: 'meta', name: 'Winter Throws Launch', spend: 48_500, revenue: 1_86_400, orders: 104 },
  { id: 'cmp-02', channel: 'meta', name: 'Diwali Home Sale Retargeting', spend: 62_000, revenue: 2_64_100, orders: 131 },
  { id: 'cmp-03', channel: 'meta', name: 'Wedding Season Gifting', spend: 35_200, revenue: 71_900, orders: 29 },
  { id: 'cmp-04', channel: 'meta', name: 'Jute Rug Carousel', spend: 27_800, revenue: 94_300, orders: 38 },
  { id: 'cmp-05', channel: 'meta', name: 'Lookalike: Past Buyers', spend: 41_000, revenue: 52_600, orders: 24 },
  { id: 'cmp-06', channel: 'amazon', name: 'Sponsored Products: Rugs', spend: 22_400, revenue: 89_700, orders: 36 },
  { id: 'cmp-07', channel: 'amazon', name: 'Sponsored Brands: Home Decor', spend: 18_900, revenue: 41_200, orders: 19 },
  { id: 'cmp-08', channel: 'amazon', name: 'Sponsored Display: Retargeting', spend: 9_600, revenue: 7_800, orders: 4 },
  { id: 'cmp-09', channel: 'whatsapp', name: 'Abandoned Cart Nudges', spend: 4_200, revenue: 58_900, orders: 31 },
  { id: 'cmp-10', channel: 'whatsapp', name: 'Winter Collection Broadcast', spend: 6_800, revenue: 39_400, orders: 22 },
  { id: 'cmp-11', channel: 'whatsapp', name: 'COD to Prepaid Reminder', spend: 2_900, revenue: 11_600, orders: 9 },
];
