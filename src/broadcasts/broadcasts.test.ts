import { describe, expect, it } from 'vitest';
import { BROADCAST_RECIPES, buildBroadcast, editBroadcast, parseBroadcastEdit, parseWhen } from './build';
import {
  GOAL_LABEL, SEEDED, audience, broadcastSummary, composeMessage, customers, offerWords, renderBroadcast, segmentWords, whenWords, type Broadcast,
} from './model';
import { deleteBroadcast, getBroadcasts, saveBroadcast } from './store';
import { NOW, ORDERS } from '../data';
import { rangeBounds } from '../query';

const RUGS = 'Create a WhatsApp campaign for customers who bought rugs last month with 10% off.';
const build = (s: string) => {
  const b = buildBroadcast(s);
  expect(b, s).not.toBeNull();
  return b!;
};

describe('buildBroadcast', () => {
  it('rug buyers, 10% off', () => {
    const b = build(RUGS);
    expect(b.segment).toEqual({ product: 'RUG-JUTE-46', range: 'last_month' });
    expect(b).toMatchObject({ goal: 'offer', offer: { kind: 'percent', value: 10 }, code: 'RUG10', name: 'Rug buyers: 10% off', status: 'draft' });
    expect(b.message).toContain('{{code}}');
    expect(b.message).toContain('{{offer}}');
  });

  it.each<[string, Partial<Broadcast>]>([
    ['Send a WhatsApp to everyone in Jaipur who ordered in the last 30 days about the new lamp launch.',
      { goal: 'launch', segment: { city: 'Jaipur', range: '30d' }, product: 'LMP-CANE', offer: null, name: 'Cane Table Lamp launch' }],
    ["Win back customers who haven't ordered in 30 days with free shipping.",
      { goal: 'winback', segment: { lapsed: true, range: '30d' }, offer: { kind: 'free_shipping' }, code: 'COMEBACK' }],
    ['Jin customers ne pichle mahine order kiya unko Diwali offer bhejo, 15% off.',
      { goal: 'festive', segment: { range: 'last_month' }, offer: { kind: 'percent', value: 15 }, code: 'DIWALI15', festival: 'Diwali', name: 'Diwali: 15% off' }],
    ['WhatsApp campaign for repeat customers, ₹200 off on orders above 2000.',
      { goal: 'offer', segment: { repeat: true }, offer: { kind: 'flat', value: 200 }, minOrder: 2000, code: 'LOYAL200' }],
    ['Ask everyone whose order was delivered this week for a review.',
      { goal: 'review', segment: { outcome: 'delivered', range: 'this_week' }, offer: null }],
    ['Tell customers the Jute Area Rug is back in stock.',
      { goal: 'restock', segment: {}, product: 'RUG-JUTE-46', name: 'Jute Area Rug back in stock' }],
    ['Message all COD customers in Delhi about our new planter collection',
      { goal: 'launch', segment: { pay: 'cod', city: 'Delhi' }, product: 'PLT-CER-3' }],
    ['Send a WhatsApp to prepaid customers in Mumbai with 20% off',
      { goal: 'offer', segment: { pay: 'prepaid', city: 'Mumbai' }, offer: { kind: 'percent', value: 20 } }],
    ['Broadcast a Holi offer to everyone, flat 300 off',
      { goal: 'festive', festival: 'Holi', offer: { kind: 'flat', value: 300 }, code: 'HOLI300' }],
    ['Send free shipping to customers who spent over 3000',
      { goal: 'offer', segment: { min: 3000 }, offer: { kind: 'free_shipping' }, code: 'BRIKSHIP' }],
    ['WhatsApp everyone who bought a lamp in the last 60 days for a review',
      { goal: 'review', segment: { product: 'LMP-CANE', range: '60d' }, product: 'LMP-CANE' }],
    ['Tell Amazon customers from this month about the new mirror',
      { goal: 'launch', segment: { channel: 'amazon', range: 'this_month' }, product: 'MIR-BRS-24' }],
    ['Campaign for customers whose parcel was returned, 10 percent off',
      { goal: 'offer', segment: { outcome: 'returned' }, offer: { kind: 'percent', value: 10 } }],
    ['Sabko Diwali ki shubhkamnayein bhejo',
      { goal: 'festive', festival: 'Diwali', offer: null }],
    ['Inko bata do ki curtains wapas stock mein hain, customers in Pune',
      { goal: 'restock', product: 'CUR-LIN-2', segment: { city: 'Pune' } }],
    ['Message customers in Bangalore with an update about delivery delays',
      { goal: 'update', segment: { city: 'Bengaluru' }, offer: null }],
    ['Win back COD customers who have not ordered in 2 months with 15% off',
      { goal: 'winback', segment: { lapsed: true, range: '60d', pay: 'cod' }, code: 'COMEBACK15' }],
  ])('%s', (said, expected) => {
    expect(build(said)).toMatchObject(expected);
  });

  it.each([
    'Best ROAS on Meta',
    'Which Amazon ads spend the most?',
    'show my campaigns',
    'Show me COD orders from Jaipur',
    'When a delivery fails, send a WhatsApp to the customer',
    'Whenever someone buys a rug, send them a thank you',
    'hello there',
    'Tell me how many customers ordered today',
    'How many customers in Jaipur?',
    'Mujhe batao kitne customers ne order kiya',
    'Show me customers who bought rugs',
    '',
  ])('not a campaign: %s', (said) => expect(buildBroadcast(said)).toBeNull());

  it('every recipe builds', () => {
    expect(BROADCAST_RECIPES).toHaveLength(5);
    for (const r of BROADCAST_RECIPES) build(r.say);
  });
});

