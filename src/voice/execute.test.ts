import { describe, expect, it } from 'vitest';
import { execute } from './execute';
import { parse } from './parse';
import { ORDERS } from '../data';
import {
  PAGE_SIZE, campaignRows, groupRows, inventoryRows, moneySpoken, readFilters, reportFor, rowsFor, summarise,
} from '../query';
import type { Command, ExecEnv, Page, Tag } from '../types';

const NO_TAGS: ReadonlyMap<number, Tag> = new Map();
const env = (page: Page, query = '', tags = NO_TAGS): ExecEnv => ({ page, params: new URLSearchParams(query), tags });
const list = (c: Partial<Extract<Command, { kind: 'list' }>>): Command => ({ kind: 'list', page: 'deliveries', set: {}, unset: [], mode: 'replace', ...c });
const query = (url: string | undefined) => new URLSearchParams(url?.split('?')[1] ?? '');

describe('execute: list', () => {
  it('replace: url + count/worth reply from real rows', () => {
    const out = execute(list({ set: { status: ['ndr'] } }), env('overview'));
    const rows = rowsFor('deliveries', { status: ['ndr'] }, NO_TAGS);
    expect(out.ok).toBe(true);
    expect(out.url).toBe('/deliveries?status=ndr');
    expect(out.reply).toBe(`${rows.length} parcels: Failed delivery. Worth ${moneySpoken(summarise(rows).revenue)}.`);
  });

  it('merge keeps current filters, drops p and order', () => {
    const out = execute(list({ set: { pay: 'cod' }, mode: 'merge' }), env('deliveries', 'status=ndr&p=3&order=10010'));
    expect(out.url).toBe('/deliveries?status=ndr&pay=cod');
    const n = rowsFor('deliveries', { status: ['ndr'], pay: 'cod' }, NO_TAGS).length;
    expect(out.reply.startsWith(`${n} parcel`)).toBe(true);
  });

  it('replace drops current filters; unset removes keys', () => {
    expect(execute(list({ page: 'orders', set: { city: 'Pune' } }), env('orders', 'pay=cod')).url).toBe('/orders?city=Pune');
    expect(execute(list({ unset: ['city'], mode: 'merge' }), env('deliveries', 'city=Pune&pay=cod')).url).toBe('/deliveries?pay=cod');
  });

  it('says "orders" on the orders page', () => {
    const out = execute(list({ page: 'orders', set: { range: '7d' } }), env('overview'));
    expect(out.reply).toMatch(/^\d+ orders?: last 7 days\. Worth /);
  });

  it('rto_rate is computed, not a status filter', () => {
    const out = execute(list({ set: { pay: 'cod' }, ask: 'rto_rate' }), env('overview'));
    const s = summarise(rowsFor('deliveries', { pay: 'cod' }, NO_TAGS));
    expect(s.rtoRate).not.toBeNull();
    expect(out.reply).toBe(`RTO rate is ${((s.rtoRate ?? 0) * 100).toFixed(1)}%: ${s.rto} returned out of ${s.delivered + s.rto} completed, for COD.`);
    expect(query(out.url).get('status')).toBeNull();
  });

  it('group reply names the leaders in order', () => {
    const out = execute(list({ set: { status: ['ndr'], group: 'city' }, ask: 'top' }), env('overview'));
    const g = groupRows(rowsFor('deliveries', { status: ['ndr'] }, NO_TAGS), 'city');
    expect(out.reply.startsWith(`${g[0]?.label} leads with ${g[0]?.count}, then ${g[1]?.label}`)).toBe(true);
  });

  it('a sort names the top row', () => {
    const out = execute(list({ page: 'orders', set: { sort: 'amount.desc' } }), env('overview'));
    const top = rowsFor('orders', { sort: 'amount.desc' }, NO_TAGS)[0]!;
    expect(out.reply).toContain(`Top is order ${top.id}`);
  });

  it('empty result says nothing matches', () => {
    const out = execute(list({ set: { min: 9_999_999 } }), env('overview'));
    expect(out.reply).toMatch(/^Nothing matches /);
  });
});

