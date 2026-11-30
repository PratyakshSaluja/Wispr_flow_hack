import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, CITIES, COURIERS, NOW, ORDERS, PRODUCTS, STATUS_LABEL } from './data';
import {
  campaignRows, describeFilters, filterChips, findOrder, groupRows, inventoryRows, isStuck, listUrl, money, moneySpoken,
  pageFromPath, productBySku, rangeBounds, rangeLabel, readFilters, reportFor, rowsFor, summarise, writeFilters,
} from './query';
import type { Filters, Order, Status, Tag } from './types';

const NO_TAGS: ReadonlyMap<number, Tag> = new Map();
const STATUSES = Object.keys(STATUS_LABEL) as Status[];

function order(over: Partial<Order>): Order {
  return {
    id: 1, placedAt: NOW.toISOString(), customer: 'Test', city: 'Delhi', state: 'Delhi', payment: 'cod', channel: 'shopify',
    sku: 'RUG-JUTE-46', product: 'Jute Area Rug', qty: 1, amount: 1000, status: 'delivered', courier: 'Delhivery',
    awb: '1400000000000', attempts: 1, lastScanAt: NOW.toISOString(), scans: [], ...over,
  };
}

describe('demo data', () => {
  it('has about 600 orders, newest first, ids unique', () => {
    expect(ORDERS.length).toBeGreaterThan(500);
    expect(ORDERS.length).toBeLessThan(700);
    for (let i = 1; i < ORDERS.length; i++) {
      expect(Date.parse(ORDERS[i - 1]!.placedAt)).toBeGreaterThanOrEqual(Date.parse(ORDERS[i]!.placedAt));
    }
    expect(new Set(ORDERS.map((o) => o.id)).size).toBe(ORDERS.length);
    expect(Math.min(...ORDERS.map((o) => o.id))).toBe(10001);
  });

  it('populates every status with every courier and both payments', () => {
    for (const s of STATUSES) {
      for (const c of COURIERS) expect(ORDERS.some((o) => o.status === s && o.courier === c), `${s} ${c}`).toBe(true);
      for (const p of ['cod', 'prepaid']) expect(ORDERS.some((o) => o.status === s && o.payment === p), `${s} ${p}`).toBe(true);
    }
  });

  it('populates every city with both payments, failed deliveries and returns', () => {
    for (const c of CITIES) {
      for (const p of ['cod', 'prepaid']) expect(ORDERS.some((o) => o.city === c.name && o.payment === p), `${c.name} ${p}`).toBe(true);
      expect(ORDERS.some((o) => o.city === c.name && o.status === 'ndr'), `${c.name} ndr`).toBe(true);
      expect(ORDERS.some((o) => o.city === c.name && (o.status === 'rto' || o.status === 'rto_delivered')), `${c.name} rto`).toBe(true);
    }
  });

  it('has 8-15 stuck parcels and COD parcels that failed twice', () => {
    const stuck = ORDERS.filter((o) => isStuck(o)).length;
    expect(stuck).toBeGreaterThanOrEqual(8);
    expect(stuck).toBeLessThanOrEqual(15);
    expect(rowsFor('deliveries', { status: ['ndr'], pay: 'cod', attempts: 2 }, NO_TAGS).length).toBeGreaterThan(0);
  });

  it('returns far more on COD than prepaid', () => {
    const cod = summarise(ORDERS.filter((o) => o.payment === 'cod')).rtoRate ?? 0;
    const prepaid = summarise(ORDERS.filter((o) => o.payment === 'prepaid')).rtoRate ?? 1;
    expect(cod).toBeGreaterThan(prepaid * 2.5);
  });

  it('scan trails are ordered, not in the future, and end at lastScanAt', () => {
    for (const o of ORDERS) {
      expect(o.scans.length).toBeGreaterThan(0);
      let prev = 0;
      for (const s of o.scans) {
        const t = Date.parse(s.at);
        expect(t).toBeGreaterThanOrEqual(prev);
        expect(t).toBeLessThanOrEqual(NOW.getTime());
        prev = t;
      }
      expect(Date.parse(o.lastScanAt)).toBe(Date.parse(o.scans[o.scans.length - 1]!.at));
      if (o.status === 'pending') expect(o.lastScanAt).toBe(o.placedAt);
      if (o.status === 'ndr' || o.status === 'rto' || o.status === 'rto_delivered') expect(o.reason).toBeTruthy();
    }
  });

  it('uses per-courier AWB formats', () => {
    const fmt: Record<string, RegExp> = { Delhivery: /^14\d{11}$/, Shiprocket: /^19041\d{7}$/, Shadowfax: /^SF\d{9}FPL$/, ElasticRun: /^ER\d{10}$/ };
    for (const o of ORDERS) expect(o.awb).toMatch(fmt[o.courier]!);
  });

  it('has 8 products in price range and about 10 campaigns', () => {
    expect(PRODUCTS).toHaveLength(8);
    for (const p of PRODUCTS) expect(p.price >= 799 && p.price <= 4299).toBe(true);
    expect(CAMPAIGNS.length).toBeGreaterThanOrEqual(9);
    expect(new Set(CAMPAIGNS.map((c) => c.channel))).toEqual(new Set(['meta', 'amazon', 'whatsapp']));
  });
});

