import { beforeEach, describe, expect, it } from 'vitest';
import { NOW, ORDERS } from '../data';
import { parse } from '../voice/parse';
import { execute } from '../voice/execute';
import type { Command, ExecEnv, ModCommand, Outcome, Page, ParseContext } from '../types';
import { DELIVERED, IN_PROGRESS, RETURNS_SEED } from './data';
import { decide, filterReturns, isStale, readRFilters, returnStats, returnsUrl, writeRFilters } from './model';
import { findReturn, getReturns, resetReturns } from './store';
import { RETURNS_EXAMPLES, parseReturns, returnsChangesData, returnsSuggestions, runReturns } from './voice';

const ctx = (page: Page, search = ''): ParseContext => ({ page, filters: {}, drawerOpen: new URLSearchParams(search).has('order'), params: new URLSearchParams(search) });
const env = (page: Page, search = ''): ExecEnv => ({ page, params: new URLSearchParams(search), tags: new Map() });
const P = (s: string, page: Page = 'returns', search = ''): Command => parse(s, ctx(page, search));
const mod = (s: string, page: Page = 'returns', search = ''): ModCommand => {
  const c = P(s, page, search);
  expect(c.kind, `${s} should be ours`).toBe('mod');
  return c as ModCommand;
};
/** Parse + execute on a screen, then return the outcome and the search of the next screen. */
function say(s: string, search = '', page: Page = 'returns'): Outcome & { next: string } {
  const out = execute(mod(s, page, search), env(page, search));
  const next = out.url && out.url.startsWith('/returns') ? (out.url.split('?')[1] ?? '') : search;
  return { ...out, next };
}
const q = (search: string) => new URLSearchParams(search);
const requested = () => getReturns().filter((r) => r.status === 'requested');

beforeEach(() => resetReturns());

describe('return request data', () => {
  it('is deterministic and maps every request to a delivered order', () => {
    expect(RETURNS_SEED.length).toBeGreaterThan(15);
    const ids = new Set(RETURNS_SEED.map((r) => r.id));
    expect(ids.size).toBe(RETURNS_SEED.length);
    for (const r of RETURNS_SEED) {
      const o = ORDERS.find((x) => x.id === r.orderId);
      expect(o?.status, r.id).toBe('delivered');
      expect(o?.customer).toBe(r.customer);
      expect(o?.amount).toBe(r.amount);
      expect(Date.parse(r.requestedAt)).toBeGreaterThan(Date.parse(r.deliveredAt));
      expect(Date.parse(r.requestedAt)).toBeLessThanOrEqual(NOW.getTime());
      expect(r.events[0]?.at).toBe(r.requestedAt);
      for (const e of r.events) expect(Date.parse(e.at)).toBeLessThanOrEqual(NOW.getTime());
      expect(/^R-\d{4}$/.test(r.id)).toBe(true);
      if (r.type === 'exchange') expect(r.replacement).not.toBeNull();
      else expect(r.refundAmount).toBeGreaterThan(0);
      if (r.status === 'requested' || r.status === 'approved' || r.status === 'rejected') expect(r.awb).toBeNull();
      else expect(r.awb).toBeTruthy();
      expect(r.resolvedAt !== null).toBe(['refunded', 'exchange_shipped', 'rejected'].includes(r.status));
    }
    // one order is returned at most once
    expect(new Set(RETURNS_SEED.map((r) => r.orderId)).size).toBe(RETURNS_SEED.length);
  });

  it('has a sane return rate and a realistic spread', () => {
    const s = returnStats(RETURNS_SEED, {});
    expect(s.delivered).toBe(DELIVERED.length);
    expect(s.rate).toBeGreaterThan(0.05);
    expect(s.rate).toBeLessThan(0.13);
    expect(s.waiting).toBeGreaterThanOrEqual(5);
    expect(RETURNS_SEED.filter((r) => isStale(r)).length).toBeGreaterThanOrEqual(2);
    expect(s.owed).toBeGreaterThan(0);
    expect(s.kept).toBeGreaterThan(0);
    expect(s.avgDays).toBeGreaterThan(0);
    const statuses = new Set(RETURNS_SEED.map((r) => r.status));
    expect(statuses.size).toBeGreaterThanOrEqual(6);
    expect(new Set(RETURNS_SEED.map((r) => r.type)).size).toBe(2);
    expect(new Set(RETURNS_SEED.map((r) => r.reason)).size).toBeGreaterThanOrEqual(5);
  });

  it('round-trips filters through the URL', () => {
    const f = { status: [...IN_PROGRESS], type: 'refund' as const, reason: 'damaged' as const, city: 'Jaipur', pay: 'cod' as const, range: '30d', waiting: true, group: 'reason' as const };
    expect(readRFilters(q(writeRFilters(f)))).toEqual(f);
    expect(readRFilters(q('status=nope&type=x&reason=y&product=NONE&city=Atlantis'))).toEqual({});
    expect(returnsUrl({ type: 'exchange' }, { r: 'R-2041' })).toBe('/returns?type=exchange&r=R-2041');
  });
});

