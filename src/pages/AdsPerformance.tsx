import { useLocation, useNavigate } from 'react-router-dom';
import { campaignRows, money, PAGE_PATH } from '../query';
import type { AdChannel } from '../types';
import { StatStrip } from '../ui/bits';
import { num } from '../ui/format';
import { Icon } from '../ui/icons';
import { withParam } from '../ui/url';

const CHANNELS: { key: AdChannel; label: string }[] = [
  { key: 'meta', label: 'Meta' },
  { key: 'amazon', label: 'Amazon' },
  { key: 'whatsapp', label: 'WhatsApp' },
];
const METRICS = [
  { key: 'spend', label: 'Spend' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'orders', label: 'Orders' },
  { key: 'roas', label: 'ROAS' },
] as const;

const asChannel = (v: string | null): AdChannel | undefined => (v === 'meta' || v === 'amazon' || v === 'whatsapp' ? v : undefined);

/** Paid ads (Meta, Amazon) and the older WhatsApp ad rows, for comparison. Keeps the `channel` / `sort` params. */
export function AdsPerformance() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const channel = asChannel(params.get('channel'));
  const sort = params.get('sort') ?? 'roas.desc';
  const rows = campaignRows(channel, sort);
  const maxRoas = Math.max(1, ...campaignRows().map((c) => c.roas));
  const setParam = (k: string, v: string | null) => navigate(withParam(location.pathname, location.search, k, v));

  const cards = CHANNELS.map((c) => {
    const list = campaignRows(c.key);
    const spend = list.reduce((s, x) => s + x.spend, 0);
    const revenue = list.reduce((s, x) => s + x.revenue, 0);
    return { ...c, spend, revenue, n: list.length, roas: spend ? revenue / spend : 0 };
  });

  return (
    <section className="ads-section" id="ads" aria-labelledby="ads-title">
      <h2 id="ads-title" className="ads-title">
        Ads performance
      </h2>
      <StatStrip
        label="ROAS by channel"
        stats={cards.map((c) => {
          const on = channel === c.key;
          return {
            label: `${c.label} ROAS`,
            value: `${c.roas.toFixed(1)}x`,
            note: `${money(c.spend)} spent, ${money(c.revenue)} back`,
            to: withParam(PAGE_PATH.campaigns, location.search, 'channel', on ? null : c.key),
            current: on,
          };
        })}
      />

      <section className="card table-card ads-table">
        {channel && (
          <div className="fchips card-chips">
            <span className="fchip">
              {CHANNELS.find((c) => c.key === channel)?.label}
              <button aria-label="Show all channels" onClick={() => setParam('channel', null)}>
                <Icon name="x" size={13} />
              </button>
            </span>
          </div>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Channel</th>
                {METRICS.map((m) => {
                  const active = sort.startsWith(`${m.key}.`);
                  const asc = sort === `${m.key}.asc`;
                  return (
                    <th key={m.key} className={m.key === 'roas' ? 'roas-col' : 'num'} aria-sort={active ? (asc ? 'ascending' : 'descending') : 'none'}>
                      <button className={`th-sort${active ? ' on' : ''}`} onClick={() => setParam('sort', active && !asc ? `${m.key}.asc` : `${m.key}.desc`)}>
                        {m.label}
                        <span className={`th-arrow${asc ? ' up' : ''}`} aria-hidden="true">
                          <Icon name="chevD" size={12} />
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody key={location.search}>
              {rows.map((c, i) => (
                <tr key={c.id} style={{ ['--i' as string]: i }}>
                  <td className="strong">{c.name}</td>
                  <td>
                    {CHANNELS.find((x) => x.key === c.channel)?.label}
                  </td>
                  <td className="num">{money(c.spend)}</td>
                  <td className="num">{money(c.revenue)}</td>
                  <td className="num">{num(c.orders)}</td>
                  <td className="roas-col">
                    <span className="roas">
                      <span className="roas-track">
                        <span className="roas-fill" style={{ ['--w' as string]: c.roas / maxRoas }} />
                      </span>
                      <b>{c.roas.toFixed(2)}x</b>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