describe('filters in the URL', () => {
  const full: Filters = {
    status: ['ndr', 'rto'], courier: 'Shadowfax', pay: 'cod', channel: 'amazon', city: 'Bengaluru', product: 'RUG-JUTE-46',
    range: '7d', attempts: 2, min: 1000, max: 3000, stuck: true, tag: 'reattempt', sort: 'amount.desc', group: 'city',
  };

  it('round-trips through writeFilters and readFilters', () => {
    expect(readFilters(new URLSearchParams(writeFilters(full)))).toEqual(full);
    for (const f of [{}, { pay: 'prepaid' }, { range: 'last_month', sort: 'date.desc' }, { status: ['pending'] }] as Filters[]) {
      expect(readFilters(new URLSearchParams(writeFilters(f)))).toEqual(f);
    }
  });

  it('writes a stable key order with raw commas and no leading ?', () => {
    expect(writeFilters({ pay: 'cod', status: ['ndr', 'rto'] })).toBe('status=ndr,rto&pay=cod');
    expect(writeFilters({})).toBe('');
    expect(writeFilters({ stuck: false })).toBe('');
  });

  it('ignores unknown and invalid values', () => {
    const f = readFilters(new URLSearchParams('status=ndr,bogus&courier=dhl&pay=upi&range=forever&attempts=-1&min=abc&stuck=0&sort=x&group=y&order=10234&p=2'));
    expect(f).toEqual({ status: ['ndr'] });
  });

  it('canonicalises city aliases, courier case and sku case', () => {
    expect(readFilters(new URLSearchParams('city=bangalore&courier=delhivery&product=rug-jute-46'))).toEqual({
      city: 'Bengaluru', courier: 'Delhivery', product: 'RUG-JUTE-46',
    });
  });

  it('builds list URLs with extra params', () => {
    expect(listUrl('deliveries', { status: ['ndr'] })).toBe('/deliveries?status=ndr');
    expect(listUrl('orders', {})).toBe('/orders');
    expect(listUrl('orders', { pay: 'cod' }, { order: '10234', p: '' })).toBe('/orders?pay=cod&order=10234');
  });

  it('maps paths to pages', () => {
    expect(pageFromPath('/')).toBe('overview');
    expect(pageFromPath('/deliveries/')).toBe('deliveries');
    expect(pageFromPath('/report')).toBe('report');
    expect(pageFromPath('/nope')).toBe('overview');
  });

  it('describes filters as chips', () => {
    expect(describeFilters({ status: ['ndr'], pay: 'cod', city: 'Jaipur', range: '7d', attempts: 3 })).toEqual([
      'Failed delivery', 'COD', 'Jaipur', 'last 7 days', '3+ attempts',
    ]);
    expect(describeFilters({ status: ['rto', 'rto_delivered'] })).toEqual(['Returns']);
    expect(filterChips({ city: 'Pune', sort: 'date.desc', group: 'courier' })).toEqual([
      { key: 'city', label: 'Pune' }, { key: 'group', label: 'By courier' },
    ]);
  });
});

