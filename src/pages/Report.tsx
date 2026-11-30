import { Link, useLocation } from 'react-router-dom';
import { NOW } from '../data';
import { listUrl, money, moneySpoken, PAGE_PATH, rangeLabel, reportFor, type DayReport } from '../query';
import type { Filters } from '../types';
import { PageHead } from '../ui/bits';
import { num, plural } from '../ui/format';
import { Icon } from '../ui/icons';
import { speak } from '../voice/speech';
import { VoiceBar } from '../ui/VoiceBar';

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_week', label: 'This week' },
  { key: '7d', label: 'Last 7 days' },
  { key: 'this_month', label: 'This month' },
];

function spoken(r: DayReport): string {
  const when = r.range === 'today' ? 'Today so far' : r.range === 'yesterday' ? 'Yesterday' : `For ${rangeLabel(r.range)}`;
  if (r.orders === 0) return `${when}: no orders yet. ${plural(r.stuck, 'parcel')} stuck right now.`;
  return (
    `${when}: ${plural(r.orders, 'order')} worth ${moneySpoken(r.revenue)}. ` +
    `${num(r.shipped)} shipped, ${num(r.delivered)} delivered, ${plural(r.ndr, 'failed delivery', 'failed deliveries')}, ${plural(r.rto, 'return')}. ` +
    `${num(r.cod)} cash on delivery and ${num(r.prepaid)} prepaid. ${plural(r.stuck, 'parcel')} stuck right now.`
  );
}

export function Report() {
  const location = useLocation();
  const range = new URLSearchParams(location.search).get('range') ?? 'today';
  const r = reportFor(range);
  const f: Filters = { range };
  const codShare = r.orders ? r.cod / r.orders : 0;
  const lines = [
    { label: 'Shipped', n: r.shipped, to: listUrl('deliveries', f) },
    { label: 'Delivered', n: r.delivered, to: listUrl('deliveries', { ...f, status: ['delivered'] }) },
    { label: 'Failed deliveries', n: r.ndr, to: listUrl('deliveries', { ...f, status: ['ndr'] }), tone: 'warn' },
    { label: 'Returns', n: r.rto, to: listUrl('deliveries', { ...f, status: ['rto', 'rto_delivered'] }) },
    { label: 'Stuck right now', n: r.stuck, to: listUrl('deliveries', { stuck: true }), tone: 'bad' },
  ];
  const dateLine = NOW.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <>
      <VoiceBar variant="dock" />
      <PageHead title="Daily report" />

      <div className="seg seg-wrap" role="group" aria-label="Period">
        {RANGES.map((x) => (
          <Link key={x.key} to={x.key === 'today' ? PAGE_PATH.report : `${PAGE_PATH.report}?range=${x.key}`} className={`seg-btn${range === x.key ? ' on' : ''}`} aria-current={range === x.key ? 'true' : undefined}>
            {x.label}
          </Link>
        ))}
      </div>

      <article className="sheet-report card" key={range}>
        <header className="rep-head">
          <p className="rep-date">
            {range === 'today' ? dateLine : rangeLabel(range).replace(/^./, (c) => c.toUpperCase())}
          </p>
          <button className="btn btn-primary" onClick={() => speak(spoken(r))}>
            <Icon name="speaker" size={16} /> Read it aloud
          </button>
        </header>

        <p className="rep-lede">
          <Link to={listUrl('orders', f)}>{plural(r.orders, 'order')}</Link> worth {money(r.revenue)}
        </p>

        <ul className="rep-lines">
          {lines.map((l) => (
            <li key={l.label} className={l.tone && l.n > 0 ? `rep-${l.tone}` : undefined}>
              <Link to={l.to}>
                <span>{l.label}</span>
                <span className="rep-dots" aria-hidden="true" />
                <b>{num(l.n)}</b>
              </Link>
            </li>
          ))}
        </ul>

        <section className="rep-split" aria-label={`${r.cod} cash on delivery, ${r.prepaid} prepaid`}>
          <h2 className="rep-h">Payment mix</h2>
          <div className="split-bar">
            <span className="split-cod" style={{ ['--w' as string]: codShare }} />
          </div>
          <p className="split-legend">
            <span>
              <i className="sw-cod" /> COD {num(r.cod)}
            </span>
            <span>
              <i className="sw-pre" /> Prepaid {num(r.prepaid)}
            </span>
          </p>
        </section>
      </article>
    </>
  );
}