describe('execute: order', () => {
  const ndr = ORDERS.find((o) => o.status === 'ndr' && o.reason);
  const rto = ORDERS.find((o) => (o.status === 'rto' || o.status === 'rto_delivered') && o.reason);

  it('unknown id fails', () => {
    expect(execute({ kind: 'order', id: 99999 }, env('overview'))).toMatchObject({ ok: false, reply: "I can't find order 99999." });
  });

  it('keeps the current path and params and sets order', () => {
    const o = ORDERS[0]!;
    const out = execute({ kind: 'order', id: o.id }, env('deliveries', 'status=ndr&p=2'));
    expect(out.url).toBe(`/deliveries?status=ndr&p=2&order=${o.id}`);
    expect(out.reply.startsWith(`Order ${o.id}, ${o.city}, `)).toBe(true);
  });

  it('why gives the real reason and attempts', () => {
    expect(ndr).toBeDefined();
    const out = execute({ kind: 'order', id: ndr!.id, ask: 'why' }, env('overview'));
    expect(out.reply).toContain(`It failed because: ${ndr!.reason!.replace(/\.$/, '')}, after ${ndr!.attempts} attempt`);
    expect(out.reply).toContain(`Failed delivery with ${ndr!.courier}`);
  });

  it('where gives the last scan', () => {
    const o = ORDERS.find((x) => x.status === 'in_transit')!;
    const last = o.scans[o.scans.length - 1]!;
    const out = execute({ kind: 'order', id: o.id, ask: 'where' }, env('overview'));
    expect(out.reply).toContain(`Last scan: ${last.text.replace(/\.$/, '')} at ${last.place}`);
  });

  it('id -1 resolves to the open order panel', () => {
    expect(rto).toBeDefined();
    const out = execute({ kind: 'order', id: -1, ask: 'why' }, env('deliveries', `status=rto&order=${rto!.id}`));
    expect(out.ok).toBe(true);
    expect(out.reply).toContain(`Order ${rto!.id}`);
    expect(out.reply).toContain('It came back because');
    expect(execute({ kind: 'order', id: -1, ask: 'why' }, env('deliveries')).ok).toBe(false);
  });

  it('parse + execute: "why did it come back" with the panel open', () => {
    const cmd = parse('Why did it come back?', { page: 'deliveries', filters: {}, drawerOpen: true });
    const out = execute(cmd, env('deliveries', `order=${rto!.id}`));
    expect(out.reply).toContain(rto!.reason!.replace(/\.$/, ''));
  });
});

describe('execute: nth', () => {
  it('opens the nth row of the page shown, respecting p', () => {
    const rows = rowsFor('deliveries', {}, NO_TAGS);
    expect(rows.length).toBeGreaterThan(PAGE_SIZE + 1);
    const out = execute({ kind: 'nth', n: 2 }, env('deliveries', 'p=2'));
    expect(query(out.url).get('order')).toBe(String(rows[PAGE_SIZE + 1]!.id));
    const first = execute({ kind: 'nth', n: 1 }, env('deliveries'));
    expect(query(first.url).get('order')).toBe(String(rows[0]!.id));
  });

  it('last = last row on this page; off a list page fails', () => {
    const rows = rowsFor('orders', { pay: 'cod' }, NO_TAGS);
    const out = execute({ kind: 'nth', n: -1 }, env('orders', 'pay=cod'));
    expect(query(out.url).get('order')).toBe(String(rows[Math.min(PAGE_SIZE, rows.length) - 1]!.id));
    expect(execute({ kind: 'nth', n: 1 }, env('inventory')).ok).toBe(false);
  });

  it('beyond the page fails', () => {
    expect(execute({ kind: 'nth', n: 30 }, env('deliveries')).ok).toBe(false);
  });
});

describe('execute: tag', () => {
  it('guards over 200 rows', () => {
    const n = rowsFor('orders', {}, NO_TAGS).length;
    expect(n).toBeGreaterThan(200);
    expect(execute({ kind: 'tag', tag: 'reattempt' }, env('orders'))).toMatchObject({ ok: false, reply: `That is ${n} orders. Narrow it down first.` });
  });

  it('tags every row of the current filter set, across pages', () => {
    const rows = rowsFor('deliveries', { status: ['ndr'] }, NO_TAGS);
    expect(rows.length).toBeLessThanOrEqual(200);
    const out = execute({ kind: 'tag', tag: 'reattempt' }, env('deliveries', 'status=ndr&p=2'));
    expect(out.effect).toEqual({ type: 'tag', tag: 'reattempt', ids: rows.map((r) => r.id) });
    expect(out.reply).toBe(`Marked ${rows.length} parcels for reattempt.`);
  });

  it('with a panel open, tags only that order', () => {
    const id = ORDERS[3]!.id;
    const out = execute({ kind: 'tag', tag: 'call' }, env('orders', `order=${id}`));
    expect(out.effect).toEqual({ type: 'tag', tag: 'call', ids: [id] });
  });

  it('fails off the list pages', () => {
    expect(execute({ kind: 'tag', tag: 'call' }, env('overview')).ok).toBe(false);
  });
});

