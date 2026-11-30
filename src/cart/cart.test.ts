import { describe, expect, it, vi } from 'vitest';
import { ORDERS } from '../data';
import { rangeBounds } from '../query';
import { execute } from '../voice/execute';
import { parse } from '../voice/parse';
import type { ExecEnv, ModCommand, Page, ParseContext } from '../types';
import { ABANDONED, CART_DAYS, CART_ORDERS, DAY_STARTS, OFFERS } from './data';
import {
  breakdown, cartConversion, cartUrl, offerRows, prevScope, readCart, scopeOf, tierRows, totals,
} from './model';
import { CART_EXAMPLES, cartChangesData, cartSuggestions, parseCart, runCart } from './voice';

const ctx = (page: Page = 'overview', q = ''): ParseContext => ({ page, filters: {}, drawerOpen: false, params: new URLSearchParams(q) });
const env = (page: Page = 'overview', q = ''): ExecEnv => ({ page, params: new URLSearchParams(q), tags: new Map() });

/** parse + execute in one go, the way the voice bar does it. */
function say(text: string, page: Page = 'overview', q = '') {
  const cmd = parse(text, ctx(page, q));
  return { cmd, out: execute(cmd, env(page, q)) };
}
const asMod = (c: ReturnType<typeof parse>): ModCommand => {
  expect(c.kind).toBe('mod');
  return c as ModCommand;
};

// ---------------------------------------------------------------- data

describe('cart data', () => {
  it('covers the same 45 days as the orders', () => {
    expect(DAY_STARTS).toHaveLength(45);
    expect(CART_DAYS).toHaveLength(45 * 10);
  });

  it('is deterministic', async () => {
    vi.resetModules();
    const again = await import('./data');
    expect(again.CART_DAYS).not.toBe(CART_DAYS); // a fresh module instance...
    expect(JSON.stringify(again.CART_DAYS)).toBe(JSON.stringify(CART_DAYS)); // ...with the same numbers
    // today's carts are spread over the part of the day that has passed, so compare the days before it
    const past = (xs: readonly { day: number }[]) => JSON.stringify(xs.filter((a) => a.day < 44));
    expect(past(again.ABANDONED)).toBe(past(ABANDONED));
  });

  it('never grows down the funnel, for every day, device and source', () => {
    for (const c of CART_DAYS) {
      expect(c.sessions).toBeGreaterThanOrEqual(c.added);
      expect(c.added).toBeGreaterThanOrEqual(c.opened);
      expect(c.opened).toBeGreaterThanOrEqual(c.checkout);
      expect(c.checkout).toBeGreaterThanOrEqual(c.orders);
      c.offerShown.forEach((n, i) => expect(n).toBeGreaterThanOrEqual(c.offerAdded[i] ?? 0));
    }
    for (let d = 0; d < 45; d++) {
      const day = CART_DAYS.filter((c) => c.day === d);
      const sum = (k: 'sessions' | 'added' | 'opened' | 'checkout' | 'orders') => day.reduce((s, c) => s + c[k], 0);
      expect(sum('sessions')).toBeGreaterThanOrEqual(sum('added'));
      expect(sum('opened')).toBeGreaterThanOrEqual(sum('checkout'));
      expect(sum('checkout')).toBeGreaterThanOrEqual(sum('orders'));
    }
  });

  it.each(['today', 'yesterday', '7d', 'this_week', 'last_week', '30d', 'this_month'])('bottom step equals storefront orders for %s', (range) => {
    const b = rangeBounds(range);
    if (!b) throw new Error('bad range');
    const from = new Date(b.from);
    from.setHours(0, 0, 0, 0);
    const store = ORDERS.filter((o) => o.channel === 'shopify' && Date.parse(o.placedAt) >= from.getTime() && Date.parse(o.placedAt) <= b.to.getTime());
    expect(totals(scopeOf({ range })).orders).toBe(store.length);
  });

  it('keeps every storefront order and its amount', () => {
    const store = ORDERS.filter((o) => o.channel === 'shopify');
    expect(CART_ORDERS).toHaveLength(store.length);
    for (const o of CART_ORDERS) expect(o.total).toBe(o.amount + (o.addon?.price ?? 0));
  });

  it('has believable rates', () => {
    const t = totals(scopeOf({ range: '30d' }));
    const conv = cartConversion(t) ?? 0;
    expect(conv).toBeGreaterThan(0.25);
    expect(conv).toBeLessThan(0.4);
    expect(t.orders / t.sessions).toBeGreaterThan(0.02);
    expect(t.orders / t.sessions).toBeLessThan(0.035);
    const [mobile, desktop] = breakdown(scopeOf({ range: '30d' }), 'device');
    expect(mobile?.sessions ?? 0).toBeGreaterThan((desktop?.sessions ?? 0) * 2);
    expect(mobile?.conversion ?? 1).toBeLessThan(desktop?.conversion ?? 0);
    expect(t.addonRevenue).toBeGreaterThan(0);
    expect(t.addonRevenue).toBeLessThan(t.revenue * 0.25);
  });

  it('abandoned carts match the funnel and recovered carts are real orders', () => {
    const t = totals(scopeOf({ range: '30d' }));
    expect(t.abandoned).toBe(t.opened - t.orders);
    const ids = new Set(ORDERS.map((o) => o.id));
    for (const a of ABANDONED.filter((x) => x.reminder === 'recovered')) {
      expect(a.orderId && ids.has(a.orderId)).toBe(true);
      expect(a.step).toBe('checkout');
    }
    for (const a of ABANDONED) {
      expect(a.value).toBe(a.items.reduce((s, x) => s + x.price, 0));
      if (a.reminder !== 'none') expect(a.name).toBeTruthy();
    }
    expect(t.recovered).toBeGreaterThan(0);
  });

  it('add-ons, gift tiers and offers hold together', () => {
    const sc = scopeOf({ range: '30d' });
    const rows = offerRows(sc);
    expect(rows).toHaveLength(OFFERS.length);
    for (const r of rows) {
      expect(r.added).toBeGreaterThanOrEqual(r.bought);
      expect(r.revenue).toBe(r.bought * r.offer.price);
    }
    const tiers = tierRows(sc);
    for (let i = 1; i < tiers.length; i++) expect(tiers[i]?.carts ?? 0).toBeLessThanOrEqual(tiers[i - 1]?.carts ?? 0);
  });
});

