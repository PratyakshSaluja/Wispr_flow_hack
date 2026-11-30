import { describe, expect, it } from 'vitest';
import { normalise, parse } from './parse';
import { PRODUCTS } from '../data';
import { BROADCAST_RECIPES } from '../broadcasts/build';
import { RECIPES } from '../journeys/build';
import { BROADCAST_EXAMPLES } from './execute';
import type { Command, Filters, Page, ParseContext } from '../types';

const ctx = (page: Page = 'overview', filters: Filters = {}, drawerOpen = false): ParseContext => ({ page, filters, drawerOpen });
const HOME = ctx();
const DELIV = ctx('deliveries', { status: ['ndr'] });
const ORDERS = ctx('orders', { pay: 'cod' });
const PANEL = ctx('deliveries', { status: ['ndr'] }, true);

const rug = PRODUCTS.find((p) => p.keywords.includes('rug'));
const lamp = PRODUCTS.find((p) => p.keywords.includes('lamp'));

type Case = [string, ParseContext, Partial<Command> & Record<string, unknown>];

describe('normalise', () => {
  it.each([
    ['Show me COD orders from Jaipur.', 'show me cod orders from jaipur'],
    ['Orders above ₹2,500', 'orders above rs 2500'],
    ['Amount 1,24,300!', 'amount 124300'],
    ['What is the R T O rate?', 'what is the rto rate'],
    ['N D R parcels', 'ndr parcels'],
    ['C.O.D. orders', 'cod orders'],
    ['cash on delivery orders', 'cod orders'],
    ['Failed twice', 'failed 2 times'],
    ['last thirty days', 'last 30 days'],
    ['Jaipur ke COD orders dikhao', 'jaipur cod orders show'],
    ['pichle saat din', 'last 7 days'],
    ['Please can you show orders', 'show orders'],
    ['order 10.5k', 'order 10.5k'],
  ])('%s -> %s', (raw, out) => expect(normalise(raw)).toBe(out));
});