describe('ranges', () => {
  const now = new Date(2026, 10, 27, 15, 30); // Friday 27 Nov 2026, 3:30 pm local
  const d = (y: number, m: number, day: number) => new Date(y, m, day).getTime();

  it('computes bounds', () => {
    expect(rangeBounds('today', now)).toEqual({ from: new Date(d(2026, 10, 27)), to: now });
    expect(rangeBounds('yesterday', now)).toEqual({ from: new Date(d(2026, 10, 26)), to: new Date(d(2026, 10, 27) - 1) });
    expect(rangeBounds('this_week', now)?.from).toEqual(new Date(d(2026, 10, 23)));
    expect(rangeBounds('last_week', now)).toEqual({ from: new Date(d(2026, 10, 16)), to: new Date(d(2026, 10, 23) - 1) });
    expect(rangeBounds('this_month', now)?.from).toEqual(new Date(d(2026, 10, 1)));
    expect(rangeBounds('last_month', now)).toEqual({ from: new Date(d(2026, 9, 1)), to: new Date(d(2026, 10, 1) - 1) });
    expect(rangeBounds('7d', now)).toEqual({ from: new Date(d(2026, 10, 21)), to: now });
    expect(rangeBounds('nonsense', now)).toBeNull();
    expect(rangeBounds('0d', now)).toBeNull();
  });

  it('labels ranges', () => {
    expect(rangeLabel('today')).toBe('today');
    expect(rangeLabel('last_week')).toBe('last week');
    expect(rangeLabel('this_month')).toBe('this month');
    expect(rangeLabel('30d')).toBe('last 30 days');
  });
});

describe('rowsFor', () => {
  it('deliveries hide pending and cancelled; orders show everything', () => {
    expect(rowsFor('orders', {}, NO_TAGS)).toHaveLength(ORDERS.length);
    const del = rowsFor('deliveries', {}, NO_TAGS);
    expect(del.some((o) => o.status === 'pending' || o.status === 'cancelled')).toBe(false);
    expect(del.length).toBe(ORDERS.filter((o) => o.status !== 'pending' && o.status !== 'cancelled').length);
  });

  it('applies each filter', () => {
    const all = (f: Filters, ok: (o: Order) => boolean) => {
      const rows = rowsFor('orders', f, NO_TAGS);
      expect(rows.length, JSON.stringify(f)).toBeGreaterThan(0);
      expect(rows.every(ok), JSON.stringify(f)).toBe(true);
      expect(rows.length).toBe(ORDERS.filter(ok).length);
    };
    all({ status: ['ndr', 'rto'] }, (o) => o.status === 'ndr' || o.status === 'rto');
    all({ courier: 'ElasticRun' }, (o) => o.courier === 'ElasticRun');
    all({ pay: 'cod' }, (o) => o.payment === 'cod');
    all({ channel: 'amazon' }, (o) => o.channel === 'amazon');
    all({ city: 'Jaipur' }, (o) => o.city === 'Jaipur');
    all({ product: 'MIR-BRS-24' }, (o) => o.sku === 'MIR-BRS-24');
    all({ attempts: 2 }, (o) => o.attempts >= 2);
    all({ min: 3000 }, (o) => o.amount >= 3000);
    all({ max: 1000 }, (o) => o.amount <= 1000);
    all({ min: 1500, max: 2500 }, (o) => o.amount >= 1500 && o.amount <= 2500);
    all({ stuck: true }, (o) => isStuck(o));
    const b = rangeBounds('7d')!;
    all({ range: '7d' }, (o) => Date.parse(o.placedAt) >= b.from.getTime() && Date.parse(o.placedAt) <= b.to.getTime());
  });

  it('filters by tag', () => {
    const ids = ORDERS.slice(0, 3).map((o) => o.id);
    const tags = new Map<number, Tag>([[ids[0]!, 'reattempt'], [ids[1]!, 'call'], [ids[2]!, 'reattempt']]);
    expect(rowsFor('orders', { tag: 'reattempt' }, tags).map((o) => o.id).sort()).toEqual([ids[0], ids[2]].sort());
    expect(rowsFor('orders', { tag: 'call' }, tags).map((o) => o.id)).toEqual([ids[1]]);
  });

  it('sorts', () => {
    const def = rowsFor('orders', {}, NO_TAGS);
    expect(def[0]!.id).toBe(ORDERS[0]!.id);
    const asc = rowsFor('orders', { sort: 'date.asc' }, NO_TAGS);
    expect(asc[0]!.id).toBe(ORDERS[ORDERS.length - 1]!.id);
    const amt = rowsFor('orders', { sort: 'amount.desc' }, NO_TAGS);
    expect(amt[0]!.amount).toBe(Math.max(...ORDERS.map((o) => o.amount)));
    const att = rowsFor('deliveries', { sort: 'attempts.desc' }, NO_TAGS);
    expect(att[0]!.attempts).toBe(Math.max(...ORDERS.map((o) => o.attempts)));
  });
});