describe('seller actions', () => {
  it('approve, reject, exchange, store credit and refunded follow the rules', () => {
    const r = requested().find((x) => x.type === 'refund');
    expect(r).toBeDefined();
    const at = new Date(NOW);
    expect(decide(r!, 'refunded', at)).toMatchObject({ ok: false, reply: `Approve ${r!.id} first.` });
    const ok = decide(r!, 'approve', at);
    expect(ok.ok).toBe(true);
    expect(ok.ok && ok.patch.status).toBe('approved');
    const done = RETURNS_SEED.find((x) => x.status === 'refunded');
    if (done) expect(decide(done, 'approve', at).ok).toBe(false);
    const ex = RETURNS_SEED.find((x) => x.type === 'exchange' && x.status === 'requested');
    if (ex) expect(decide(ex, 'refunded', at).ok).toBe(false);
  });
});

describe('voice: open and filter', () => {
  it.each<[string, Record<string, string>]>([
    ['show return requests', { mode: 'replace' }],
    ['exchanges this week', { type: 'exchange', range: 'this_week' }],
    ['refunds pending', { type: 'refund', status: IN_PROGRESS.join(','), ask: 'owed' }],
    ['returns waiting for approval', { status: 'requested' }],
    ['return requests for the rug', { product: 'RUG-JUTE-46' }],
    ['customer returns in Jaipur', { city: 'Jaipur', mode: 'replace' }],
    ['damaged returns', { reason: 'damaged' }],
    ['returns waiting too long', { waiting: '1' }],
    ['exchange wale dikhao', { type: 'exchange' }],
    ['refund kitna pending hai', { type: 'refund', ask: 'owed' }],
    ['what is our return rate', { ask: 'rate' }],
    ['return rate for cushion covers', { ask: 'rate', product: 'CUS-COT-5' }],
    ['why are people returning the rug', { ask: 'reasons', product: 'RUG-JUTE-46', group: 'reason' }],
    ['top return reason', { ask: 'reasons' }],
    ['which product gets returned most', { ask: 'top', group: 'product' }],
    ['how much do we owe in refunds', { ask: 'owed', type: 'refund' }],
    ['how many exchanges this month', { ask: 'count', type: 'exchange', range: 'this_month' }],
  ])('%s', (s, args) => {
    const c = mod(s);
    expect(c.act).toBe('show');
    expect(c.args).toMatchObject(args);
  });

  it('claims module sentences from other screens too', () => {
    for (const s of ['show return requests', 'exchanges this week', 'refunds pending', 'customer returns in Jaipur', 'damaged returns', 'how much do we owe in refunds', 'open return R-2041']) {
      expect(P(s, 'overview').kind, s).toBe('mod');
    }
    expect(say('exchanges this week', '', 'overview').url).toBe('/returns?type=exchange&range=this_week');
  });

  it('merges follow-ups with what is on screen', () => {
    let s = say('customer returns in Jaipur').next;
    expect(readRFilters(q(s))).toEqual({ city: 'Jaipur' });
    s = say('only exchanges', s).next;
    expect(readRFilters(q(s))).toEqual({ city: 'Jaipur', type: 'exchange' });
    s = say('what about last month', s).next;
    expect(readRFilters(q(s))).toMatchObject({ city: 'Jaipur', type: 'exchange', range: 'last_month' });
    s = say('only damaged', s).next;
    expect(readRFilters(q(s)).reason).toBe('damaged');
    s = say('only COD', s).next;
    expect(readRFilters(q(s)).pay).toBe('cod');
    s = say('by reason', s).next;
    expect(readRFilters(q(s)).group).toBe('reason');
    s = say('by product', s).next;
    expect(readRFilters(q(s)).group).toBe('product');
    s = say('remove the city', s).next;
    expect(readRFilters(q(s)).city).toBeUndefined();
    expect(readRFilters(q(s)).type).toBe('exchange');
    s = say('show return requests', s).next;
    expect(s).toBe('');
  });

  it('answers questions with real numbers', () => {
    const s = returnStats(getReturns(), {});
    expect(say('what is our return rate').reply).toContain(`${(s.rate! * 100).toFixed(1)}%`);
    expect(say('how much do we owe in refunds').reply).toMatch(/^You owe .* rupees across \d+ refunds?/);
    expect(say('which product gets returned most').reply).toMatch(/gets returned most: \d+ requests/);
    expect(say('why are people returning the rug').reply).toMatch(/^People return the rug mostly because/);
    expect(say('top return reason').reply).toMatch(/^Top return reason is/);
    const n = filterReturns(getReturns(), { type: 'exchange', range: 'this_month' }).length;
    expect(say('how many exchanges this month').reply).toMatch(new RegExp(`^${n} exchanges?`));
  });
});

