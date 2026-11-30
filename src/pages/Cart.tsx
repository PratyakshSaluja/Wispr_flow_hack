import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { DEVICE_LABEL, DEVICES, SOURCE_LABEL, SOURCES, type AbandonedCart, type Device, type Source } from '../cart/data';
import {
  abandonedList, aov, biggestDrop, breakdown, cartConversion, cartUrl, couponRows, dailySeries, DEFAULT_RANGE, DROP_WORDS, drops,
  isSource, offerRows, prevLabel, prevScope, prevSeries, readCart, scopeOf, STEPS, tierRows, totals, whenWords, whereWords,
  type Breakdown, type CartState, type CartView, type Scope, type Totals,
} from '../cart/model';
import { money, rangeLabel } from '../query';
import { Empty, PageHead, StatStrip, type Stat } from '../ui/bits';
import { ago, num, pct, plural, shortDate } from '../ui/format';
import { Icon } from '../ui/icons';
import { VoiceBar } from '../ui/VoiceBar';
import './cart.css';

const RANGES = [
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
  { label: 'Last 7 days', value: '7d' },
  { label: 'This week', value: 'this_week' },
  { label: 'Last week', value: 'last_week' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'This month', value: 'this_month' },
  { label: 'Last month', value: 'last_month' },
];
const VIEW_TABS: { key: CartView; label: string }[] = [
  { key: 'funnel', label: 'Funnel' },
  { key: 'abandoned', label: 'Abandoned carts' },
  { key: 'addons', label: 'Add-ons and gifts' },
];
const MINS = [0, 1000, 2000, 3000];
const PAGE = 30;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const rate = (a: number, b: number) => (b > 0 ? a / b : null);

