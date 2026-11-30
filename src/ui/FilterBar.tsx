import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CITIES, COURIERS } from '../data';
import { filterChips, listUrl } from '../query';
import { useTags } from '../store';
import type { Filters, FilterKey, GroupKey, ListPage, Status } from '../types';
import { exportScreen } from './csv';
import { Icon } from './icons';
import { useToast } from './Toast';

const STATUS_OPTIONS: { label: string; value: Status[] }[] = [
  { label: 'Not shipped', value: ['pending'] },
  { label: 'In transit', value: ['in_transit'] },
  { label: 'Out for delivery', value: ['out_for_delivery'] },
  { label: 'Delivered', value: ['delivered'] },
  { label: 'Failed delivery', value: ['ndr'] },
  { label: 'Still open', value: ['in_transit', 'out_for_delivery', 'ndr'] },
  { label: 'Returns', value: ['rto', 'rto_delivered'] },
  { label: 'Cancelled', value: ['cancelled'] },
];
const RANGES: { label: string; value: string }[] = [
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
  { label: 'Last 7 days', value: '7d' },
  { label: 'This week', value: 'this_week' },
  { label: 'Last week', value: 'last_week' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'This month', value: 'this_month' },
  { label: 'Last month', value: 'last_month' },
];
const GROUPS: { label: string; value: GroupKey }[] = [
  { label: 'City', value: 'city' },
  { label: 'Courier', value: 'courier' },
  { label: 'Product', value: 'product' },
  { label: 'Payment', value: 'payment' },
  { label: 'Status', value: 'status' },
];

/** What to say to drop each filter, used in empty states. */
export const SPOKEN_DIMENSION: Record<FilterKey, string> = {
  status: 'status', courier: 'courier', pay: 'payment', channel: 'channel', city: 'city', product: 'product',
  range: 'date', attempts: 'attempts', min: 'amount', max: 'amount', stuck: 'stuck', tag: 'tag', sort: 'sort', group: 'group',
};

function Select({ label, value, onChange, options, custom }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { label: string; value: string }[];
  custom?: string;
}) {
  return (
    <label className={`fsel${value ? ' set' : ''}`}>
      <span className="fsel-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {custom && <option value={value}>{custom}</option>}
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

export function FilterBar({ page, filters }: { page: ListPage; filters: Filters }) {
  const navigate = useNavigate();
  const location = useLocation();
  const tags = useTags();
  const toast = useToast();
  const chips = filterChips(filters);
  // City and breakdown stay one click away; voice, clickable values and the chips below reach them too.
  const [more, setMore] = useState(false);
  // A filter already shown in a select needs no second chip; chips cover the ones without a visible control.
  const visible: FilterKey[] = ['status', 'range', 'courier', 'pay', ...(more ? (['city', 'group'] as FilterKey[]) : [])];
  const extra = chips.filter((c) => !visible.includes(c.key));

  const set = (patch: Partial<Filters>) => {
    const next: Filters = { ...filters, ...patch };
    (Object.keys(patch) as FilterKey[]).forEach((k) => {
      if (patch[k] === undefined) delete next[k];
    });
    navigate(listUrl(page, next));
  };
  const remove = (key: FilterKey) => {
    const next = { ...filters };
    delete next[key];
    navigate(listUrl(page, next));
  };

  const statusVal = filters.status?.join(',') ?? '';
  const statusOptions = page === 'deliveries' ? STATUS_OPTIONS.filter((o) => !o.value.includes('pending') && !o.value.includes('cancelled')) : STATUS_OPTIONS;
  const statusKnown = statusOptions.some((o) => o.value.join(',') === statusVal);
  const rangeKnown = !filters.range || RANGES.some((r) => r.value === filters.range);

  return (
    <div className="filterbar">
      <div className="fsels fsels-list">
        <Select
          label="Status"
          value={statusVal}
          custom={statusVal && !statusKnown ? chips.find((c) => c.key === 'status')?.label ?? 'Custom' : undefined}
          options={statusOptions.map((o) => ({ label: o.label, value: o.value.join(',') }))}
          onChange={(v) => set({ status: v ? (v.split(',') as Status[]) : undefined })}
        />
        <Select
          label="Date"
          value={filters.range ?? ''}
          custom={!rangeKnown ? chips.find((c) => c.key === 'range')?.label ?? filters.range : undefined}
          options={RANGES}
          onChange={(v) => set({ range: v || undefined })}
        />
        <Select label="Courier" value={filters.courier ?? ''} options={COURIERS.map((c) => ({ label: c, value: c }))} onChange={(v) => set({ courier: v ? (v as Filters['courier']) : undefined })} />
        <Select
          label="Payment"
          value={filters.pay ?? ''}
          options={[{ label: 'COD', value: 'cod' }, { label: 'Prepaid', value: 'prepaid' }]}
          onChange={(v) => set({ pay: v === 'cod' || v === 'prepaid' ? v : undefined })}
        />
        {more && (
          <>
            <Select label="City" value={filters.city ?? ''} options={CITIES.map((c) => ({ label: c.name, value: c.name }))} onChange={(v) => set({ city: v || undefined })} />
            <Select label="Break down by" value={filters.group ?? ''} options={GROUPS} onChange={(v) => set({ group: v ? (v as GroupKey) : undefined })} />
          </>
        )}
        <button type="button" className="ftext" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {more ? 'Fewer filters' : 'More filters'}
        </button>
        {chips.length > 0 && extra.length === 0 && (
          <button type="button" className="ftext" onClick={() => navigate(listUrl(page, {}))}>
            Clear all
          </button>
        )}
        <button
          type="button"
          className="ftext fexport"
          onClick={() => {
            const msg = exportScreen(location.pathname, location.search, tags);
            if (msg) toast(msg);
          }}
        >
          <Icon name="download" size={15} /> Export CSV
        </button>
      </div>
      {extra.length > 0 && (
        <div className="fchips" role="list" aria-label="Other active filters">
          {extra.map((c, i) => (
            <span key={`${c.key}:${c.label}`} role="listitem" className="fchip" style={{ ['--i' as string]: i }}>
              {c.label}
              <button aria-label={`Remove ${c.label}`} onClick={() => remove(c.key)}>
                <Icon name="x" size={13} />
              </button>
            </span>
          ))}
          <button className="fchip-clear" onClick={() => navigate(listUrl(page, {}))}>
            Clear all
          </button>
        </div>
      )}
    </div>
  );
}