// [utterance, context, expected subset of the command]
const CASES: Case[] = [
  // 1. controls
  ['Help', HOME, { kind: 'control', what: 'help' }],
  ['What can I say?', HOME, { kind: 'control', what: 'help' }],
  ['Clear filters.', DELIV, { kind: 'control', what: 'clear' }],
  ['Start over', DELIV, { kind: 'control', what: 'clear' }],
  ['saaf karo', DELIV, { kind: 'control', what: 'clear' }],
  ['Go back.', DELIV, { kind: 'control', what: 'back' }],
  ['wapas jao', DELIV, { kind: 'control', what: 'back' }],
  ['Close it', PANEL, { kind: 'control', what: 'close' }],
  ['band karo', PANEL, { kind: 'control', what: 'close' }],
  ['Dark mode', HOME, { kind: 'control', what: 'dark' }],
  ['switch to light mode', HOME, { kind: 'control', what: 'light' }],
  ['Export these as a CSV', DELIV, { kind: 'control', what: 'export' }],
  ['Read that again', HOME, { kind: 'control', what: 'repeat' }],
  ['Stop talking', HOME, { kind: 'control', what: 'mute' }],
  ['Voice on', HOME, { kind: 'control', what: 'unmute' }],
  ['Scroll down', DELIV, { kind: 'control', what: 'down' }],
  ['Next page', DELIV, { kind: 'control', what: 'next' }],
  ['Next one.', PANEL, { kind: 'control', what: 'next' }],
  ['Previous one', PANEL, { kind: 'control', what: 'prev' }],

  // 2. tags
  ['Mark these for reattempt.', DELIV, { kind: 'tag', tag: 'reattempt' }],
  ['Re-attempt them', DELIV, { kind: 'tag', tag: 'reattempt' }],
  ['retry delivery', PANEL, { kind: 'tag', tag: 'reattempt' }],
  ['Add them to the call list', DELIV, { kind: 'tag', tag: 'call' }],
  ['Call this customer', PANEL, { kind: 'tag', tag: 'call' }],
  ['Show the call list', HOME, { kind: 'list', set: { tag: 'call' }, mode: 'replace' }],
  ['show parcels marked for reattempt', HOME, { kind: 'list', page: 'deliveries', set: { tag: 'reattempt' } }],

  // 3. remove
  ['Remove the city filter', DELIV, { kind: 'remove', keys: ['city'] }],
  ['Remove Jaipur', DELIV, { kind: 'remove', keys: ['city'] }],
  ['drop COD', DELIV, { kind: 'remove', keys: ['pay'] }],
  ['forget the date', DELIV, { kind: 'remove', keys: ['range'] }],
  ['no more Delhivery', DELIV, { kind: 'remove', keys: ['courier'] }],
  ['remove the amount filter', DELIV, { kind: 'remove', keys: ['min', 'max'] }],
  ['Jaipur hatao', DELIV, { kind: 'remove', keys: ['city'] }],
  ['remove banana', DELIV, { kind: 'unknown' }],

  // 4. order lookup
  ['Order 10234', HOME, { kind: 'order', id: 10234 }],
  ['Where is order #10234?', HOME, { kind: 'order', id: 10234, ask: 'where' }],
  ['order number 10 234', HOME, { kind: 'order', id: 10234 }],
  ['Why did 10234 come back?', HOME, { kind: 'order', id: 10234, ask: 'why' }],
  ['track 10050', HOME, { kind: 'order', id: 10050, ask: 'where' }],
  ['order 10234 kahan hai', HOME, { kind: 'order', id: 10234, ask: 'where' }],
  ['Why did it come back?', PANEL, { kind: 'order', id: -1, ask: 'why' }],
  ['Where is it now?', PANEL, { kind: 'order', id: -1, ask: 'where' }],
  ['kyun fail hua', PANEL, { kind: 'order', id: -1, ask: 'why' }],

  // 5. nth
  ['Open the first one.', DELIV, { kind: 'nth', n: 1 }],
  ['Show the second', DELIV, { kind: 'nth', n: 2 }],
  ['third one', DELIV, { kind: 'nth', n: 3 }],
  ['open the last one', DELIV, { kind: 'nth', n: -1 }],
  ['pehla wala kholo', DELIV, { kind: 'nth', n: 1 }],

  // 6. inventory
  ["What's running low?", HOME, { kind: 'nav', page: 'inventory', params: { low: '1' } }],
  ['Show inventory', HOME, { kind: 'nav', page: 'inventory', params: {} }],
  ['How many rugs left?', HOME, { kind: 'nav', page: 'inventory', params: { product: rug?.sku ?? '' } }],
  ['kitne lamps bache hain', HOME, { kind: 'nav', page: 'inventory', params: { product: lamp?.sku ?? '' } }],

  // 7. campaigns
  ['Show campaigns', HOME, { kind: 'nav', page: 'campaigns', params: {} }],
  ['Best ROAS on Facebook', HOME, { kind: 'nav', page: 'campaigns', params: { channel: 'meta', sort: 'roas.desc' } }],
  ['Which Amazon ads spend the most?', HOME, { kind: 'nav', page: 'campaigns', params: { channel: 'amazon', sort: 'spend.desc' } }],
  ['worst whatsapp campaign', HOME, { kind: 'nav', page: 'campaigns', params: { channel: 'whatsapp', sort: 'roas.asc' } }],

  // 8-9. report, overview
  ['How did we do today?', HOME, { kind: 'nav', page: 'report', params: { range: 'today' } }],
  ['Give me the summary for yesterday', HOME, { kind: 'nav', page: 'report', params: { range: 'yesterday' } }],
  ['Go to the dashboard', DELIV, { kind: 'nav', page: 'overview', params: {} }],
  ['overview for this month', DELIV, { kind: 'nav', page: 'overview', params: { range: 'this_month' } }],

  // 10. list queries: fresh questions
  ['Show failed deliveries', HOME, { kind: 'list', page: 'deliveries', set: { status: ['ndr'] }, mode: 'replace' }],
  ['Show me COD orders from Jaipur.', HOME, { kind: 'list', page: 'orders', set: { pay: 'cod', city: 'Jaipur' }, mode: 'replace' }],
  ['Jaipur ke COD orders dikhao', HOME, { kind: 'list', page: 'orders', set: { pay: 'cod', city: 'Jaipur' } }],
  ['Not delivered parcels in Bangalore', HOME, { kind: 'list', page: 'deliveries', set: { status: ['in_transit', 'out_for_delivery', 'ndr'], city: 'Bengaluru' } }],
  ['delivered orders', HOME, { kind: 'list', page: 'orders', set: { status: ['delivered'] } }],
  ['RTO delivered parcels', HOME, { kind: 'list', page: 'deliveries', set: { status: ['rto_delivered'] } }],
  ['R T O parcels', HOME, { kind: 'list', page: 'deliveries', set: { status: ['rto', 'rto_delivered'] } }],
  ['Out for delivery right now', HOME, { kind: 'list', page: 'deliveries', set: { status: ['out_for_delivery'] } }],
  ['orders not shipped yet', HOME, { kind: 'list', page: 'orders', set: { status: ['pending'] } }],
  ['aaj ke orders jo ship nahi hue', HOME, { kind: 'list', page: 'orders', set: { status: ['pending'], range: 'today' } }],
  ['cancelled orders last month', HOME, { kind: 'list', page: 'orders', set: { status: ['cancelled'], range: 'last_month' } }],
  ['Shipments by Delhivery', HOME, { kind: 'list', page: 'deliveries', set: { courier: 'Delhivery' } }],
  ['parcels shipped by delivery', HOME, { kind: 'list', page: 'deliveries', set: { status: ['in_transit'], courier: 'Delhivery' } }],
  ['failed delivery parcels', HOME, { kind: 'list', page: 'deliveries', set: { status: ['ndr'] } }],
  ['Ship Rocket NDRs', HOME, { kind: 'list', page: 'deliveries', set: { courier: 'Shiprocket', status: ['ndr'] } }],
  ['shadow fax parcels', HOME, { kind: 'list', page: 'deliveries', set: { courier: 'Shadowfax' } }],
  ['Elastic Run deliveries this week', HOME, { kind: 'list', page: 'deliveries', set: { courier: 'ElasticRun', range: 'this_week' } }],
  ['cash on delivery orders over 2k', HOME, { kind: 'list', page: 'orders', set: { pay: 'cod', min: 2000 } }],
  ['prepaid orders under ₹1,000', HOME, { kind: 'list', page: 'orders', set: { pay: 'prepaid', max: 1000 } }],
  ['orders between 1000 and 3000', HOME, { kind: 'list', set: { min: 1000, max: 3000 } }],
  ['high value amazon orders', HOME, { kind: 'list', page: 'orders', set: { channel: 'amazon', min: 3000 } }],
  ['Parcels stuck for more than 3 days', HOME, { kind: 'list', page: 'deliveries', set: { stuck: true } }],
  ['pichle saat din ke atke hue parcels', HOME, { kind: 'list', page: 'deliveries', set: { stuck: true, range: '7d' } }],
  ['parcels with more than 2 attempts', HOME, { kind: 'list', page: 'deliveries', set: { attempts: 3 } }],
  ['Orders that failed twice', HOME, { kind: 'list', set: { status: ['ndr'], attempts: 2 } }],
  ['do baar fail hue parcels', HOME, { kind: 'list', page: 'deliveries', set: { status: ['ndr'], attempts: 2 } }],
  ['at least three attempts', HOME, { kind: 'list', page: 'deliveries', set: { attempts: 3 } }],
  ['3 failed attempts in the last 10 days', HOME, { kind: 'list', set: { status: ['ndr'], attempts: 3, range: '10d' } }],
  ['rug orders', HOME, { kind: 'list', page: 'orders', set: { product: rug?.sku ?? '' } }],
  ['most expensive orders this week', HOME, { kind: 'list', set: { sort: 'amount.desc', range: 'this_week' } }],
  ['oldest open parcels', HOME, { kind: 'list', page: 'deliveries', set: { sort: 'date.asc', status: ['in_transit', 'out_for_delivery', 'ndr'] } }],
  ['sabse mehenge pehle', ORDERS, { kind: 'list', set: { sort: 'amount.desc' }, mode: 'merge' }],
  ['parcels with the most attempts', HOME, { kind: 'list', page: 'deliveries', set: { sort: 'attempts.desc' } }],
  ['What is our RTO rate?', HOME, { kind: 'list', set: {}, ask: 'rto_rate' }],
  ['return rate for COD last 30 days', HOME, { kind: 'list', set: { pay: 'cod', range: '30d' }, ask: 'rto_rate' }],
  ['How many orders today?', HOME, { kind: 'list', page: 'orders', set: { range: 'today' }, ask: 'count' }],
  ['kitne RTO hue is mahine', HOME, { kind: 'list', set: { status: ['rto', 'rto_delivered'], range: 'this_month' }, ask: 'count' }],
  ['How much revenue from Pune this week?', HOME, { kind: 'list', set: { city: 'Pune', range: 'this_week' }, ask: 'revenue' }],
  ['Which courier has the most returns?', HOME, { kind: 'list', set: { group: 'courier', status: ['rto', 'rto_delivered'] }, ask: 'top' }],
  ['city wise failed deliveries', HOME, { kind: 'list', page: 'deliveries', set: { group: 'city', status: ['ndr'] }, ask: 'top' }],
  ['kis city mein sabse zyada RTO', HOME, { kind: 'list', set: { group: 'city', status: ['rto', 'rto_delivered'] }, ask: 'top' }],
  ['top products this month', HOME, { kind: 'list', set: { group: 'product', range: 'this_month' }, ask: 'top' }],
  ['Show all orders', ORDERS, { kind: 'list', page: 'orders', set: {}, mode: 'replace' }],

  // 10. follow-ups merge on list pages
  ['Only COD.', DELIV, { kind: 'list', page: 'deliveries', set: { pay: 'cod' }, mode: 'merge' }],
  ['sirf prepaid', DELIV, { kind: 'list', set: { pay: 'prepaid' }, mode: 'merge' }],
  ['What about last week?', DELIV, { kind: 'list', page: 'deliveries', set: { range: 'last_week' }, mode: 'merge' }],
  ['pichle hafte ka kya', DELIV, { kind: 'list', set: { range: 'last_week' }, mode: 'merge' }],
  ['Which city has the most?', DELIV, { kind: 'list', page: 'deliveries', set: { group: 'city' }, ask: 'top', mode: 'merge' }],
  ['how about Delhi', DELIV, { kind: 'list', set: { city: 'Delhi' }, mode: 'merge' }],
  ['just Delhivery ones', DELIV, { kind: 'list', set: { courier: 'Delhivery' }, mode: 'merge' }],
  ['all cities', DELIV, { kind: 'list', set: {}, unset: ['city'], mode: 'merge' }],
  ['all time', DELIV, { kind: 'list', set: {}, unset: ['range'], mode: 'merge' }],
  ['What about RTO instead?', DELIV, { kind: 'list', set: { status: ['rto', 'rto_delivered'] }, mode: 'merge' }],
  ['only COD orders', DELIV, { kind: 'list', page: 'orders', set: { pay: 'cod' }, mode: 'merge' }],
  ['how many of these', DELIV, { kind: 'list', ask: 'count', mode: 'merge' }],
  // a page noun without a follow-up marker is a fresh question
  ['Show cancelled orders', DELIV, { kind: 'list', page: 'orders', mode: 'replace' }],
  ['COD shipments in Mumbai', ORDERS, { kind: 'list', page: 'deliveries', set: { pay: 'cod', city: 'Mumbai' }, mode: 'replace' }],
  // off the list pages, a bare filter is a fresh question
  ['Only COD', HOME, { kind: 'list', page: 'orders', set: { pay: 'cod' }, mode: 'replace' }],

  // the Delhivery / delivery ambiguity
  ['out for delivery with Delhivery', HOME, { kind: 'list', set: { status: ['out_for_delivery'], courier: 'Delhivery' } }],
  ['failed deliveries', HOME, { kind: 'list', set: { status: ['ndr'] } }],

  // negatives
  ['', HOME, { kind: 'unknown' }],
  ["What's the weather like?", HOME, { kind: 'unknown' }],
  ['Tell me a joke', HOME, { kind: 'unknown' }],
  ['hello there', DELIV, { kind: 'unknown' }],
  ['play some music', HOME, { kind: 'unknown' }],
  ['um', DELIV, { kind: 'unknown' }],
];

