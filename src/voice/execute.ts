// Runs a parsed Command against the demo data. Every number in a reply comes from query.ts.
import { runCart } from '../cart/voice';
import { runReturns } from '../returns/voice';
import type { AdChannel, Command, ExecEnv, FilterKey, Filters, ListPage, Order, Outcome, Page, Tag } from '../types';
import { NOW, STATUS_LABEL } from '../data';
import {
  PAGE_PATH, PAGE_SIZE, campaignRows, describeFilters, findOrder, groupRows, inventoryRows, listUrl, money, moneySpoken,
  rangeLabel, readFilters, reportFor, rowsFor, summarise,
} from '../query';
import { buildJourney, editJourney } from '../journeys/build';
import { journeySummary, preview } from '../journeys/model';
import { deleteJourney, getJourneys, saveJourney } from '../journeys/store';
import { buildBroadcast, editBroadcast } from '../broadcasts/build';
import { audience, broadcastSummary, renderBroadcast, simulateStats, whenWords, type Broadcast } from '../broadcasts/model';
import { deleteBroadcast, getBroadcasts, saveBroadcast } from '../broadcasts/store';

export const EXAMPLES: readonly string[] = [
  'Show failed deliveries from the last 7 days',
  'Only COD',
  'What about last week?',
  'Which city has the most?',
  'Open the first one',
  'Why did it come back?',
  'What is our RTO rate for Delhivery?',
  'Parcels stuck for more than 3 days',
  'Mark these for reattempt',
  'Jaipur ke COD orders dikhao',
  "What's running low in stock?",
  'Best ROAS campaign on Meta',
  "How did we do today?",
  'Where is order 10042?',
];

/** Things to say on the Journeys screen. Each one builds or edits a journey. */
/** Things to say on the Campaigns page to make and send WhatsApp campaigns. */
export const BROADCAST_EXAMPLES: readonly string[] = [
  'Create a WhatsApp campaign for customers who bought rugs last month with 10% off.',
  'Send a WhatsApp to everyone in Jaipur who ordered in the last 30 days about the new lamp launch.',
  "Win back customers who haven't ordered in 30 days with free shipping.",
  'Jin customers ne pichle mahine order kiya unko Diwali offer bhejo, 15% off.',
  'Make it friendlier',
  'Who gets this?',
  'Send it tomorrow at 10 am',
];

export const JOURNEY_EXAMPLES: readonly string[] = [
  "When a COD delivery fails twice, WhatsApp the customer asking what time tomorrow works, and if they don't reply in a day add them to the call list.",
  'Two hours after an order is delivered, send a thank you and ask for a review.',
  'Jab bhi koi COD parcel do baar fail ho jaye, customer ko WhatsApp bhejo ki kal kis time aayein, jawab na aaye to call list mein daal do.',
  'Only for Delhivery',
  'Make the message friendlier',
  'Who would get this?',
  'Turn it on',
];

const MAX_TAG = 200;
const isList = (p: Page): p is ListPage => p === 'orders' || p === 'deliveries';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const noun = (page: ListPage, n: number) => (page === 'deliveries' ? plural(n, 'parcel') : plural(n, 'order'));
const fail = (reply: string): Outcome => ({ ok: false, reply });
/** path + query, keeping commas readable ('status=rto,rto_delivered'). */
const withQuery = (page: Page, params: URLSearchParams) => {
  const q = params.toString().replace(/%2C/gi, ',');
  return PAGE_PATH[page] + (q ? `?${q}` : '');
};

