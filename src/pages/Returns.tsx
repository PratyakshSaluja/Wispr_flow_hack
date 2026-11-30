import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { listUrl, money, PAGE_SIZE } from '../query';
import {
  IN_PROGRESS, MODE_LABEL, REASON_LABEL, REASONS, RESOLVED, STATUS_LABEL, type ReturnRequest, type ReturnStatus,
} from '../returns/data';
import {
  breakdown, daysSince, daysWords, filterReturns, isStale, rChips, readRFilters, returnStats, returnsUrl, SCOPE_SKIP,
  writeRFilters, type Action, type Bucket, type RFilters, type RGroup, type RKey,
} from '../returns/model';
import { act, changedCount, findReturn, resetReturns, useReturns } from '../returns/store';
import { Empty, PageHead, StatStrip, type Stat } from '../ui/bits';
import { dateTime, num, pct, shortDate } from '../ui/format';
import { Icon } from '../ui/icons';
import { Pager } from '../ui/OrderTable';
import { reducedMotion } from '../ui/theme';
import { useToast } from '../ui/Toast';
import { withParam } from '../ui/url';
import { VoiceBar } from '../ui/VoiceBar';
import './returns.css';

const STATUS_OPTIONS: { label: string; value: string }[] = [
  { label: 'Needs decision', value: 'requested' },
  { label: 'Waiting 3+ days', value: 'waiting' },
  { label: 'In progress', value: IN_PROGRESS.join(',') },
  { label: 'Pickup booked', value: 'pickup_scheduled' },
  { label: 'Picked up', value: 'picked_up' },
  { label: 'Back at warehouse', value: 'received' },
  { label: 'Refunded', value: 'refunded' },
  { label: 'Replacement shipped', value: 'exchange_shipped' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Closed', value: RESOLVED.join(',') },
];
const RANGES = [
  { label: 'Today', value: 'today' },
  { label: 'Last 7 days', value: '7d' },
  { label: 'This week', value: 'this_week' },
  { label: 'Last week', value: 'last_week' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'This month', value: 'this_month' },
  { label: 'Last month', value: 'last_month' },
];
/** Filters without a dropdown: set by voice or by clicking a value, shown as removable chips. */
const CHIP_KEYS: readonly RKey[] = ['product', 'city', 'pay', 'group'];
/** What to say to drop each filter, used in the empty state. */
const SPOKEN: Record<RKey, string> = {
  status: 'remove the status', waiting: 'remove the status', type: 'remove the type', reason: 'remove the reason',
  product: 'remove the product', city: 'remove the city', pay: 'remove the payment', range: 'remove the date', group: 'remove the breakdown',
};

const typeWord = (r: ReturnRequest) => (r.type === 'refund' ? 'Refund' : 'Exchange');

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { label: string; value: string }[] }) {
  const known = !value || options.some((o) => o.value === value);
  return (
    <label className={`fsel${value ? ' set' : ''}`}>
      <span className="fsel-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {!known && <option value={value}>Custom</option>}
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

function ReturnStatusPill({ status }: { status: ReturnStatus }) {
  return (
    <span className={`st rst-${status}`}>
      <i aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

// ---------------------------------------------------------------- headline numbers

function Stats({ list, f }: { list: readonly ReturnRequest[]; f: RFilters }) {
  const s = returnStats(list, f);
  const scope: RFilters = { ...f };
  SCOPE_SKIP.forEach((k) => delete (scope as Record<string, unknown>)[k]);
  const statusKey = f.status?.join(',') ?? '';
  const stats: Stat[] = [
    {
      label: 'Return rate',
      value: pct(s.rate),
      note: `${num(s.requests)} of ${num(s.delivered)} delivered`,
      to: returnsUrl({ ...scope, group: 'product' }),
      current: f.group === 'product' && !f.status && !f.type,
    },
    {
      label: 'Waiting for your decision',
      value: num(s.waiting),
      note: s.stale ? `${s.stale} waiting 3+ days` : s.waiting ? `oldest ${daysWords(s.oldestWait ?? 0)}` : undefined,
      tone: s.stale ? 'bad' : s.waiting ? 'warn' : undefined,
      to: returnsUrl({ ...scope, status: ['requested'] }),
      current: statusKey === 'requested' || !!f.waiting,
    },
    {
      label: 'Refunds pending',
      value: money(s.owed),
      note: `${num(s.owedCount)} to send`,
      to: returnsUrl({ ...scope, type: 'refund', status: [...IN_PROGRESS] }),
      current: f.type === 'refund' && statusKey === IN_PROGRESS.join(','),
    },
    {
      label: 'Kept through exchanges',
      value: money(s.kept),
      note: `${num(s.keptCount)} ${s.keptCount === 1 ? 'exchange' : 'exchanges'}`,
      to: returnsUrl({ ...scope, type: 'exchange' }),
      current: f.type === 'exchange' && !f.status,
    },
    {
      label: 'Days to resolve',
      value: s.avgDays === null ? 'None yet' : s.avgDays.toFixed(1),
      note: s.resolved ? `${num(s.resolved)} closed` : undefined,
      to: returnsUrl({ ...scope, status: [...RESOLVED] }),
      current: statusKey === RESOLVED.join(','),
    },
  ];
  return (
    <div className="rx-stats">
      <StatStrip stats={stats} label="Returns at a glance" />
    </div>
  );
}

// ---------------------------------------------------------------- breakdowns

function Bars({ rows, active, extra, onPick }: { rows: Bucket[]; active?: string; extra?: (b: Bucket) => string; onPick: (key: string) => void }) {
  const top = rows.slice(0, 7);
  const max = Math.max(1, ...top.map((b) => b.count));
  return (
    <ol className={`rx-bars${extra ? ' has-x' : ''}`}>
      {top.map((b, i) => (
        <li key={b.key} style={{ ['--i' as string]: i }}>
          <button className={`rx-bar${active === b.key ? ' is-on' : ''}`} onClick={() => onPick(b.key)} aria-pressed={active === b.key}>
            <span className="rx-bar-label">{b.label}</span>
            <span className="gbar-track">
              <span className="gbar-fill" style={{ ['--w' as string]: b.count / max }} />
            </span>
            <span className="rx-bar-n">{b.count}</span>
            {extra && <span className="rx-bar-x">{extra(b)}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

function Insights({ list, f, go }: { list: readonly ReturnRequest[]; f: RFilters; go: (f: RFilters) => void }) {
  const left: RGroup = f.group === 'city' ? 'city' : 'reason';
  const leftRows = breakdown(filterReturns(list, f, [left, 'group']), left);
  const prodRows = breakdown(filterReturns(list, f, ['product', 'group']), 'product');
  const leftRef = useRef<HTMLDivElement>(null);
  const prodRef = useRef<HTMLDivElement>(null);

  // a voice "by product" / "by reason" brings that list into view
  useEffect(() => {
    const el = f.group === 'product' ? prodRef.current : f.group ? leftRef.current : null;
    el?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }, [f.group]);

  const pick = (k: RKey, key: string) => {
    const next: RFilters = { ...f };
    delete next.group;
    if (k === 'reason') next.reason = next.reason === key ? undefined : (key as RFilters['reason']);
    if (k === 'city') next.city = next.city === key ? undefined : key;
    if (k === 'product') next.product = next.product === key ? undefined : key;
    go(next);
  };

  return (
    <section className="card rx-insights" aria-label="Return breakdowns">
      <div ref={leftRef} className="rx-half">
        <h2 className="card-title">{left === 'city' ? 'Returns by city' : 'Why customers return'}</h2>
        {leftRows.length ? (
          <Bars rows={leftRows} active={left === 'city' ? f.city : f.reason} onPick={(key) => pick(left, key)} />
        ) : (
          <p className="muted">No return requests for these filters.</p>
        )}
      </div>
      <div ref={prodRef} className="rx-half">
        <h2 className="card-title">
          Most returned products
          <span className="card-note">share of its deliveries</span>
        </h2>
        {prodRows.length ? (
          <Bars rows={prodRows} active={f.product} extra={(b) => pct(b.rate ?? null)} onPick={(key) => pick('product', key)} />
        ) : (
          <p className="muted">No return requests for these filters.</p>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- filters

function FilterRow({ f, go }: { f: RFilters; go: (f: RFilters) => void }) {
  const all = rChips(f);
  const chips = all.filter((c) => CHIP_KEYS.includes(c.key));
  const set = (patch: Partial<RFilters>) => {
    const next: RFilters = { ...f, ...patch };
    (Object.keys(patch) as RKey[]).forEach((k) => {
      if (patch[k] === undefined) delete next[k];
    });
    go(next);
  };
  const statusVal = f.waiting ? 'waiting' : (f.status?.join(',') ?? '');
  return (
    <div className="filterbar rx-filters">
      <div className="fsels">
        <Select
          label="Status"
          value={statusVal}
          options={STATUS_OPTIONS}
          onChange={(v) =>
            v === 'waiting' ? set({ waiting: true, status: undefined }) : set({ waiting: undefined, status: v ? (v.split(',') as ReturnStatus[]) : undefined })
          }
        />
        <Select
          label="Type"
          value={f.type ?? ''}
          options={[{ label: 'Refund', value: 'refund' }, { label: 'Exchange', value: 'exchange' }]}
          onChange={(v) => set({ type: v === 'refund' || v === 'exchange' ? v : undefined })}
        />
        <Select label="Reason" value={f.reason ?? ''} options={REASONS.map((r) => ({ label: REASON_LABEL[r], value: r }))} onChange={(v) => set({ reason: (v || undefined) as RFilters['reason'] })} />
        <Select label="Requested" value={f.range ?? ''} options={RANGES} onChange={(v) => set({ range: v || undefined })} />
        {chips.length > 0 && (
          <span className="fchips" role="list" aria-label="Other filters">
            {chips.map((c, i) => (
              <span key={`${c.key}:${c.label}`} role="listitem" className="fchip" style={{ ['--i' as string]: i }}>
                {c.label}
                <button aria-label={`Remove ${c.label}`} onClick={() => set({ [c.key]: undefined })}>
                  <Icon name="x" size={13} />
                </button>
              </span>
            ))}
          </span>
        )}
        {all.length > 0 && (
          <button className="fchip-clear" onClick={() => go({})}>
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- table

function Table({ rows, openId, animKey, onOpen }: { rows: ReturnRequest[]; openId: string | null; animKey: string; onOpen: (id: string) => void }) {
  const key = (id: string) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(id);
    }
  };
  return (
    <div className="table-wrap">
      <table className="table rx-table">
        <thead>
          <tr>
            <th>Request</th>
            <th>Customer</th>
            <th>Product</th>
            <th>Type</th>
            <th>Reason</th>
            <th>Status</th>
            <th className="num">Refund</th>
          </tr>
        </thead>
        <tbody key={animKey}>
          {rows.map((r, i) => (
            <tr
              key={r.id}
              tabIndex={0}
              className={openId === r.id ? 'is-open' : undefined}
              style={{ ['--i' as string]: Math.min(i, 14) }}
              onClick={() => onOpen(r.id)}
              onKeyDown={key(r.id)}
              aria-label={`Open return ${r.id}, ${r.customer}`}
            >
              <td>
                <span className="oid">{r.id}</span>
                <span className="sub">{shortDate(r.requestedAt)}</span>
              </td>
              <td>
                <span className="strong">{r.customer}</span>
                <span className="sub">{r.city}</span>
              </td>
              <td>
                <span className="clip">{r.product}</span>
                <span className="sub">{money(r.amount)}</span>
              </td>
              <td>{typeWord(r)}</td>
              <td>
                <span className="clip rx-reason">{REASON_LABEL[r.reason]}</span>
              </td>
              <td>
                <span className="pills">
                  <ReturnStatusPill status={r.status} />
                  {isStale(r) && <span className="rx-stale">{daysWords(daysSince(r.requestedAt))}</span>}
                </span>
              </td>
              <td className="num strong">{r.type === 'refund' ? money(r.refundAmount) : <span className="rx-kept">Kept</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- panel

const BUTTON: Record<Action, string> = {
  approve: 'Approve',
  refunded: 'Mark refunded',
  exchange: 'Offer exchange',
  credit: 'Give store credit',
  reject: 'Reject',
};

function actionsFor(r: ReturnRequest): Action[] {
  if ((RESOLVED as readonly string[]).includes(r.status)) return [];
  if (r.status === 'requested') return ['approve', r.type === 'refund' ? 'exchange' : 'credit', 'reject'];
  const out: Action[] = [];
  if (r.type === 'refund') out.push('refunded');
  if (r.type === 'exchange' || r.refundMode !== 'store_credit') out.push('credit');
  if (r.type === 'refund') out.push('exchange');
  if (r.status === 'approved') out.push('reject');
  return out;
}

function ReturnPanel({ id, rows }: { id: string; rows: ReturnRequest[] }) {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const closeRef = useRef<HTMLButtonElement>(null);
  const r = findReturn(id);
  const go = (to: string | null) => navigate(withParam(location.pathname, location.search, 'r', to));

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') navigate(withParam(location.pathname, location.search, 'r', null));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const i = r ? rows.findIndex((x) => x.id === r.id) : -1;
  const prev = i > 0 ? rows[i - 1] : undefined;
  const next = i >= 0 ? rows[i + 1] : undefined;
  const events = r ? [...r.events].reverse() : [];
  const actions = r ? actionsFor(r) : [];
  const run = (a: Action) => {
    if (!r) return;
    const res = act(r.id, a);
    toast(res.reply, res.ok ? 'ok' : 'warn');
  };

  return (
    <>
      <div className="panel-scrim" onClick={() => go(null)} aria-hidden="true" />
      <aside className="panel rx-panel" role="dialog" aria-modal="false" aria-labelledby="rx-panel-title" key={id}>
        <header className="panel-head">
          <h2 id="rx-panel-title">{r?.id ?? id}</h2>
          <div className="panel-nav">
            {i >= 0 && (
              <>
                <button className="icon-btn" disabled={!prev} onClick={() => prev && go(prev.id)} aria-label="Previous request">
                  <Icon name="chevL" />
                </button>
                <span className="panel-pos">
                  {i + 1} of {rows.length}
                </span>
                <button className="icon-btn" disabled={!next} onClick={() => next && go(next.id)} aria-label="Next request">
                  <Icon name="chevR" />
                </button>
              </>
            )}
            <button ref={closeRef} className="icon-btn" onClick={() => go(null)} aria-label="Close request">
              <Icon name="x" />
            </button>
          </div>
        </header>

        {!r ? (
          <div className="panel-body">
            <Empty title="That return request is not here." says={['show return requests', 'returns waiting for approval']} />
          </div>
        ) : (
          <div className="panel-body">
            <div className="rx-who">
              <div className="rx-status">
                <ReturnStatusPill status={r.status} />
                <span>
                  {typeWord(r)}
                  {r.status === 'requested' ? `, waiting ${daysWords(daysSince(r.requestedAt))}` : ''}
                </span>
              </div>
              <p className="panel-name">{r.customer}</p>
              <p className="panel-place">
                {r.city}, {r.payment === 'cod' ? 'paid cash on delivery' : 'paid online'}
              </p>
            </div>

            <figure className="rx-note">
              <figcaption>
                {REASON_LABEL[r.reason]}
                {r.photo ? ', photos attached' : ''}
              </figcaption>
              <blockquote>“{r.note}”</blockquote>
            </figure>

            <div className="rx-decide">
              <p className="rx-deal">
                {r.type === 'refund' ? (
                  <>
                    Refund <b>{money(r.refundAmount)}</b> to {MODE_LABEL[r.refundMode].toLowerCase()}
                    {r.reason === 'changed_mind' && r.refundAmount < r.amount ? `, less ${money(r.amount - r.refundAmount)} pickup fee` : ''}
                  </>
                ) : (
                  <>
                    Exchange, so you keep <b>{money(r.amount)}</b>. A new {r.replacement?.name ?? r.product} goes out after pickup.
                  </>
                )}
              </p>

              {actions.length > 0 ? (
                <>
                  <div className="rx-actions">
                    {actions.map((a, k) => (
                      <button key={a} className={k === 0 ? 'btn btn-primary' : 'rx-textbtn'} onClick={() => run(a)}>
                        {BUTTON[a]}
                      </button>
                    ))}
                  </div>
                  <p className="rx-demo">Demo: the customer is not notified.</p>
                </>
              ) : (
                <p className="muted">Closed {r.resolvedAt ? shortDate(r.resolvedAt) : ''}. Nothing left to do here.</p>
              )}
            </div>

            <dl className="rx-facts">
              <div>
                <dt>Order</dt>
                <dd>
                  <button className="link rx-link" onClick={() => navigate(withParam(location.pathname, location.search, 'order', String(r.orderId)))}>
                    #{r.orderId}
                  </button>
                </dd>
              </div>
              <div>
                <dt>Product</dt>
                <dd>
                  {r.product}
                  {r.qty > 1 ? ` × ${r.qty}` : ''}
                </dd>
              </div>
              <div>
                <dt>Order value</dt>
                <dd className="tnum">{money(r.amount)}</dd>
              </div>
              <div>
                <dt>Delivered</dt>
                <dd>{shortDate(r.deliveredAt)}</dd>
              </div>
              <div>
                <dt>Requested</dt>
                <dd>{dateTime(r.requestedAt)}</dd>
              </div>
              <div>
                <dt>Pickup partner</dt>
                <dd>{r.courier}</dd>
              </div>
              <div>
                <dt>Pickup AWB</dt>
                <dd className={r.awb ? 'mono' : 'muted'}>{r.awb ?? 'Not booked yet'}</dd>
              </div>
            </dl>

            <section aria-labelledby="rx-tl">
              <h3 id="rx-tl" className="rx-h3">
                History
              </h3>
              <ol className="rx-history">
                {events.map((e, k) => (
                  <li key={`${e.at}-${k}`} className={k === 0 ? 'latest' : undefined}>
                    <p>{e.text}</p>
                    <p className="rx-history-meta">
                      {e.place}, {dateTime(e.at)}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </aside>
    </>
  );
}

// ---------------------------------------------------------------- page

export function Returns() {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const list = useReturns();
  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const f = useMemo(() => readRFilters(params), [params]);
  const rows = useMemo(() => filterReturns(list, f), [list, f]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const p = Math.min(pages, Math.max(1, Number(params.get('p')) || 1));
  const shown = rows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  const openId = params.get('r');
  const orderOpen = params.has('order');
  const fkey = writeRFilters(f);
  const edited = changedCount();
  const chips = rChips(f);
  const lastKey = chips[chips.length - 1]?.key;

  const go = (next: RFilters) => navigate(returnsUrl(next));

  return (
    <>
      <VoiceBar variant="dock" />
      <PageHead
        title="Returns and exchanges"
        sub={
          <>
            Customer returns after delivery. Undelivered parcels are under{' '}
            <Link className="link" to={listUrl('deliveries', { status: ['rto', 'rto_delivered'] })}>
              Deliveries
            </Link>
            .
          </>
        }
      >
        {edited > 0 && (
          <button
            className="rx-textbtn"
            onClick={() => {
              resetReturns();
              toast('Demo changes undone');
            }}
          >
            Undo my {edited === 1 ? 'change' : `${edited} changes`}
          </button>
        )}
      </PageHead>

      <Stats list={list} f={f} />
      <FilterRow f={f} go={go} />
      <Insights list={list} f={f} go={go} />

      <section className="card table-card" aria-label="Return requests">
        <h2 className="card-title card-title-pad">{rows.length === 1 ? '1 request' : `${num(rows.length)} requests`}</h2>
        {rows.length === 0 ? (
          <Empty
            title="No return requests match these filters."
            says={[...(lastKey ? [SPOKEN[lastKey]] : []), 'show return requests', 'go back']}
          />
        ) : (
          <>
            <Table
              rows={shown}
              openId={openId}
              animKey={`${fkey}|${p}`}
              onOpen={(id) => {
                const next = new URLSearchParams(location.search);
                next.delete('order');
                next.set('r', id);
                navigate(`${location.pathname}?${next.toString().replace(/%2C/gi, ',')}`);
              }}
            />
            <Pager page={p} pages={pages} total={rows.length} size={PAGE_SIZE} onGo={(n) => navigate(returnsUrl(f, n > 1 ? { p: String(n) } : undefined))} />
          </>
        )}
      </section>

      {openId && !orderOpen && <ReturnPanel id={openId} rows={rows} />}
    </>
  );
}
