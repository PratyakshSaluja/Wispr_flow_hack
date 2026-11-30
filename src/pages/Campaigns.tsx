import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BROADCAST_RECIPES } from '../broadcasts/build';
import {
  audience,
  GOAL_LABEL,
  offerWords,
  renderBroadcast,
  segmentWords,
  simulateStats,
  whenWords,
  type Broadcast,
  type BroadcastStats,
  type Customer,
} from '../broadcasts/model';
import { deleteBroadcast, saveBroadcast, useBroadcasts } from '../broadcasts/store';
import { money, PAGE_PATH } from '../query';
import { PageHead } from '../ui/bits';
import { Bubble } from '../ui/Bubble';
import { num, plural } from '../ui/format';
import { Icon } from '../ui/icons';
import { reducedMotion } from '../ui/theme';
import { useToast } from '../ui/Toast';
import { useVoice } from '../ui/voice';
import { VoiceBar } from '../ui/VoiceBar';
import { AdsPerformance } from './AdsPerformance';

const campaignUrl = (id?: string) => (id ? `${PAGE_PATH.campaigns}?c=${encodeURIComponent(id)}` : PAGE_PATH.campaigns);

const STATUS: Record<Broadcast['status'], { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'jst-draft' },
  scheduled: { label: 'Scheduled', cls: 'bst-scheduled' },
  sent: { label: 'Sent', cls: 'jst-live' },
};

function StatusPill({ b, withTime = false }: { b: Broadcast; withTime?: boolean }) {
  const s = STATUS[b.status];
  return (
    <span className={`st ${s.cls}`}>
      <i aria-hidden="true" />
      {s.label}
      {withTime && b.status === 'scheduled' && b.sendAt ? `: ${whenWords(b.sendAt)}` : ''}
    </span>
  );
}