describe('parse', () => {
  it.each(CASES)('%s', (utterance, c, expected) => {
    expect(parse(utterance, c)).toMatchObject(expected);
  });

  it('has a big table', () => expect(CASES.length).toBeGreaterThanOrEqual(45));

  it('consumes matches: "not delivered" never also reads as delivered', () => {
    const cmd = parse('not delivered parcels', HOME);
    expect(cmd.kind === 'list' && cmd.set.status).toEqual(['in_transit', 'out_for_delivery', 'ndr']);
  });

  it('consumes matches: "rto delivered" never also reads as rto', () => {
    const cmd = parse('rto delivered', HOME);
    expect(cmd.kind === 'list' && cmd.set.status).toEqual(['rto_delivered']);
  });

  it('"delivery" alone is never the courier, "Delhivery" always is', () => {
    const plain = parse('show delivered parcels in Delhi', HOME);
    expect(plain.kind === 'list' && plain.set.courier).toBeUndefined();
    const out = parse('Out for delivery parcels', HOME);
    expect(out.kind === 'list' && out.set.courier).toBeUndefined();
    const cod = parse('cash on delivery parcels', HOME);
    expect(cod.kind === 'list' && cod.set).toEqual({ pay: 'cod' });
    const named = parse('Delhivery parcels in Delhi', HOME);
    expect(named.kind === 'list' && named.set).toEqual({ courier: 'Delhivery', city: 'Delhi' });
  });

  it('a number followed by days or attempts is never an amount', () => {
    const cmd = parse('more than 2 attempts in the last 15 days', HOME);
    expect(cmd).toMatchObject({ kind: 'list', set: { attempts: 3, range: '15d' } });
    expect(cmd.kind === 'list' && cmd.set.min).toBeUndefined();
  });

  it('a why question with no order and no open panel is not an order command', () => {
    expect(parse('why did it come back', DELIV).kind).not.toBe('order');
  });

  it('the headline follow-up chain', () => {
    const chain: [string, ParseContext, Command['kind']][] = [
      ['show failed deliveries', HOME, 'list'],
      ['only COD', DELIV, 'list'],
      ['what about last week', DELIV, 'list'],
      ['which city has the most', DELIV, 'list'],
      ['open the first one', DELIV, 'nth'],
      ['why did it come back', PANEL, 'order'],
      ['mark it for reattempt', PANEL, 'tag'],
      ['next one', PANEL, 'control'],
    ];
    for (const [u, c, kind] of chain) expect(parse(u, c).kind, u).toBe(kind);
  });
});