export function execute(cmd: Command, env: ExecEnv): Outcome {
  switch (cmd.kind) {
    case 'list': {
      const base: Filters = cmd.mode === 'merge' ? { ...readFilters(env.params), ...cmd.set } : { ...cmd.set };
      for (const k of cmd.unset) delete base[k];
      return listOutcome(cmd.page, base, env, cmd.ask);
    }
    case 'order':
      return orderOutcome(cmd.id, cmd.ask, env);
    case 'nth':
      return nthOutcome(cmd.n, env);
    case 'nav':
      return navOutcome(cmd.page, cmd.params, env);
    case 'tag':
      return tagOutcome(cmd.tag, env);
    case 'remove':
      return removeOutcome(cmd.keys, env);
    case 'control':
      return controlOutcome(cmd.what, env);
    case 'journey_create':
    case 'journey_edit':
    case 'journey_status':
    case 'journey_preview':
    case 'journey_open':
      return journeyOutcome(cmd, env);
    case 'broadcast_create':
    case 'broadcast_edit':
    case 'broadcast_status':
    case 'broadcast_preview':
    case 'broadcast_open':
      return broadcastOutcome(cmd, env);
    case 'mod':
      return cmd.mod === 'returns' ? runReturns(cmd, env) : runCart(cmd, env);
    case 'unknown':
      return fail("I didn't catch that. Try: show failed deliveries from the last 7 days.");
  }
}

// ---------------------------------------------------------------- journeys
// Journey commands write to the journeys store directly (src/journeys/store.ts) and also return a
// `journey` effect so the UI can toast or highlight. The open journey is URL param `j`.

const journeyUrl = (id?: string) => (id ? `${PAGE_PATH.journeys}?j=${encodeURIComponent(id)}` : PAGE_PATH.journeys);

function journeyOutcome(
  cmd: Extract<Command, { kind: 'journey_create' | 'journey_edit' | 'journey_status' | 'journey_preview' | 'journey_open' }>,
  env: ExecEnv,
): Outcome {
  const openId = env.page === 'journeys' ? env.params.get('j') : null;
  const open = openId ? getJourneys().find((j) => j.id === openId) : undefined;
  switch (cmd.kind) {
    case 'journey_create': {
      const j = buildJourney(cmd.said);
      if (!j) return fail("I couldn't tell what should start the journey. Try: when a COD delivery fails, WhatsApp the customer.");
      saveJourney(j);
      return {
        ok: true,
        url: journeyUrl(j.id),
        reply: `${journeySummary(j)} It is a draft. Say 'turn it on' when it looks right.`,
        effect: { type: 'journey', id: j.id, change: 'created' },
      };
    }
    case 'journey_edit': {
      if (!open) return fail('Open a journey first.');
      const r = editJourney(open, cmd.said);
      if (!r) return fail("I couldn't tell what to change. Try: change the wait to 3 hours.");
      if (r.journey !== open) saveJourney(r.journey);
      return { ok: true, url: journeyUrl(open.id), reply: r.reply, effect: { type: 'journey', id: open.id, change: 'edited' } };
    }
    case 'journey_status': {
      if (!open) return fail('Open a journey first.');
      if (cmd.status === 'deleted') {
        deleteJourney(open.id);
        return { ok: true, url: journeyUrl(), reply: `Deleted ${open.name}.`, effect: { type: 'journey', id: open.id, change: 'deleted' } };
      }
      saveJourney({ ...open, status: cmd.status });
      const reply =
        cmd.status === 'live'
          ? `${open.name} is live. This is a demo, so no message is actually sent.`
          : `${open.name} is paused.`;
      return { ok: true, url: journeyUrl(open.id), reply, effect: { type: 'journey', id: open.id, change: cmd.status } };
    }
    case 'journey_preview': {
      if (!open) return fail('Open a journey first, then ask who would get it.');
      const p = preview(open);
      if (p.matched === 0) return { ok: true, reply: 'Nobody in the last 7 days would have got this.' };
      const first = p.sample[0];
      const who = p.matched === 1 ? '1 customer in the last 7 days would have got this.' : `${p.matched} customers in the last 7 days would have got this.`;
      return { ok: true, reply: first ? `${who} First message: ${first.message}` : who };
    }
    case 'journey_open': {
      const all = getJourneys();
      if (!cmd.name) {
        const live = all.filter((j) => j.status === 'live').length;
        const reply = all.length === 0
          ? 'No journeys yet. Try: when a COD delivery fails, WhatsApp the customer.'
          : `${plural(all.length, 'journey')}, ${live} live.`;
        return { ok: true, url: journeyUrl(), reply };
      }
      const best = bestByWords(all, cmd.name);
      if (!best) return fail(`I can't find a journey called ${cmd.name}.`);
      return { ok: true, url: journeyUrl(best.id), reply: `${best.name}, ${best.status}. ${journeySummary(best)}` };
    }
  }
}

