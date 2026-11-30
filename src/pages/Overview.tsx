import { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { NOW, ORDERS } from '../data';
import { campaignRows, inventoryRows, listUrl, money, PAGE_PATH, rowsFor, summarise } from '../query';
import { useTags } from '../store';
import type { Filters } from '../types';
import { PageHead, StatStrip, type Stat } from '../ui/bits';
import { num, pct, plural } from '../ui/format';
import { VoiceBar } from '../ui/VoiceBar';

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
];

function DayChart() {
  const days = useMemo(() => {
    const out: { label: string; n: number; today: boolean }[] = [];
    const start = new Date(NOW);
    start.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i--) {
      const from = new Date(start);
      from.setDate(start.getDate() - i);
      const to = new Date(from);
      to.setDate(from.getDate() + 1);
      const n = ORDERS.filter((o) => {
        const t = Date.parse(o.placedAt);
        return t >= from.getTime() && t < to.getTime();
      }).length;
      out.push({ label: from.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), n, today: i === 0 });
    }
    return out;
  }, []);
  const max = Math.max(1, ...days.map((d) => d.n));
  const W = 560;
  const H = 180;
  const bw = W / days.length;
  const avg = days.slice(0, -1).reduce((s, d) => s + d.n, 0) / Math.max(1, days.length - 1);
  const avgY = H - 22 - (avg / max) * (H - 44);
  return (
    <figure className="daychart">
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Orders per day, last 14 days. Today ${days[days.length - 1]?.n ?? 0}, daily average ${avg.toFixed(0)}.`}>
        <line x1="0" x2={W} y1={avgY} y2={avgY} className="dc-avg" />
        <text x={W} y={avgY - 5} textAnchor="end" className="dc-avg-label">
          avg {avg.toFixed(0)}
        </text>
        {days.map((d, i) => {
          const h = (d.n / max) * (H - 44);
          return (
            <g
              key={d.label}
              className={d.today ? 'dc-day dc-today' : 'dc-day'}
              tabIndex={0}
              role="img"
              aria-label={`${d.today ? 'Today' : d.label}: ${plural(d.n, 'order')}`}
            >
              <rect x={i * bw} y={0} width={bw} height={H - 22} className="dc-hit" />
              <rect x={i * bw + 5} y={H - 22 - h} width={bw - 10} height={Math.max(2, h)} rx="4" className="dc-bar" />
              <text x={i * bw + bw / 2} y={H - 26 - h} className="dc-n" textAnchor="middle">
                {d.n}
              </text>
              {(i % 2 === 1 || d.today) && (
                <text x={i * bw + bw / 2} y={H - 6} className="dc-x" textAnchor="middle">
                  {d.today ? 'Today' : d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function Overview() {
  const location = useLocation();
  const tags = useTags();
  const range = new URLSearchParams(location.search).get('range') ?? '7d';
  const f: Filters = { range };
  const sum = summarise(rowsFor('orders', f, tags));
  const stuck = rowsFor('deliveries', { stuck: true }, tags).length;
  const ndrOpen = rowsFor('deliveries', { status: ['ndr'] }, tags).length;
  const pending = rowsFor('orders', { status: ['pending'] }, tags).length;
  const low = inventoryRows().filter((r) => r.low);
  const worst = campaignRows(undefined, 'roas.asc')[0];

  const stats: Stat[] = [
    { label: 'Orders', value: num(sum.count), to: listUrl('orders', f) },
    { label: 'Revenue', value: money(sum.revenue), to: listUrl('orders', f) },
    { label: 'Delivered', value: num(sum.delivered), to: listUrl('deliveries', { ...f, status: ['delivered'] }) },
    { label: 'Failed deliveries', value: num(sum.ndr), to: listUrl('deliveries', { ...f, status: ['ndr'] }), tone: sum.ndr ? 'warn' : undefined },
    { label: 'RTO rate', value: pct(sum.rtoRate), to: listUrl('deliveries', { ...f, status: ['rto', 'rto_delivered'] }), tone: (sum.rtoRate ?? 0) > 0.12 ? 'bad' : undefined },
  ];

  const attention = [
    stuck > 0 && { text: `${plural(stuck, 'parcel')} with no courier scan for 3+ days`, to: listUrl('deliveries', { stuck: true }), cta: 'View parcels' },
    ndrOpen > 0 && { text: `${plural(ndrOpen, 'failed delivery', 'failed deliveries')} waiting for a reattempt or a call`, to: listUrl('deliveries', { status: ['ndr'] }), cta: 'View parcels' },
    pending > 0 && { text: `${plural(pending, 'order')} not shipped yet`, to: listUrl('orders', { status: ['pending'] }), cta: 'View orders' },
    low.length > 0 && {
      text: `${low[0]?.product.name} has ${low[0]?.daysCover} days of stock left${low.length > 1 ? `, and ${low.length - 1} more running low` : ''}`,
      to: `${PAGE_PATH.inventory}?low=1`,
      cta: 'View stock',
    },
    worst && worst.roas < 2 && { text: `${worst.name} returns ${worst.roas.toFixed(1)}x on ad spend`, to: `${PAGE_PATH.campaigns}?sort=roas.asc`, cta: 'View ads' },
  ]
    .filter((x): x is { text: string; to: string; cta: string } => !!x)
    .slice(0, 4);

  return (
    <>
      <VoiceBar variant="dock" />
      <PageHead title="Overview">
        <div className="seg" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <Link key={r.key} to={r.key === '7d' ? PAGE_PATH.overview : `${PAGE_PATH.overview}?range=${r.key}`} className={`seg-btn${range === r.key ? ' on' : ''}`} aria-current={range === r.key ? 'true' : undefined}>
              {r.label}
            </Link>
          ))}
        </div>
      </PageHead>

      <StatStrip stats={stats} label={range === 'today' ? 'Today so far' : `Last ${range === '30d' ? '30' : '7'} days`} />

      <div className="ov-grid">
        <section className="card">
          <h2 className="card-title">
            Orders per day <span className="card-note">Last 14 days</span>
          </h2>
          <DayChart />
        </section>
        <section className="card attention">
          <h2 className="card-title">Needs attention</h2>
          {attention.length === 0 ? (
            <p className="muted">Nothing urgent right now.</p>
          ) : (
            <ul>
              {attention.map((a) => (
                <li key={a.text}>
                  <span>{a.text}</span>
                  <Link to={a.to} className="att-link">
                    {a.cta}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
