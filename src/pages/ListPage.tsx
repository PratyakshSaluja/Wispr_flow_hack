import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { filterChips, groupRows, listUrl, money, PAGE_SIZE, readFilters, rowsFor, summarise, writeFilters } from '../query';
import { useTags } from '../store';
import type { Filters, ListPage as ListPageKey, SortKey, Status } from '../types';
import { Empty, PageHead, StatStrip, type Stat } from '../ui/bits';
import { FilterBar, SPOKEN_DIMENSION } from '../ui/FilterBar';
import { num, pct } from '../ui/format';
import { GroupBars, OrderTable, Pager } from '../ui/OrderTable';
import { withParam } from '../ui/url';
import { VoiceBar } from '../ui/VoiceBar';

const COPY: Record<ListPageKey, { title: string; unit: string; count: string }> = {
  orders: { title: 'Orders', unit: 'orders', count: 'Orders' },
  deliveries: { title: 'Deliveries', unit: 'parcels', count: 'Parcels' },
};

export function ListPage({ page }: { page: ListPageKey }) {
  const location = useLocation();
  const navigate = useNavigate();
  const tags = useTags();
  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const filters = useMemo(() => readFilters(params), [params]);
  const rows = useMemo(() => rowsFor(page, filters, tags), [page, filters, tags]);
  const sum = summarise(rows);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const p = Math.min(pages, Math.max(1, Number(params.get('p')) || 1));
  const shown = rows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  const openId = Number(params.get('order')) || null;
  const copy = COPY[page];
  const fkey = writeFilters(filters);

  const chipStatus = filterChips(filters).find((c) => c.key === 'status')?.label;
  const go = (f: Filters) => navigate(listUrl(page, f));
  const pick = (key: string) => {
    if (!filters.group) return;
    const next: Filters = { ...filters };
    delete next.group;
    if (filters.group === 'city') next.city = key;
    if (filters.group === 'courier') next.courier = key as Filters['courier'];
    if (filters.group === 'product') next.product = key;
    if (filters.group === 'payment') next.pay = key as Filters['pay'];
    if (filters.group === 'status') next.status = [key as Status];
    go(next);
  };

  // Once a status is picked the outcome numbers just repeat the table, so only the count and value stay.
  const stats: Stat[] = [
    { label: copy.count, value: num(sum.count) },
    { label: 'Worth', value: money(sum.revenue) },
    ...(filters.status
      ? []
      : [
          { label: 'Delivered', value: num(sum.delivered) },
          { label: 'Failed deliveries', value: num(sum.ndr) },
          { label: 'RTO rate', value: pct(sum.rtoRate) },
        ]),
  ];

  const lastChip = (Object.keys(filters) as (keyof Filters)[]).filter((k) => k !== 'sort' && k !== 'group').pop();

  return (
    <>
      <VoiceBar variant="dock" />
      <PageHead title={copy.title} />
      <FilterBar page={page} filters={filters} />
      <StatStrip key={fkey} stats={stats} label="Summary of this list" />

      {filters.group && rows.length > 0 && (
        <section className="card group-card" key={`g-${fkey}`}>
          <h2 className="card-title">
            {chipStatus ?? copy.title} by {filters.group}
          </h2>
          <GroupBars groups={groupRows(rows, filters.group)} unit={copy.unit} onPick={pick} />
        </section>
      )}

      <section className="card table-card">
        {rows.length === 0 ? (
          <Empty
            title={`No ${copy.unit} match these filters.`}
            says={[...(lastChip ? [`remove ${SPOKEN_DIMENSION[lastChip]}`] : []), 'clear filters', 'go back']}
          />
        ) : (
          <>
            <OrderTable
              page={page}
              rows={shown}
              offset={(p - 1) * PAGE_SIZE}
              tags={tags}
              openId={openId}
              sort={filters.sort ?? 'date.desc'}
              animKey={`${fkey}|${p}`}
              onOpen={(id) => navigate(withParam(location.pathname, location.search, 'order', String(id)))}
              onSort={(s: SortKey) => go({ ...filters, sort: s })}
            />
            <Pager
              page={p}
              pages={pages}
              total={rows.length}
              size={PAGE_SIZE}
              onGo={(n) => navigate(listUrl(page, filters, n > 1 ? { p: String(n) } : undefined))}
            />
          </>
        )}
      </section>
    </>
  );
}