describe('execute: remove, clear, paging, nav', () => {
  it('remove deletes keys and replies like a list', () => {
    const out = execute({ kind: 'remove', keys: ['city'] }, env('deliveries', 'city=Jaipur&pay=cod&p=2'));
    expect(out.url).toBe('/deliveries?pay=cod');
    expect(out.reply).toMatch(/^\d+ parcels?: COD\./);
    expect(execute({ kind: 'remove', keys: ['courier'] }, env('deliveries', 'pay=cod')).ok).toBe(false);
  });

  it('clear goes to the bare page', () => {
    expect(execute({ kind: 'control', what: 'clear' }, env('orders', 'pay=cod')).url).toBe('/orders');
  });

  it('next / prev change p, clamped', () => {
    const pages = Math.ceil(rowsFor('deliveries', {}, NO_TAGS).length / PAGE_SIZE);
    const out = execute({ kind: 'control', what: 'next' }, env('deliveries'));
    expect(out.url).toBe('/deliveries?p=2');
    expect(out.reply).toBe(`Page 2 of ${pages}.`);
    expect(execute({ kind: 'control', what: 'prev' }, env('deliveries', 'p=2')).url).toBe('/deliveries');
    expect(execute({ kind: 'control', what: 'prev' }, env('deliveries')).url).toBeUndefined();
    expect(execute({ kind: 'control', what: 'next' }, env('deliveries', `p=${pages}`)).url).toBeUndefined();
  });

  it('next with the panel open moves to the next row, onto the next page if needed', () => {
    const rows = rowsFor('deliveries', {}, NO_TAGS);
    const at = rows[PAGE_SIZE - 1]!;
    const out = execute({ kind: 'control', what: 'next' }, env('deliveries', `order=${at.id}`));
    const q = query(out.url);
    expect(q.get('order')).toBe(String(rows[PAGE_SIZE]!.id));
    expect(q.get('p')).toBe('2');
    const back = execute({ kind: 'control', what: 'prev' }, env('deliveries', `order=${rows[1]!.id}`));
    expect(query(back.url).get('order')).toBe(String(rows[0]!.id));
  });

  it('close drops order; back goes back; export/theme are effects', () => {
    expect(execute({ kind: 'control', what: 'close' }, env('deliveries', 'status=ndr&order=10010')).url).toBe('/deliveries?status=ndr');
    expect(execute({ kind: 'control', what: 'back' }, env('orders')).back).toBe(true);
    expect(execute({ kind: 'control', what: 'export' }, env('orders')).effect).toEqual({ type: 'export' });
    expect(execute({ kind: 'control', what: 'dark' }, env('orders')).effect).toEqual({ type: 'theme', value: 'dark' });
  });

  it('inventory, campaigns and report replies come from the data', () => {
    const low = inventoryRows().filter((r) => r.low);
    const inv = execute({ kind: 'nav', page: 'inventory', params: { low: '1' } }, env('overview'));
    expect(inv.url).toBe('/inventory?low=1');
    if (low[0]) expect(inv.reply).toContain(`${low[0].product.name} has ${low[0].daysCover}`);

    const best = campaignRows('meta')[0]!;
    const camp = execute({ kind: 'nav', page: 'campaigns', params: { channel: 'meta' } }, env('overview'));
    expect(camp.reply).toBe(`Best ROAS is ${best.name} on Meta at ${best.roas.toFixed(1)}x.`);

    const r = reportFor('today');
    const rep = execute({ kind: 'nav', page: 'report', params: { range: 'today' } }, env('overview'));
    expect(rep.reply.startsWith(`Today so far: ${r.orders} order`)).toBe(true);
  });

  it('unknown is a gentle failure', () => {
    expect(execute({ kind: 'unknown' }, env('overview'))).toMatchObject({ ok: false });
  });
});