// ---------------------------------------------------------------- URL state

describe('cart URL state', () => {
  it('reads defaults and ignores junk', () => {
    expect(readCart(new URLSearchParams('range=nope&device=tablet&view=x&min=-3'))).toEqual({ range: '7d', view: 'funnel', compare: false });
  });
  it('round-trips', () => {
    const url = '/cart?range=this_month&device=mobile&source=meta&view=abandoned&min=2000&compare=1';
    expect(cartUrl(readCart(new URLSearchParams(url.split('?')[1])))).toBe(url);
    expect(cartUrl(readCart(new URLSearchParams('')))).toBe('/cart');
  });
  it('has no previous period before the data starts', () => {
    expect(prevScope(scopeOf({ range: '30d' }))).toBeNull();
    expect(prevScope(scopeOf({ range: '7d' }))).not.toBeNull();
  });
});

// ---------------------------------------------------------------- voice

const OPENERS: [string, Record<string, string>][] = [
  ['how is my cart converting', { ask: 'conversion' }],
  ['cart conversion this week', { ask: 'conversion', range: 'this_week' }],
  ['show cart analytics', { ask: 'overview' }],
  ['where are people dropping off', { ask: 'dropoff' }],
  ['what is the biggest drop off', { ask: 'dropoff' }],
  ['average order value this month', { ask: 'aov', range: 'this_month' }],
  ['how much did add-ons earn', { ask: 'addons', view: 'addons' }],
  ['which add-on works best', { ask: 'addon_best', view: 'addons' }],
  ['how many carts were abandoned yesterday', { ask: 'abandoned', range: 'yesterday', view: 'abandoned' }],
  ['abandoned carts above 2000', { ask: 'abandoned', min: '2000', view: 'abandoned' }],
  ['abandoned carts above 2k', { min: '2000' }],
  ['how much did we recover', { ask: 'recovered', view: 'abandoned' }],
  ['how many people reached the free gift', { ask: 'gift', view: 'addons' }],
  ['is mobile or desktop converting better', { ask: 'device_compare', unset: 'device' }],
  ['which source converts best', { ask: 'source_compare', unset: 'source' }],
  ['cart conversion kitna hai', { ask: 'conversion' }],
  ['log kahan chhod rahe hain', { ask: 'dropoff' }],
  ['abandoned cart dikhao', { ask: 'abandoned', view: 'abandoned' }],
  ['pichle hafte ka cart conversion', { ask: 'conversion', range: 'last_week' }],
];