describe('Hinglish tag actions', () => {
  const ctx = { page: 'deliveries' as const, filters: {}, drawerOpen: false };
  it.each([
    ['sabko reattempt karo', 'reattempt'],
    ['in sabko reattempt karo', 'reattempt'],
    ['inko call karo', 'call'],
  ])('%s', (said, tag) => {
    expect(parse(said, ctx)).toEqual({ kind: 'tag', tag });
  });
});

describe('parse: journeys', () => {
  const J = ctx('journeys', {}, false);
  const JO: ParseContext = { ...J, journeyId: 'j-1' };
  it.each<[string, ParseContext, Partial<Command> & Record<string, unknown>]>([
    ["When a COD delivery fails twice, WhatsApp the customer asking what time tomorrow works, and if they don't reply in a day add them to the call list.", HOME, { kind: 'journey_create' }],
    ['Jab bhi koi COD parcel do baar fail ho jaye, customer ko WhatsApp bhejo ki kal kis time aayein, jawab na aaye to call list mein daal do.', DELIV, { kind: 'journey_create' }],
    ['Two hours after an order is delivered, send a thank you and ask for a review.', HOME, { kind: 'journey_create' }],
    ['For prepaid orders above 3000 from Mumbai, send a WhatsApp when it is out for delivery.', HOME, { kind: 'journey_create' }],
    ['If an order is not shipped in 2 days, message the customer with an apology.', HOME, { kind: 'journey_create' }],
    ['Create a journey: when a parcel is stuck, tell the team', HOME, { kind: 'journey_create' }],
    ['Turn it on', JO, { kind: 'journey_status', status: 'live' }],
    ['chalu karo', JO, { kind: 'journey_status', status: 'live' }],
    ['Pause it.', JO, { kind: 'journey_status', status: 'paused' }],
    ['band karo', JO, { kind: 'journey_status', status: 'paused' }],
    ['Delete this journey', JO, { kind: 'journey_status', status: 'deleted' }],
    ['Who would get this?', JO, { kind: 'journey_preview' }],
    ['Only for COD', JO, { kind: 'journey_edit', said: 'Only for COD' }],
    ['change the wait to 3 hours', JO, { kind: 'journey_edit' }],
    ['remove the last step', JO, { kind: 'journey_edit' }],
    ['Show my journeys', HOME, { kind: 'journey_open', name: '' }],
    ['open journeys', DELIV, { kind: 'journey_open', name: '' }],
    ['Open the failed delivery journey', HOME, { kind: 'journey_open', name: 'failed delivery' }],
  ])('%s', (u, c, expected) => expect(parse(u, c)).toMatchObject(expected));

  it('the same words mean something else off the journeys page', () => {
    expect(parse('Only for COD', DELIV)).toMatchObject({ kind: 'list', set: { pay: 'cod' }, mode: 'merge' });
    expect(parse('band karo', PANEL)).toMatchObject({ kind: 'control', what: 'close' });
    expect(parse('remove the last step', JO).kind).toBe('journey_edit');
    expect(parse('turn it on', DELIV).kind).not.toBe('journey_status');
  });

  it('questions and list queries are not journeys', () => {
    expect(parse('When was order 10042 delivered?', HOME).kind).toBe('order');
    expect(parse('For COD orders in Jaipur', HOME).kind).toBe('list');
  });
});

