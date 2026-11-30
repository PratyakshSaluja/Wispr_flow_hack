import { describe, expect, it } from 'vitest';
import { RECIPES, buildJourney, editJourney, parseEdit } from './build';
import { journeySummary, minuteWords, preview, renderMessage, stepWords, type Journey, type JourneyStep } from './model';
import { deleteJourney, getJourneys, saveJourney } from './store';
import { NOW, ORDERS } from '../data';
import { isStuck } from '../query';

const kinds = (j: Journey | null) => j?.steps.map((s) => s.kind);
const trigger = (j: Journey | null) => j?.steps.find((s): s is Extract<JourneyStep, { kind: 'trigger' }> => s.kind === 'trigger');
const step = <K extends JourneyStep['kind']>(j: Journey | null, kind: K) => j?.steps.find((s): s is Extract<JourneyStep, { kind: K }> => s.kind === kind);

const FAILED_COD = "When a COD delivery fails twice, WhatsApp the customer asking what time tomorrow works, and if they don't reply in a day add them to the call list.";
const FAILED_COD_HI = 'Jab bhi koi COD parcel do baar fail ho jaye, customer ko WhatsApp bhejo ki kal kis time aayein, jawab na aaye to call list mein daal do.';

describe('buildJourney', () => {
  it('failed COD delivery, English', () => {
    const j = buildJourney(FAILED_COD);
    expect(trigger(j)).toMatchObject({ event: 'delivery_failed', audience: { pay: 'cod', attempts: 2 } });
    expect(kinds(j)).toEqual(['trigger', 'send', 'reply', 'end']);
    expect(step(j, 'send')?.purpose).toBe('ask_time');
    expect(step(j, 'reply')).toMatchObject({ waitMinutes: 1440, ifNoReply: 'call_list' });
    expect(j?.name).toBe('Failed COD delivery follow-up');
    expect(j?.status).toBe('draft');
    expect(j?.steps.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('failed COD delivery, Hinglish builds the same steps', () => {
    const en = buildJourney(FAILED_COD);
    const hi = buildJourney(FAILED_COD_HI);
    expect(kinds(hi)).toEqual(kinds(en));
    expect(trigger(hi)).toEqual(trigger(en));
    expect(step(hi, 'send')?.purpose).toBe('ask_time');
    expect(step(hi, 'reply')?.ifNoReply).toBe('call_list');
  });

  it('delivered + wait + thank you', () => {
    const j = buildJourney('Two hours after an order is delivered, send a thank you and ask for a review.');
    expect(trigger(j)?.event).toBe('delivered');
    expect(kinds(j)).toEqual(['trigger', 'wait', 'send', 'end']);
    expect(step(j, 'wait')?.minutes).toBe(120);
    expect(step(j, 'send')?.purpose).toBe('thanks_review');
  });

  it('stuck: team first, then the customer, in the order said', () => {
    const j = buildJourney('When a parcel is stuck for more than 3 days, tell the team and message the customer that we are checking.');
    expect(trigger(j)).toMatchObject({ event: 'stuck', audience: {} });
    expect(kinds(j)).toEqual(['trigger', 'action', 'send', 'end']);
    expect(step(j, 'action')?.action).toBe('notify_team');
    expect(step(j, 'send')?.purpose).toBe('checking');
  });

  it('out for delivery with an audience', () => {
    const j = buildJourney('For prepaid orders above 3000 from Mumbai, send a WhatsApp when it is out for delivery.');
    expect(trigger(j)).toMatchObject({ event: 'out_for_delivery', audience: { pay: 'prepaid', min: 3000, city: 'Mumbai' } });
    expect(step(j, 'send')?.purpose).toBe('ofd_heads_up');
  });

  it('not shipped in 2 days', () => {
    const j = buildJourney('If an order is not shipped in 2 days, message the customer with an apology.');
    expect(trigger(j)?.event).toBe('not_shipped');
    expect(step(j, 'wait')?.minutes).toBe(2880);
    expect(step(j, 'send')?.purpose).toBe('apology');
  });

  it.each([
    ['When a COD order is placed, ask them to confirm the order on WhatsApp.', 'order_placed', 'confirm_cod'],
    ['Whenever a parcel fails, ask the customer to confirm their address and landmark.', 'delivery_failed', 'confirm_address'],
    ['When an order goes out for delivery, give the customer a heads up.', 'out_for_delivery', 'ofd_heads_up'],
    ['Whenever a Delhivery parcel starts coming back, message the customer that we are looking into it.', 'returning', 'checking'],
    ['Order deliver ho jaye to do ghante baad shukriya message bhejo', 'delivered', 'thanks_review'],
    ['Jab order ship nahi hua, customer ko maafi message bhejo', 'not_shipped', 'apology'],
    ['When a parcel is out for delivery, WhatsApp them.', 'out_for_delivery', 'ofd_heads_up'],
    ['When an NDR happens with Shiprocket, message the customer.', 'delivery_failed', 'ask_time'],
    ['When an order is delivered, ask for feedback.', 'delivered', 'thanks_review'],
    ['If a parcel has no movement, tell them we are checking.', 'stuck', 'checking'],
  ])('%s', (said, event, purpose) => {
    const j = buildJourney(said);
    expect(trigger(j)?.event).toBe(event);
    expect(step(j, 'send')?.purpose).toBe(purpose);
  });

  it.each([
    ['When a Delhivery parcel fails 3 times in Jaipur, add them to the call list.', { courier: 'Delhivery', attempts: 3, city: 'Jaipur' }],
    ['When a rug order above 2k is placed, send a WhatsApp.', { product: 'RUG-JUTE-46', min: 2000 }],
    ['Whenever a prepaid order from Bangalore is delivered, say thanks.', { pay: 'prepaid', city: 'Bengaluru' }],
  ])('audience: %s', (said, audience) => {
    expect(trigger(buildJourney(said))?.audience).toEqual(audience);
  });

  it('actions without a message', () => {
    const j = buildJourney('Whenever a Delhivery parcel starts coming back, tell the team.');
    expect(kinds(j)).toEqual(['trigger', 'action', 'end']);
    expect(j?.name).toBe('Return check-in (Delhivery)');
  });

  it('no-reply fork with a wait and a reattempt', () => {
    const j = buildJourney('When a delivery fails, ask what time works, and if there is no reply within 4 hours, reattempt.');
    expect(step(j, 'reply')).toMatchObject({ waitMinutes: 240, ifNoReply: 'reattempt' });
  });

  it('next day wait', () => {
    expect(step(buildJourney('The next day after an order is delivered, ask for a review.'), 'wait')?.minutes).toBe(1440);
  });

  it.each(['show me COD orders', 'hello there', 'what is the weather like', 'make a journey', ''])('null without a trigger: "%s"', (said) => {
    expect(buildJourney(said)).toBeNull();
  });

  it('every recipe builds', () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(4);
    for (const r of RECIPES) expect(buildJourney(r.say), r.say).not.toBeNull();
  });

  it('messages carry placeholders and render for a real order', () => {
    const j = buildJourney(FAILED_COD)!;
    const msg = step(j, 'send')!.message;
    expect(msg).toContain('{{name}}');
    const o = ORDERS[0]!;
    const out = renderMessage(msg, o);
    expect(out).not.toContain('{{');
    expect(out).toContain(o.customer.split(' ')[0]!);
    expect(out).toContain(String(o.id));
  });
});

describe('words', () => {
  it('minuteWords', () => {
    expect(minuteWords(30)).toBe('30 minutes');
    expect(minuteWords(1)).toBe('1 minute');
    expect(minuteWords(120)).toBe('2 hours');
    expect(minuteWords(60)).toBe('1 hour');
    expect(minuteWords(1440)).toBe('1 day');
    expect(minuteWords(2880)).toBe('2 days');
    expect(minuteWords(90)).toBe('1.5 hours');
  });

  it('stepWords and the summary read naturally', () => {
    const j = buildJourney(FAILED_COD)!;
    expect(stepWords(j.steps[0]!)).toEqual({ title: 'When a delivery fails', detail: 'COD parcels, 2 or more attempts' });
    expect(stepWords(step(j, 'reply')!).detail).toContain('If not: add to the call list');
    expect(journeySummary(j)).toBe(
      'When a COD delivery fails after 2 or more attempts, Brik sends a WhatsApp asking what time works, waits up to 1 day for a reply and adds them to the call list if there is none.',
    );
  });
});

describe('editJourney', () => {
  const base = buildJourney(FAILED_COD)!;
  const withWait = buildJourney('Two hours after an order is delivered, send a thank you and ask for a review.')!;

  it.each([
    ['change the wait to 3 hours', withWait, (j: Journey) => expect(step(j, 'wait')?.minutes).toBe(180), 'Changed the wait to 3 hours.'],
    ['wait a day instead', withWait, (j: Journey) => expect(step(j, 'wait')?.minutes).toBe(1440), 'Changed the wait to 1 day.'],
    ['change the wait to 30 minutes', base, (j: Journey) => expect(kinds(j)).toEqual(['trigger', 'wait', 'send', 'reply', 'end']), 'Added a wait of 30 minutes before the first message.'],
    ['only for Delhivery', base, (j: Journey) => expect(trigger(j)?.audience).toEqual({ pay: 'cod', attempts: 2, courier: 'Delhivery' }), 'It now applies to COD parcels, Delhivery, 2 or more attempts.'],
    ['only for prepaid', withWait, (j: Journey) => expect(trigger(j)?.audience).toEqual({ pay: 'prepaid' }), 'It now applies to prepaid orders.'],
    ['add a reminder after 1 day', base, (j: Journey) => expect(kinds(j)).toEqual(['trigger', 'send', 'reply', 'wait', 'send', 'end']), 'Added a reminder 1 day after the message.'],
    ['if no reply tell the team', base, (j: Journey) => expect(step(j, 'reply')?.ifNoReply).toBe('notify_team'), 'If there is no reply, it now tells the team.'],
    ['if no reply add to call list', withWait, (j: Journey) => expect(step(j, 'reply')?.ifNoReply).toBe('call_list'), 'If there is no reply, it now adds them to the call list.'],
    ['remove the last step', base, (j: Journey) => expect(kinds(j)).toEqual(['trigger', 'send', 'end']), 'Removed the last step: the wait for a reply.'],
    ['rename it to COD rescue', base, (j: Journey) => expect(j.name).toBe('COD rescue'), 'Renamed it to COD rescue.'],
    ['make the message shorter', base, (j: Journey) => expect(step(j, 'send')!.message.length).toBeLessThan(step(base, 'send')!.message.length), 'Made the message shorter.'],
    ['make it friendlier', base, (j: Journey) => expect(step(j, 'send')!.message).not.toBe(step(base, 'send')!.message), 'Made the message friendlier.'],
    ['also tell the team', base, (j: Journey) => expect(kinds(j)).toEqual(['trigger', 'send', 'reply', 'action', 'end']), 'It now tells the team too.'],
    ['wait 2 days for a reply', base, (j: Journey) => expect(step(j, 'reply')?.waitMinutes).toBe(2880), 'It now waits 2 days for a reply.'],
    ['make it for everyone', base, (j: Journey) => expect(trigger(j)?.audience).toEqual({}), 'It now applies to all parcels.'],
    ['change the message to Hi {{name}}, call us back please', base, (j: Journey) => expect(step(j, 'send')?.message).toBe('Hi {{name}}, call us back please'), 'Changed the message.'],
  ] as const)('%s', (said, j, check, reply) => {
    const r = editJourney(j, said);
    expect(r).not.toBeNull();
    check(r!.journey);
    expect(r!.reply).toBe(reply);
    expect(r!.journey.steps.map((s) => s.id)).toEqual(r!.journey.steps.map((_, i) => `s${i + 1}`));
  });

  it('does not touch the original', () => {
    const before = JSON.stringify(base);
    editJourney(base, 'change the wait to 3 hours');
    expect(JSON.stringify(base)).toBe(before);
  });

  it.each(['turn it on', 'who would get this', 'show failed deliveries', 'hello'])('not an edit: %s', (said) => {
    expect(parseEdit(said)).toEqual([]);
    expect(editJourney(base, said)).toBeNull();
  });
});

describe('preview', () => {
  const since = NOW.getTime() - 7 * 86_400_000;
  const recent = (o: (typeof ORDERS)[number]) => Date.parse(o.placedAt) >= since || Date.parse(o.lastScanAt) >= since;

  it('failed COD deliveries, 2+ attempts, last 7 days', () => {
    const p = preview(buildJourney(FAILED_COD)!);
    const expected = ORDERS.filter((o) => recent(o) && ['ndr', 'rto', 'rto_delivered'].includes(o.status) && o.payment === 'cod' && o.attempts >= 2);
    expect(p.matched).toBe(expected.length);
    expect(p.sample.length).toBe(Math.min(3, expected.length));
    p.sample.forEach((s, i) => {
      expect(s.order.id).toBe(expected[i]!.id);
      expect(s.message).not.toContain('{{');
    });
  });

  it('stuck counts parcels stuck right now', () => {
    const p = preview(buildJourney('When a parcel is stuck, message the customer that we are checking.')!);
    expect(p.matched).toBe(ORDERS.filter((o) => isStuck(o)).length);
  });

  it('delivered, prepaid, Mumbai', () => {
    const p = preview(buildJourney('When a prepaid order from Mumbai is delivered, say thank you.')!);
    expect(p.matched).toBe(ORDERS.filter((o) => recent(o) && o.status === 'delivered' && o.payment === 'prepaid' && o.city === 'Mumbai').length);
  });
});

describe('store', () => {
  it('saves, replaces by id, deletes', () => {
    const j = buildJourney(FAILED_COD)!;
    const n = getJourneys().length;
    saveJourney(j);
    expect(getJourneys()[0]).toBe(j);
    const snap = getJourneys();
    expect(getJourneys()).toBe(snap); // stable identity between changes
    saveJourney({ ...j, status: 'live' });
    expect(getJourneys().length).toBe(n + 1);
    expect(getJourneys().find((x) => x.id === j.id)?.status).toBe('live');
    deleteJourney(j.id);
    expect(getJourneys().length).toBe(n);
  });
});

describe('journey auto name follows audience edits until renamed', () => {
  it('works', () => {
    const j = buildJourney(FAILED_COD)!;
    const d = editJourney(j, 'only for Delhivery')!.journey;
    expect(d.name).toBe('Failed COD delivery follow-up (Delhivery)');
    expect(editJourney(d, 'make it for everyone')!.journey.name).toBe('Failed delivery follow-up');
    const r = editJourney(j, 'rename it to COD rescue')!.journey;
    expect(r.named).toBe(true);
    expect(editJourney(r, 'only for Delhivery')!.journey.name).toBe('COD rescue');
  });
});