describe('the headline chain end to end', () => {
  it('failed deliveries -> only COD -> last week -> which city -> first -> why', () => {
    let page: Page = 'overview';
    let params = new URLSearchParams();
    const say = (text: string) => {
      const ctx = { page, filters: readFilters(params), drawerOpen: params.has('order') };
      const out = execute(parse(text, ctx), { page, params, tags: NO_TAGS });
      if (out.url) {
        const [path, q] = out.url.split('?');
        page = path === '/deliveries' ? 'deliveries' : path === '/orders' ? 'orders' : page;
        params = new URLSearchParams(q ?? '');
      }
      return out;
    };
    say('Show failed deliveries.');
    expect(page).toBe('deliveries');
    say('Only COD.');
    say('What about last week?');
    expect(params.toString()).toBe('status=ndr&pay=cod&range=last_week');
    const top = say('Which city has the most?');
    expect(params.get('group')).toBe('city');
    const rows = rowsFor('deliveries', readFilters(params), NO_TAGS);
    if (rows.length) {
      expect(top.reply).toContain(groupRows(rows, 'city')[0]!.label);
      say('Open the first one.');
      expect(params.get('order')).toBe(String(rows[0]!.id));
      const why = say('Why did it fail?');
      expect(why.ok).toBe(true);
      expect(why.reply).toContain(`Order ${rows[0]!.id}`);
    }
  });
});

describe('execute: journeys', () => {
  const SAID = "When a COD delivery fails twice, WhatsApp the customer asking what time tomorrow works, and if they don't reply in a day add them to the call list.";

  it('create saves a draft, opens it and reads the summary', async () => {
    const { getJourneys } = await import('../journeys/store');
    const out = execute({ kind: 'journey_create', said: SAID }, env('overview'));
    const j = getJourneys()[0]!;
    expect(out.ok).toBe(true);
    expect(out.url).toBe(`/journeys?j=${j.id}`);
    expect(j.status).toBe('draft');
    expect(out.reply).toMatch(/^When a COD delivery fails after 2 or more attempts, Brik .* It is a draft\. Say 'turn it on' when it looks right\.$/);
    expect(out.effect).toEqual({ type: 'journey', id: j.id, change: 'created' });
  });

  it('edit, preview, live, pause, delete act on ?j=', async () => {
    const { getJourneys } = await import('../journeys/store');
    const { preview } = await import('../journeys/model');
    execute({ kind: 'journey_create', said: SAID }, env('overview'));
    const id = getJourneys()[0]!.id;
    const at = env('journeys', `j=${id}`);

    const edit = execute(parse('only Delhivery', { page: 'journeys', filters: {}, drawerOpen: false, journeyId: id }), at);
    expect(edit.reply).toBe('It now applies to COD parcels, Delhivery, 2 or more attempts.');
    expect(getJourneys().find((j) => j.id === id)?.steps[0]).toMatchObject({ audience: { courier: 'Delhivery' } });

    const p = preview(getJourneys().find((j) => j.id === id)!);
    const pv = execute({ kind: 'journey_preview' }, at);
    if (p.matched) expect(pv.reply.startsWith(`${p.matched} customer`)).toBe(true);
    else expect(pv.reply).toBe('Nobody in the last 7 days would have got this.');

    const live = execute({ kind: 'journey_status', status: 'live' }, at);
    expect(live.reply).toContain('This is a demo, so no message is actually sent.');
    expect(getJourneys().find((j) => j.id === id)?.status).toBe('live');
    execute({ kind: 'journey_status', status: 'paused' }, at);
    expect(getJourneys().find((j) => j.id === id)?.status).toBe('paused');
    const del = execute({ kind: 'journey_status', status: 'deleted' }, at);
    expect(del.url).toBe('/journeys');
    expect(getJourneys().some((j) => j.id === id)).toBe(false);
  });

  it('needs an open journey', () => {
    expect(execute({ kind: 'journey_status', status: 'live' }, env('journeys')).ok).toBe(false);
    expect(execute({ kind: 'journey_edit', said: 'only COD' }, env('journeys', 'j=nope')).ok).toBe(false);
  });

  it('open by name, and the list', async () => {
    const { getJourneys } = await import('../journeys/store');
    execute({ kind: 'journey_create', said: 'When a parcel is stuck for more than 3 days, tell the team and message the customer that we are checking.' }, env('overview'));
    const stuck = getJourneys()[0]!;
    expect(execute({ kind: 'journey_open', name: 'stuck parcel' }, env('overview')).url).toBe(`/journeys?j=${stuck.id}`);
    const all = execute({ kind: 'journey_open', name: '' }, env('overview'));
    expect(all.url).toBe('/journeys');
    expect(all.reply).toMatch(/^\d+ journeys?, \d+ live\.$/);
    expect(execute({ kind: 'journey_open', name: 'zebra' }, env('overview')).ok).toBe(false);
  });

  it('close on the journeys page drops j', () => {
    expect(execute({ kind: 'control', what: 'close' }, env('journeys', 'j=abc')).url).toBe('/journeys');
  });
});