describe('Hinglish journey phrases', () => {
  it('isko chalu karo turns the open journey on', () => {
    expect(parse('isko chalu karo', { page: 'journeys', filters: {}, drawerOpen: false, journeyId: 'j1' })).toEqual({ kind: 'journey_status', status: 'live' });
  });
  it('mera journeys dikhao opens the list, not a journey called mera', () => {
    expect(parse('mera journeys dikhao', { page: 'overview', filters: {}, drawerOpen: false })).toEqual({ kind: 'journey_open', name: '' });
  });
  it('sabko reattempt karo with dictation punctuation', () => {
    expect(parse('Sabko reattempt karo.', { page: 'orders', filters: {}, drawerOpen: false })).toEqual({ kind: 'tag', tag: 'reattempt' });
  });
});

describe('parse: WhatsApp campaigns', () => {
  const CAMP: ParseContext = { page: 'campaigns', filters: {}, drawerOpen: false };
  const OPEN: ParseContext = { ...CAMP, broadcastId: 'c-1' };
  it.each<[string, ParseContext, Partial<Command> & Record<string, unknown>]>([
    ['Create a WhatsApp campaign for customers who bought rugs last month with 10% off.', HOME, { kind: 'broadcast_create' }],
    ['Send a WhatsApp to everyone in Jaipur who ordered in the last 30 days about the new lamp launch.', DELIV, { kind: 'broadcast_create' }],
    ["Win back customers who haven't ordered in 30 days with free shipping.", HOME, { kind: 'broadcast_create' }],
    ['Jin customers ne pichle mahine order kiya unko Diwali offer bhejo, 15% off.', HOME, { kind: 'broadcast_create' }],
    ['Tell customers the Jute Area Rug is back in stock.', CAMP, { kind: 'broadcast_create' }],
    // journeys keep event-triggered sentences
    ['When a delivery fails, send a WhatsApp to the customer asking what time works.', HOME, { kind: 'journey_create' }],
    ['Whenever someone buys a rug, send them a thank you.', HOME, { kind: 'journey_create' }],
    ['Jab bhi koi COD parcel do baar fail ho jaye, customer ko WhatsApp bhejo', HOME, { kind: 'journey_create' }],
    // ad questions keep landing on the ads table
    ['Best ROAS on Facebook', CAMP, { kind: 'nav', page: 'campaigns', params: { channel: 'meta', sort: 'roas.desc' } }],
    ['Which Amazon ads spend the most?', OPEN, { kind: 'nav', page: 'campaigns', params: { channel: 'amazon', sort: 'spend.desc' } }],
    ['Show campaigns', HOME, { kind: 'nav', page: 'campaigns' }],
    ['open the meta campaign', HOME, { kind: 'nav', page: 'campaigns' }],
    // the campaigns list
    ['Show my WhatsApp campaigns', HOME, { kind: 'broadcast_open', name: '' }],
    ['show my campaigns', DELIV, { kind: 'broadcast_open', name: '' }],
    ['Open the rug campaign', HOME, { kind: 'broadcast_open', name: 'rug' }],
    // with a campaign open
    ['send it tomorrow at 10 am', OPEN, { kind: 'broadcast_status', status: 'scheduled' }],
    ['schedule it for Saturday 6 pm', OPEN, { kind: 'broadcast_status', status: 'scheduled' }],
    ['kal subah 10 baje bhejo', OPEN, { kind: 'broadcast_status', status: 'scheduled' }],
    ['Send it now.', OPEN, { kind: 'broadcast_status', status: 'sent' }],
    ['abhi bhejo', OPEN, { kind: 'broadcast_status', status: 'sent' }],
    ['unschedule it', OPEN, { kind: 'broadcast_status', status: 'draft' }],
    ['delete this campaign', OPEN, { kind: 'broadcast_status', status: 'deleted' }],
    ['Who gets this?', OPEN, { kind: 'broadcast_preview' }],
    ['how many people', OPEN, { kind: 'broadcast_preview' }],
    ['only Jaipur', OPEN, { kind: 'broadcast_edit', said: 'only Jaipur' }],
    ['make it 15% off', OPEN, { kind: 'broadcast_edit' }],
    ['make it shorter', OPEN, { kind: 'broadcast_edit' }],
    ['change the code to DIWALI15', OPEN, { kind: 'broadcast_edit' }],
  ])('%s', (u, c, expected) => expect(parse(u, c)).toMatchObject(expected));

  it('the sent time is the parsed time', () => {
    const cmd = parse('send it tomorrow at 10 am', OPEN);
    expect(cmd.kind === 'broadcast_status' && new Date(cmd.sendAt ?? '').getHours()).toBe(10);
  });

  it('"only Jaipur" filters a list when no campaign is open', () => {
    expect(parse('only Jaipur', DELIV)).toMatchObject({ kind: 'list', set: { city: 'Jaipur' } });
  });

  it('questions about customers are not campaigns', () => {
    expect(parse('Tell me how many customers ordered today', HOME).kind).toBe('list');
    expect(parse('How many COD orders in Jaipur?', HOME).kind).toBe('list');
  });
});