function Select({ label, value, onChange, options, any }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { label: string; value: string }[];
  any?: string;
}) {
  const known = options.some((o) => o.value === value);
  return (
    <label className={`fsel${value && value !== DEFAULT_RANGE ? ' set' : ''}`}>
      <span className="fsel-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {any !== undefined && <option value="">{any}</option>}
        {value && !known && <option value={value}>{cap(rangeLabel(value))}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevD" size={14} />
    </label>
  );
}

/** One neutral meter: a thin track, a fill, the value. */
function Meter({ w, children }: { w: number; children: ReactNode }) {
  return (
    <span className="cmeter">
      <span className="cmeter-track">
        <span className="cmeter-fill" style={{ ['--w' as string]: Math.max(0, Math.min(1, w)) }} />
      </span>
      <b>{children}</b>
    </span>
  );
}

// ---------------------------------------------------------------- headline numbers

interface Delta {
  text: string;
  bad: boolean;
  /** how far it moved, in the unit's own scale, to pick out a real problem */
  size: number;
}

function delta(cur: number | null, prev: number | null, kind: 'points' | 'percent', upIsGood = true): Delta | null {
  if (cur === null || prev === null) return null;
  let d: number;
  let text: string;
  if (kind === 'points') {
    d = (cur - prev) * 100;
    text = `${Math.abs(d).toFixed(1)} pts`;
  } else {
    if (prev === 0) return cur === 0 ? { text: 'no change', bad: false, size: 0 } : null;
    d = ((cur - prev) / prev) * 100;
    text = `${Math.abs(d).toFixed(0)}%`;
  }
  if (Math.abs(d) < (kind === 'points' ? 0.05 : 0.5)) return { text: 'no change', bad: false, size: 0 };
  const bad = d > 0 !== upIsGood;
  // a fall of 2 points of conversion weighs about the same as a 20% swing in money
  return { text: `${d > 0 ? 'up' : 'down'} ${text}`, bad, size: kind === 'points' ? Math.abs(d) * 10 : Math.abs(d) };
}

function Stats({ s, t, p }: { s: CartState; t: Totals; p: Totals | null }) {
  const to = (view: CartView) => cartUrl({ ...s, view });
  const rows = [
    {
      label: 'Cart conversion', value: pct(cartConversion(t)), was: p ? pct(cartConversion(p)) : null,
      d: delta(cartConversion(t), p ? cartConversion(p) : null, 'points'), view: 'funnel' as const,
    },
    {
      label: 'Average order value', value: aov(t) === null ? 'None yet' : money(aov(t) ?? 0), was: p && aov(p) !== null ? money(aov(p) ?? 0) : null,
      d: delta(aov(t), p ? aov(p) : null, 'percent'), view: 'addons' as const,
    },
    {
      label: 'Add-on revenue', value: money(t.addonRevenue), was: p ? money(p.addonRevenue) : null,
      d: delta(t.addonRevenue, p ? p.addonRevenue : null, 'percent'), view: 'addons' as const,
    },
    {
      label: 'Abandoned cart value', value: money(t.abandonedValue), was: p ? money(p.abandonedValue) : null,
      d: delta(t.abandonedValue, p ? p.abandonedValue : null, 'percent', false), view: 'abandoned' as const,
    },
    {
      label: 'Recovered', value: money(t.recoveredValue), was: p ? money(p.recoveredValue) : null,
      d: delta(t.recoveredValue, p ? p.recoveredValue : null, 'percent'), view: 'abandoned' as const,
    },
  ];
  // colour only the single worst move, and only when it is a real problem
  const worst = rows.reduce<number>((w, r, i) => (r.d?.bad && r.d.size >= 20 && (w < 0 || r.d.size > (rows[w]?.d?.size ?? 0)) ? i : w), -1);
  const stats: Stat[] = rows.map((r, i) => ({
    label: r.label,
    value: r.value,
    to: to(r.view),
    note: r.d ? (
      <span className={i === worst ? 'cstat-bad' : undefined}>
        {r.d.text}
        {s.compare && r.was !== null ? `, was ${r.was}` : ''}
      </span>
    ) : undefined,
  }));
  return (
    <div className="cart-stats">
      <StatStrip stats={stats} label="Cart at a glance" />
    </div>
  );
}

// ---------------------------------------------------------------- funnel

function Funnel({ s, sc, t, p }: { s: CartState; sc: Scope; t: Totals; p: Totals | null }) {
  const big = biggestDrop(t);
  const ds = drops(t);
  const base = Math.max(1, t.added);
  const showPrev = s.compare && p;
  const devRate = (d: Device) => {
    if (!big) return null;
    const x = totals({ ...sc, device: d });
    const i = STEPS.findIndex((st) => st.key === big.key);
    const before = STEPS[i - 1]?.key;
    return before && x[before] > 0 ? (x[before] - x[big.key]) / x[before] : null;
  };
  const m = devRate('mobile');
  const dt = devRate('desktop');
  // store visits are an order of magnitude larger, so they head the card as a number and the bars start at "added to cart"
  const steps = STEPS.slice(1);
  return (
    <section className="card cf-card" aria-labelledby="cf-title">
      <h2 className="card-title" id="cf-title">
        Cart funnel <span className="card-note">{plural(t.sessions, 'store visit')}</span>
      </h2>
      <ol className="cf" key={`${s.range}${s.device}${s.source}`}>
        {steps.map((st, k) => {
          const i = k + 1;
          const n = t[st.key];
          const d = ds[i - 1];
          const h = n / base;
          const ph = p ? p[st.key] / Math.max(1, p.added) : 0;
          return (
            <li key={st.key} className="cf-step">
              <span className="cf-label">{st.label}</span>
              <span className="cf-n">{num(n)}</span>
              <span className="cf-bar" aria-hidden="true">
                {showPrev && <span className="cf-ghost" style={{ ['--h' as string]: Math.min(1, ph) }} />}
                <span className="cf-fill" style={{ ['--h' as string]: h }} />
              </span>
              <span className="cf-rate">
                {k === 0 ? `${pct(rate(n, t.sessions))} of visits` : d ? `${pct(1 - d.rate)} went on` : ''}
                {showPrev && p ? `. Was ${num(p[st.key])}` : ''}
              </span>
            </li>
          );
        })}
      </ol>
      {big && (
        <p className="cf-note">
          The biggest drop is {DROP_WORDS[big.key]}: {pct(big.rate)} of carts ({num(big.lost)} of {num(big.from)}) stop there.
          {!s.device && m !== null && dt !== null && ` Mobile loses ${pct(m)} at this step, desktop ${pct(dt)}.`} Overall,{' '}
          {pct(rate(t.orders, t.sessions))} of store visits end in an order.
        </p>
      )}
    </section>
  );
}

function Trend({ s, sc }: { s: CartState; sc: Scope }) {
  const pts = dailySeries(sc);
  const prev = s.compare ? prevSeries(sc) : null;
  const [active, setActive] = useState<number | null>(null);
  const W = 640;
  const H = 210;
  const L = 38;
  const R = 12;
  const T = 14;
  const B = 28;
  const n = pts.length;
  const rates = [...pts, ...(prev ?? [])].map((d) => d.rate ?? 0);
  const yMax = Math.min(1, Math.max(0.4, Math.ceil(Math.max(...rates) * 1.1 * 10) / 10));
  const x = (i: number) => L + (n > 1 ? (i * (W - L - R)) / (n - 1) : (W - L - R) / 2);
  const y = (r: number) => T + (1 - r / yMax) * (H - T - B);
  const path = (arr: { rate: number | null }[]) => {
    let d = '';
    let pen = false;
    arr.forEach((p, i) => {
      if (p.rate === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.rate).toFixed(1)} `;
      pen = true;
    });
    return d.trim();
  };
  const tot = pts.filter((p) => p.inRange).reduce((a, p) => ({ o: a.o + p.orders, c: a.c + p.opened }), { o: 0, c: 0 });
  const avg = rate(tot.o, tot.c);
  const line = path(pts);
  const every = Math.ceil(n / 4);
  const a = active !== null ? pts[active] : undefined;
  const ap = active !== null && prev ? prev[active] : undefined;
  const tipSide = active === null ? '' : active < n * 0.2 ? ' tip-l' : active > n * 0.8 ? ' tip-r' : '';
  return (
    <section className="card" aria-labelledby="ct-title">
      <h2 className="card-title" id="ct-title">
        Cart conversion by day
      </h2>
      <figure className="ct" onMouseLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Daily cart conversion. Average ${pct(avg)}.`}>
          {[0, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(yMax * f)} y2={y(yMax * f)} className="ct-grid" />
              <text x={L - 8} y={y(yMax * f) + 4} className="ct-y" textAnchor="end">
                {Math.round(yMax * f * 100)}%
              </text>
            </g>
          ))}
          {avg !== null && <line x1={L} x2={W - R} y1={y(avg)} y2={y(avg)} className="ct-avg" />}
          {prev && <path d={path(prev)} className="ct-prev" />}
          {line && <path d={line} className="ct-line" />}
          {a && active !== null && a.rate !== null && (
            <>
              <line x1={x(active)} x2={x(active)} y1={T} y2={H - B} className="ct-guide" />
              <circle cx={x(active)} cy={y(a.rate)} r={4} className="ct-dot" />
            </>
          )}
          {pts.map((p, i) =>
            i % every === (n - 1) % every ? (
              <text key={`x${p.start}`} x={x(i)} y={H - 8} className={`ct-x${p.inRange ? '' : ' out'}`} textAnchor="middle">
                {i === n - 1 && p.start === new Date().setHours(0, 0, 0, 0) ? 'Today' : shortDate(new Date(p.start).toISOString())}
              </text>
            ) : null,
          )}
          {pts.map((p, i) => {
            const w = (W - L - R) / Math.max(1, n - 1);
            return (
              <rect
                key={`h${p.start}`}
                x={x(i) - w / 2}
                y={T}
                width={w}
                height={H - T - B}
                className="ct-hit"
                tabIndex={0}
                aria-label={`${shortDate(new Date(p.start).toISOString())}: ${pct(p.rate)} cart conversion, ${plural(p.orders, 'order')} from ${plural(p.opened, 'opened cart')}, ${plural(p.sessions, 'visit')}.`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              />
            );
          })}
        </svg>
        {a && active !== null && (
          <div className={`ct-tip${tipSide}`} style={{ left: `${(x(active) / W) * 100}%` }} role="status">
            <b>{new Date(a.start).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</b>
            <span className="ct-tip-n">{pct(a.rate)}</span>
            <span>
              {plural(a.orders, 'order')} from {plural(a.opened, 'opened cart')}
            </span>
            <span className="muted">{plural(a.sessions, 'store visit')}</span>
            {ap && <span className="muted">Same day before: {pct(ap.rate)}</span>}
          </div>
        )}
        <figcaption className="ct-cap">
          <i aria-hidden="true" /> Average {pct(avg)}
          {prev && (
            <>
              <i className="ct-cap-prev" aria-hidden="true" /> Previous {n} days
            </>
          )}
        </figcaption>
      </figure>
    </section>
  );
}

function BreakdownCard({ title, rows, selected, toUrl, kind }: {
  title: string;
  rows: Breakdown[];
  selected?: string;
  toUrl: (key: string | null) => string;
  kind: 'device' | 'source';
}) {
  const navigate = useNavigate();
  const max = Math.max(0.01, ...rows.map((r) => r.conversion ?? 0));
  return (
    <section className="card table-card">
      <h2 className="card-title card-title-pad">{title}</h2>
      <div className="table-wrap">
        <table className="table cart-table">
          <thead>
            <tr>
              <th>{kind === 'device' ? 'Device' : 'Source'}</th>
              <th className="num">Visits</th>
              <th className="num">Opened carts</th>
              <th className="num">Orders</th>
              <th className="cart-conv-col">Cart conversion</th>
              <th className="num">{kind === 'device' ? 'Avg order' : 'Share of orders'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const on = selected === r.key;
              const go = () => navigate(toUrl(on ? null : r.key));
              return (
                <tr
                  key={r.key}
                  className={on ? 'is-open' : undefined}
                  style={{ ['--i' as string]: i }}
                  tabIndex={0}
                  aria-selected={on}
                  onClick={go}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      go();
                    }
                  }}
                >
                  <td>
                    <span className="strong">{r.label}</span>
                  </td>
                  <td className="num">{num(r.sessions)}</td>
                  <td className="num">{num(r.opened)}</td>
                  <td className="num">{num(r.orders)}</td>
                  <td className="cart-conv-col">
                    <Meter w={r.conversion === null ? 0 : r.conversion / max}>{pct(r.conversion)}</Meter>
                  </td>
                  <td className="num">{kind === 'device' ? (r.aov === null ? 'None' : money(r.aov)) : pct(r.orderShare)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- add-ons, gift tiers, coupons

function AddonsView({ s, sc, t }: { s: CartState; sc: Scope; t: Totals }) {
  const rows = offerRows(sc);
  const tiers = tierRows(sc);
  const coupons = couponRows(sc);
  const shown = rows.reduce((a, r) => a + r.shown, 0);
  const maxRate = Math.max(0.01, ...rows.map((r) => r.addRate ?? 0));
  const maxUses = Math.max(1, ...coupons.map((c) => c.uses));
  return (
    <div className="cart-addons">
      <section className="card table-card">
        <h2 className="card-title card-title-pad">Frequently bought together</h2>
        {shown === 0 ? (
          <Empty title={`No add-on offers were shown ${whenWords(s.range)}${whereWords(s)}.`} says={['what about last 30 days', 'back to the funnel']} />
        ) : (
          <div className="table-wrap">
            <table className="table cart-table">
              <thead>
                <tr>
                  <th>Offer</th>
                  <th className="num">Shown</th>
                  <th className="num">Added</th>
                  <th className="cart-conv-col">Take rate</th>
                  <th className="num">Bought</th>
                  <th className="num">Revenue</th>
                </tr>
              </thead>
              <tbody key={`${s.range}${s.device}${s.source}`}>
                {rows.map((r, i) => (
                  <tr key={r.offer.id} style={{ ['--i' as string]: i }}>
                    <td>
                      <span className="strong">{r.name.split(' with the ')[0]}</span>
                      <span className="sub">
                        With the {r.name.split(' with the ')[1]}, at {money(r.offer.price)}
                      </span>
                    </td>
                    <td className="num">{num(r.shown)}</td>
                    <td className="num">{num(r.added)}</td>
                    <td className="cart-conv-col">
                      <Meter w={(r.addRate ?? 0) / maxRate}>{pct(r.addRate)}</Meter>
                    </td>
                    <td className="num">{num(r.bought)}</td>
                    <td className="num strong">{money(r.revenue)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="strong">All add-ons</td>
                  <td className="num">{num(shown)}</td>
                  <td className="num">{num(rows.reduce((a, r) => a + r.added, 0))}</td>
                  <td />
                  <td className="num">{num(t.addonsBought)}</td>
                  <td className="num strong">{money(t.addonRevenue)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <div className="cart-side">
        <section className="card" aria-labelledby="gift-title">
          <h2 className="card-title" id="gift-title">
            Free-gift tiers <span className="card-note">average order {aov(t) === null ? 'none yet' : money(aov(t) ?? 0)}</span>
          </h2>
          <ul className="gift-list">
            {tiers.map((g) => (
              <li key={g.id}>
                <span className="gift-name">
                  {g.label} at {money(g.at)}
                </span>
                <Meter w={g.cartShare ?? 0}>{pct(g.cartShare)}</Meter>
                <span className="gift-meta">
                  {plural(g.carts, 'cart')} reached it, {plural(g.orders, 'order')}.
                  {g.lift !== null && g.lift > 0 && ` Those orders are worth ${money(g.lift)} more on average.`}
                  {g.pushed > 0 && ` An add-on carried ${plural(g.pushed, 'order')} over the line.`}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card" aria-labelledby="coupon-title">
          <h2 className="card-title" id="coupon-title">
            Coupons <span className="card-note">{pct(rate(t.coupons, t.orders))} of orders</span>
          </h2>
          {t.coupons === 0 ? (
            <p className="muted">No coupons were used {whenWords(s.range)}.</p>
          ) : (
            <ul className="coupon-list">
              {coupons.map((c) => (
                <li key={c.code}>
                  <code>{c.code}</code>
                  <Meter w={c.uses / maxUses}>{plural(c.uses, 'use')}</Meter>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- abandoned carts

const REMINDER: Record<AbandonedCart['reminder'], { label: string; cls: string }> = {
  recovered: { label: 'Recovered', cls: 'st-delivered' },
  sent: { label: 'Reminder sent', cls: 'st-in_transit' },
  waiting: { label: 'Goes out in 1 h', cls: 'st-out_for_delivery' },
  none: { label: 'No phone', cls: 'st-pending' },
};

function AbandonedView({ s, sc, t }: { s: CartState; sc: Scope; t: Totals }) {
  const all = abandonedList(sc, s.min);
  const [limit, setLimit] = useState(PAGE);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => setLimit(PAGE), [location.search]);
  const value = all.reduce((a, x) => a + x.value, 0);
  const checkout = all.filter((x) => x.step === 'checkout').length;
  const rows = all.slice(0, limit);
  const minKnown = MINS.includes(s.min ?? 0);
  return (
    <section className="card table-card">
      <div className="ab-head">
        <p className="ab-sum">
          <b>{plural(all.length, 'cart')}</b>
          {s.min ? ` above ${money(s.min)}` : ''} left {whenWords(s.range)}
          {whereWords(s)}, worth <b>{money(value)}</b>. {num(checkout)} reached checkout. Reminders recovered <b>{money(t.recoveredValue)}</b>.
        </p>
        <label className={`fsel${s.min ? ' set' : ''}`}>
          <span className="fsel-label">Cart value</span>
          <select
            value={String(s.min ?? 0)}
            onChange={(e) => {
              const m = Number(e.target.value);
              const next: CartState = { ...s };
              if (m) next.min = m;
              else delete next.min;
              navigate(cartUrl(next));
            }}
          >
            {!minKnown && <option value={String(s.min)}>{money(s.min ?? 0)}+</option>}
            {MINS.map((m) => (
              <option key={m} value={String(m)}>
                {m ? `${money(m)}+` : 'Any'}
              </option>
            ))}
          </select>
          <Icon name="chevD" size={14} />
        </label>
      </div>
      {all.length === 0 ? (
        <Empty
          title={s.min ? `No abandoned carts above ${money(s.min)} ${whenWords(s.range)}.` : `No carts were abandoned ${whenWords(s.range)}${whereWords(s)}.`}
          says={s.min ? ['remove the amount', 'what about last 30 days'] : ['what about last 30 days', 'back to the funnel']}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table cart-table ab-table">
              <thead>
                <tr>
                  <th>Shopper</th>
                  <th>Cart</th>
                  <th className="num">Value</th>
                  <th>Stopped at</th>
                  <th>Device</th>
                  <th>Source</th>
                  <th>Last seen</th>
                  <th>WhatsApp reminder</th>
                </tr>
              </thead>
              <tbody key={location.search}>
                {rows.map((a, i) => {
                  const r = REMINDER[a.reminder];
                  return (
                    <tr key={a.id} style={{ ['--i' as string]: Math.min(i, 20) }}>
                      <td>
                        {a.name ? (
                          <>
                            <span className="strong">{a.name}</span>
                            <span className="sub">{a.city}</span>
                          </>
                        ) : (
                          <span className="muted">Guest</span>
                        )}
                      </td>
                      <td>
                        <span className="clip">{a.items.map((x) => x.name).join(', ')}</span>
                        {a.items.length > 1 && <span className="sub">{a.items.length} items</span>}
                      </td>
                      <td className="num strong">{money(a.value)}</td>
                      <td>{a.step === 'checkout' ? 'Checkout' : 'Cart'}</td>
                      <td>{DEVICE_LABEL[a.device]}</td>
                      <td>{SOURCE_LABEL[a.source]}</td>
                      <td className="nowrap">{ago(a.at)}</td>
                      <td>
                        <span className={`st ${r.cls}`}>
                          <i aria-hidden="true" />
                          {r.label}
                        </span>
                        {a.orderId && <span className="sub">Order {a.orderId}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="ab-foot">
            <span className="muted">
              Showing {num(rows.length)} of {num(all.length)}, newest first.
            </span>
            {rows.length < all.length && (
              <button className="ctextbtn" onClick={() => setLimit((l) => l + PAGE)}>
                Show {num(Math.min(PAGE, all.length - rows.length))} more
              </button>
            )}
            <span className="ab-note">Demo: no reminders are really sent.</span>
          </div>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- page

export function Cart() {
  const location = useLocation();
  const navigate = useNavigate();
  const s = readCart(new URLSearchParams(location.search));
  const sc = scopeOf(s);
  const t = totals(sc);
  const prev = prevScope(sc);
  const p = prev ? totals(prev) : null;
  const go = (patch: Partial<CartState>, drop: (keyof CartState)[] = []) => {
    const next: CartState = { ...s, ...patch };
    for (const k of drop) delete next[k];
    navigate(cartUrl(next));
  };
  // only the amount has no control of its own outside the abandoned view
  const minChip = s.min && s.view !== 'abandoned' ? `Carts ${money(s.min)}+` : null;

  return (
    <>
      <VoiceBar variant="dock" />
      <PageHead title="Cart analytics" sub="How shoppers use the slide-out cart on your store." />

      <div className="filterbar cart-filters">
        <div className="fsels">
          <Select label="Date" value={s.range} options={RANGES} onChange={(v) => go({ range: v || DEFAULT_RANGE })} />
          <Select
            label="Device"
            value={s.device ?? ''}
            any="All"
            options={DEVICES.map((d) => ({ label: DEVICE_LABEL[d], value: d }))}
            onChange={(v) => ((DEVICES as readonly string[]).includes(v) ? go({ device: v as Device }) : go({}, ['device']))}
          />
          <Select
            label="Source"
            value={s.source ?? ''}
            any="All"
            options={SOURCES.map((x) => ({ label: SOURCE_LABEL[x], value: x }))}
            onChange={(v) => (isSource(v) ? go({ source: v as Source }) : go({}, ['source']))}
          />
          {minChip && (
            <span className="fchip">
              {minChip}
              <button aria-label={`Remove ${minChip}`} onClick={() => go({}, ['min'])}>
                <Icon name="x" size={13} />
              </button>
            </span>
          )}
          <button className="cswitch" role="switch" aria-checked={s.compare} onClick={() => go({ compare: !s.compare })}>
            <span className="cswitch-track" aria-hidden="true">
              <span />
            </span>
            Compare with {prev ? prevLabel(prev, s.range) : 'previous period'}
          </button>
        </div>
      </div>

      <Stats s={s} t={t} p={p} />

      <nav className="cart-tabs" role="tablist" aria-label="Section">
        {VIEW_TABS.map((v) => (
          <Link key={v.key} role="tab" aria-selected={s.view === v.key} to={cartUrl({ ...s, view: v.key })} className={`cart-tab${s.view === v.key ? ' on' : ''}`}>
            {v.label}
          </Link>
        ))}
      </nav>

      {s.view === 'funnel' &&
        (t.opened === 0 ? (
          <section className="card">
            <Empty
              title={`No carts were opened ${whenWords(s.range)}${whereWords(s)} yet.`}
              says={[...(s.device ? ['remove the device'] : []), 'what about yesterday', 'what about last 30 days']}
            />
          </section>
        ) : (
          <div className="cart-stack">
            <div className="cart-top">
              <Funnel s={s} sc={sc} t={t} p={p} />
              <Trend s={s} sc={sc} />
            </div>
            <div className="cart-two">
              <BreakdownCard
                title="By device"
                kind="device"
                rows={breakdown(sc, 'device')}
                selected={s.device}
                toUrl={(k) => {
                  const next: CartState = { ...s };
                  if (k && (DEVICES as readonly string[]).includes(k)) next.device = k as Device;
                  else delete next.device;
                  return cartUrl(next);
                }}
              />
              <BreakdownCard
                title="By traffic source"
                kind="source"
                rows={breakdown(sc, 'source')}
                selected={s.source}
                toUrl={(k) => {
                  const next: CartState = { ...s };
                  if (isSource(k)) next.source = k;
                  else delete next.source;
                  return cartUrl(next);
                }}
              />
            </div>
          </div>
        ))}
      {s.view === 'addons' && <AddonsView s={s} sc={sc} t={t} />}
      {s.view === 'abandoned' && <AbandonedView s={s} sc={sc} t={t} />}
    </>
  );
}
