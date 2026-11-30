// Rule-based journey builder: a spoken description (English or Hinglish) -> journey steps, and
// spoken follow-up edits. Pure apart from the generated ids and createdAt. No network.
import { Words, normalise, takeAudience } from '../voice/lexicon';
import {
  MESSAGES, PURPOSE_LABEL, audienceWords, isPurpose, minuteWords,
  type Audience, type Journey, type JourneyAction, type JourneyEvent, type JourneyStep, type Purpose,
} from './model';

// ---------------------------------------------------------------- Hinglish for journeys

const HINDI_NUM: Record<string, string> = { ek: '1', do: '2', teen: '3', char: '4', chaar: '4', paanch: '5', chhe: '6', saat: '7' };
const PREMAP: [RegExp, string][] = [
  [/\bek journey\b/g, 'a journey'],
  [/\bfail ho (?:jaye|jaaye|jata hai|jaata hai|jaate hain|jaaye to|gaya|gayi)\b|\bfail hota hai\b|\bfail ho\b/g, 'fails'],
  [/\bdeliver ho (?:jaye|jaaye|jata hai|jaata hai|gaya)\b/g, 'is delivered'],
  [/\bship (?:na|nahi) (?:ho|hua|hue)\b/g, 'not shipped'],
  [/\bout for delivery ho\b/g, 'out for delivery'],
  [/\b(?:jawab|reply) (?:na|nahi) (?:aaye|aaya|de|den|dein|kare|karein)\b/g, 'if no reply'],
  [/\b(ek|do|teen|char|chaar|paanch|\d+) (?:ghante|ghanta)(?: baad)?\b/g, 'after $1 hours'],
  [/\b(ek|do|teen|\d+) din (?:baad|mein)\b/g, 'after $1 days'],
  [/\bagle din\b/g, 'next day'],
  [/\bcall list (?:mein|me) (?:daal do|daalo|dalo|daal dena|add karo)\b/g, 'add to the call list'],
  [/\bteam ko (?:batao|bata do|bolo|inform karo)\b/g, 'tell the team'],
  [/\b(?:kal )?(?:kis time|kab) (?:aayein|aaye|aaun|deliver karein|chahiye)\b/g, 'ask what time works'],
  [/\b(?:whatsapp|message|msg) (?:bhejo|bhej do|karo|kar do)\b/g, 'send a whatsapp'],
  [/\b(?:bhejo|bhej do)\b/g, 'send'],
  [/\b(?:shukriya|dhanyavaad|dhanyavad)\b/g, 'thank you'],
  [/\bmaafi\b/g, 'apology'],
  [/\bpata\b/g, 'address'],
];