/** Counts up (or down) to the new value; instant with reduced motion. */
function useCountUp(target: number): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    from.current = target;
    if (start === target || reducedMotion()) {
      setShown(target);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 600);
      setShown(Math.round(start + (target - start) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}

function Funnel({ s }: { s: BroadcastStats }) {
  const steps = [
    { label: 'Sent', n: s.sent },
    { label: 'Delivered', n: s.delivered },
    { label: 'Read', n: s.read },
    { label: 'Replied', n: s.replied },
  ];
  const max = Math.max(1, s.sent);
  return (
    <div className="funnel">
      {steps.map((x, i) => (
        <div key={x.label} className="funnel-step">
          <span className="funnel-label">{x.label}</span>
          <span className="funnel-track">
            <span className="funnel-fill" style={{ ['--w' as string]: x.n / max }} />
          </span>
          <span className="funnel-n">
            {num(x.n)}
            {i > 0 && <small>{Math.round((x.n / max) * 100)}%</small>}
          </span>
        </div>
      ))}
      <p className="funnel-result">
        <b>{plural(s.orders, 'order')}</b> worth <b>{money(s.revenue)}</b>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- landing

function CampaignTable({ list }: { list: readonly Broadcast[] }) {
  const navigate = useNavigate();
  if (list.length === 0) {
    return (
      <section className="card clist-empty" aria-label="Your campaigns">
        <p className="empty-title">No campaigns yet.</p>
      </section>
    );
  }
  return (
    <section className="card table-card" aria-label="Your campaigns">
      <div className="table-wrap">
        <table className="table clist">
          <thead>
            <tr>
              <th>Campaign</th>
              <th>Status</th>
              <th className="num">Audience</th>
              <th>Send time</th>
              <th className="num">Read</th>
              <th className="num">Orders</th>
              <th className="num">Revenue</th>
            </tr>
          </thead>
          <tbody>
            {list.map((b) => {
              const s = b.stats;
              return (
                <tr key={b.id} className="clist-row" onClick={() => navigate(campaignUrl(b.id))}>
                  <td className="strong">
                    <Link to={campaignUrl(b.id)} className="clist-name" onClick={(e) => e.stopPropagation()}>
                      {b.name}
                    </Link>
                  </td>
                  <td>
                    <StatusPill b={b} />
                  </td>
                  <td className="num">{num(audience(b.segment).length)}</td>
                  <td className={b.sendAt && b.status !== 'draft' ? undefined : 'muted'}>{b.sendAt && b.status !== 'draft' ? whenWords(b.sendAt) : 'Not scheduled'}</td>
                  <td className="num">{s ? `${Math.round((s.read / Math.max(1, s.sent)) * 100)}%` : ''}</td>
                  <td className="num">{s ? num(s.orders) : ''}</td>
                  <td className="num">{s ? money(s.revenue) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Landing() {
  const v = useVoice();
  const list = useBroadcasts();
  const location = useLocation();
  const p = new URLSearchParams(location.search);
  // "show my campaigns" lands on ?channel=whatsapp: that means the WhatsApp campaigns, not the ads table.
  const toAds = p.get('view') === 'ads' || p.has('sort') || (p.has('channel') && p.get('channel') !== 'whatsapp');
  // Ad questions ("best ROAS on Meta") and the "Ads performance" sub-row land on the ads section.
  useEffect(() => {
    if (!toAds) return;
    // Next frame: the app's "new screen starts at the top" effect runs after this one.
    const raf = requestAnimationFrame(() => document.getElementById('ads')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }));
    return () => cancelAnimationFrame(raf);
  }, [toAds, location.search]);
  return (
    <>
      <PageHead title="Campaigns" sub="WhatsApp campaigns you describe in a sentence. Demo: nothing is sent." />
      <CampaignTable list={list} />
      <section className="start" aria-labelledby="start-title">
        <h2 id="start-title" className="start-title">
          Start a campaign
        </h2>
        <ul className="start-lines">
          {BROADCAST_RECIPES.slice(0, 4).map((r) => (
            <li key={r.id}>
              <button className="start-line" onClick={() => void v.run(r.say, 'chip')}>
                {r.say}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <AdsPerformance />
    </>
  );
}

// ---------------------------------------------------------------- composer

/** A local date-time string for <input type="datetime-local">, tomorrow 10:00 by default. */
function defaultWhen(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Block = 'who' | 'what' | 'when';

function PhonePreview({ b, people, pulse }: { b: Broadcast; people: Customer[]; pulse: number }) {
  const [pick, setPick] = useState(0);
  const sample = people.slice(0, 3);
  const c = sample[Math.min(pick, sample.length - 1)];
  const text = c ? renderBroadcast(b, c) : '';
  return (
    <aside className="phone-col" aria-labelledby="preview-h">
      <div className="phone-head">
        <h2 id="preview-h">Preview</h2>
        {sample.length > 1 && (
          <div className="seg phone-switch" role="tablist" aria-label="Preview for">
            {sample.map((x, i) => (
              <button key={x.key} role="tab" aria-selected={i === pick} className={`seg-btn${i === pick ? ' on' : ''}`} onClick={() => setPick(i)}>
                {x.name.split(' ')[0]} {x.name.split(' ')[1]?.charAt(0) ?? ''}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="phone">
        <div className="phone-bar">
          <span className="phone-avatar" aria-hidden="true">
            B
          </span>
          <span>
            <b>Brik Demo Store</b>
            <small>Business account</small>
          </span>
        </div>
        <div className="phone-chat">
          <span className="phone-day">{b.status === 'scheduled' && b.sendAt ? whenWords(b.sendAt) : 'Today'}</span>
          {c ? (
            <div className="wa-msg" key={`${c.key}-${pulse}`} data-pulse={pulse > 0 || undefined}>
              {text.split('\n').map((line, i) => (
                <Fragment key={i}>
                  {i > 0 && <br />}
                  {line}
                </Fragment>
              ))}
              <span className="wa-time">10:00</span>
            </div>
          ) : (
            <p className="phone-empty">Nobody matches this audience yet, so nothing would go out.</p>
          )}
          {c && b.offer && b.code && (
            <div className="wa-btn" aria-hidden="true">
              Copy code {b.code}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

function Composer({ b }: { b: Broadcast }) {
  const v = useVoice();
  const navigate = useNavigate();
  const toast = useToast();
  const people = audience(b.segment);
  const count = useCountUp(people.length);
  const [confirm, setConfirm] = useState<'send' | 'delete' | null>(null);
  const [picking, setPicking] = useState(false);
  const [when, setWhen] = useState(defaultWhen);
  const [pulse, setPulse] = useState<{ blocks: Set<Block>; n: number }>({ blocks: new Set(), n: 0 });
  const prev = useRef(b);

  // Pulse only what changed: WHO (segment), WHAT (goal, offer, code, message), WHEN (status, time).
  useEffect(() => {
    const before = prev.current;
    prev.current = b;
    if (before.id !== b.id || before === b) return;
    const ch = new Set<Block>();
    if (JSON.stringify(before.segment) !== JSON.stringify(b.segment)) ch.add('who');
    if (before.message !== b.message || before.goal !== b.goal || JSON.stringify(before.offer) !== JSON.stringify(b.offer) || before.code !== b.code) ch.add('what');
    if (before.status !== b.status || before.sendAt !== b.sendAt) ch.add('when');
    if (ch.size) setPulse((p) => ({ blocks: ch, n: p.n + 1 }));
  }, [b]);
  useEffect(() => {
    setConfirm(null);
    setPicking(false);
  }, [b.id, b.status]);

  const update = (patch: Partial<Broadcast>, msg: string) => {
    saveBroadcast({ ...b, ...patch });
    toast(msg);
  };
  const created = v.broadcastChange?.id === b.id && v.broadcastChange.change === 'created';
  const cls = (k: Block) => `csec${pulse.blocks.has(k) ? ' is-pulse' : ''}`;
  const pk = (k: Block) => `${k}-${pulse.blocks.has(k) ? pulse.n : 0}`;

  return (
    <>
      <div className="jhead">
        <Link to={campaignUrl()} className="jback">
          <Icon name="chevL" size={16} /> Back to campaigns
        </Link>
        <div className="jhead-row">
          <div className="jhead-title">
            <h1>{b.name}</h1>
            <StatusPill b={b} />
          </div>
          <div className="jhead-actions">
            {confirm === 'delete' ? (
              <span className="confirm" role="group" aria-label="Confirm delete">
                Delete this campaign?
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    deleteBroadcast(b.id);
                    toast('Campaign deleted');
                    navigate(campaignUrl());
                  }}
                >
                  Delete
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>
                  Keep
                </button>
              </span>
            ) : (
              <button className="btn btn-ghost" onClick={() => setConfirm('delete')} aria-label="Delete campaign">
                <Icon name="trash" size={15} />
              </button>
            )}
            {b.status !== 'draft' && (
              <button className="btn btn-ghost" onClick={() => update({ status: 'draft', sendAt: undefined }, 'Back to draft')}>
                Back to draft
              </button>
            )}
            {b.status !== 'sent' &&
              (picking ? (
                <span className="confirm confirm-neutral" role="group" aria-label="Pick a send time">
                  <label className="sr-only" htmlFor="send-at">
                    Send at
                  </label>
                  <input id="send-at" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={!when}
                    onClick={() => update({ status: 'scheduled', sendAt: new Date(when).toISOString() }, 'Campaign scheduled')}
                  >
                    Schedule
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setPicking(false)}>
                    Cancel
                  </button>
                </span>
              ) : (
                <button className="btn btn-ghost" onClick={() => setPicking(true)}>
                  {b.status === 'scheduled' ? 'Change time' : 'Schedule'}
                </button>
              ))}
            {b.status !== 'sent' &&
              !picking &&
              (confirm === 'send' ? (
                <span className="confirm confirm-neutral" role="group" aria-label="Confirm send">
                  Send to {plural(people.length, 'customer')} now? Demo: nothing is sent.
                  <button className="btn btn-primary btn-sm" onClick={() => update({ status: 'sent', sendAt: new Date().toISOString(), stats: simulateStats(b) }, 'Marked as sent (demo: nothing went out)')}>
                    Send
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>
                    Not yet
                  </button>
                </span>
              ) : (
                <button className="btn btn-primary" onClick={() => setConfirm('send')} disabled={people.length === 0}>
                  Send now
                </button>
              ))}
          </div>
        </div>
        <p className="jsaid">
          You said: <q>{b.said}</q>
        </p>
      </div>

      <div className={`composer${created ? ' is-new' : ''}`} key={`${b.id}-${created ? v.broadcastChange?.n : 0}`}>
        <div className="card cmain">
          <section className={cls('who')} key={pk('who')} aria-labelledby="who-h">
            <header className="csec-head">
              <h2 id="who-h">Who</h2>
              <span className="csec-count">
                {num(count)} {people.length === 1 ? 'customer' : 'customers'}
              </span>
            </header>
            <p className="csec-line">{segmentWords(b.segment)}</p>
            {people.length > 0 ? (
              <ul className="people">
                {people.slice(0, 5).map((c) => (
                  <li key={c.key}>
                    <span className="people-name">{c.name}</span>
                    <span className="people-meta">{c.city}</span>
                    <span className="people-meta">{plural(c.orders, 'order')}</span>
                    <span className="people-spent">{money(c.spent)}</span>
                  </li>
                ))}
                {people.length > 5 && <li className="people-more">and {num(people.length - 5)} more</li>}
              </ul>
            ) : (
              <p className="muted csec-line">Nobody matches.</p>
            )}
          </section>

          <section className={cls('what')} key={pk('what')} aria-labelledby="what-h">
            <header className="csec-head">
              <h2 id="what-h">What</h2>
            </header>
            <p className="csec-line">
              {GOAL_LABEL[b.goal]},{' '}
              {b.offer ? (
                <>
                  {offerWords(b.offer)}
                  {b.code && (
                    <>
                      {' '}
                      with code <code className="ccode">{b.code}</code>
                    </>
                  )}
                </>
              ) : (
                'no offer'
              )}
            </p>
            <Bubble text={b.message} />
          </section>

          <section className={cls('when')} key={pk('when')} aria-labelledby="when-h">
            <header className="csec-head">
              <h2 id="when-h">When</h2>
            </header>
            {b.status === 'draft' && <p className="csec-line muted">Not scheduled yet.</p>}
            {b.status === 'scheduled' && (
              <p className="csec-line">
                Goes out <b>{b.sendAt ? whenWords(b.sendAt) : 'soon'}</b> to {plural(people.length, 'customer')}.
              </p>
            )}
            {b.status === 'sent' &&
              (b.stats ? (
                <>
                  <p className="csec-line muted">Sent {b.sendAt ? whenWords(b.sendAt) : ''}</p>
                  <Funnel s={b.stats} />
                </>
              ) : (
                <p className="csec-line">Marked as sent{b.sendAt ? ` ${whenWords(b.sendAt)}` : ''}. This is a demo, so no results come back.</p>
              ))}
          </section>
        </div>

        <PhonePreview b={b} people={people} pulse={pulse.blocks.has('what') || pulse.blocks.has('who') ? pulse.n : 0} />
      </div>
    </>
  );
}

export function Campaigns() {
  const location = useLocation();
  const list = useBroadcasts();
  const id = new URLSearchParams(location.search).get('c');
  const open = id ? list.find((b) => b.id === id) : undefined;
  return (
    <>
      <VoiceBar variant="dock" />
      {id && !open ? (
        <div className="card empty">
          <p className="empty-title">That campaign is gone.</p>
          <p className="empty-try">
            <Link to={campaignUrl()} className="link">
              Back to campaigns
            </Link>
          </p>
        </div>
      ) : open ? (
        <Composer b={open} />
      ) : (
        <Landing />
      )}
    </>
  );
}
