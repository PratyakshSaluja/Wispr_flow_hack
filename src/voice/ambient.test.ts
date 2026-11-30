import { describe, expect, it } from 'vitest';
import { addressed, type HeardWhy } from './ambient';
import type { ParseContext } from '../types';

const LIST: ParseContext = { page: 'deliveries', filters: { status: ['ndr'] }, drawerOpen: false };
const HOME: ParseContext = { page: 'overview', filters: {}, drawerOpen: false };
const JOURNEY: ParseContext = { page: 'journeys', filters: {}, drawerOpen: false, journeyId: 'j-1' };

const RUNS: [string, ParseContext, HeardWhy, string][] = [
  // wake word
  ['Brik, show failed deliveries.', HOME, 'wake', 'show failed deliveries.'],
  ['Hey Brik, only COD', LIST, 'wake', 'only COD'],
  ['ok brik what about last week', LIST, 'wake', 'what about last week'],
  ['Okay Brik. Which city has the most?', LIST, 'wake', 'Which city has the most?'],
  ['hey brick open the first one', LIST, 'wake', 'open the first one'],
  ['Brick, how many orders today?', HOME, 'wake', 'how many orders today?'],
  ['hey break show stuck parcels', HOME, 'wake', 'show stuck parcels'],
  ['ok break, RTO rate this month', HOME, 'wake', 'RTO rate this month'],
  ['Only COD, Brik.', LIST, 'wake', 'Only COD'],
  ['Brik, mark these for reattempt.', LIST, 'wake', 'mark these for reattempt.'],
  ['Brik, export this', LIST, 'wake', 'export this'],
  ['Brik turn it on', JOURNEY, 'wake', 'turn it on'],
  ["Brik, when a COD delivery fails, WhatsApp the customer asking what time works", HOME, 'wake', 'when a COD delivery fails, WhatsApp the customer asking what time works'],
  // questions, no wake word
  ['How many orders today?', HOME, 'question', 'How many orders today?'],
  ['Which courier has the most returns?', HOME, 'question', 'Which courier has the most returns?'],
  ['What is our RTO rate for Delhivery?', HOME, 'question', 'What is our RTO rate for Delhivery?'],
  ['Where is order 10042?', HOME, 'question', 'Where is order 10042?'],
  ['kitne parcels atke hain', HOME, 'question', 'kitne parcels atke hain'],
  ['What about last week?', LIST, 'question', 'What about last week?'],
  // instructions, no wake word
  ['Show me COD orders from Jaipur.', HOME, 'command', 'Show me COD orders from Jaipur.'],
  ['Only COD.', LIST, 'command', 'Only COD.'],
  ['Open the second one', LIST, 'command', 'Open the second one'],
  ['Go back', LIST, 'command', 'Go back'],
  ['Jaipur ke COD orders dikhao', HOME, 'command', 'Jaipur ke COD orders dikhao'],
  ['sirf prepaid', LIST, 'command', 'sirf prepaid'],
  ['Remove the city filter', LIST, 'command', 'Remove the city filter'],
];