describe('parse: a full new sentence creates, even with one open', () => {
  const OPEN_C: ParseContext = { page: 'campaigns', filters: {}, drawerOpen: false, broadcastId: 'c-1' };
  const OPEN_J: ParseContext = { page: 'journeys', filters: {}, drawerOpen: false, journeyId: 'j-1' };
  it.each([...BROADCAST_RECIPES.map((r) => r.say), ...BROADCAST_EXAMPLES.slice(0, 4)])('campaign open: %s', (say) => {
    expect(parse(say, OPEN_C).kind).toBe('broadcast_create');
  });
  it.each(RECIPES.map((r) => r.say))('journey open: %s', (say) => {
    expect(parse(say, OPEN_J).kind).toBe('journey_create');
  });
  it.each<[string, Command['kind'], string?]>([
    ['sirf Jaipur', 'broadcast_edit'],
    ['chhota karo', 'broadcast_edit'],
    ['thoda friendly karo', 'broadcast_edit'],
    ['15% kar do', 'broadcast_edit'],
    ['kal subah 10 baje bhejo', 'broadcast_status', 'scheduled'],
    ['abhi bhej do', 'broadcast_status', 'sent'],
    ['delete kar do', 'broadcast_status', 'deleted'],
    ['hata do', 'broadcast_status', 'deleted'],
  ])('Hinglish with a campaign open: %s', (said, kind, status) => {
    const cmd = parse(said, OPEN_C);
    expect(cmd.kind).toBe(kind);
    if (status) expect(cmd).toMatchObject({ status });
  });
});