describe('model', () => {
  it('customers are unique by name + city and add up to all orders', () => {
    const cs = customers();
    expect(new Set(cs.map((c) => c.key)).size).toBe(cs.length);
    expect(cs.reduce((s, c) => s + c.orders, 0)).toBe(ORDERS.length);
  });

  it('audience counts match the data: Jaipur, last 30 days', () => {
    const b = rangeBounds('30d')!;
    const keys = new Set(
      ORDERS.filter((o) => o.city === 'Jaipur' && Date.parse(o.placedAt) >= b.from.getTime() && Date.parse(o.placedAt) <= b.to.getTime()).map((o) => `${o.customer}|${o.city}`),
    );
    const a = audience({ city: 'Jaipur', range: '30d' });
    expect(a.length).toBe(keys.size);
    for (let i = 1; i < a.length; i++) expect(a[i - 1]!.spent).toBeGreaterThanOrEqual(a[i]!.spent);
  });

  it('audience counts match the data: rug buyers, COD', () => {
    const keys = new Set(ORDERS.filter((o) => o.sku === 'RUG-JUTE-46' && o.payment === 'cod').map((o) => `${o.customer}|${o.city}`));
    expect(audience({ product: 'RUG-JUTE-46', pay: 'cod' }).length).toBe(keys.size);
  });

  it('win back = last order older than the window', () => {
    const from = rangeBounds('30d')!.from.getTime();
    const expected = customers().filter((c) => Date.parse(c.last.placedAt) < from).length;
    expect(audience({ lapsed: true, range: '30d' }).length).toBe(expected);
  });

  it('repeat customers ordered more than once', () => {
    expect(audience({ repeat: true }).length).toBe(customers().filter((c) => c.orders > 1).length);
  });

  it('words', () => {
    expect(segmentWords({ product: 'RUG-JUTE-46', range: '30d', city: 'Jaipur' })).toBe('Customers who bought a Jute Area Rug in the last 30 days, Jaipur');
    expect(segmentWords({})).toBe('All customers');
    expect(segmentWords({ pay: 'cod', repeat: true })).toBe('Repeat COD customers');
    expect(offerWords({ kind: 'percent', value: 10 })).toBe('10% off');
    expect(offerWords({ kind: 'flat', value: 200 })).toBe('₹200 off');
    expect(offerWords({ kind: 'free_shipping' })).toBe('free shipping');
    expect(offerWords(null)).toBe('');
    expect(GOAL_LABEL.winback).toBe('Win back');
  });

  it('whenWords', () => {
    const at = (days: number, h: number, m = 0) => {
      const d = new Date(NOW);
      d.setDate(d.getDate() + days);
      d.setHours(h, m, 0, 0);
      return d.toISOString();
    };
    expect(whenWords(at(0, 18))).toBe('today at 6 pm');
    expect(whenWords(at(1, 10))).toBe('tomorrow at 10 am');
    expect(whenWords(at(1, 10, 30))).toBe('tomorrow at 10:30 am');
    expect(whenWords(at(3, 12))).toMatch(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}, 12 pm$/);
  });

  it('summary and rendered message', () => {
    const b = build(RUGS);
    const n = audience(b.segment).length;
    expect(broadcastSummary(b)).toBe(`${n} customers who bought a Jute Area Rug last month get 10% off with code RUG10.`);
    const c = audience(b.segment)[0]!;
    const text = renderBroadcast(b, c);
    expect(text).not.toContain('{{');
    expect(text).toContain(c.name.split(' ')[0]!);
    expect(text).toContain('RUG10');
    expect(text).toContain('10% off');
  });

  it('seeded campaigns are sent, dated in the past, with believable stats', () => {
    expect(SEEDED).toHaveLength(4);
    for (const s of SEEDED) {
      expect(s.status).toBe('sent');
      expect(Date.parse(s.sendAt!)).toBeLessThan(NOW.getTime());
      const st = s.stats!;
      expect(st.sent).toBe(audience(s.segment).length);
      expect(st.delivered).toBeLessThanOrEqual(st.sent);
      expect(st.read).toBeLessThanOrEqual(st.delivered);
      expect(st.replied).toBeLessThanOrEqual(st.read);
    }
  });
});