// ---------------------------------------------------------------- WhatsApp campaigns
// Same pattern as journeys: execute writes to the broadcasts store and returns a `broadcast` effect.
// The open campaign is URL param `c` on /campaigns. Nothing is ever sent; "send" simulates results.

const campaignUrl = (id?: string) => (id ? `${PAGE_PATH.campaigns}?c=${encodeURIComponent(id)}` : PAGE_PATH.campaigns);
const NEXT_STEP = " Say 'send it tomorrow at 10' or 'make it shorter'.";

function broadcastOutcome(
  cmd: Extract<Command, { kind: 'broadcast_create' | 'broadcast_edit' | 'broadcast_status' | 'broadcast_preview' | 'broadcast_open' }>,
  env: ExecEnv,
): Outcome {
  const openId = env.page === 'campaigns' ? env.params.get('c') : null;
  const open = openId ? getBroadcasts().find((b) => b.id === openId) : undefined;
  switch (cmd.kind) {
    case 'broadcast_create': {
      const b = buildBroadcast(cmd.said);
      if (!b) return fail("I couldn't tell who the campaign is for. Try: send a WhatsApp to customers in Jaipur with 10% off.");
      saveBroadcast(b);
      return { ok: true, url: campaignUrl(b.id), reply: `Draft ready: ${broadcastSummary(b)}${NEXT_STEP}`, effect: { type: 'broadcast', id: b.id, change: 'created' } };
    }
    case 'broadcast_edit': {
      if (!open) return fail('Open a campaign first.');
      const r = editBroadcast(open, cmd.said);
      if (!r) return fail("I couldn't tell what to change. Try: make it 15% off, or only Jaipur.");
      if (r.broadcast === open) return { ok: false, reply: r.reply };
      saveBroadcast(r.broadcast);
      const change = r.broadcast.status !== open.status ? r.broadcast.status : 'edited';
      return { ok: true, url: campaignUrl(open.id), reply: r.reply, effect: { type: 'broadcast', id: open.id, change } };
    }
    case 'broadcast_status': {
      if (!open) return fail('Open a campaign first.');
      if (cmd.status === 'deleted') {
        deleteBroadcast(open.id);
        return { ok: true, url: campaignUrl(), reply: `Deleted ${open.name}.`, effect: { type: 'broadcast', id: open.id, change: 'deleted' } };
      }
      if (open.status === 'sent') return fail('That campaign has already gone out.');
      let next: Broadcast;
      let reply: string;
      if (cmd.status === 'scheduled') {
        if (!cmd.sendAt) return fail('When should it go out? Try: send it tomorrow at 10 am.');
        next = { ...open, status: 'scheduled', sendAt: cmd.sendAt };
        reply = `Scheduled for ${whenWords(cmd.sendAt)}: ${plural(audience(open.segment).length, 'customer')}. Say 'send it now' to send it right away.`;
      } else if (cmd.status === 'sent') {
        const stats = simulateStats(open);
        next = { ...open, status: 'sent', sendAt: NOW.toISOString(), stats };
        reply = `Sent to ${plural(stats.sent, 'customer')}. This is a demo, so nothing actually went out.`;
      } else {
        next = { ...open, status: 'draft' };
        delete next.sendAt;
        reply = 'Back to draft. It will not go out until you schedule or send it.';
      }
      saveBroadcast(next);
      return { ok: true, url: campaignUrl(open.id), reply, effect: { type: 'broadcast', id: open.id, change: cmd.status } };
    }
    case 'broadcast_preview': {
      if (!open) return fail('Open a campaign first, then ask who gets it.');
      const people = audience(open.segment);
      const first = people[0];
      if (!first) return { ok: true, reply: 'Nobody matches this campaign yet. Try: for everyone, or only Jaipur.' };
      return { ok: true, reply: `${plural(people.length, 'customer')} get this. First message: ${renderBroadcast(open, first)}` };
    }
    case 'broadcast_open': {
      const all = getBroadcasts();
      if (!cmd.name) {
        const count = (st: Broadcast['status']) => all.filter((b) => b.status === st).length;
        return {
          ok: true,
          url: PAGE_PATH.campaigns,
          reply: `${plural(all.length, 'WhatsApp campaign')}: ${count('sent')} sent, ${count('scheduled')} scheduled, ${plural(count('draft'), 'draft')}.`,
        };
      }
      const best = bestByWords(all, cmd.name);
      if (!best) return fail(`I can't find a WhatsApp campaign called ${cmd.name}.`);
      return { ok: true, url: campaignUrl(best.id), reply: `${best.name}, ${best.status}. ${broadcastSummary(best)}` };
    }
  }
}