describe('voice: one request', () => {
  it('opens by id, by position, and steps through the list', () => {
    const first = filterReturns(getReturns(), { status: ['requested'] })[0]!;
    const list = say('returns waiting for approval').next;
    const opened = say('open the first one', list);
    expect(q(opened.next).get('r')).toBe(first.id);
    expect(opened.reply.startsWith(first.id)).toBe(true);
    const second = filterReturns(getReturns(), { status: ['requested'] })[1]!;
    expect(q(say('next one', opened.next).next).get('r')).toBe(second.id);
    expect(q(say('previous', say('next one', opened.next).next).next).get('r')).toBe(first.id);
    const any = getReturns()[3]!;
    expect(mod(`open return ${any.id}`)).toMatchObject({ act: 'open', args: { id: any.id } });
    expect(q(say(`open return ${any.id}`).next).get('r')).toBe(any.id);
    expect(say('open return R-1000').ok).toBe(false);
  });

  it('approve, reject, exchange, store credit, refunded change saved data', () => {
    const [a, b, c] = requested().filter((r) => r.type === 'refund');
    expect(c).toBeDefined();
    const open = (id: string) => `r=${id}`;

    const approve = say('approve it', open(a!.id));
    expect(approve.ok).toBe(true);
    expect(approve.reply).toMatch(new RegExp(`^Approved ${a!.id}\\.`));
    expect(findReturn(a!.id)?.status).toBe('approved');
    expect(say('approve it', open(a!.id)).ok).toBe(false); // already approved
    expect(say('mark it refunded', open(a!.id)).ok).toBe(true);
    expect(findReturn(a!.id)?.status).toBe('refunded');

    expect(say('reject it', open(b!.id)).ok).toBe(true);
    expect(findReturn(b!.id)?.status).toBe('rejected');

    expect(say('offer an exchange instead', open(c!.id)).ok).toBe(true);
    expect(findReturn(c!.id)).toMatchObject({ type: 'exchange', status: 'approved', refundAmount: 0 });
    expect(say('give store credit', open(c!.id)).ok).toBe(true);
    expect(findReturn(c!.id)).toMatchObject({ type: 'refund', refundMode: 'store_credit' });

    expect(say('approve it').ok).toBe(false); // nothing open
  });

  it('marks data-changing commands', () => {
    for (const s of ['approve it', 'reject it', 'offer an exchange instead', 'give store credit', 'mark it refunded', 'isko approve kar do', 'reject kar do']) {
      const c = mod(s, 'returns', 'r=R-2041');
      expect(c.act, s).toBe('act');
      expect(returnsChangesData(c), s).toBe(true);
    }
    expect(returnsChangesData(mod('show return requests'))).toBe(false);
    expect(returnsChangesData(mod('why did they return it', 'returns', 'r=R-2041'))).toBe(false);
  });

  it('answers why and where about the open request', () => {
    const r = getReturns().find((x) => x.status === 'picked_up') ?? getReturns()[0]!;
    const why = say('why did they return it', `r=${r.id}`);
    expect(why.ok).toBe(true);
    expect(why.reply).toContain(r.note);
    const where = say('where is the pickup', `r=${r.id}`);
    expect(where.ok).toBe(true);
    expect(mod('isne wapas kyun kiya', 'returns', `r=${r.id}`)).toMatchObject({ act: 'about', args: { ask: 'why' } });
    expect(say('open the order', `r=${r.id}`).url).toContain(`order=${r.orderId}`);
  });

  it('approves in bulk on the list', () => {
    const before = requested().filter((r) => r.reason === 'damaged').length;
    const out = say('approve all damaged ones', 'status=requested');
    if (before === 0) expect(out.ok).toBe(false);
    else {
      expect(out.ok).toBe(true);
      expect(requested().filter((r) => r.reason === 'damaged').length).toBe(0);
    }
  });
});