describe('parseWhen', () => {
  const day = (offset: number, h: number, m = 0) => {
    const d = new Date(NOW);
    d.setSeconds(0, 0);
    d.setDate(d.getDate() + offset);
    d.setHours(h, m, 0, 0);
    return d.getTime();
  };
  it('tomorrow at 10 am', () => expect(parseWhen('send it tomorrow at 10 am')?.getTime()).toBe(day(1, 10)));
  it('kal subah 10 baje', () => expect(parseWhen('kal subah 10 baje bhejo')?.getTime()).toBe(day(1, 10)));
  it('kal shaam 6 baje', () => expect(parseWhen('kal shaam 6 baje')?.getTime()).toBe(day(1, 18)));
  it('tonight at 8', () => expect(parseWhen('tonight at 8')?.getTime()).toBe(day(0, 20)));
  it('in 2 hours', () => {
    const d = parseWhen('in 2 hours')!;
    expect(Math.abs(d.getTime() - (NOW.getTime() + 2 * 3_600_000))).toBeLessThan(60_000);
  });
  it('weekday names: next occurrence, 1-7 days ahead', () => {
    const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    names.forEach((name, i) => {
      const ahead = (i - NOW.getDay() + 7) % 7 || 7;
      expect(parseWhen(`schedule it for ${name} 6 pm`)?.getTime(), name).toBe(day(ahead, 18));
    });
  });
  it('shanivar subah 11 baje', () => {
    const ahead = (6 - NOW.getDay() + 7) % 7 || 7;
    expect(parseWhen('shanivar subah 11 baje')?.getTime()).toBe(day(ahead, 11));
  });
  it('day after tomorrow evening', () => expect(parseWhen('day after tomorrow evening')?.getTime()).toBe(day(2, 18)));
  it('a bare time that has passed today moves to tomorrow', () => {
    const d = parseWhen('at 9 am')!;
    expect(d.getHours()).toBe(9);
    expect(d.getTime()).toBeGreaterThan(NOW.getTime());
  });
  it('no time', () => expect(parseWhen('make it shorter')).toBeNull());
});