function prepare(said: string): string {
  let s = said.toLowerCase().replace(/[’']/g, '');
  for (const [re, to] of PREMAP) s = s.replace(re, to);
  s = s.replace(/\b(ek|do|teen|char|chaar|paanch|chhe|saat) (hours|days)\b/g, (_m, n: string, u: string) => `${HINDI_NUM[n] ?? n} ${u}`);
  return normalise(s);
}

// ---------------------------------------------------------------- pieces

const EVENTS: [RegExp, JourneyEvent][] = [
  [/\b(?:not (?:been |yet )?shipped|isnt shipped|hasnt shipped|unshipped|not dispatched|not sent out)\b/, 'not_shipped'],
  [/\b(?:stuck|no movement|not moving|no scans?|stale)\b/, 'stuck'],
  [/\b(?:out for delivery|ofd)\b/, 'out_for_delivery'],
  [/\b(?:rto|returning|returned|comes back|coming back|goes back|return to origin)\b/, 'returning'],
  [/\b(?:fails?|failed|failure|ndr|undelivered|not delivered|misses? the delivery)\b/, 'delivery_failed'],
  [/\b(?:delivered|after (?:the )?delivery|delivery is done|delivery completes?)\b/, 'delivered'],
  [/\b(?:order is placed|places an order|new order|order placed|someone orders|order comes in|gets? an order|buys|purchases?|placed)\b/, 'order_placed'],
];

const AMOUNT = '(\\d+(?:\\.\\d+)?|an?|one|half an?)';
const UNIT = '(minutes?|mins?|hours?|hrs?|days?|weeks?)';

function minutesOf(n: string, unit: string): number {
  const v = n.startsWith('half') ? 0.5 : /^(?:an?|one)$/.test(n) ? 1 : Number(n);
  const per = /^min/.test(unit) ? 1 : /^(?:hour|hr)/.test(unit) ? 60 : /^day/.test(unit) ? 1440 : 10080;
  return Math.max(1, Math.round(v * per));
}

/** First wait mentioned: "after 2 hours", "2 hours after", "next day", "in 2 days". Consumes it. */
function takeWait(w: Words): number | undefined {
  let m = w.take(new RegExp(`\\b${AMOUNT} ${UNIT} (?:after|later|baad)\\b`));
  if (m) return minutesOf(m[1] ?? '1', m[2] ?? 'hours');
  m = w.take(new RegExp(`\\b(?:after|wait|waits|within|in) ${AMOUNT} ${UNIT}\\b`));
  if (m) return minutesOf(m[1] ?? '1', m[2] ?? 'hours');
  if (w.take(/\b(?:the )?next (?:day|morning)\b|\ba day later\b|\btomorrow morning\b/)) return 1440;
  return undefined;
}

const NO_REPLY = /\b(?:and )?(?:if|when)? ?(?:they|the customer|customer|he|she)? ?(?:dont|do not|does not|doesnt|didnt|did not|never|cant|can not) (?:reply|respond|answer|get back)|\b(?:and )?if (?:there is )?no (?:reply|response|answer)|\bwithout (?:a )?reply|\bno reply\b/;

function actionIn(s: string): JourneyAction | 'send_again' | undefined {
  if (/\bcall ?list\b|\bcall (?:them|the customer|him|her)\b/.test(s)) return 'call_list';
  if (/\b(?:reattempt|retry|re deliver)\b/.test(s)) return 'reattempt';
  if (/\b(?:team|ops)\b/.test(s)) return 'notify_team';
  if (/\b(?:send (?:it )?again|remind|reminder|follow up|nudge)\b/.test(s)) return 'send_again';
  return undefined;
}

const PURPOSES: [RegExp, Purpose][] = [
  [/\b(?:what time|which time|time works|convenient time|time slot|reschedule|when they (?:want|are free|are home)|tomorrow works|good time)\b/, 'ask_time'],
  [/\b(?:address|landmark|location|pin ?code)\b/, 'confirm_address'],
  [/\bconfirm\b/, 'confirm_cod'],
  [/\b(?:sorry|apolog\w*|delay|delayed)\b/, 'apology'],
  [/\b(?:thank|thanks|review|feedback|rating)\b/, 'thanks_review'],
  [/\b(?:checking|check on it|looking into|look into|we are on it|investigat\w*)\b/, 'checking'],
  [/\b(?:on the way|arriving|heads up|keep (?:the )?cash ready|be available)\b/, 'ofd_heads_up'],
];

const EVENT_PURPOSE: Record<JourneyEvent, Purpose> = {
  delivery_failed: 'ask_time', order_placed: 'generic', out_for_delivery: 'ofd_heads_up', delivered: 'thanks_review',
  returning: 'checking', stuck: 'checking', not_shipped: 'apology',
};

const IF_REPLY: Partial<Record<Purpose, string>> = {
  ask_time: 'book the new delivery time with the courier',
  confirm_address: 'update the address and reattempt',
  confirm_cod: 'mark the order as confirmed',
};
const ifReplyFor = (p: Purpose) => IF_REPLY[p] ?? 'pass the reply to the team';

const NOTIFY = /\b(?:tell|notify|alert|inform|ping|message|email) (?:the |our |my )?(?:team|ops(?: team)?)\b|\bteam ko\b/;
const CALL = /\b(?:add|put) (?:them |the customer |customer |it |him |her )?(?:to|on|in) (?:the )?call ?list\b|\bcall (?:them|the customer)\b/;
const REATTEMPT = /\b(?:book|schedule|ask for|request)? ?(?:a )?(?:reattempt|retry)\b/;
const SEND = /\b(?:whatsapp|message|msg|send|text|ask|remind|thank|tell (?:the customer|them)|apolog\w*|let (?:them|the customer) know)\b/;

let seq = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(seq++).toString(36)}`;

function autoName(event: JourneyEvent, a: Audience, purpose: Purpose | undefined): string {
  const pay = a.pay === 'cod' ? 'COD ' : a.pay === 'prepaid' ? 'Prepaid ' : '';
  const base: Record<JourneyEvent, string> = {
    delivery_failed: `Failed ${pay}delivery follow-up`,
    order_placed: purpose === 'confirm_cod' ? 'COD order confirmation' : `New ${pay}order message`,
    out_for_delivery: `${pay}out for delivery heads-up`,
    delivered: purpose === 'thanks_review' ? `${pay}thank you and review ask` : `${pay}after delivery message`,
    returning: `${pay}return check-in`,
    stuck: `Stuck ${pay}parcel check-in`,
    not_shipped: `Late shipping ${pay}apology`,
  };
  let name = base[event].replace(/\s+/g, ' ').trim();
  name = name.charAt(0).toUpperCase() + name.slice(1);
  if (a.city) name += ` (${a.city})`;
  else if (a.courier) name += ` (${a.courier})`;
  return name;
}

// ---------------------------------------------------------------- build

/** null when no trigger can be understood. */
export function buildJourney(said: string): Journey | null {
  const n = prepare(said);
  const cut = n.search(NO_REPLY);
  const main = cut >= 0 ? n.slice(0, cut) : n;
  const fork = cut >= 0 ? n.slice(cut) : '';

  const event = EVENTS.find(([re]) => re.test(main))?.[1];
  if (!event) return null;

  const w = new Words(main);
  const minutes = takeWait(w);
  const audience = takeAudience(w) as Audience;
  // the stuck rule is 3+ days by definition; "for more than 3 days" is not an attempts count
  if (event === 'stuck') delete audience.attempts;
  const rest = w.s;

  // ordered side effects in the main part: team, send, call list, reattempt
  const items: { at: number; step: JourneyStep }[] = [];
  let sendable = rest;
  const notifyAt = sendable.search(NOTIFY);
  if (notifyAt >= 0) {
    items.push({ at: notifyAt, step: { id: '', kind: 'action', action: 'notify_team' } });
    sendable = sendable.replace(NOTIFY, (m) => ' '.repeat(m.length));
  }
  const callAt = sendable.search(CALL);
  if (callAt >= 0) {
    items.push({ at: callAt, step: { id: '', kind: 'action', action: 'call_list' } });
    sendable = sendable.replace(CALL, (m) => ' '.repeat(m.length));
  }
  const reAt = sendable.search(REATTEMPT);
  if (reAt >= 0) items.push({ at: reAt, step: { id: '', kind: 'action', action: 'reattempt' } });

  const named = PURPOSES.find(([re]) => re.test(sendable))?.[1];
  const sendAt = sendable.search(SEND);
  const purpose: Purpose = named ?? EVENT_PURPOSE[event];
  const wantsSend = sendAt >= 0 || named !== undefined || fork !== '' || items.length === 0;
  if (wantsSend) {
    items.push({ at: sendAt >= 0 ? sendAt : named ? sendable.search(PURPOSES.find(([, p]) => p === named)![0]) : 0, step: { id: '', kind: 'send', purpose, message: MESSAGES[purpose][0] } });
  }
  items.sort((a, b) => a.at - b.at);

  const steps: JourneyStep[] = [{ id: '', kind: 'trigger', event, audience }];
  if (minutes !== undefined) steps.push({ id: '', kind: 'wait', minutes });
  steps.push(...items.map((i) => i.step));

  if (fork) {
    const fw = new Words(fork);
    const waitMinutes = takeWait(fw) ?? 1440;
    steps.push({ id: '', kind: 'reply', waitMinutes, ifReply: ifReplyFor(purpose), ifNoReply: actionIn(fork) ?? 'end' });
  }
  steps.push({ id: '', kind: 'end' });
  steps.forEach((s, i) => (s.id = `s${i + 1}`));

  return {
    id: newId('j'),
    name: autoName(event, audience, wantsSend ? purpose : undefined),
    status: 'draft',
    said: said.trim(),
    steps,
    createdAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------- edit

export type JourneyEdit =
  | { op: 'wait'; minutes: number }
  | { op: 'reply_wait'; minutes: number }
  | { op: 'audience'; audience: Audience }
  | { op: 'everyone' }
  | { op: 'reminder'; minutes: number }
  | { op: 'no_reply'; action: JourneyAction | 'send_again' | 'end' }
  | { op: 'remove_last' }
  | { op: 'rename'; name: string }
  | { op: 'variant'; which: 0 | 1 | 2 }
  | { op: 'message'; text: string }
  | { op: 'add_action'; action: JourneyAction };

/** The edits a follow-up sentence asks for; [] when it is not a journey edit. Pure. */
export function parseEdit(said: string): JourneyEdit[] {
  const raw = said.trim().replace(/[.!?]+$/, '');
  const rename = /\b(?:rename (?:it|this|the journey|this journey) (?:to|as)|call (?:it|this journey)|name it)\s+["“']?(.+?)["”']?$/i.exec(raw);
  if (rename?.[1]) return [{ op: 'rename', name: rename[1].trim() }];
  const msg = /\b(?:change|set|update) the message to\s+["“']?(.+?)["”']?$/i.exec(raw);
  if (msg?.[1]) return [{ op: 'message', text: msg[1].trim() }];

  const n = prepare(said);
  const edits: JourneyEdit[] = [];
  const w = new Words(n);

  if (w.take(/\b(?:remove|delete|drop|undo) (?:the )?last step\b/)) edits.push({ op: 'remove_last' });

  const rem = w.take(new RegExp(`\\badd (?:a |another )?(?:reminder|follow ?up|nudge)(?: (?:after|in) ${AMOUNT} ${UNIT})?`));
  if (rem) edits.push({ op: 'reminder', minutes: rem[1] && rem[2] ? minutesOf(rem[1], rem[2]) : 1440 });

  const noReply = w.s.search(NO_REPLY);
  if (noReply >= 0) {
    const tail = w.s.slice(noReply);
    edits.push({ op: 'no_reply', action: actionIn(tail) ?? 'end' });
    w.s = w.s.slice(0, noReply);
  }

  const rw = w.take(new RegExp(`\\b(?:wait|give them) ${AMOUNT} ${UNIT} for (?:a |the )?(?:reply|response)\\b|\\breply (?:window|wait) (?:to )?${AMOUNT} ${UNIT}`));
  if (rw) edits.push({ op: 'reply_wait', minutes: minutesOf(rw[1] ?? rw[3] ?? '1', rw[2] ?? rw[4] ?? 'days') });

  const wt =
    w.take(new RegExp(`\\b(?:change|set|make) the (?:wait|delay) to ${AMOUNT} ${UNIT}`)) ??
    w.take(new RegExp(`\\bwait (?:for )?${AMOUNT} ${UNIT}(?: instead)?\\b`)) ??
    w.take(new RegExp(`\\b${AMOUNT} ${UNIT} (?:wait|delay)\\b`));
  if (wt) edits.push({ op: 'wait', minutes: minutesOf(wt[1] ?? '1', wt[2] ?? 'hours') });

  if (/\b(?:shorter|short|brief|briefer|concise|crisp)\b/.test(w.s) && /\b(?:message|text|it|make)\b/.test(w.s)) edits.push({ op: 'variant', which: 1 });
  else if (/\b(?:friendlier|friendly|warmer|warm|nicer|softer|sweeter)\b/.test(w.s)) edits.push({ op: 'variant', which: 2 });
  else if (/\b(?:more formal|formal|original wording|standard wording)\b/.test(w.s)) edits.push({ op: 'variant', which: 0 });

  if (/\b(?:everyone|everybody|all orders|all customers|all parcels|anyone)\b/.test(w.s) && /\b(?:for|to|make it)\b/.test(w.s)) edits.push({ op: 'everyone' });
  else if (/^(?:only|just)\b|\bonly\b|\bfor\b.*\bonly$|^make it (?:for|only)\b|^(?:apply|limit) (?:it )?to\b/.test(w.s.trim())) {
    const a = takeAudience(w) as Audience;
    if (Object.keys(a).length) edits.push({ op: 'audience', audience: a });
  }

  if (/\b(?:also )?(?:tell|notify|alert|inform) (?:the )?team\b/.test(w.s)) edits.push({ op: 'add_action', action: 'notify_team' });
  else if (/^(?:also )?(?:add|put) (?:them )?(?:to|on) (?:the )?call ?list\b/.test(w.s.trim())) edits.push({ op: 'add_action', action: 'call_list' });

  return edits;
}

const NO_REPLY_WORDS: Record<JourneyAction | 'send_again' | 'end', string> = {
  call_list: 'adds them to the call list', reattempt: 'books a reattempt', notify_team: 'tells the team', send_again: 'sends the message again', end: 'just ends',
};
const VARIANT_WORDS = ['back to the standard wording', 'shorter', 'friendlier'];

function renumber(steps: JourneyStep[]): JourneyStep[] {
  return steps.map((s, i) => ({ ...s, id: `s${i + 1}` }));
}
function beforeEnd(steps: JourneyStep[], add: JourneyStep[]): JourneyStep[] {
  const end = steps.findIndex((s) => s.kind === 'end');
  return end === -1 ? [...steps, ...add] : [...steps.slice(0, end), ...add, ...steps.slice(end)];
}

/** Apply a spoken follow-up. null when the sentence is not an edit this journey understands. */
export function editJourney(j: Journey, said: string): { journey: Journey; reply: string } | null {
  const edits = parseEdit(said);
  if (edits.length === 0) return null;
  let steps = j.steps.map((s) => ({ ...s })) as JourneyStep[];
  let name = j.name;
  let named = j.named === true;
  const replies: string[] = [];
  const trigger = () => steps.find((s): s is Extract<JourneyStep, { kind: 'trigger' }> => s.kind === 'trigger');
  const firstSend = () => steps.find((s): s is Extract<JourneyStep, { kind: 'send' }> => s.kind === 'send');

  for (const e of edits) {
    switch (e.op) {
      case 'wait': {
        const wait = steps.find((s): s is Extract<JourneyStep, { kind: 'wait' }> => s.kind === 'wait');
        if (wait) {
          wait.minutes = e.minutes;
          replies.push(`Changed the wait to ${minuteWords(e.minutes)}.`);
        } else {
          const t = steps.findIndex((s) => s.kind === 'trigger');
          steps.splice(t + 1, 0, { id: '', kind: 'wait', minutes: e.minutes });
          replies.push(`Added a wait of ${minuteWords(e.minutes)} before the first message.`);
        }
        break;
      }
      case 'reply_wait': {
        const reply = steps.find((s): s is Extract<JourneyStep, { kind: 'reply' }> => s.kind === 'reply');
        if (!reply) return null;
        reply.waitMinutes = e.minutes;
        replies.push(`It now waits ${minuteWords(e.minutes)} for a reply.`);
        break;
      }
      case 'audience':
      case 'everyone': {
        const t = trigger();
        if (!t) return null;
        t.audience = e.op === 'everyone' ? {} : { ...t.audience, ...e.audience };
        replies.push(`It now applies to ${audienceWords(t.event, t.audience).replace(/^All/, 'all')}.`);
        break;
      }
      case 'reminder': {
        const send = firstSend();
        steps = beforeEnd(steps, [{ id: '', kind: 'wait', minutes: e.minutes }, { id: '', kind: 'send', purpose: 'reminder', message: MESSAGES.reminder[0] }]);
        replies.push(`Added a reminder ${minuteWords(e.minutes)} after ${send ? 'the message' : 'the trigger'}.`);
        break;
      }
      case 'no_reply': {
        const reply = steps.find((s): s is Extract<JourneyStep, { kind: 'reply' }> => s.kind === 'reply');
        if (reply) reply.ifNoReply = e.action;
        else {
          const send = firstSend();
          const purpose: Purpose = send && isPurpose(send.purpose) ? send.purpose : 'generic';
          const at = send ? steps.indexOf(send) + 1 : steps.length - 1;
          steps.splice(at, 0, { id: '', kind: 'reply', waitMinutes: 1440, ifReply: ifReplyFor(purpose), ifNoReply: e.action });
        }
        replies.push(`If there is no reply, it now ${NO_REPLY_WORDS[e.action]}.`);
        break;
      }
      case 'remove_last': {
        let i = steps.length - 1;
        while (i >= 0 && (steps[i]?.kind === 'end' || steps[i]?.kind === 'trigger')) i--;
        const victim = steps[i];
        if (!victim || victim.kind === 'trigger') return { journey: j, reply: 'There are no steps to remove.' };
        steps.splice(i, 1);
        replies.push(`Removed the last step: ${victim.kind === 'send' ? `the ${isPurpose(victim.purpose) ? PURPOSE_LABEL[victim.purpose].toLowerCase() : 'message'}` : victim.kind === 'wait' ? `the ${minuteWords(victim.minutes)} wait` : victim.kind === 'reply' ? 'the wait for a reply' : 'the action'}.`);
        break;
      }
      case 'rename':
        name = e.name.charAt(0).toUpperCase() + e.name.slice(1);
        named = true;
        replies.push(`Renamed it to ${name}.`);
        break;
      case 'variant': {
        let changed = 0;
        for (const s of steps) {
          if (s.kind === 'send' && isPurpose(s.purpose)) {
            s.message = MESSAGES[s.purpose][e.which];
            changed++;
          }
        }
        if (!changed) return { journey: j, reply: 'This journey has no message to change.' };
        replies.push(`Made the message ${VARIANT_WORDS[e.which]}.`);
        break;
      }
      case 'message': {
        const send = firstSend();
        if (!send) return { journey: j, reply: 'This journey has no message to change.' };
        send.message = e.text;
        replies.push('Changed the message.');
        break;
      }
      case 'add_action':
        steps = beforeEnd(steps, [{ id: '', kind: 'action', action: e.action }]);
        replies.push(e.action === 'notify_team' ? 'It now tells the team too.' : 'It now adds them to the call list too.');
        break;
    }
  }
  // the auto name follows the journey until the owner names it
  const t = trigger();
  if (!named && t && edits.some((e) => e.op === 'audience' || e.op === 'everyone')) {
    const send = firstSend();
    name = autoName(t.event, t.audience, send && isPurpose(send.purpose) ? send.purpose : undefined);
  }
  const out: Journey = { ...j, name, steps: renumber(steps) };
  if (named) out.named = true;
  return { journey: out, reply: replies.join(' ') };
}

// ---------------------------------------------------------------- recipes

export const RECIPES: readonly { id: string; name: string; say: string }[] = [
  { id: 'failed-cod', name: 'Failed COD delivery follow-up', say: "When a COD delivery fails twice, WhatsApp the customer asking what time tomorrow works, and if they don't reply in a day add them to the call list." },
  { id: 'review', name: 'Thank you and review ask', say: 'Two hours after an order is delivered, send a thank you and ask for a review.' },
  { id: 'stuck', name: 'Stuck parcel check-in', say: 'When a parcel is stuck for more than 3 days, tell the team and message the customer that we are checking.' },
  { id: 'ofd', name: 'Out for delivery heads-up', say: 'For prepaid orders above 3000 from Mumbai, send a WhatsApp when it is out for delivery.' },
  { id: 'late', name: 'Late shipping apology', say: 'If an order is not shipped in 2 days, message the customer with an apology.' },
];