describe('summaries', () => {
  it('computes RTO rate as rto / (delivered + rto), counting rto_delivered as rto', () => {
    const rows = [
      order({ status: 'delivered' }), order({ status: 'delivered' }), order({ status: 'delivered' }),
      order({ status: 'rto' }), order({ status: 'rto_delivered' }), order({ status: 'ndr' }),
      order({ status: 'cancelled', amount: 5000 }),
    ];
    const s = summarise(rows);
    expect(s).toEqual({ count: 7, revenue: 6000, delivered: 3, rto: 2, ndr: 1, rtoRate: 2 / 5 });
    expect(summarise([order({ status: 'pending' })]).rtoRate).toBeNull();
    expect(summarise([]).rtoRate).toBeNull();
  });

  it('groups rows, count desc, with readable labels', () => {
    const rows = [
      order({ city: 'Pune', payment: 'cod' }), order({ city: 'Jaipur', payment: 'prepaid', amount: 2000 }),
      order({ city: 'Jaipur', payment: 'cod' }), order({ city: 'Delhi', payment: 'cod', status: 'cancelled' }),
    ];
    expect(groupRows(rows, 'city')).toEqual([
      { key: 'Jaipur', label: 'Jaipur', count: 2, revenue: 3000 },
      { key: 'Pune', label: 'Pune', count: 1, revenue: 1000 },
      { key: 'Delhi', label: 'Delhi', count: 1, revenue: 0 },
    ]);
    expect(groupRows(rows, 'payment').map((g) => g.label)).toEqual(['COD', 'Prepaid']);
    expect(groupRows(rows, 'product')[0]).toMatchObject({ key: 'RUG-JUTE-46', label: 'Jute Area Rug' });
    expect(groupRows(rows, 'status')[0]?.label).toBe('Delivered');
  });

  it('reports a range', () => {
    const r = reportFor('7d');
    const b = rangeBounds('7d')!;
    const rows = ORDERS.filter((o) => Date.parse(o.placedAt) >= b.from.getTime());
    expect(r.orders).toBe(rows.length);
    expect(r.cod + r.prepaid).toBe(r.orders);
    expect(r.stuck).toBe(ORDERS.filter((o) => isStuck(o)).length);
    expect(reportFor('bogus').orders).toBe(reportFor('today').orders);
  });
});

describe('inventory and campaigns', () => {
  it('flags 2-3 low products, low = under 10 days of cover', () => {
    const rows = inventoryRows();
    expect(rows).toHaveLength(8);
    const low = rows.filter((r) => r.low);
    expect(low.length).toBeGreaterThanOrEqual(2);
    expect(low.length).toBeLessThanOrEqual(3);
    for (const r of rows) expect(r.low).toBe(r.daysCover !== null && r.daysCover < 10);
    expect(rows[0]!.low).toBe(true); // lowest cover first
  });

  it('sorts campaigns', () => {
    const def = campaignRows();
    expect(def[0]!.roas).toBe(Math.max(...def.map((c) => c.roas)));
    expect(campaignRows('meta').every((c) => c.channel === 'meta')).toBe(true);
    const spend = campaignRows(undefined, 'spend.asc');
    expect(spend[0]!.spend).toBe(Math.min(...CAMPAIGNS.map((c) => c.spend)));
  });

  it('looks things up', () => {
    expect(findOrder(10001)?.id).toBe(10001);
    expect(findOrder(1)).toBeUndefined();
    expect(productBySku('rug-jute-46')?.name).toBe('Jute Area Rug');
  });
});

describe('money', () => {
  it('formats rupees with Indian grouping', () => {
    expect(money(124300)).toBe('₹1,24,300');
    expect(money(999)).toBe('₹999');
    expect(money(0)).toBe('₹0');
    expect(money(1234567)).toBe('₹12,34,567');
    expect(money(2499.4)).toBe('₹2,499');
  });

  it('speaks amounts', () => {
    expect(moneySpoken(124300)).toBe('1.24 lakh rupees');
    expect(moneySpoken(4300)).toBe('4,300 rupees');
    expect(moneySpoken(21000000)).toBe('2.1 crore rupees');
    expect(moneySpoken(100000)).toBe('1 lakh rupees');
    expect(moneySpoken(9999999)).toBe('1 crore rupees');
    expect(moneySpoken(0)).toBe('0 rupees');
  });
});
