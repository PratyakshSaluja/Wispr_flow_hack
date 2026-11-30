import { STATUS_LABEL } from '../data';
import { campaignRows, inventoryRows, pageFromPath, readFilters, rowsFor } from '../query';
import type { AdChannel, Tag } from '../types';

function cell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function download(name: string, rows: (string | number)[][]): void {
  const blob = new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = (): string => new Date().toISOString().slice(0, 10);

/** Downloads what the current screen shows. Returns a toast message. */
export function exportScreen(pathname: string, search: string, tags: ReadonlyMap<number, Tag>): string {
  const page = pageFromPath(pathname);
  const params = new URLSearchParams(search);
  if (page === 'orders' || page === 'deliveries') {
    const rows = rowsFor(page, readFilters(params), tags);
    download(`brik-${page}-${stamp()}.csv`, [
      ['Order', 'Placed', 'Customer', 'City', 'State', 'Payment', 'Channel', 'Product', 'Qty', 'Amount', 'Status', 'Courier', 'AWB', 'Attempts', 'Last scan', 'Reason', 'Tag'],
      ...rows.map((o) => [
        o.id, o.placedAt, o.customer, o.city, o.state, o.payment === 'cod' ? 'COD' : 'Prepaid', o.channel, o.product, o.qty,
        o.amount, STATUS_LABEL[o.status], o.courier, o.awb, o.attempts, o.lastScanAt, o.reason ?? '', tags.get(o.id) ?? '',
      ]),
    ]);
    return `Exported ${rows.length} ${page === 'orders' ? 'orders' : 'parcels'} to CSV.`;
  }
  if (page === 'inventory') {
    const rows = inventoryRows();
    download(`brik-stock-${stamp()}.csv`, [
      ['SKU', 'Product', 'Price', 'In stock', 'Sold last 7 days', 'Per day', 'Days of cover'],
      ...rows.map((r) => [r.product.sku, r.product.name, r.product.price, r.product.stock, r.sold7, r.perDay.toFixed(1), r.daysCover === null ? '' : Math.round(r.daysCover)]),
    ]);
    return `Exported ${rows.length} products to CSV.`;
  }
  if (page === 'campaigns') {
    const ch = params.get('channel');
    const rows = campaignRows(ch === 'meta' || ch === 'amazon' || ch === 'whatsapp' ? (ch as AdChannel) : undefined, params.get('sort') ?? undefined);
    download(`brik-campaigns-${stamp()}.csv`, [
      ['Campaign', 'Channel', 'Spend', 'Revenue', 'Orders', 'ROAS'],
      ...rows.map((c) => [c.name, c.channel, c.spend, c.revenue, c.orders, c.roas.toFixed(2)]),
    ]);
    return `Exported ${rows.length} campaigns to CSV.`;
  }
  return '';
}