const IGNORED: [string, ParseContext, HeardWhy][] = [
  // chatter that happens to contain filter words
  ['The delivered ones were fine yesterday.', LIST, 'chatter'],
  ['I think Jaipur orders are slow', HOME, 'chatter'],
  ['Delhivery called again about that parcel', LIST, 'chatter'],
  ['My cousin in Pune ordered a rug last week', HOME, 'chatter'],
  ['COD is such a headache honestly', LIST, 'chatter'],
  ['yeah the stuck ones are a problem', LIST, 'chatter'],
  ['we should talk to Shiprocket tomorrow', HOME, 'chatter'],
  ['lunch is at one today', HOME, 'chatter'],
  ['Returns have been crazy this month', HOME, 'chatter'],
  [
    'So what I was saying is that when we look at the failed deliveries from Mumbai last week there is a pattern',
    LIST,
    'chatter',
  ],
  ['Can you believe how many orders came in on Diwali, it was wild', HOME, 'chatter'],
  ['break the stuck ones down later', HOME, 'chatter'],
  ['the brick wall outside the warehouse is cracked', HOME, 'chatter'],
  ['hello', HOME, 'chatter'],
  ['Brik', HOME, 'chatter'],
  ['Brik, what is the weather', HOME, 'chatter'],
  ['ok see you tomorrow', HOME, 'chatter'],
  ['Kal Jaipur gaya tha', HOME, 'chatter'],
  // data-changing without the wake word
  ['Mark these for reattempt.', LIST, 'needs_wake'],
  ['Add them to the call list', LIST, 'needs_wake'],
  ['sabko reattempt karo', LIST, 'needs_wake'],
  ['Export these', LIST, 'needs_wake'],
  ["When a COD delivery fails twice, WhatsApp the customer asking what time tomorrow works", HOME, 'needs_wake'],
  ['Turn it on', JOURNEY, 'needs_wake'],
  ['Delete this journey', JOURNEY, 'needs_wake'],
  ['Only for COD', JOURNEY, 'needs_wake'],
  ['Make the message friendlier', JOURNEY, 'needs_wake'],
  // WhatsApp campaigns change data too
  ['Create a WhatsApp campaign for customers who bought rugs last month with 10% off', HOME, 'needs_wake'],
  ['Send it now', { page: 'campaigns', filters: {}, drawerOpen: false, broadcastId: 'c-1' }, 'needs_wake'],
  ['Send it tomorrow at 10 am', { page: 'campaigns', filters: {}, drawerOpen: false, broadcastId: 'c-1' }, 'needs_wake'],
  ['Make it 15% off', { page: 'campaigns', filters: {}, drawerOpen: false, broadcastId: 'c-1' }, 'needs_wake'],
  ['Delete this campaign', { page: 'campaigns', filters: {}, drawerOpen: false, broadcastId: 'c-1' }, 'needs_wake'],
];

describe('addressed: runs', () => {
  it.each(RUNS)('%s', (raw, ctx, why, text) => {
    expect(addressed(raw, ctx)).toEqual({ raw, text, run: true, why });
  });
});

describe('addressed: ignored', () => {
  it.each(IGNORED)('%s', (raw, ctx, why) => {
    const h = addressed(raw, ctx);
    expect(h.run).toBe(false);
    expect(h.why).toBe(why);
  });

  it('table sizes', () => {
    expect(RUNS.length + IGNORED.length).toBeGreaterThanOrEqual(40);
    expect(IGNORED.length).toBeGreaterThanOrEqual((RUNS.length + IGNORED.length) / 2);
  });

  it('campaign wake-word runs, and preview is read-only', () => {
    const open: ParseContext = { page: 'campaigns', filters: {}, drawerOpen: false, broadcastId: 'c-1' };
    expect(addressed('Brik, send it tomorrow at 10 am', open)).toMatchObject({ run: true, why: 'wake', text: 'send it tomorrow at 10 am' });
    expect(addressed('Who gets this?', open)).toMatchObject({ run: true, why: 'question' });
  });

  it('who would get this is read-only, so it runs without the wake word', () => {
    expect(addressed('Who would get this?', JOURNEY)).toMatchObject({ run: true, why: 'question' });
  });
});

describe('addressed: natural speech that must run', () => {
  const ctx = { page: 'overview' as const, filters: {}, drawerOpen: false };
  it.each([
    'failed deliveries this week',
    'COD orders from Jaipur',
    'I want to see failed deliveries',
    'can you show me the stuck parcels',
    'check the returns for Delhivery',
    'Break, show failed deliveries',
    'Brake show me COD orders',
    'Bric, mark these for reattempt',
    'okay so which city has the most returns',
  ])('%s', (said) => {
    expect(addressed(said, ctx).run).toBe(true);
  });
});