describe('cart voice: questions from anywhere', () => {
  it.each(OPENERS)('%s', (text, want) => {
    const { cmd, out } = say(text);
    const m = asMod(cmd);
    expect(m.mod).toBe('cart');
    expect(m.args.mode).toBe('replace');
    expect(m.args).toMatchObject(want);
    expect(out.ok).toBe(true);
    expect(out.url?.startsWith('/cart')).toBe(true);
    expect(out.reply).toMatch(/\d/);
    expect(out.reply).not.toMatch(/[–—]/);
  });

  it('answers with the numbers on screen', () => {
    const t = totals(scopeOf({ range: '7d' }));
    expect(say('how is my cart converting').out.reply).toContain(`${t.orders} orders from ${t.opened} opened carts`);
    expect(say('abandoned carts above 2000').out.url).toBe('/cart?view=abandoned&min=2000');
    expect(say('how many carts were abandoned yesterday').out.url).toBe('/cart?range=yesterday&view=abandoned');
  });

  it.each(CART_EXAMPLES)('example parses and runs: %s', (text) => {
    const { cmd, out } = say(text);
    expect(asMod(cmd).mod).toBe('cart');
    expect(out.ok).toBe(true);
  });
});

describe('cart voice: follow-ups on /cart merge with the screen', () => {
  const cases: [string, string, string][] = [
    ['only mobile', '', '/cart?device=mobile'],
    ['what about desktop', 'device=mobile', '/cart?device=desktop'],
    ['only Meta', 'device=mobile', '/cart?device=mobile&source=meta'],
    ['what about last week', 'source=google', '/cart?range=last_week&source=google'],
    ['yesterday', 'view=abandoned', '/cart?range=yesterday&view=abandoned'],
    ['compare with last week', 'device=mobile', '/cart?device=mobile&compare=1'],
    ['compare with the previous period', '', '/cart?compare=1'],
    ['stop comparing', 'compare=1', '/cart'],
    ['show abandoned carts', 'device=desktop', '/cart?device=desktop&view=abandoned'],
    ['show add-ons', 'range=30d', '/cart?range=30d&view=addons'],
    ['back to the funnel', 'view=addons&source=meta', '/cart?source=meta'],
    ['remove the device', 'device=mobile&source=meta', '/cart?source=meta'],
    ['mobile hatao', 'device=mobile', '/cart'],
    ['remove the amount', 'view=abandoned&min=2000', '/cart?view=abandoned'],
    ['above 3000', 'view=abandoned', '/cart?view=abandoned&min=3000'],
    ['all devices', 'device=mobile&range=30d', '/cart?range=30d'],
    ['sirf mobile pe', '', '/cart?device=mobile'],
    ['is mobile or desktop converting better', 'device=mobile', '/cart'],
  ];
  it.each(cases)('%s (on ?%s)', (text, q, url) => {
    const { cmd, out } = say(text, 'cart', q);
    expect(asMod(cmd).args.mode).toBe('merge');
    expect(out.ok).toBe(true);
    expect(out.url).toBe(url);
  });

  it('says so when the filter to remove is not on', () => {
    const { out } = say('remove the device', 'cart', '');
    expect(out.ok).toBe(false);
  });

  it('runs a nav command made elsewhere', () => {
    expect(runCart({ kind: 'mod', mod: 'cart', act: 'show', args: {} }, env()).ok).toBe(true);
  });

  it('is read-only', () => {
    expect(cartChangesData(asMod(parse('how is my cart converting', ctx())))).toBe(false);
  });
});

describe('cart voice: suggestions', () => {
  const screens = ['', 'device=mobile', 'source=meta&compare=1', 'view=abandoned', 'view=abandoned&min=2000&device=desktop', 'view=addons'];
  it.each(screens)('every chip on ?%s parses and runs', (q) => {
    const chips = cartSuggestions(new URLSearchParams(q));
    expect(chips.length).toBeGreaterThanOrEqual(4);
    expect(chips.length).toBeLessThanOrEqual(6);
    for (const c of chips) {
      const { cmd, out } = say(c, 'cart', q);
      expect(cmd.kind, c).toBe('mod');
      expect(out.ok, c).toBe(true);
    }
  });
});

describe('cart voice: does not steal other sentences', () => {
  const others = [
    'orders today', 'failed deliveries this week', 'best ROAS on Meta', 'open order 10234', 'show my campaigns', 'what is running low',
    'report for yesterday', 'help', 'go back', 'dark mode', 'only COD', 'which campaign has the most conversions', 'returns this week',
    'show the call list', 'mark these for reattempt', 'only mobile', 'what about last week',
  ];
  it.each(others)('overview: %s', (text) => {
    expect(parse(text, ctx('overview')).kind).not.toBe('mod');
  });
  it.each(['help', 'go back', 'dark mode', 'clear filters', 'open order 10234', 'only COD', 'orders today', 'failed deliveries this week', 'export', 'next'])(
    'on /cart: %s',
    (text) => {
      expect(parseCart(text.toLowerCase(), text, ctx('cart'))).toBeNull();
    },
  );
});