describe('execute: WhatsApp campaigns', () => {
  const SAID = 'Create a WhatsApp campaign for customers who bought rugs last month with 10% off.';

  it('create saves a draft and reads the summary', async () => {
    const { getBroadcasts } = await import('../broadcasts/store');
    const { audience } = await import('../broadcasts/model');
    const out = execute({ kind: 'broadcast_create', said: SAID }, env('overview'));
    const b = getBroadcasts()[0]!;
    const n = audience(b.segment).length;
    expect(out.url).toBe(`/campaigns?c=${b.id}`);
    expect(out.reply).toBe(`Draft ready: ${n} customers who bought a Jute Area Rug last month get 10% off with code RUG10. Say 'send it tomorrow at 10' or 'make it shorter'.`);
    expect(out.effect).toEqual({ type: 'broadcast', id: b.id, change: 'created' });
  });

  it('edit, preview, schedule, draft, send, delete act on ?c=', async () => {
    const { getBroadcasts } = await import('../broadcasts/store');
    const { audience } = await import('../broadcasts/model');
    execute({ kind: 'broadcast_create', said: SAID }, env('overview'));
    const id = getBroadcasts()[0]!.id;
    const at = env('campaigns', `c=${id}`);
    const ctx = { page: 'campaigns' as const, filters: {}, drawerOpen: false, broadcastId: id };
    const get = () => getBroadcasts().find((b) => b.id === id)!;

    expect(execute(parse('make it 15% off', ctx), at).reply).toBe('Now 15% off with code RUG15.');
    expect(get().code).toBe('RUG15');

    const n = audience(get().segment).length;
    expect(execute(parse('who gets this', ctx), at).reply.startsWith(`${n} customer`)).toBe(true);

    const sch = execute(parse('send it tomorrow at 10 am', ctx), at);
    expect(sch.reply).toMatch(/^Scheduled for tomorrow at 10 am/);
    expect(get().status).toBe('scheduled');
    expect(sch.effect).toMatchObject({ change: 'scheduled' });

    execute(parse('back to draft', ctx), at);
    expect(get().status).toBe('draft');

    const sent = execute(parse('send it now', ctx), at);
    expect(sent.reply).toBe(`Sent to ${n} customers. This is a demo, so nothing actually went out.`);
    expect(get()).toMatchObject({ status: 'sent', stats: { sent: n } });
    expect(execute(parse('make it 20% off', ctx), at).ok).toBe(false);

    execute({ kind: 'broadcast_status', status: 'deleted' }, at);
    expect(getBroadcasts().some((b) => b.id === id)).toBe(false);
  });

  it('the list opens the WhatsApp campaigns', () => {
    const out = execute({ kind: 'broadcast_open', name: '' }, env('overview'));
    expect(out.url).toBe('/campaigns');
    expect(out.reply).toMatch(/^\d+ WhatsApp campaigns?: \d+ sent, \d+ scheduled, \d+ drafts?\.$/);
    expect(execute({ kind: 'broadcast_open', name: 'diwali' }, env('overview')).url).toBe('/campaigns?c=seed-festive');
  });

  it('needs an open campaign; close drops c', () => {
    expect(execute({ kind: 'broadcast_preview' }, env('campaigns')).ok).toBe(false);
    expect(execute({ kind: 'control', what: 'close' }, env('campaigns', 'c=abc')).url).toBe('/campaigns');
  });
});
