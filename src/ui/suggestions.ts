import { cartSuggestions } from '../cart/voice';
import { returnsSuggestions } from '../returns/voice';
import { ORDERS, PRODUCTS } from '../data';
import { BROADCAST_EXAMPLES, EXAMPLES, JOURNEY_EXAMPLES } from '../voice/execute';
import type { Page } from '../types';

/** Things worth saying next, given where the user is. All of them parse with the rule engine. */
export function suggestionsFor(page: Page, params: URLSearchParams): string[] {
  if (params.has('order')) {
    return ['why did it come back', 'where is it', 'next one', 'mark for reattempt', 'call this customer', 'close'];
  }
  const hasFilters = [...params.keys()].some((k) => k !== 'p' && k !== 'order');
  const kws = PRODUCTS[0]?.keywords ?? [];
  const kw = kws.find((k) => k.endsWith('s')) ?? kws[0];
  switch (page) {
    case 'overview':
      // EXAMPLES is a demo sequence; on a fresh screen show the ones that stand on their own.
      return EXAMPLES.filter((e) => !/^(only|what about|open|mark|why|which city)/i.test(e)).slice(0, 6);
    case 'deliveries':
      return hasFilters
        ? ['only COD', 'what about last week', 'open the first one', 'mark these for reattempt', 'clear filters']
        : ['failed deliveries in the last 7 days', 'stuck parcels', 'out for delivery today', 'returns by city', 'Delhivery only'];
    case 'orders':
      return hasFilters
        ? ['only prepaid', 'above 2000', 'open the first one', 'call these customers', 'export']
        : ['orders today', 'not shipped orders', 'COD orders above 3000', 'top product this month', 'returned orders by city'];
    case 'inventory':
      return ['what is running low', ...(kw ? [`how many ${kw} left`] : []), 'show all stock', 'failed deliveries', 'go back'];
    case 'campaigns':
      if (params.has('c')) return ['only Jaipur', 'make it 15% off', 'make it shorter', 'who gets this', 'send it tomorrow at 10 am'];
      if (params.has('channel') || params.has('sort')) return ['best ROAS on Meta', 'worst campaigns', 'whatsapp ads', 'campaigns by spend'];
      return [...BROADCAST_EXAMPLES.filter((e) => e.length < 80).slice(0, 4), 'best ROAS on Meta'];
    case 'report':
      return ['report for yesterday', 'summary for this week', 'report for this month', 'read that again'];
    case 'returns':
      return returnsSuggestions(params);
    case 'cart':
      return cartSuggestions(params);
    case 'journeys':
      return params.has('j')
        ? ['change the wait to 3 hours', 'only Delhivery', 'add a reminder after 1 day', 'who would get this', 'turn it on']
        : [...JOURNEY_EXAMPLES.filter((e) => e.length < 90 && !/^(only|make|who|turn)/i.test(e)), 'show my journeys'];
  }
}

const sampleId = ORDERS.find((o) => o.status === 'rto')?.id ?? ORDERS[0]?.id ?? 10001;

export const HELP_GROUPS: { title: string; note: string; en: string[]; hi: string[] }[] = [
  {
    title: 'Find orders and parcels',
    note: 'Say what you want to see. Brik picks the screen and the filters.',
    en: ['show failed deliveries from the last 7 days', 'COD orders above 2000 in Jaipur', 'parcels stuck with Delhivery'],
    hi: ['pichle 7 din ke returns dikhao', 'Delhivery ke parcels dikhao', 'aaj ke orders dikhao'],
  },
  {
    title: 'Narrow it down',
    note: 'Follow-ups change the list you are looking at.',
    en: ['only COD', 'what about last week', 'remove COD', 'clear filters'],
    hi: ['sirf prepaid', 'saaf karo'],
  },
  {
    title: 'Ask a question',
    note: 'Brik answers in one line, from the same numbers on screen.',
    en: ['how many orders today', 'RTO rate this month', 'which courier has the most returns'],
    hi: ['kitne parcels atke hain', 'aaj kitne orders'],
  },
  {
    title: 'Open one order',
    note: 'Then ask why it failed or where it is.',
    en: [`order ${sampleId}`, 'open the second one', 'why did it come back', 'next one', 'close'],
    hi: [`order ${sampleId} kahan hai`],
  },
  {
    title: 'Returns and exchanges',
    note: 'Customer returns after delivery. Open a request, then approve it, reject it or offer an exchange.',
    en: ['show return requests', 'why are people returning the rug', 'returns waiting for approval', 'how much do we owe in refunds'],
    hi: ['exchange wale dikhao', 'refund kitna pending hai'],
  },
  {
    title: 'Cart analytics',
    note: 'How your cart converts, where shoppers leave, and what add-ons earn.',
    en: ['how is my cart converting', 'where are people dropping off', 'abandoned carts above 2000', 'which add-on works best'],
    hi: ['cart conversion kitna hai', 'abandoned cart dikhao'],
  },
  {
    title: 'Act on what you see',
    note: 'Works on the open order, or every row of the current list.',
    en: ['mark these for reattempt', 'reattempt all', 'call these customers', 'export'],
    hi: [],
  },
  {
    title: 'WhatsApp campaigns',
    note: 'One-off messages to a group. Say who and what; then edit it by talking. Demo: nothing is sent.',
    en: [
      'Create a WhatsApp campaign for customers who bought rugs last month with 10% off.',
      'only Jaipur',
      'make it 15% off',
      'make it shorter',
      'who gets this',
      'send it tomorrow at 10 am',
      'show my campaigns',
    ],
    hi: ['Jin customers ne pichle mahine order kiya unko Diwali offer bhejo, 15% off.', 'sirf Jaipur', '15% off kar do', 'kal subah 10 baje bhejo'],
  },
  {
    title: 'WhatsApp journeys',
    note: 'Describe an automation and Brik lays it out as steps. Then edit it by talking. Demo: nothing is sent.',
    en: [
      'Two hours after an order is delivered, send a thank you and ask for a review.',
      'only Delhivery',
      'change the wait to 3 hours',
      'make the message friendlier',
      'who would get this',
      'turn it on',
      'show my journeys',
    ],
    hi: ['Jab bhi koi COD parcel do baar fail ho jaye, customer ko WhatsApp bhejo ki kal kis time aayein, jawab na aaye to call list mein daal do.', 'sirf Delhivery', 'kisko jayega', 'journeys dikhao'],
  },
  {
    title: 'Move around',
    note: 'Every screen answers to voice.',
    en: ['what is running low', 'best campaigns on meta', 'report for today', 'go back', 'dark mode'],
    hi: ['stock dikhao', 'wapas jao'],
  },
];