/** The item whose name (or description) shares the most words with what was said. */
function bestByWords<T extends { name: string; said: string }>(all: readonly T[], name: string): T | undefined {
  const words = name.toLowerCase().split(/\s+/).filter((w) => w.length > 2).map((w) => w.replace(/(?:ies|s|ed|ing)$/, ''));
  let best: T | undefined;
  let score = 0;
  for (const j of all) {
    const hay = `${j.name} ${j.said}`.toLowerCase();
    const sc = words.filter((w) => hay.includes(w)).length;
    if (sc > score) {
      best = j;
      score = sc;
    }
  }
  return best;
}


// ---------------------------------------------------------------- lists

function listOutcome(page: ListPage, f: Filters, env: ExecEnv, ask?: Extract<Command, { kind: 'list' }>['ask']): Outcome {
  return { ok: true, url: listUrl(page, f), reply: listReply(page, f, env, ask) };
}

function listReply(page: ListPage, f: Filters, env: ExecEnv, ask?: Extract<Command, { kind: 'list' }>['ask']): string {
  const rows = rowsFor(page, f, env.tags);
  const chips = describeFilters(f).join(', ');
  const s = summarise(rows);

  if (ask === 'rto_rate') {
    const done = s.delivered + s.rto;
    if (s.rtoRate === null) return `No completed ${page === 'deliveries' ? 'parcels' : 'orders'}${chips ? ` for ${chips}` : ''} yet, so no RTO rate.`;
    return `RTO rate is ${(s.rtoRate * 100).toFixed(1)}%: ${s.rto} returned out of ${done} completed${chips ? `, for ${chips}` : ''}.`;
  }
  if (rows.length === 0) return chips ? `Nothing matches ${chips}.` : 'Nothing to show here.';

  if (f.group) {
    const g = groupRows(rows, f.group);
    const [a, b, c] = g;
    if (a && !b) return `Only ${a.label}, with ${a.count}.`;
    if (a && b && !c) return `${a.label} leads with ${a.count}, then ${b.label} with ${b.count}.`;
    if (a && b && c) return `${a.label} leads with ${a.count}, then ${b.label} ${b.count} and ${c.label} ${c.count}.`;
  }

  const head = `${noun(page, rows.length)}${chips ? `: ${chips}` : ''}.`;
  if (ask === 'revenue') return `${moneySpoken(s.revenue)} across ${noun(page, rows.length)}${chips ? `: ${chips}` : ''}.`;
  const first = rows[0];
  const lead =
    first && f.sort?.startsWith('amount') ? ` ${f.sort === 'amount.desc' ? 'Top' : 'Lowest'} is order ${first.id} at ${money(first.amount)}.`
    : first && f.sort === 'attempts.desc' ? ` Order ${first.id} has the most, ${plural(first.attempts, 'attempt')}.`
    : '';
  return `${head} Worth ${moneySpoken(s.revenue)}.${lead}`;
}

// ---------------------------------------------------------------- orders

