import type { KeyboardEvent } from 'react';
import { money } from '../query';
import type { ListPage, Order, SortKey, Tag } from '../types';
import { StatusPill, TagPill } from './bits';
import { ago, shortDate } from './format';
import { Icon } from './icons';

interface Props {
  page: ListPage;
  rows: Order[];
  offset: number; // index of the first row on this page, for "open the second one"
  tags: ReadonlyMap<number, Tag>;
  openId: number | null;
  sort: SortKey;
  animKey: string;
  onOpen(id: number): void;
  onSort(s: SortKey): void;
}

function SortHead({ label, asc, desc, sort, onSort, right }: {
  label: string;
  asc?: SortKey;
  desc: SortKey;
  sort: SortKey;
  onSort(s: SortKey): void;
  right?: boolean;
}) {
  const active = sort === desc || sort === asc;
  const next = sort === desc && asc ? asc : desc;
  return (
    <th className={right ? 'num' : undefined} aria-sort={active ? (sort === asc ? 'ascending' : 'descending') : 'none'}>
      <button className={`th-sort${active ? ' on' : ''}`} onClick={() => onSort(next)}>
        {label}
        <span className={`th-arrow${sort === asc ? ' up' : ''}`} aria-hidden="true">
          <Icon name="chevD" size={12} />
        </span>
      </button>
    </th>
  );
}

export function OrderTable({ page, rows, offset, tags, openId, sort, animKey, onOpen, onSort }: Props) {
  const key = (id: number) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(id);
    }
  };
  const isDel = page === 'deliveries';
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th className="col-n" aria-label="Row number">#</th>
            <th>Order</th>
            <SortHead label={isDel ? 'Placed' : 'Date'} desc="date.desc" asc="date.asc" sort={sort} onSort={onSort} />
            <th>Customer</th>
            {isDel ? <th>Courier</th> : <th>Product</th>}
            <th>Status</th>
            {isDel && <SortHead label="Attempts" desc="attempts.desc" sort={sort} onSort={onSort} right />}
            {isDel && <th>Last scan</th>}
            <th>Payment</th>
            <SortHead label="Amount" desc="amount.desc" asc="amount.asc" sort={sort} onSort={onSort} right />
          </tr>
        </thead>
        <tbody key={animKey}>
          {rows.map((o, i) => {
            const tag = tags.get(o.id);
            const last = o.scans[o.scans.length - 1];
            return (
              <tr
                key={o.id}
                tabIndex={0}
                className={openId === o.id ? 'is-open' : undefined}
                style={{ ['--i' as string]: Math.min(i, 14) }}
                onClick={() => onOpen(o.id)}
                onKeyDown={key(o.id)}
                aria-label={`Open order ${o.id}, ${o.customer}`}
              >
                <td className="col-n">{offset + i + 1}</td>
                <td>
                  <span className="oid">#{o.id}</span>
                  <span className="sub">{o.channel === 'amazon' ? 'Amazon' : 'Website'}</span>
                </td>
                <td className="nowrap">{shortDate(o.placedAt)}</td>
                <td>
                  <span className="strong">{o.customer}</span>
                  <span className="sub">{o.city}</span>
                </td>
                {isDel ? (
                  <td>
                    <span>{o.courier}</span>
                    <span className="sub mono">{o.awb}</span>
                  </td>
                ) : (
                  <td>
                    <span className="clip">{o.product}</span>
                    {o.qty > 1 && <span className="sub">× {o.qty}</span>}
                  </td>
                )}
                <td>
                  <span className="pills">
                    <StatusPill status={o.status} />
                    {tag && <TagPill tag={tag} />}
                  </span>
                </td>
                {isDel && <td className="num">{o.attempts}</td>}
                {isDel && (
                  <td>
                    <span className="clip" title={last?.text}>{last?.text ?? 'No scans yet'}</span>
                    <span className="sub">{ago(o.lastScanAt)}</span>
                  </td>
                )}
                <td>
                  <span className={`pay pay-${o.payment}`}>{o.payment === 'cod' ? 'COD' : 'Prepaid'}</span>
                </td>
                <td className="num strong">{money(o.amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pages, total, size, onGo }: { page: number; pages: number; total: number; size: number; onGo(p: number): void }) {
  if (total === 0) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="pager-count">
        {from} to {to} of {total.toLocaleString('en-IN')}
      </span>
      <span className="pager-btns">
        <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => onGo(page - 1)} aria-label="Previous page">
          <Icon name="chevL" size={16} />
        </button>
        <span className="pager-num">
          Page {page} of {pages}
        </span>
        <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => onGo(page + 1)} aria-label="Next page">
          <Icon name="chevR" size={16} />
        </button>
      </span>
    </nav>
  );
}

export function GroupBars({ groups, unit, onPick }: {
  groups: { key: string; label: string; count: number; revenue: number }[];
  unit: string;
  onPick?: (key: string) => void;
}) {
  const top = groups.slice(0, 8);
  const max = Math.max(1, ...top.map((g) => g.count));
  return (
    <ol className="gbars">
      {top.map((g, i) => (
        <li key={g.key} style={{ ['--i' as string]: i }}>
          <button className="gbar" onClick={() => onPick?.(g.key)} disabled={!onPick}>
            <span className="gbar-label">{g.label}</span>
            <span className="gbar-track">
              <span className="gbar-fill" style={{ ['--w' as string]: g.count / max }} />
            </span>
            <span className="gbar-n">
              {g.count} <span className="sub-inline">{g.count === 1 ? unit.replace(/s$/, '') : unit}</span>
            </span>
            <span className="gbar-rev">{money(g.revenue)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