describe('editBroadcast', () => {
  const base = build(RUGS);
  it.each<[string, (b: Broadcast) => void, RegExp | string]>([
    ['only Jaipur', (b) => expect(b.segment.city).toBe('Jaipur'), /^Now going to \d+ customers who bought a Jute Area Rug last month, Jaipur\.$/],
    ['only COD customers', (b) => expect(b.segment.pay).toBe('cod'), /^Now going to \d+ COD customers who bought/],
    ['make it 15% off', (b) => expect(b).toMatchObject({ offer: { kind: 'percent', value: 15 }, code: 'RUG15' }), 'Now 15% off with code RUG15.'],
    ['free shipping instead', (b) => expect(b.offer).toEqual({ kind: 'free_shipping' }), 'Now free shipping with code RUGSHIP.'],
    ['₹300 off instead', (b) => expect(b.offer).toEqual({ kind: 'flat', value: 300 }), 'Now ₹300 off with code RUG300.'],
    ['no offer', (b) => expect(b.offer).toBeNull(), 'Removed the offer.'],
    ['make it shorter', (b) => expect(b.message.length).toBeLessThan(base.message.length), 'Made the message shorter.'],
    ['make it friendlier', (b) => expect(b.message).not.toBe(base.message), 'Made the message friendlier.'],
    ['make it more festive', (b) => expect(b.message.startsWith('Happy festive season, {{name}}!')).toBe(true), 'Made the message more festive.'],
    ['change the code to diwali15', (b) => expect(b.code).toBe('DIWALI15'), 'The code is now DIWALI15.'],
    ['rename it to Rug lovers', (b) => expect(b.name).toBe('Rug lovers'), 'Renamed it to Rug lovers.'],
    ['send it tomorrow at 10 am', (b) => expect(b.status).toBe('scheduled'), 'Scheduled for tomorrow at 10 am.'],
    ['kal subah 10 baje bhejo', (b) => expect(new Date(b.sendAt!).getHours()).toBe(10), 'Scheduled for tomorrow at 10 am.'],
    ['send it now', (b) => expect(b.stats?.sent).toBe(audience(base.segment).length), /^Sent to \d+ customers\. This is a demo, so nothing actually went out\.$/],
    ['for everyone', (b) => expect(b.segment).toEqual({}), `Now going to ${customers().length} customers.`],
    ['change the message to Hi {{name}}, rugs are on sale', (b) => expect(b.message).toBe('Hi {{name}}, rugs are on sale'), 'Changed the message.'],
  ])('%s', (said, check, reply) => {
    const r = editBroadcast(base, said);
    expect(r).not.toBeNull();
    check(r!.broadcast);
    if (typeof reply === 'string') expect(r!.reply).toBe(reply);
    else expect(r!.reply).toMatch(reply);
  });

  it('unschedule / back to draft', () => {
    const scheduled = editBroadcast(base, 'send it tomorrow at 10 am')!.broadcast;
    for (const said of ['unschedule it', 'back to draft']) {
      const r = editBroadcast(scheduled, said)!;
      expect(r.broadcast.status).toBe('draft');
      expect(r.broadcast.sendAt).toBeUndefined();
    }
  });

  it('a sent campaign does not change', () => {
    const sent = editBroadcast(base, 'send it now')!.broadcast;
    const r = editBroadcast(sent, 'make it 20% off')!;
    expect(r.broadcast).toBe(sent);
  });

  it.each(['who gets this', 'best ROAS on Meta', 'hello'])('not an edit: %s', (said) => {
    expect(parseBroadcastEdit(said)).toEqual([]);
  });
});

describe('store', () => {
  it('seeded on first load, newest first, save and delete', () => {
    const before = getBroadcasts();
    for (const s of SEEDED) expect(before.some((b) => b.id === s.id)).toBe(true);
    const b = build(RUGS);
    saveBroadcast(b);
    expect(getBroadcasts()[0]!.id).toBe(b.id);
    saveBroadcast({ ...b, name: 'Renamed' });
    expect(getBroadcasts().filter((x) => x.id === b.id)).toHaveLength(1);
    deleteBroadcast(b.id);
    expect(getBroadcasts().some((x) => x.id === b.id)).toBe(false);
  });
});