function ago(iso: string): string {
  const days = Math.floor((NOW.getTime() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) {
    const hours = Math.max(1, Math.floor((NOW.getTime() - Date.parse(iso)) / 3_600_000));
    return hours === 1 ? 'about an hour ago' : `${hours} hours ago`;
  }
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

function orderLine(o: Order): string {
  const head = `Order ${o.id}, ${o.city}, ${o.payment === 'cod' ? 'COD' : 'prepaid'} ${money(o.amount)}`;
  if (o.status === 'pending' || o.status === 'cancelled') return `${head}: ${STATUS_LABEL[o.status]}.`;
  return `${head}: ${STATUS_LABEL[o.status]} with ${o.courier}.`;
}

function whyLine(o: Order): string {
  const att = plural(o.attempts, 'attempt');
  if (o.reason) {
    const verb = o.status === 'ndr' ? 'failed' : 'came back';
    return `It ${verb} because: ${o.reason.replace(/\.$/, '')}, after ${att}.`;
  }
  if (o.status === 'delivered') return 'Nothing went wrong: it was delivered.';
  return `No failure on record. It is ${STATUS_LABEL[o.status].toLowerCase()}.`;
}

function whereLine(o: Order): string {
  const last = o.scans[o.scans.length - 1];
  if (!last || o.status === 'pending') return 'No courier scans yet: it has not shipped.';
  return `Last scan: ${last.text.replace(/\.$/, '')} at ${last.place}, ${ago(last.at)}.`;
}

/** id -1 means "the order whose panel is open" (see parse.ts). */
function orderOutcome(id: number, ask: 'why' | 'where' | undefined, env: ExecEnv): Outcome {
  let target = id;
  if (id === -1) {
    target = Number(env.params.get('order'));
    if (!target) return fail('Open an order first, or say its number.');
  }
  const o = findOrder(target);
  if (!o) return fail(`I can't find order ${target}.`);
  const params = new URLSearchParams(env.params);
  params.set('order', String(o.id));
  const extra = ask === 'why' ? ` ${whyLine(o)}` : ask === 'where' ? ` ${whereLine(o)}` : '';
  return { ok: true, url: withQuery(env.page, params), reply: orderLine(o) + extra };
}

function currentRows(page: ListPage, env: ExecEnv): Order[] {
  return rowsFor(page, readFilters(env.params), env.tags);
}
function currentPageNo(env: ExecEnv, total: number): number {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const p = Math.floor(Number(env.params.get('p')) || 1);
  return Math.min(Math.max(1, p), pages);
}

function nthOutcome(n: number, env: ExecEnv): Outcome {
  if (!isList(env.page)) return fail('Open Orders or Deliveries first, then say which one.');
  const rows = currentRows(env.page, env);
  const p = currentPageNo(env, rows.length);
  const shown = rows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  const row = n === -1 ? shown[shown.length - 1] : shown[n - 1];
  if (!row) return fail(shown.length ? `There are only ${shown.length} on this page.` : 'This list is empty.');
  return orderOutcome(row.id, undefined, env);
}

// ---------------------------------------------------------------- other screens

const CHANNEL_NAME: Record<AdChannel, string> = { meta: 'Meta', amazon: 'Amazon', whatsapp: 'WhatsApp' };

function navOutcome(page: Page, params: Record<string, string>, env: ExecEnv): Outcome {
  const q = new URLSearchParams(params).toString();
  const url = PAGE_PATH[page] + (q ? `?${q}` : '');
  return { ok: true, url, reply: navReply(page, params, env) };
}

function navReply(page: Page, params: Record<string, string>, env: ExecEnv): string {
  switch (page) {
    case 'inventory': {
      const rows = inventoryRows();
      if (params.product) {
        const r = rows.find((x) => x.product.sku === params.product);
        if (r) {
          const cover = r.daysCover === null ? 'no sales this week' : `about ${plural(r.daysCover, 'day')} of cover`;
          return `${r.product.name}: ${r.product.stock} in stock, ${cover}.`;
        }
      }
      const low = rows.filter((r) => r.low);
      const worst = low[0];
      if (!worst) return `Nothing is running low. All ${rows.length} products have 10 or more days of stock.`;
      const lead = low.length === 1 ? '1 product is running low.' : `${low.length} products are running low.`;
      return `${lead} ${worst.product.name} has ${plural(worst.daysCover ?? 0, 'day')} of stock left.`;
    }
    case 'campaigns': {
      const channel = params.channel as AdChannel | undefined;
      const sort = params.sort ?? 'roas.desc';
      const rows = campaignRows(channel && CHANNEL_NAME[channel] ? channel : undefined, sort);
      const top = rows[0];
      if (!top) return 'No campaigns on that channel.';
      const [metric, dir] = sort.split('.');
      const where = `${top.name} on ${CHANNEL_NAME[top.channel]}`;
      const best = dir === 'asc' ? 'Lowest' : 'Best';
      if (metric === 'spend') return `${where} ${dir === 'asc' ? 'spent the least' : 'spent the most'}: ${moneySpoken(top.spend)}, at ${top.roas.toFixed(1)}x ROAS.`;
      if (metric === 'revenue') return `${where} ${dir === 'asc' ? 'brought in the least' : 'brought in the most'}: ${moneySpoken(top.revenue)}.`;
      if (metric === 'orders') return `${where} ${dir === 'asc' ? 'got the fewest orders' : 'got the most orders'}: ${top.orders}.`;
      return `${best} ROAS is ${where} at ${top.roas.toFixed(1)}x.`;
    }
    case 'report': {
      const range = params.range ?? 'today';
      const r = reportFor(range);
      const label = range === 'today' ? 'Today so far' : cap(rangeLabel(range));
      return `${label}: ${plural(r.orders, 'order')} worth ${moneySpoken(r.revenue)}. ${r.shipped} shipped, ${r.delivered} delivered, ${plural(r.ndr, 'failed delivery', 'failed deliveries')}, ${plural(r.rto, 'return')}.`;
    }
    case 'overview': {
      const range = params.range ?? '7d';
      const r = reportFor(range);
      const rate = summarise(rowsFor('orders', { range }, env.tags)).rtoRate;
      const rto = rate === null ? '' : `, RTO rate ${(rate * 100).toFixed(1)}%`;
      return `${cap(rangeLabel(range))}: ${plural(r.orders, 'order')} worth ${moneySpoken(r.revenue)}${rto}, ${plural(r.stuck, 'parcel')} stuck.`;
    }
    case 'orders':
    case 'deliveries':
      return listReply(page, readFilters(new URLSearchParams(params)), env);
    case 'returns':
      return runReturns({ kind: 'mod', mod: 'returns', act: 'show', args: params }, env).reply;
    case 'cart':
      return runCart({ kind: 'mod', mod: 'cart', act: 'show', args: params }, env).reply;
    case 'journeys': {
      const n = getJourneys().length;
      return n ? `${plural(n, 'journey')}.` : 'No journeys yet. Describe one, like: when a COD delivery fails, WhatsApp the customer.';
    }
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- tag, remove, controls

function tagOutcome(tag: Tag, env: ExecEnv): Outcome {
  const open = findOrder(Number(env.params.get('order')));
  let ids: number[];
  if (open) ids = [open.id];
  else if (isList(env.page)) {
    const rows = currentRows(env.page, env);
    if (rows.length === 0) return fail('There is nothing on this list to mark.');
    if (rows.length > MAX_TAG) return fail(`That is ${noun(env.page, rows.length)}. Narrow it down first.`);
    ids = rows.map((r) => r.id);
  } else return fail('Open a list or an order first.');

  const what = open ? `order ${open.id}` : noun(env.page as ListPage, ids.length);
  const reply =
    tag === 'reattempt'
      ? `Marked ${what} for reattempt.`
      : open ? `Added order ${open.id}'s customer to the call list.` : `Added ${plural(ids.length, 'customer')} to the call list.`;
  return { ok: true, reply, effect: { type: 'tag', ids, tag } };
}

const KEY_WORD: Partial<Record<FilterKey, string>> = { pay: 'payment', min: 'amount', max: 'amount', range: 'date', stuck: 'stuck' };

function removeOutcome(keys: FilterKey[], env: ExecEnv): Outcome {
  if (!isList(env.page)) return fail('There are no filters on this screen.');
  const f = readFilters(env.params);
  const present = keys.filter((k) => f[k] !== undefined);
  if (present.length === 0) return fail(`There is no ${KEY_WORD[keys[0] ?? 'status'] ?? keys[0] ?? ''} filter on.`);
  for (const k of keys) delete f[k];
  return listOutcome(env.page, f, env);
}

function controlOutcome(what: Extract<Command, { kind: 'control' }>['what'], env: ExecEnv): Outcome {
  switch (what) {
    case 'help':
      return { ok: true, reply: 'Here are some things you can say.', effect: { type: 'help' } };
    case 'clear':
      if (isList(env.page)) return { ok: true, url: PAGE_PATH[env.page], reply: `Cleared. ${listReply(env.page, {}, env)}` };
      return { ok: true, url: PAGE_PATH[env.page], reply: 'Cleared.' };
    case 'back':
      return { ok: true, back: true, reply: 'Going back.' };
    case 'close': {
      const key = env.params.has('order') ? 'order'
        : env.page === 'journeys' && env.params.has('j') ? 'j'
        : env.page === 'campaigns' && env.params.has('c') ? 'c'
        : env.page === 'returns' && env.params.has('r') ? 'r' : null;
      if (!key) return { ok: true, reply: 'Nothing is open.' };
      const params = new URLSearchParams(env.params);
      params.delete(key);
      return { ok: true, url: withQuery(env.page, params), reply: 'Closed.' };
    }
    case 'dark':
    case 'light':
      return { ok: true, reply: `${what === 'dark' ? 'Dark' : 'Light'} mode on.`, effect: { type: 'theme', value: what } };
    case 'export':
      if (!isList(env.page)) return fail('Export works on Orders and Deliveries.');
      return { ok: true, reply: `Downloading ${noun(env.page, currentRows(env.page, env).length)} as a CSV.`, effect: { type: 'export' } };
    case 'repeat':
      return { ok: true, reply: 'Saying that again.', effect: { type: 'repeat' } };
    case 'mute':
      return { ok: true, reply: 'Voice replies off.', effect: { type: 'voice', on: false } };
    case 'unmute':
      return { ok: true, reply: 'Voice replies on.', effect: { type: 'voice', on: true } };
    case 'down':
    case 'up':
      return { ok: true, reply: what === 'down' ? 'Scrolling down.' : 'Scrolling up.', effect: { type: 'scroll', dir: what } };
    case 'next':
    case 'prev':
      return step(what === 'next' ? 1 : -1, env);
  }
}

/** next / previous: the next order when a panel is open, otherwise the next page of the list. */
function step(dir: 1 | -1, env: ExecEnv): Outcome {
  if (!isList(env.page)) return fail('Next and previous work on Orders and Deliveries.');
  const rows = currentRows(env.page, env);
  const params = new URLSearchParams(env.params);
  const openId = Number(env.params.get('order'));
  if (openId) {
    const i = rows.findIndex((r) => r.id === openId);
    if (i === -1) return fail('This order is not in the current list.');
    const target = rows[i + dir];
    if (!target) return fail(dir === 1 ? 'That was the last one.' : 'That was the first one.');
    params.set('order', String(target.id));
    const p = Math.floor((i + dir) / PAGE_SIZE) + 1;
    if (p > 1) params.set('p', String(p));
    else params.delete('p');
    return { ok: true, url: withQuery(env.page, params), reply: orderLine(target) };
  }
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const cur = currentPageNo(env, rows.length);
  const next = Math.min(Math.max(1, cur + dir), pages);
  if (next === cur) return { ok: true, reply: dir === 1 ? 'You are on the last page.' : 'You are on the first page.' };
  if (next > 1) params.set('p', String(next));
  else params.delete('p');
  return { ok: true, url: withQuery(env.page, params), reply: `Page ${next} of ${pages}.` };
}
