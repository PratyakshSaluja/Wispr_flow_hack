import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { findOrder, isStuck, money, pageFromPath, readFilters, rowsFor } from '../query';
import { setTags, useTags } from '../store';
import type { Order, Tag } from '../types';
import { StatusPill, TagPill } from './bits';
import { ago, dateTime } from './format';
import { Icon } from './icons';
import { useToast } from './Toast';
import { withParam } from './url';
import { isListPage } from './voice';

/** Side panel for `?order=<id>`, on any screen. */
export function OrderPanel() {
  const location = useLocation();
  const navigate = useNavigate();
  const tags = useTags();
  const toast = useToast();
  const closeRef = useRef<HTMLButtonElement>(null);
  const params = new URLSearchParams(location.search);
  const id = Number(params.get('order'));
  const order = id ? findOrder(id) : undefined;
  const page = pageFromPath(location.pathname);

  const siblings = useMemo(() => {
    if (!isListPage(page) || !order) return null;
    const rows = rowsFor(page, readFilters(new URLSearchParams(location.search)), tags);
    const i = rows.findIndex((r) => r.id === order.id);
    return i < 0 ? null : { prev: rows[i - 1], next: rows[i + 1], i, n: rows.length };
  }, [page, location.search, order, tags]);

  const go = (o: Order | undefined | null) => navigate(withParam(location.pathname, location.search, 'order', o ? String(o.id) : null));

  useEffect(() => {
    if (!order) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') go(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  if (!order) return null;
  const tag = tags.get(order.id);
  const scans = [...order.scans].reverse();
  const stuck = isStuck(order);
  const mark = (t: Tag) => {
    setTags([order.id], t);
    toast(t === 'reattempt' ? `Order ${order.id} marked for reattempt` : `${order.customer} added to the call list`);
  };

  return (
    <>
      <div className="panel-scrim" onClick={() => go(null)} aria-hidden="true" />
      <aside className="panel" role="dialog" aria-modal="false" aria-labelledby="panel-title" key={order.id}>
        <header className="panel-head">
          <h2 id="panel-title">Order #{order.id}</h2>
          <div className="panel-nav">
            {siblings && (
              <>
                <button className="icon-btn" disabled={!siblings.prev} onClick={() => go(siblings.prev)} aria-label="Previous order">
                  <Icon name="chevL" />
                </button>
                <span className="panel-pos">
                  {siblings.i + 1} of {siblings.n}
                </span>
                <button className="icon-btn" disabled={!siblings.next} onClick={() => go(siblings.next)} aria-label="Next order">
                  <Icon name="chevR" />
                </button>
              </>
            )}
            <button ref={closeRef} className="icon-btn" onClick={() => go(null)} aria-label="Close order">
              <Icon name="x" />
            </button>
          </div>
        </header>

        <div className="panel-body">
          <div className="panel-status">
            <StatusPill status={order.status} />
            {tag && <TagPill tag={tag} />}
            {stuck && <span className="op-stuck">No scan for {ago(order.lastScanAt).replace(' ago', '')}</span>}
          </div>

          <div className="panel-customer">
            <p className="panel-name">{order.customer}</p>
            <p className="panel-place">
              {order.city}, {order.state}
            </p>
          </div>

          <dl className="facts op-facts">
            <div>
              <dt>Amount</dt>
              <dd className="tnum">{money(order.amount)}</dd>
            </div>
            <div>
              <dt>Payment</dt>
              <dd>{order.payment === 'cod' ? 'Cash on delivery' : 'Prepaid'}</dd>
            </div>
            <div>
              <dt>Product</dt>
              <dd>
                {order.product}
                {order.qty > 1 ? ` × ${order.qty}` : ''}
              </dd>
            </div>
            <div>
              <dt>Sold on</dt>
              <dd>{order.channel === 'amazon' ? 'Amazon' : 'Website'}</dd>
            </div>
            <div>
              <dt>Courier</dt>
              <dd>{order.courier}</dd>
            </div>
            <div>
              <dt>AWB</dt>
              <dd className="mono">{order.awb}</dd>
            </div>
            <div>
              <dt>Attempts</dt>
              <dd className="tnum">{order.attempts}</dd>
            </div>
            <div>
              <dt>Placed</dt>
              <dd>{dateTime(order.placedAt)}</dd>
            </div>
          </dl>

          {order.reason && (
            <p className="op-reason">
              <b>Why it failed:</b> {order.reason}
            </p>
          )}

          <div className="panel-actions">
            <button className={`btn${tag === 'reattempt' ? ' btn-done' : ' btn-primary'}`} onClick={() => mark('reattempt')} disabled={tag === 'reattempt'}>
              {tag === 'reattempt' && <Icon name="check" size={16} />}
              {tag === 'reattempt' ? 'Marked for reattempt' : 'Mark for reattempt'}
            </button>
            <button className="op-text" onClick={() => mark('call')} disabled={tag === 'call'}>
              {tag === 'call' && <Icon name="check" size={15} />}
              {tag === 'call' ? 'On the call list' : 'Add to call list'}
            </button>
          </div>

          <section aria-labelledby="scans-title" className="op-scans">
            <h3 id="scans-title" className="op-h">
              Scan history
            </h3>
            {scans.length === 0 && <p className="muted">Not handed to the courier yet, so there are no scans.</p>}
            <ol className="timeline">
              {scans.map((s, i) => (
                <li key={`${s.at}-${i}`} className={i === 0 ? `latest st-${order.status}` : undefined}>
                  <span className="tl-dot" aria-hidden="true" />
                  <p className="tl-text">{s.text}</p>
                  <p className="tl-meta">
                    {s.place} <span className="tl-time">{dateTime(s.at)}</span>
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </aside>
    </>
  );
}