describe('message wording, every goal x variant x offer', () => {
  const goals = Object.keys(GOAL_LABEL) as Broadcast['goal'][];
  const offers: [string, Partial<Broadcast>][] = [
    ['no offer', { offer: null }],
    ['10% off + code', { offer: { kind: 'percent', value: 10 }, code: 'RUG10' }],
    ['₹200 off + min order', { offer: { kind: 'flat', value: 200 }, code: 'LOYAL200', minOrder: 2000 }],
    ['free shipping + code', { offer: { kind: 'free_shipping' }, code: 'COMEBACK' }],
    ['15% off, no code', { offer: { kind: 'percent', value: 15 } }],
  ];
  const c = customers()[0]!;
  const cases: [string, Broadcast][] = [];
  for (const goal of goals) {
    for (const variant of [0, 1, 2, 3] as const) {
      for (const [label, o] of offers) {
        for (const extra of [{}, { festival: 'Diwali', product: 'RUG-JUTE-46' }]) {
          const b: Broadcast = { id: 'x', name: 'x', status: 'draft', said: '', segment: {}, goal, offer: null, message: '', createdAt: NOW.toISOString(), variant, ...o, ...extra };
          b.message = composeMessage(b);
          cases.push([`${goal} v${variant} ${label}${'festival' in extra ? ' +festival/product' : ''}`, b]);
        }
      }
    }
  }
  it.each(cases)('%s', (_label, b) => {
    const text = renderBroadcast(b, c);
    expect(text).not.toContain('{{');
    expect(text).not.toContain('{festival}');
    expect(text).not.toMatch(/ {2}|, \.|: \.|\s\.|\.\.|!\.|,,|\bundefined\b|\bnull\b/);
    expect(text.length).toBeGreaterThanOrEqual(45);
    expect(text).toMatch(/^(Hi|Happy) /);
    expect(text).toMatch(/[.!?]$/);
    expect(text).toContain('Brik Demo Store');
    if (b.offer) expect(text).toContain(offerWords(b.offer));
    if (b.offer && b.code) expect(text).toContain(b.code);
  });

  it('the short offer line names the offer, the store and the code', () => {
    const b = editBroadcast(editBroadcast(build(RUGS), 'make it 15% off')!.broadcast, 'make it shorter')!.broadcast;
    expect(b.message).toBe('Hi {{name}}, {{offer}} your next order at Brik Demo Store. Use code {{code}}.');
  });
});

describe('auto names follow edits until renamed', () => {
  it('broadcast', () => {
    const b = build(RUGS);
    const b15 = editBroadcast(b, 'make it 15% off')!.broadcast;
    expect(b15.name).toBe('Rug buyers: 15% off');
    expect(editBroadcast(b15, 'free shipping instead')!.broadcast.name).toBe('Rug buyers: free shipping');
    const renamed = editBroadcast(b15, 'rename it to Rug love')!.broadcast;
    expect(renamed.named).toBe(true);
    expect(editBroadcast(renamed, 'make it 20% off')!.broadcast.name).toBe('Rug love');
    expect(editBroadcast(b, 'make it shorter')!.broadcast.name).toBe('Rug buyers: 10% off');
  });
});

describe('Hinglish edits', () => {
  const b = build(RUGS);
  it.each<[string, (x: Broadcast) => void]>([
    ['chhota karo', (x) => expect(x.variant).toBe(1)],
    ['chota karo', (x) => expect(x.variant).toBe(1)],
    ['isko chhota karo', (x) => expect(x.variant).toBe(1)],
    ['thoda friendly karo', (x) => expect(x.variant).toBe(2)],
    ['15% kar do', (x) => expect(x.offer).toEqual({ kind: 'percent', value: 15 })],
    ['15 percent off kar do', (x) => expect(x.offer).toEqual({ kind: 'percent', value: 15 })],
    ['sirf Jaipur', (x) => expect(x.segment.city).toBe('Jaipur')],
    ['kal subah 10 baje bhejo', (x) => expect(x.status).toBe('scheduled')],
    ['abhi bhej do', (x) => expect(x.status).toBe('sent')],
  ])('%s', (said, check) => {
    const r = editBroadcast(b, said);
    expect(r, said).not.toBeNull();
    check(r!.broadcast);
  });
});