describe('examples and suggestions', () => {
  it('every example parses and runs, in order, as a demo', () => {
    let search = '';
    for (const s of RETURNS_EXAMPLES) {
      const out = say(s, search);
      expect(out.ok, `${s}: ${out.reply}`).toBe(true);
      expect(out.reply.length).toBeGreaterThan(5);
      search = out.next;
    }
  });

  it('every suggestion parses to ours and runs ok, on the list and with each kind of request open', () => {
    const states = ['', 'type=exchange', 'status=requested&group=reason', 'city=Jaipur'];
    for (const r of getReturns()) states.push(`r=${r.id}`);
    for (const st of states) {
      const chips = returnsSuggestions(q(st));
      expect(chips.length, st).toBeGreaterThanOrEqual(3);
      expect(chips.length, st).toBeLessThanOrEqual(6);
      for (const s of chips) {
        resetReturns();
        const out = say(s, st);
        expect(out.ok, `${st} | ${s}: ${out.reply}`).toBe(true);
      }
    }
  });

  it('replies have no long dashes', () => {
    for (const s of RETURNS_EXAMPLES) expect(say(s).reply).not.toMatch(/[–—]/);
    for (const r of getReturns()) expect(say('open the first one', `r=${r.id}`).reply).not.toMatch(/[–—]/);
  });
});

describe('does not steal other sentences', () => {
  it.each([
    'returns by city',
    'returned orders by city',
    'failed deliveries this week',
    'open order 10234',
    'why did it come back',
    'show my campaigns',
    'what is running low',
    'help',
    'go back',
    'dark mode',
    'returns',
    'show returns',
    'return rate for COD last 30 days',
    'which courier has the most returns',
    'pichle 7 din ke returns dikhao',
    'When a return is approved, WhatsApp the customer',
    'abandoned carts this week',
  ])('%s', (s) => {
    const c = P(s, 'overview');
    expect(c.kind === 'mod' && c.mod === 'returns').toBe(false);
    if (!/cart/.test(s)) expect(c.kind).not.toBe('mod');
  });

  it('leaves global controls and other screens alone on /returns', () => {
    for (const s of ['help', 'go back', 'dark mode', 'clear filters', 'close', 'open order 10234', 'failed deliveries this week', 'show my campaigns', 'what is running low']) {
      const c = P(s, 'returns', 'r=R-2041');
      expect(c.kind === 'mod' && c.mod === 'returns', s).toBe(false);
    }
    expect(parseReturns('next one', 'next one', ctx('deliveries'))).toBeNull();
    expect(parseReturns('only cod', 'only COD', ctx('deliveries'))).toBeNull();
    expect(parseReturns('open the first one', 'open the first one', ctx('orders'))).toBeNull();
  });

  it('runs from the nav route', () => {
    expect(runReturns({ kind: 'mod', mod: 'returns', act: 'show', args: {} }, env('overview')).ok).toBe(true);
  });
});
